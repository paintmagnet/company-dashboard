import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { requireOwner } from "./lib/permissions";
import { connectionKind } from "./schema";

/** Connections page: every GHL sub-account the dashboard reads. Owner only. Never returns tokens. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const rows = await ctx.db.query("connections").collect();
    return rows
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((c) => ({
        _id: c._id,
        locationId: c.locationId,
        name: c.name,
        kind: c.kind,
        active: c.active,
        lastSyncAt: c.lastSyncAt ?? null,
        lastSyncOk: c.lastSyncOk ?? null,
        lastError: c.lastError ?? null,
        eventCount: c.eventCount ?? null,
      }));
  },
});

/** Add a sub-account, or replace the token of one that is already there. */
export const save = mutation({
  args: {
    locationId: v.string(),
    name: v.string(),
    kind: connectionKind,
    token: v.string(),
  },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const locationId = args.locationId.trim();
    const name = args.name.trim();
    const token = args.token.trim();
    if (!/^[A-Za-z0-9]{15,30}$/.test(locationId)) {
      throw new ConvexError("That doesn't look like a GHL location ID");
    }
    if (name === "") throw new ConvexError("Name is required");
    if (token.length < 20 || /\s/.test(token)) {
      throw new ConvexError("That doesn't look like a Private Integration token");
    }
    const existing = await ctx.db
      .query("connections")
      .withIndex("by_locationId", (q) => q.eq("locationId", locationId))
      .unique();
    const id =
      existing?._id ??
      (await ctx.db.insert("connections", {
        locationId,
        name,
        kind: args.kind,
        token,
        active: true,
        createdAt: Date.now(),
      }));
    await ctx.db.patch("connections", id, {
      name,
      kind: args.kind,
      token,
      active: true,
      syncRequestedAt: Date.now(),
      lastError: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.ghl.syncLocation, { connectionId: id });
    return null;
  },
});

export const setActive = mutation({
  args: { connectionId: v.id("connections"), active: v.boolean() },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    await ctx.db.patch("connections", args.connectionId, { active: args.active });
    if (args.active) {
      await ctx.scheduler.runAfter(0, internal.ghl.syncLocation, { connectionId: args.connectionId });
    }
    return null;
  },
});

/** Remove a sub-account and everything synced from it. */
export const remove = mutation({
  args: { connectionId: v.id("connections") },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const conn = await ctx.db.get("connections", args.connectionId);
    if (conn === null) return null;
    await ctx.db.delete("connections", args.connectionId);
    await ctx.scheduler.runAfter(0, internal.ghl.purgeLocation, { locationId: conn.locationId });
    return null;
  },
});
