import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { MIN_PASSWORD_LENGTH, ownerEmail } from "./config";
import { upsertLogin, signOutLogin, deleteLogin } from "./lib/authAdmin";
import { currentUser, requireOwner } from "./lib/permissions";
import { pageKey } from "./schema";

const ALL_PAGES = ["overview", "clients", "calendar", "agency-calendar", "hiring", "ads", "sales", "setters"] as const;

function normalizeEmail(email: string): string {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
    throw new ConvexError("That doesn't look like an email address");
  }
  return e;
}

/** Sets (or replaces) a person's password on their Supabase login. Throws a readable error. */
async function setPassword(
  ctx: MutationCtx,
  userId: Id<"users">,
  password: string,
) {
  if (password.length < MIN_PASSWORD_LENGTH) throw new ConvexError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  if (password.trim() !== password) throw new ConvexError("Password can't start or end with a space");
  const user = await ctx.db.get("users", userId);
  if (user === null) throw new ConvexError("Person not found");
  const authId = await upsertLogin(user.email, password, user.authId);
  await ctx.db.patch("users", userId, { passwordSetAt: Date.now(), authId });
}

/** Ends every session of a person, so they are signed out everywhere. */
async function signOutEverywhere(ctx: MutationCtx, userId: Id<"users">) {
  const user = await ctx.db.get("users", userId);
  await signOutLogin(user?.authId);
}

/** Creates the roster row plus its login (username = email). */
async function createLogin(
  ctx: MutationCtx,
  args: {
    email: string;
    name: string;
    role: "owner" | "member";
    department?: string;
    pages: Array<(typeof ALL_PAGES)[number]>;
    password: string;
  },
): Promise<Id<"users">> {
  const email = normalizeEmail(args.email);
  const name = args.name.trim();
  if (name === "") throw new ConvexError("Name is required");

  const existing = await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();
  if (existing !== null) throw new ConvexError("That email already has a login");

  const userId = await ctx.db.insert("users", {
    email,
    name,
    role: args.role,
    department: args.department?.trim() || undefined,
    pages: args.pages,
    active: true,
    createdAt: Date.now(),
  });
  await setPassword(ctx, userId, args.password);
  return userId;
}

/** The signed-in user, or null (signed out, removed or deactivated). */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (user === null) return null;
    return {
      _id: user._id,
      email: user.email,
      name: user.name,
      role: user.role,
      department: user.department ?? null,
      pages: user.role === "owner" ? [...ALL_PAGES] : user.pages,
    };
  },
});

/** True until the owner account exists. Drives the first-launch screen. */
export const needsOwner = query({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    // Fresh install, or a roster imported from Convex whose owner has no Supabase login yet.
    return !users.some((u) => u.role === "owner" && u.authId !== undefined);
  },
});

/**
 * First launch only: the owner picks their password. Works once, and only for
 * the configured owner email.
 */
export const claimOwner = mutation({
  args: { email: v.string(), name: v.string(), password: v.string() },
  handler: async (ctx, args) => {
    const users = await ctx.db.query("users").collect();
    if (users.some((u) => u.role === "owner" && u.authId !== undefined)) throw new ConvexError("The owner account already exists");
    if (normalizeEmail(args.email) !== ownerEmail()) {
      throw new ConvexError("This email is not the owner email for this dashboard");
    }
    const imported = users.find((u) => u.email === ownerEmail());
    if (imported !== undefined) {
      // Roster came over from Convex: give the existing owner row a login.
      await ctx.db.patch("users", imported._id, { role: "owner", active: true, name: args.name.trim() || imported.name });
      await setPassword(ctx, imported._id, args.password);
      return null;
    }
    await createLogin(ctx, {
      email: args.email,
      name: args.name,
      role: "owner",
      pages: [...ALL_PAGES],
      password: args.password,
    });
    return null;
  },
});

/** Access page: everyone on the roster. Owner only. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const users = await ctx.db.query("users").collect();
    return users
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((u) => ({
        _id: u._id,
        email: u.email,
        name: u.name,
        role: u.role,
        department: u.department ?? null,
        pages: u.pages,
        active: u.active,
        passwordSetAt: u.passwordSetAt ?? null,
      }));
  },
});

export const createMember = mutation({
  args: {
    email: v.string(),
    name: v.string(),
    department: v.optional(v.string()),
    pages: v.array(pageKey),
    password: v.string(),
  },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    await createLogin(ctx, { ...args, role: "member" });
    return null;
  },
});

export const updateMember = mutation({
  args: {
    userId: v.id("users"),
    name: v.string(),
    department: v.optional(v.string()),
    pages: v.array(pageKey),
  },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const user = await ctx.db.get("users", args.userId);
    if (user === null) throw new ConvexError("Person not found");
    const name = args.name.trim();
    if (name === "") throw new ConvexError("Name is required");
    await ctx.db.patch("users", args.userId, {
      name,
      department: args.department?.trim() || undefined,
      pages: user.role === "owner" ? user.pages : args.pages,
    });
    return null;
  },
});

/** Changing a password signs that person out everywhere. */
export const setMemberPassword = mutation({
  args: { userId: v.id("users"), password: v.string() },
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const user = await ctx.db.get("users", args.userId);
    if (user === null) throw new ConvexError("Person not found");
    if (user._id === owner._id) {
      throw new ConvexError("Change your own password from the account menu");
    }
    await setPassword(ctx, args.userId, args.password);
    await signOutEverywhere(ctx, args.userId);
    return null;
  },
});

/** Turn a login off (signs the person out) or back on. */
export const setMemberActive = mutation({
  args: { userId: v.id("users"), active: v.boolean() },
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const user = await ctx.db.get("users", args.userId);
    if (user === null) throw new ConvexError("Person not found");
    if (user._id === owner._id || user.role === "owner") {
      throw new ConvexError("The owner login can't be turned off");
    }
    await ctx.db.patch("users", args.userId, { active: args.active });
    if (!args.active) await signOutEverywhere(ctx, args.userId);
    return null;
  },
});

/** Remove a person and their login completely. */
export const removeMember = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const user = await ctx.db.get("users", args.userId);
    if (user === null) return null;
    if (user._id === owner._id || user.role === "owner") {
      throw new ConvexError("The owner login can't be removed");
    }
    await deleteLogin(user.authId);
    await ctx.db.delete("users", args.userId);
    return null;
  },
});
