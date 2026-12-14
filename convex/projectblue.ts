import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { requireOwner } from "./lib/permissions";
import { envVar } from "./lib/env";

const HOOK = "projectblue_hook";

/** Last 10 digits: matches "+1 (843) 297-0844" with "+18432970844". */
export function phoneKey(phone: string | undefined | null): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

/**
 * A Project Blue dialer event. Only accepted with the secret in the webhook
 * URL. Later events for the same call fill in what earlier ones lacked
 * (recording and transcript arrive with call.recording_ready).
 */
export const ingest = internalMutation({
  args: {
    key: v.string(),
    pbId: v.string(),
    event: v.string(),
    from: v.optional(v.string()),
    to: v.optional(v.string()),
    direction: v.optional(v.string()),
    status: v.optional(v.string()),
    durationSeconds: v.optional(v.number()),
    at: v.number(),
    recordingUrl: v.optional(v.string()),
    transcript: v.optional(v.string()),
    disposition: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<boolean> => {
    const hook = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", HOOK)).unique();
    if (hook === null || hook.token !== args.key) return false;
    await ctx.db.patch("integrations", hook._id, { lastSyncAt: Date.now(), lastSyncOk: true });

    // The prospect is the far end: who we called, or who called us.
    const phone = phoneKey(args.direction === "inbound" ? args.from : args.to);
    if (phone === null) return true;
    const existing = await ctx.db.query("calls").withIndex("by_pbId", (q) => q.eq("pbId", args.pbId)).unique();
    const fields = {
      phone,
      direction: args.direction ?? existing?.direction,
      status: args.status ?? existing?.status,
      durationSeconds: args.durationSeconds ?? existing?.durationSeconds,
      at: existing?.at ?? args.at,
      recordingUrl: args.recordingUrl ?? existing?.recordingUrl,
      transcript: args.transcript ?? existing?.transcript,
      disposition: args.disposition ?? existing?.disposition,
    };
    if (existing === null) await ctx.db.insert("calls", { pbId: args.pbId, ...fields });
    else await ctx.db.patch("calls", existing._id, fields);

    // A new recording or transcript may be the setting call a brief was waiting for.
    if (args.transcript !== undefined || args.recordingUrl !== undefined) {
      const upcoming = await ctx.db
        .query("appointments")
        .withIndex("by_kind_start", (q) => q.eq("kind", "agency").gte("startTime", Date.now() - 86_400_000))
        .collect();
      for (const a of upcoming) {
        if (phoneKey(a.phone) !== phone) continue;
        const brief = await ctx.db.query("briefs").withIndex("by_ghlId", (q) => q.eq("ghlId", a.ghlId)).unique();
        if (brief !== null && brief.status !== "ready" && brief.status !== "pending") {
          await ctx.db.patch("briefs", brief._id, { status: "pending", attempts: 0, updatedAt: Date.now() });
          await ctx.scheduler.runAfter(0, internal.briefAction.generate, { ghlId: a.ghlId });
        }
      }
    }
    return true;
  },
});

/** Connections page. Owner only: the webhook URL carries the secret. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const hook = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", HOOK)).unique();
    if (hook === null) return { enabled: false as const };
    const recent = await ctx.db.query("calls").order("desc").take(200);
    return {
      enabled: true as const,
      url: `${envVar("CONVEX_SITE_URL")}/projectblue/webhook?key=${hook.token}`,
      lastEventAt: hook.lastSyncAt ?? null,
      calls: recent.length,
      withTranscript: recent.filter((c) => c.transcript !== undefined).length,
    };
  },
});

/** Creates (or rotates) the webhook secret. Rotating means the URL in Project Blue must be replaced. */
export const enable = mutation({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const token = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
    const hook = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", HOOK)).unique();
    if (hook === null) await ctx.db.insert("integrations", { key: HOOK, token });
    else await ctx.db.patch("integrations", hook._id, { token, lastSyncAt: undefined });
    return null;
  },
});

export const disable = mutation({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const hook = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", HOOK)).unique();
    if (hook === null) throw new ConvexError("Project Blue is not connected");
    await ctx.db.delete("integrations", hook._id);
    return null;
  },
});
