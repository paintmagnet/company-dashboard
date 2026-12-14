import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { httpAction, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requireOwner } from "./lib/permissions";
import { envVar } from "./lib/env";

// Sending the interview invite from the owner's own Gmail.
// Rows in `integrations`: gmail_client (the Google OAuth client, JSON),
// gmail_state (one-time value for the sign-in round trip), gmail (refresh token + address, JSON).

export const APP_URL = "https://app.paintmagnet.xyz";
const SCOPES = "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email";
const redirectUri = () => `${envVar("CONVEX_SITE_URL")}/google/oauth/callback`;

type Client = { clientId: string; clientSecret: string };
type Account = { refreshToken: string; email: string };

export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const row = (key: string) => ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", key)).unique();
    const client = await row("gmail_client");
    const account = await row("gmail");
    return {
      hasClient: client !== null,
      email: account === null ? null : (JSON.parse(account.token) as Account).email,
      error: account?.lastError ?? null,
      redirectUri: redirectUri(),
    };
  },
});

export const saveClient = mutation({
  args: { clientId: v.string(), clientSecret: v.string() },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const clientId = args.clientId.trim();
    const clientSecret = args.clientSecret.trim();
    if (!/\.apps\.googleusercontent\.com$/.test(clientId)) throw new ConvexError('The client ID should end in ".apps.googleusercontent.com"');
    if (clientSecret.length < 10 || /\s/.test(clientSecret)) throw new ConvexError("That doesn't look like a client secret");
    const token = JSON.stringify({ clientId, clientSecret } satisfies Client);
    const existing = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail_client")).unique();
    if (existing === null) await ctx.db.insert("integrations", { key: "gmail_client", token });
    else await ctx.db.patch("integrations", existing._id, { token });
    return null;
  },
});

/** Returns the Google sign-in address to send the owner to. */
export const startConnect = mutation({
  args: {},
  handler: async (ctx): Promise<string> => {
    await requireOwner(ctx);
    const client = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail_client")).unique();
    if (client === null) throw new ConvexError("Save the Google client ID and secret first");
    const state = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
    const existing = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail_state")).unique();
    if (existing === null) await ctx.db.insert("integrations", { key: "gmail_state", token: state, lastSyncAt: Date.now() });
    else await ctx.db.patch("integrations", existing._id, { token: state, lastSyncAt: Date.now() });
    const { clientId } = JSON.parse(client.token) as Client;
    const q = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri(), response_type: "code", scope: SCOPES,
      access_type: "offline", prompt: "consent", state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  },
});

export const disconnect = mutation({
  args: { forgetClient: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    for (const key of ["gmail", "gmail_state", ...(args.forgetClient ? ["gmail_client"] : [])]) {
      const row = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", key)).unique();
      if (row !== null) await ctx.db.delete("integrations", row._id);
    }
    return null;
  },
});

/** Checks the one-time state value (valid 15 minutes, single use) and hands back the client. */
export const takeState = internalMutation({
  args: { state: v.string() },
  handler: async (ctx, args): Promise<Client | null> => {
    const st = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail_state")).unique();
    if (st === null || st.token !== args.state || Date.now() - (st.lastSyncAt ?? 0) > 15 * 60_000) return null;
    await ctx.db.delete("integrations", st._id);
    const client = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail_client")).unique();
    return client === null ? null : (JSON.parse(client.token) as Client);
  },
});

export const saveAccount = internalMutation({
  args: { refreshToken: v.string(), email: v.string() },
  handler: async (ctx, args): Promise<null> => {
    const token = JSON.stringify({ refreshToken: args.refreshToken, email: args.email } satisfies Account);
    const existing = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail")).unique();
    if (existing === null) await ctx.db.insert("integrations", { key: "gmail", token, lastSyncOk: true });
    else await ctx.db.patch("integrations", existing._id, { token, lastSyncOk: true, lastError: undefined });
    return null;
  },
});

