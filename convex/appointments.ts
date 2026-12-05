import { v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { requirePage } from "./lib/permissions";
import { connectionKind } from "./schema";

const pageFor = (kind: "agency" | "client") => (kind === "agency" ? "agency-calendar" : "calendar");

/** Appointments of one calendar area whose start falls in [from, to). */
export const list = query({
  args: { kind: connectionKind, from: v.number(), to: v.number() },
  handler: async (ctx, args) => {
    await requirePage(ctx, pageFor(args.kind));
    const rows = await ctx.db
      .query("appointments")
      .withIndex("by_kind_start", (q) =>
        q.eq("kind", args.kind).gte("startTime", args.from).lt("startTime", args.to),
      )
      .take(1000);
    return rows.map((r) => ({
      _id: r._id,
      locationId: r.locationId,
      locationName: r.locationName,
      calendarName: r.calendarName,
      category: r.category,
      title: r.title,
      startTime: r.startTime,
      endTime: r.endTime,
      status: r.status,
      address: r.address ?? null,
      notes: r.notes ?? null,
      contactId: r.contactId ?? null,
      contactName: r.contactName ?? null,
      phone: r.phone ?? null,
      email: r.email ?? null,
      company: r.company ?? null,
      city: r.city ?? null,
      state: r.state ?? null,
      fields: r.fields,
      bookedAt: r.bookedAt ?? null,
      rescheduledAt: r.rescheduledAt ?? null,
    }));
  },
});

/** Where this area's data comes from and how fresh it is. Never returns tokens. */
export const sources = query({
  args: { kind: connectionKind },
  handler: async (ctx, args) => {
    await requirePage(ctx, pageFor(args.kind));
    const rows = await ctx.db.query("connections").collect();
    return rows
      .filter((c) => c.kind === args.kind && c.active)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({
        locationId: c.locationId,
        name: c.name,
        lastSyncAt: c.lastSyncAt ?? null,
        lastSyncOk: c.lastSyncOk ?? null,
        lastError: c.lastError ?? null,
      }));
  },
});

/** "Refresh" button: pull from GHL now instead of waiting for the next run. */
export const refresh = mutation({
  args: { kind: connectionKind },
  handler: async (ctx, args) => {
    await requirePage(ctx, pageFor(args.kind));
    const rows = await ctx.db.query("connections").collect();
    for (const c of rows) {
      if (c.kind === args.kind && c.active) {
        await ctx.scheduler.runAfter(0, internal.ghl.requestSync, { locationId: c.locationId });
      }
    }
    return null;
  },
});
