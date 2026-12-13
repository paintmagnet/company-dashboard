// Supabase Auth admin calls (service role). Logins live in Supabase Auth; the
// roster row in `users` holds the login's id as `authId`.
import { ConvexError } from "convex/values";

const env = (k: string): string => {
  const d = (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno;
  return d?.env.get(k) ?? "";
};

async function admin(path: string, method: string, body?: unknown): Promise<any> {
  const key = env("DASH_SERVICE_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
  // New-style sb_secret_ keys go in `apikey` only; legacy JWT keys also as the bearer.
  const auth: Record<string, string> = key.startsWith("sb_") ? {} : { authorization: `Bearer ${key}` };
  const res = await fetch(`${env("SUPABASE_URL")}/auth/v1/admin${path}`, {
    method,
    headers: { apikey: key, ...auth, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = String(data?.msg ?? data?.message ?? data?.error_description ?? res.statusText);
    if (/weak|short|password/i.test(msg)) throw new ConvexError(`Password not accepted: ${msg}`);
    throw new ConvexError(`Login service error: ${msg}`);
  }
  return data;
}

/** Creates the login, or resets its password if one already exists for this email. Returns the login id. */
export async function upsertLogin(email: string, password: string, authId?: string): Promise<string> {
  if (authId !== undefined) {
    await admin(`/users/${authId}`, "PUT", { password });
    return authId;
  }
  try {
    const u = await admin("/users", "POST", { email, password, email_confirm: true });
    return u.id as string;
  } catch (e) {
    if (!(e instanceof ConvexError) || !/already/i.test(String(e.data))) throw e;
    // A login with this email exists (e.g. made before an import): find it and reset it.
    for (let page = 1; page < 20; page++) {
      const list = await admin(`/users?page=${page}&per_page=200`, "GET");
      const found = (list.users as Array<{ id: string; email?: string }>).find((u) => u.email?.toLowerCase() === email);
      if (found) {
        await admin(`/users/${found.id}`, "PUT", { password });
        return found.id;
      }
      if ((list.users as unknown[]).length < 200) break;
    }
    throw e;
  }
}

/** Signs the login out everywhere by banning it briefly; refresh tokens stop working. */
export async function signOutLogin(authId: string | undefined): Promise<void> {
  if (authId === undefined) return;
  await admin(`/users/${authId}`, "PUT", { ban_duration: "1s" });
}

export async function deleteLogin(authId: string | undefined): Promise<void> {
  if (authId === undefined) return;
  await admin(`/users/${authId}`, "DELETE");
}