/** Google sends the owner back here after they approve. */
export const callback = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const back = (result: string) => new Response(null, { status: 302, headers: { Location: `${APP_URL}/connections?gmail=${result}` } });
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (code === null || state === null) return back("cancelled");
  const client: Client | null = await ctx.runMutation(internal.gmail.takeState, { state });
  if (client === null) return back("expired");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: client.clientId, client_secret: client.clientSecret, redirect_uri: redirectUri(), grant_type: "authorization_code" }),
  });
  const tokens = (await res.json()) as { access_token?: string; refresh_token?: string };
  if (!res.ok || !tokens.access_token) return back("refused");
  if (!tokens.refresh_token) return back("norefresh");
  const who = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  const email = who.ok ? ((await who.json()) as { email?: string }).email : undefined;
  if (!email) return back("refused");
  await ctx.runMutation(internal.gmail.saveAccount, { refreshToken: tokens.refresh_token, email });
  return back("connected");
});

// ---------------------------------------------------------------- sending

const b64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
};
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

/** A plain-text email as Gmail's API wants it (RFC 822, base64url). */
export function rawEmail(to: { name: string; email: string }, subject: string, body: string): string {
  const name = oneLine(to.name).replace(/["<>\\]/g, "");
  const lines = [
    `To: =?UTF-8?B?${b64(name)}?= <${oneLine(to.email)}>`,
    `Subject: =?UTF-8?B?${b64(oneLine(subject))}?=`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64(body.replace(/\r?\n/g, "\r\n")).replace(/(.{76})/g, "$1\r\n"),
  ];
  return b64(lines.join("\r\n")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const sendContext = internalQuery({
  args: {},
  handler: async (ctx): Promise<{ client: Client; account: Account } | null> => {
    const client = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail_client")).unique();
    const account = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail")).unique();
    if (client === null || account === null) return null;
    return { client: JSON.parse(client.token) as Client, account: JSON.parse(account.token) as Account };
  },
});

export const noteError = internalMutation({
  args: { error: v.optional(v.string()) },
  handler: async (ctx, args): Promise<null> => {
    const account = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail")).unique();
    if (account !== null) await ctx.db.patch("integrations", account._id, { lastSyncOk: args.error === undefined, lastError: args.error, lastSyncAt: Date.now() });
    return null;
  },
});

/** Sends one interview invite that hiring.sendInvite has already checked and marked as "sending". */
export const sendInvite = internalAction({
  args: { submissionId: v.string(), to: v.string(), name: v.string(), subject: v.string(), body: v.string(), by: v.string(), kind: v.optional(v.string()) },
  handler: async (ctx, a): Promise<null> => {
    const fail = async (error: string, account = false) => {
      if (account) await ctx.runMutation(internal.gmail.noteError, { error });
      await ctx.runMutation(internal.hiring.inviteResult, { submissionId: a.submissionId, by: a.by, error, kind: a.kind, subject: a.subject });
      return null;
    };
    try {
      const c: { client: Client; account: Account } | null = await ctx.runQuery(internal.gmail.sendContext, {});
      if (c === null) return await fail("Gmail isn't connected.");
      const tok = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: c.client.clientId, client_secret: c.client.clientSecret, refresh_token: c.account.refreshToken, grant_type: "refresh_token" }),
      });
      const access = ((await tok.json()) as { access_token?: string }).access_token;
      if (!tok.ok || !access) return await fail("Google no longer accepts the saved sign-in. Connect Gmail again on the Connections page.", true);
      const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
        body: JSON.stringify({ raw: rawEmail({ name: a.name, email: a.to }, a.subject, a.body) }),
      });
      if (!res.ok) {
        const detail = ((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? `Gmail answered ${res.status}`;
        return await fail(`The email was not sent. ${detail}`.slice(0, 300), res.status === 401 || res.status === 403);
      }
      await ctx.runMutation(internal.gmail.noteError, {});
      await ctx.runMutation(internal.hiring.inviteResult, { submissionId: a.submissionId, by: a.by, kind: a.kind, subject: a.subject });
    } catch (err) {
      return await fail(err instanceof Error ? `The email was not sent. ${err.message}`.slice(0, 300) : "The email was not sent.");
    }
    return null;
  },
});
