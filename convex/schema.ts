import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Pages a person can be given access to. Keep in sync with src/lib/pages.ts.
export const pageKey = v.union(
  v.literal("calendar"),
  v.literal("agency-calendar"),
  v.literal("hiring"),
);

export default defineSchema({
  // The team roster. A row here is also a login (username = email).
  users: defineTable({
    email: v.string(), // lowercased
    name: v.string(),
    role: v.union(v.literal("owner"), v.literal("member")),
    department: v.optional(v.string()),
    pages: v.array(pageKey),
    active: v.boolean(),
    createdAt: v.number(),
    passwordSetAt: v.optional(v.number()),
  }).index("by_email", ["email"]),
});
