import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export type PageKey = Doc<"users">["pages"][number];

/** The signed-in, active user, or null. The login (Supabase Auth) is matched to the roster by email. */
export async function currentUser(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"users"> | null> {
  const email = (ctx as unknown as { auth?: { email?: string | null } }).auth?.email ?? null;
  if (email === null) return null;
  const user = await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", email.toLowerCase()))
    .unique();
  if (user === null || !user.active || user.authId === undefined) return null;
  return user;
}

export async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await currentUser(ctx);
  if (user === null) throw new ConvexError("Not signed in");
  return user;
}

export async function requireOwner(ctx: QueryCtx | MutationCtx) {
  const user = await requireUser(ctx);
  if (user.role !== "owner") throw new ConvexError("Owner only");
  return user;
}

/** Every page query/mutation calls this: hiding nav items is not enough. */
export async function requirePage(ctx: QueryCtx | MutationCtx, page: PageKey) {
  const user = await requireUser(ctx);
  if (user.role !== "owner" && !user.pages.includes(page)) {
    throw new ConvexError("You don't have access to this page");
  }
  return user;
}
