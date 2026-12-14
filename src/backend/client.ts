// The dashboard's connection to its backend: Supabase Auth for logins, the
// "api" Edge Function for queries/mutations, and Realtime for live updates.
import { createClient } from "@supabase/supabase-js";
import { ConvexError } from "convex/values";

const URL = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
export const supabase = createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } });
export const FUNCTIONS = `${URL}/functions/v1/api`;

export const pathOf = (ref: unknown): string => (ref as { __path: string }).__path;

// ---- auth state ----
let token: string | null = null;
let auth = { isLoading: true, isAuthenticated: false };
const authSubs = new Set<() => void>();
export const getAuth = () => auth;
export const subscribeAuth = (fn: () => void) => { authSubs.add(fn); return () => authSubs.delete(fn); };
function setAuth(session: { access_token: string } | null) {
  const before = token;
  token = session?.access_token ?? null;
  auth = { isLoading: false, isAuthenticated: token !== null };
  authSubs.forEach((f) => f());
  if (before !== token) refreshAll();
}
void supabase.auth.getSession().then(({ data }) => setAuth(data.session));
supabase.auth.onAuthStateChange((_e, session) => {
  setAuth(session);
  void supabase.realtime.setAuth(session?.access_token ?? null);
});

export const headers = () => ({ "content-type": "application/json", apikey: KEY, authorization: `Bearer ${token ?? KEY}` });

function toError(body: { error?: string; data?: unknown; detail?: string }): Error {
  if (body.data !== undefined || (body.error && body.error !== "Server Error")) return new ConvexError((body.data ?? body.error) as string);
  return new Error(`[Server Error] ${body.detail ?? body.error ?? "The server returned an error"}`);
}

// ---- queries ----
type Entry = { path: string; args: unknown; state: { value?: unknown; error?: Error; loaded: boolean }; subs: Set<() => void> };
const entries = new Map<string, Entry>();
const pending = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

export const keyOf = (path: string, args: unknown) => `${path}|${JSON.stringify(args ?? {})}`;

function schedule(key: string) {
  pending.add(key);
  if (timer === null) timer = setTimeout(flush, 15);
}

async function flush() {
  timer = null;
  const keys = [...pending].filter((k) => entries.has(k));
  pending.clear();
  if (keys.length === 0) return;
  const calls = keys.map((k) => ({ path: entries.get(k)!.path, args: entries.get(k)!.args ?? {} }));
  let results: Array<{ ok: boolean; value?: unknown; error?: string; data?: unknown; detail?: string }>;
  try {
    const res = await fetch(`${FUNCTIONS}/q`, { method: "POST", headers: headers(), body: JSON.stringify({ calls }) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    results = await res.json();
  } catch (e) {
    // Network blip: keep what is on screen and try again shortly.
    for (const k of keys) {
      const en = entries.get(k);
      if (en && !en.state.loaded) setTimeout(() => schedule(k), 3000);
    }
    console.warn("query batch failed", e);
    return;
  }
  keys.forEach((k, i) => {
    const en = entries.get(k);
    if (!en) return;
    const r = results[i];
    en.state = r.ok ? { value: r.value, loaded: true } : { error: toError(r), loaded: true };
    en.subs.forEach((f) => f());
  });
}

export function watch(path: string, args: unknown, fn: () => void): () => void {
  const key = keyOf(path, args);
  let en = entries.get(key);
  if (!en) {
    en = { path, args, state: { loaded: false }, subs: new Set() };
    entries.set(key, en);
    schedule(key);
  }
  en.subs.add(fn);
  return () => {
    en!.subs.delete(fn);
    // Keep the answer a moment, so a page switching back does not reload.
    setTimeout(() => { if (en!.subs.size === 0 && entries.get(key) === en) entries.delete(key); }, 30_000);
  };
}
export const snapshot = (path: string, args: unknown) => entries.get(keyOf(path, args))?.state;

export function refreshAll() {
  for (const [k, en] of entries) if (en.subs.size > 0) schedule(k);
}

// Live updates: the database bumps doc_changes on every write.
let bump: ReturnType<typeof setTimeout> | null = null;
supabase
  .channel("doc-changes")
  .on("postgres_changes", { event: "*", schema: "public", table: "doc_changes" }, () => {
    if (bump === null) bump = setTimeout(() => { bump = null; refreshAll(); }, 2000);
  })
  .subscribe();
// Safety net if a realtime message is missed.
setInterval(() => { if (document.visibilityState === "visible") refreshAll(); }, 60_000);
window.addEventListener("focus", refreshAll);

// ---- mutations / actions ----
export async function call(kind: "m" | "a", path: string, args: unknown): Promise<unknown> {
  const res = await fetch(`${FUNCTIONS}/${kind}`, { method: "POST", headers: headers(), body: JSON.stringify({ path, args: args ?? {} }) });
  const body = await res.json().catch(() => ({ ok: false, error: "Server Error" }));
  if (!body.ok) throw toError(body);
  refreshAll();
  return body.value;
}
