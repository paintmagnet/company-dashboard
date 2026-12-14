// "Upload call recording" on a brief: for setting calls the dialer did not
// deliver (e.g. while the webhook was down). The recording is transcribed with
// the Deepgram key, stored as a call for that prospect, and the brief is rewritten.
import { ConvexError, v } from "convex/values";
import { api, internal } from "./_generated/api";
import { action, internalMutation, internalQuery } from "./_generated/server";
import { requirePage } from "./lib/permissions";
import { phoneKey } from "./projectblue";

const MAX_BYTES = 25 * 1024 * 1024;

export const prepare = internalQuery({
  args: { ghlId: v.string() },
  handler: async (ctx, args) => {
    await requirePage(ctx, "agency-calendar");
    const a = await ctx.db.query("appointments").withIndex("by_ghlId", (q) => q.eq("ghlId", args.ghlId)).unique();
    if (a === null || a.kind !== "agency") throw new ConvexError("Appointment not found");
    const phone = phoneKey(a.phone);
    if (phone === null) throw new ConvexError("This appointment has no phone number to match the call to");
    const dg = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "deepgram")).unique();
    if (!dg?.token) throw new ConvexError("Add a speech-to-text (Deepgram) key on Connections first");
    return { phone, bookedAt: a.bookedAt ?? a.startTime, deepgramKey: dg.token };
  },
});

export const save = internalMutation({
  args: { ghlId: v.string(), phone: v.string(), at: v.number(), seconds: v.number(), transcript: v.string() },
  handler: async (ctx, args): Promise<null> => {
    await requirePage(ctx, "agency-calendar");
    const pbId = `upload:${args.ghlId}`;
    const fields = {
      pbId,
      phone: args.phone,
      direction: "outbound",
      status: "completed",
      durationSeconds: args.seconds,
      at: args.at,
      transcript: args.transcript,
      disposition: "uploaded recording",
    };
    const existing = await ctx.db.query("calls").withIndex("by_pbId", (q) => q.eq("pbId", pbId)).unique();
    if (existing === null) await ctx.db.insert("calls", fields);
    else await ctx.db.replace("calls", existing._id, fields);
    return null;
  },
});

export const upload = action({
  args: { ghlId: v.string(), audioBase64: v.string(), contentType: v.string(), seconds: v.number() },
  handler: async (ctx, args): Promise<null> => {
    const info: { phone: string; bookedAt: number; deepgramKey: string } = await ctx.runQuery(internal.callUpload.prepare, { ghlId: args.ghlId });
    const bin = atob(args.audioBase64);
    if (bin.length > MAX_BYTES) throw new ConvexError("The recording is too large (25 MB at most)");
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const res = await fetch("https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&diarize=true&punctuate=true", {
      method: "POST",
      headers: { Authorization: `Token ${info.deepgramKey}`, "Content-Type": args.contentType || "audio/mpeg" },
      body: bytes,
    });
    if (!res.ok) throw new ConvexError(`Speech-to-text failed (${res.status}): ${(await res.text()).slice(0, 160)}`);
    const out = (await res.json()) as {
      metadata?: { duration?: number };
      results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string; paragraphs?: { transcript?: string } }> }> };
    };
    const alt = out.results?.channels?.[0]?.alternatives?.[0];
    const transcript = (alt?.paragraphs?.transcript ?? alt?.transcript ?? "").trim();
    if (transcript.length < 200) throw new ConvexError("The recording had too little speech to brief");
    const seconds = Math.round(out.metadata?.duration ?? args.seconds);
    // Placed just before the booking, where the brief looks for the setting call.
    await ctx.runMutation(internal.callUpload.save, { ghlId: args.ghlId, phone: info.phone, at: info.bookedAt - 60_000, seconds, transcript: transcript.slice(0, 200_000) });
    await ctx.runMutation(api.briefs.regenerate, { ghlId: args.ghlId });
    return null;
  },
});
