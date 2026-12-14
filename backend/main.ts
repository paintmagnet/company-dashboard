// Supabase Edge Function "api": runs the dashboard backend (the modules in
// /convex) on Postgres. Bundled by backend/build.mjs into supabase/functions/api.
import postgres from "npm:postgres@3.4.5";
import { unzipSync, strFromU8 } from "npm:fflate@0.8.2";
import { ConvexError } from "convex/values";
import { Db } from "./runtime/db";
import type { FnDef } from "./runtime/server";
import * as modules from "./modules";
import { ownerEmail } from "../convex/config";

declare const Deno: { env: { get(k: string): string | undefined }; serve: (h: (r: Request) => Promise<Response>) => void };
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const env = (k: string) => Deno.env.get(k) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
// Set by the deploy workflow (works with both legacy JWT keys and sb_secret_/sb_publishable_ keys).
const SERVICE_KEY = env("DASH_SERVICE_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
const ANON_KEY = env("DASH_ANON_KEY") || env("SUPABASE_ANON_KEY");
const INTERNAL_KEY = env("INTERNAL_KEY");
const SELF = `${SUPABASE_URL}/functions/v1/api`;
// Read by convex/lib/env.ts (process.env cannot be written on Supabase).
(globalThis as any).__dashEnv = { CONVEX_SITE_URL: SELF, OWNER_EMAIL: env("OWNER_EMAIL") || undefined };

const sql = postgres(env("SUPABASE_DB_URL"), { max: 3, prepare: false, idle_timeout: 20 });

const registry = new Map<string, FnDef>();
let httpRoutes: Array<{ path: string; method: string; handler: FnDef }> = [];
for (const [mod, exports] of Object.entries(modules as Record<string, Record<string, unknown>>)) {
  for (const [name, value] of Object.entries(exports)) {
    if (value && typeof value === "object" && (value as FnDef).__fn) registry.set(`${mod}.${name}`, value as FnDef);
  }
}
const httpDef = (modules as any).http?.default;
if (httpDef?.routes) httpRoutes = httpDef.routes;

const pathOf = (ref: unknown): string => (typeof ref === "string" ? ref : (ref as { __path: string }).__path);

type Auth = { email: string | null };
type Job = { path: string; args: unknown; delayMs: number };

function background(p: Promise<unknown>) {
  const guarded = p.catch((e) => console.error("background job failed", e));
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(guarded);
}

/** Each scheduled function runs as its own invocation, with its own time limits. */
function dispatch(jobs: Job[]) {
  for (const j of jobs) {
    background(
      (async () => {
        if (j.delayMs > 0) await new Promise((r) => setTimeout(r, Math.min(j.delayMs, 60_000)));
        await fetch(`${SELF}/run`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-internal-key": INTERNAL_KEY },
          body: JSON.stringify({ path: j.path, args: j.args }),
        });
      })(),
    );
  }
}

function lookup(path: string, kinds: string[]): FnDef {
  const fn = registry.get(path);
  if (!fn || !kinds.includes(fn.kind)) throw new Error(`Unknown function ${path}`);
  return fn;
}

async function runQuery(path: string, args: unknown, auth: Auth): Promise<unknown> {
  const fn = lookup(path, ["query"]);
  const ctx = { db: new Db(sql, false), auth, runQuery: (r: unknown, a: unknown) => runQuery(pathOf(r), a ?? {}, auth) };
  return await fn.handler(ctx, args ?? {});
}

async function runMutation(path: string, args: unknown, auth: Auth): Promise<unknown> {
  const fn = lookup(path, ["mutation"]);
  const jobs: Job[] = [];
  const result = await sql.begin(async (tx: unknown) => {
    const db = new Db(tx, true);
    const ctx: any = {
      db,
      auth,
      scheduler: { runAfter: async (ms: number, r: unknown, a: unknown) => { jobs.push({ path: pathOf(r), args: a ?? {}, delayMs: ms }); return null; } },
    };
    // Nested calls share the transaction, like Convex.
    ctx.runQuery = async (r: unknown, a: unknown) => lookup(pathOf(r), ["query"]).handler(ctx, a ?? {});
    ctx.runMutation = async (r: unknown, a: unknown) => lookup(pathOf(r), ["mutation"]).handler(ctx, a ?? {});
    return await fn.handler(ctx, args ?? {});
  });
  dispatch(jobs);
  return result;
}

function actionCtx(auth: Auth): any {
  return {
    auth,
    runQuery: (r: unknown, a: unknown) => runQuery(pathOf(r), a ?? {}, auth),
    runMutation: (r: unknown, a: unknown) => runMutation(pathOf(r), a ?? {}, auth),
    runAction: (r: unknown, a: unknown) => runAction(pathOf(r), a ?? {}, auth),
    scheduler: { runAfter: async (ms: number, r: unknown, a: unknown) => { dispatch([{ path: pathOf(r), args: a ?? {}, delayMs: ms }]); return null; } },
  };
}

async function runAction(path: string, args: unknown, auth: Auth): Promise<unknown> {
  return await lookup(path, ["action"]).handler(actionCtx(auth), args ?? {});
}

async function runAny(path: string, args: unknown, auth: Auth): Promise<unknown> {
  const fn = registry.get(path);
  if (!fn) throw new Error(`Unknown function ${path}`);
  if (fn.kind === "query") return runQuery(path, args, auth);
  if (fn.kind === "mutation") return runMutation(path, args, auth);
  return runAction(path, args, auth);
}

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, apikey, x-client-info, x-internal-key",
  "access-control-allow-methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body ?? null), { status, headers: { ...cors, "content-type": "application/json" } });

