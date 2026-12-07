import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requireOwner, requirePage } from "./lib/permissions";
import { phoneKey } from "./projectblue";

const MAX_ATTEMPTS = 6;
const RETRY_AFTER = 20 * 60 * 1000;
const KEYS = ["anthropic", "deepgram"] as const;
const keyName = v.union(v.literal("anthropic"), v.literal("deepgram"));

/**
 * Called at the end of every agency sync with the upcoming sales calls. Starts
 * a brief for each one that has none, and retries ones that found no call yet
 * (the setting call can be logged a little after the booking).
 */
export const enqueue = internalMutation({
  args: {
    candidates: v.array(v.object({ ghlId: v.string(), locationId: v.string(), contactId: v.string() })),
  },
  handler: async (ctx, args): Promise<null> => {
    const now = Date.now();
    for (const c of args.candidates) {
      const existing = await ctx.db
        .query("briefs")
        .withIndex("by_ghlId", (q) => q.eq("ghlId", c.ghlId))
        .unique();
      if (existing === null) {
        await ctx.db.insert("briefs", { ...c, status: "pending", attempts: 0, updatedAt: now });
        await ctx.scheduler.runAfter(0, internal.briefAction.generate, { ghlId: c.ghlId });
      } else if (
        (existing.status === "no_call" || existing.status === "failed") &&
        existing.attempts < MAX_ATTEMPTS &&
        now - existing.updatedAt > RETRY_AFTER
      ) {
        await ctx.db.patch("briefs", existing._id, { status: "pending", updatedAt: now });
        await ctx.scheduler.runAfter(0, internal.briefAction.generate, { ghlId: c.ghlId });
      }
    }
    return null;
  },
});

/** Everything the generator needs, in one read. */
export const context = internalQuery({
  args: { ghlId: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{
    appointment: Doc<"appointments">;
    ghlToken: string;
    anthropicKey: string | null;
    deepgramKey: string | null;
    pbCalls: Array<{ at: number; seconds: number; transcript: string | null; recordingUrl: string | null }>;
  } | null> => {
    const appointment = await ctx.db
      .query("appointments")
      .withIndex("by_ghlId", (q) => q.eq("ghlId", args.ghlId))
      .unique();
    if (appointment === null) return null;
    const conn = await ctx.db
      .query("connections")
      .withIndex("by_locationId", (q) => q.eq("locationId", appointment.locationId))
      .unique();
    if (conn === null) return null;
    const key = async (name: string) =>
      (await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", name)).unique())?.token ?? null;
    const phone = phoneKey(appointment.phone);
    const pb =
      phone === null
        ? []
        : await ctx.db.query("calls").withIndex("by_phone", (q) => q.eq("phone", phone)).collect();
    return {
      pbCalls: pb.map((c) => ({
        at: c.at,
        seconds: c.durationSeconds ?? 0,
        transcript: c.transcript ?? null,
        recordingUrl: c.recordingUrl ?? null,
      })),
      appointment,
      ghlToken: conn.token,
      anthropicKey: await key("anthropic"),
      deepgramKey: await key("deepgram"),
    };
  },
});

export const save = internalMutation({
  args: {
    ghlId: v.string(),
    status: v.string(),
    error: v.optional(v.string()),
    callAt: v.optional(v.number()),
    callSeconds: v.optional(v.number()),
    transcriptSource: v.optional(v.string()),
    transcript: v.optional(v.string()),
    sections: v.optional(
      v.object({
        overview: v.string(),
        company: v.string(),
        goals: v.string(),
        situation: v.string(),
        objections: v.array(v.string()),
        talkingPoints: v.array(v.string()),
      }),
    ),
  },
  handler: async (ctx, args): Promise<null> => {
    const existing = await ctx.db
      .query("briefs")
      .withIndex("by_ghlId", (q) => q.eq("ghlId", args.ghlId))
      .unique();
    if (existing === null) return null;
    const { ghlId: _ghlId, ...rest } = args;
    await ctx.db.patch("briefs", existing._id, {
      ...rest,
      error: args.status === "ready" ? undefined : args.error,
      attempts: existing.attempts + 1,
      updatedAt: Date.now(),
    });
    return null;
  },
});

/** "Write the brief again" on an appointment. */
export const regenerate = mutation({
  args: { ghlId: v.string() },
  handler: async (ctx, args) => {
    await requirePage(ctx, "agency-calendar");
    const appointment = await ctx.db
      .query("appointments")
      .withIndex("by_ghlId", (q) => q.eq("ghlId", args.ghlId))
      .unique();
    if (appointment === null || appointment.kind !== "agency") throw new ConvexError("Appointment not found");
    if (!appointment.contactId) throw new ConvexError("This appointment has no contact, so there is no call to brief");
    const existing = await ctx.db
      .query("briefs")
      .withIndex("by_ghlId", (q) => q.eq("ghlId", args.ghlId))
      .unique();
    if (existing?.status === "pending" && Date.now() - existing.updatedAt < 120_000) return null;
    if (existing === null) {
      await ctx.db.insert("briefs", {
        ghlId: args.ghlId,
        locationId: appointment.locationId,
        contactId: appointment.contactId,
        status: "pending",
        attempts: 0,
        updatedAt: Date.now(),
      });
    } else {
      await ctx.db.patch("briefs", existing._id, { status: "pending", attempts: 0, error: undefined, updatedAt: Date.now() });
    }
    await ctx.scheduler.runAfter(0, internal.briefAction.generate, { ghlId: args.ghlId });
    return null;
  },
});

// ---------------------------------------------------------------- keys (Connections page)

/** Which keys are set. Owner only. Never returns the keys. */
/** What the brief needs that is still missing; any calendar viewer may see this, never the keys. */
export const readiness = query({
  args: {},
  handler: async (ctx) => {
    await requirePage(ctx, "agency-calendar");
    const has = async (key: string) => (await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", key)).unique()) !== null;
    return { claude: await has("anthropic"), speech: await has("deepgram") };
  },
});

export const keys = query({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const out: Record<(typeof KEYS)[number], boolean> = { anthropic: false, deepgram: false };
    for (const name of KEYS) {
      const row = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", name)).unique();
      out[name] = row !== null;
    }
    return out;
  },
});

export const saveKey = mutation({
  args: { name: keyName, token: v.string() },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const token = args.token.trim();
    if (token.length < 20 || /\s/.test(token)) throw new ConvexError("That doesn't look like an API key");
    const existing = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", args.name)).unique();
    if (existing === null) await ctx.db.insert("integrations", { key: args.name, token });
    else await ctx.db.patch("integrations", existing._id, { token });
    // Briefs that failed for want of a key get another go on the next sync.
    const failed = (await ctx.db.query("briefs").collect()).filter((b) => b.status === "failed");
    for (const b of failed) await ctx.db.patch("briefs", b._id, { attempts: 0, updatedAt: 0 });
    await ctx.scheduler.runAfter(0, internal.ghl.requestSync, {});
    return null;
  },
});

export const removeKey = mutation({
  args: { name: keyName },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const existing = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", args.name)).unique();
    if (existing !== null) await ctx.db.delete("integrations", existing._id);
    return null;
  },
});