function errorBody(e: unknown) {
  if (e instanceof ConvexError || (e && typeof e === "object" && "data" in e && (e as any).name === "ConvexError")) {
    const data = (e as ConvexError<unknown>).data;
    return { ok: false, error: typeof data === "string" ? data : (e as Error).message, data };
  }
  console.error(e);
  return { ok: false, error: "Server Error", detail: e instanceof Error ? e.message : String(e) };
}

const userCache = new Map<string, { email: string | null; at: number }>();
async function authOf(req: Request): Promise<Auth> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (token === "" || token === SERVICE_KEY || token === ANON_KEY || !token.includes(".")) return { email: null };
  const hit = userCache.get(token);
  if (hit && Date.now() - hit.at < 60_000) return { email: hit.email };
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { authorization: `Bearer ${token}`, apikey: ANON_KEY } });
  const email = res.ok ? (((await res.json()) as { email?: string }).email ?? null)?.toLowerCase() ?? null : null;
  userCache.set(token, { email, at: Date.now() });
  return { email };
}

/** Restores a Convex backup zip (tables only) into the docs table. Owner only. */
async function importBackup(req: Request, auth: Auth): Promise<Response> {
  const owner = await runQuery("users.me", {}, auth).catch(() => null) as { role?: string } | null;
  const empty = (await sql`select count(*)::int as n from docs where tbl = 'users' and doc->>'authId' is not null`)[0].n === 0;
  if (!(owner?.role === "owner" || (empty && auth.email === ownerEmail()))) return json({ ok: false, error: "Owner only" }, 403);
  const raw = new Uint8Array(await req.arrayBuffer());
  let tables: Record<string, Array<Record<string, unknown>>> = {};
  if (raw[0] === 0x7b) {
    // Already unpacked: { "tables": { "<table>": [docs...] } }
    tables = (JSON.parse(new TextDecoder().decode(raw)) as { tables: typeof tables }).tables;
  } else {
    const files = unzipSync(raw);
    for (const [name, bytes] of Object.entries(files)) {
      const m = name.match(/^([A-Za-z][A-Za-z0-9_]*)\/documents\.jsonl$/);
      if (!m) continue; // skips _tables, _components (Convex auth internals), _storage
      tables[m[1]] = strFromU8(bytes).split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
    }
  }
  for (const t of Object.keys(tables)) if (t.startsWith("_")) delete tables[t];
  if (!tables.users?.length) return json({ ok: false, error: "This zip has no users table: is it a Convex backup?" }, 400);
  const me = auth.email;
  const counts: Record<string, number> = {};
  await sql.begin(async (tx: any) => {
    // Keep the Supabase logins made so far, matched by email onto the imported roster.
    const logins = new Map<string, string>();
    for (const r of await tx`select doc->>'email' as email, doc->>'authId' as auth from docs where tbl = 'users' and doc->>'authId' is not null`) logins.set(r.email, r.auth);
    await tx`delete from docs`;
    for (const [table, docs] of Object.entries(tables)) {
      for (const d of docs) {
        const { _id, _creationTime, ...doc } = d as Record<string, unknown> & { _id: string; _creationTime: number };
        if (table === "users" && logins.has(doc.email as string)) doc.authId = logins.get(doc.email as string);
        await tx`insert into docs (id, tbl, ct, doc) values (${_id}, ${table}, ${_creationTime}, ${tx.json(doc)})`;
      }
      counts[table] = docs.length;
    }
  });
  return json({ ok: true, by: me, counts });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/functions\/v1/, "").replace(/^\/api/, "") || "/";
  const internalOk = req.headers.get("x-internal-key") === INTERNAL_KEY && INTERNAL_KEY !== "";
  try {
    if (req.method === "POST" && path === "/q") {
      const auth = await authOf(req);
      const { calls } = (await req.json()) as { calls: Array<{ path: string; args: unknown }> };
      const out = await Promise.all(
        calls.map(async (c) => {
          try {
            if (registry.get(c.path)?.visibility !== "public") throw new Error(`Unknown function ${c.path}`);
            return { ok: true, value: (await runQuery(c.path, c.args, auth)) ?? null };
          } catch (e) {
            return errorBody(e);
          }
        }),
      );
      return json(out);
    }
    if (req.method === "POST" && (path === "/m" || path === "/a")) {
      const auth = await authOf(req);
      const { path: fnPath, args } = (await req.json()) as { path: string; args: unknown };
      const fn = registry.get(fnPath);
      if (!fn || fn.visibility !== "public" || fn.kind !== (path === "/m" ? "mutation" : "action")) return json({ ok: false, error: `Unknown function ${fnPath}` }, 404);
      try {
        const value = path === "/m" ? await runMutation(fnPath, args, auth) : await runAction(fnPath, args, auth);
        return json({ ok: true, value: value ?? null });
      } catch (e) {
        return json(errorBody(e));
      }
    }
    if (req.method === "POST" && path === "/import") return await importBackup(req, await authOf(req));
    if (req.method === "POST" && (path === "/run" || path.startsWith("/cron/"))) {
      if (!internalOk) return json({ ok: false, error: "forbidden" }, 403);
      const body = path === "/run" ? ((await req.json()) as { path: string; args: unknown }) : { path: path.slice(6), args: {} };
      const auth = { email: null };
      // Answer at once; the work continues in the background of this invocation.
      background(runAny(body.path, body.args, auth));
      return json({ ok: true });
    }
    const route = httpRoutes.find((r) => r.path === path && r.method === req.method);
    if (route) {
      const fwd = new Request(`${SELF}${path}${url.search}`, req);
      return await route.handler.handler(actionCtx({ email: null }), fwd);
    }
    return json({ ok: false, error: "not found" }, 404);
  } catch (e) {
    return json(errorBody(e), 500);
  }
});
