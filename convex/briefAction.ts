"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";

const GHL = "https://services.leadconnectorhq.com";
const CLAUDE_MODEL = "claude-sonnet-5-5";
const MIN_CALL_SECONDS = 60;

type CallMessage = {
  id: string;
  messageType?: string;
  dateAdded?: string;
  status?: string;
  meta?: { call?: { duration?: number; status?: string } };
};
type Sentence = { transcript?: string; mediaChannel?: number | string };
type Sections = {
  overview: string;
  company: string;
  goals: string;
  situation: string;
  objections: string[];
  talkingPoints: string[];
};
type Ctx = {
  appointment: Doc<"appointments">;
  ghlToken: string;
  anthropicKey: string | null;
  deepgramKey: string | null;
  pbCalls: Array<{ at: number; seconds: number; transcript: string | null; recordingUrl: string | null }>;
};

async function deepgram(key: string, body: BodyInit, contentType: string): Promise<string> {
  const dg = await fetch("https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&diarize=true&punctuate=true", {
    method: "POST",
    headers: { Authorization: `Token ${key}`, "Content-Type": contentType },
    body,
  });
  if (!dg.ok) throw new Error(`Speech-to-text failed (${dg.status}): ${(await dg.text()).slice(0, 160)}`);
  const out = (await dg.json()) as {
    results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string; paragraphs?: { transcript?: string } }> }> };
  };
  const alt = out.results?.channels?.[0]?.alternatives?.[0];
  const text = (alt?.paragraphs?.transcript ?? alt?.transcript ?? "").trim();
  if (text.length < 200) throw new Error("The recording had too little speech to brief.");
  return text;
}

/** A setting call made on the Project Blue dialer, if there is one with something to read. */
async function fromProjectBlue(
  c: Ctx,
): Promise<{ at: number; seconds: number; text: string; source: string } | null> {
  const cutoff = (c.appointment.bookedAt ?? c.appointment.startTime) + 30 * 60 * 1000;
  const real = c.pbCalls.filter((x) => x.seconds >= MIN_CALL_SECONDS && (x.transcript || x.recordingUrl));
  const before = real.filter((x) => x.at <= cutoff);
  const best = (before.length > 0 ? before : real).sort((x, y) => y.seconds - x.seconds)[0];
  if (best === undefined) return null;
  if (best.transcript && best.transcript.length > 200) {
    return { at: best.at, seconds: best.seconds, text: best.transcript, source: "projectblue" };
  }
  if (best.recordingUrl && c.deepgramKey !== null) {
    const text = await deepgram(c.deepgramKey, JSON.stringify({ url: best.recordingUrl }), "application/json");
    return { at: best.at, seconds: best.seconds, text, source: "deepgram" };
  }
  return null;
}

async function ghl(token: string, path: string, version = "2021-04-15"): Promise<Response> {
  return await fetch(GHL + path, {
    headers: { Authorization: `Bearer ${token}`, Version: version, Accept: "application/json" },
  });
}

/** The setting call: the longest real conversation up to shortly after the booking. */
async function findCall(c: Ctx): Promise<{ id: string; at: number; seconds: number } | null> {
  const { appointment: a, ghlToken } = c;
  const search = await ghl(ghlToken, `/conversations/search?locationId=${a.locationId}&contactId=${a.contactId}`);
  if (search.status === 401 || search.status === 403) {
    throw new Error('The GHL token cannot read conversations. Add "View Conversations" and "View Conversation Messages" to it.');
  }
  if (!search.ok) throw new Error(`GHL ${search.status} while looking up the conversation`);
  const { conversations } = (await search.json()) as { conversations?: Array<{ id: string }> };
  const calls: Array<{ id: string; at: number; seconds: number }> = [];
  for (const conv of conversations ?? []) {
    const res = await ghl(ghlToken, `/conversations/${conv.id}/messages?type=TYPE_CALL&limit=100`);
    if (!res.ok) continue;
    const body = (await res.json()) as { messages?: { messages?: CallMessage[] } };
    for (const m of body.messages?.messages ?? []) {
      const seconds = m.meta?.call?.duration ?? 0;
      const at = m.dateAdded ? Date.parse(m.dateAdded) : NaN;
      if (m.messageType === "TYPE_CALL" && seconds >= MIN_CALL_SECONDS && !Number.isNaN(at)) {
        calls.push({ id: m.id, at, seconds });
      }
    }
  }
  if (calls.length === 0) return null;
  const cutoff = (a.bookedAt ?? a.startTime) + 30 * 60 * 1000;
  const before = calls.filter((x) => x.at <= cutoff);
  return (before.length > 0 ? before : calls).sort((x, y) => y.seconds - x.seconds)[0];
}

async function transcriptFor(c: Ctx, messageId: string): Promise<{ text: string; source: string }> {
  const { appointment: a, ghlToken, deepgramKey } = c;
  const res = await ghl(ghlToken, `/conversations/locations/${a.locationId}/messages/${messageId}/transcription`);
  if (res.ok) {
    const sentences = (await res.json()) as Sentence[];
    const text = (Array.isArray(sentences) ? sentences : [])
      .map((s) => `Speaker ${s.mediaChannel ?? "?"}: ${(s.transcript ?? "").trim()}`)
      .filter((l) => !l.endsWith(": "))
      .join("\n");
    if (text.length > 200) return { text, source: "ghl" };
  }
  if (deepgramKey === null) {
    throw new Error(
      "GHL has no transcript for this call. Turn on call transcription in GHL, or add a speech-to-text key on the Connections page.",
    );
  }
  const rec = await ghl(ghlToken, `/conversations/messages/${messageId}/locations/${a.locationId}/recording`);
  if (!rec.ok) throw new Error(`GHL ${rec.status} while downloading the call recording`);
  const text = await deepgram(deepgramKey, await rec.arrayBuffer(), rec.headers.get("content-type") ?? "audio/wav");
  return { text, source: "deepgram" };
}

const BRIEF_TOOL = {
  name: "save_brief",
  description: "Save the closer's brief for the discovery call.",
  input_schema: {
    type: "object",
    properties: {
      overview: { type: "string" },
      company: { type: "string" },
      goals: { type: "string" },
      situation: { type: "string" },
      objections: { type: "array", items: { type: "string" } },
      talkingPoints: { type: "array", items: { type: "string" } },
    },
    required: ["overview", "company", "goals", "situation", "objections", "talkingPoints"],
  },
};

async function writeBrief(c: Ctx, transcript: string): Promise<Sections> {
  const a = c.appointment;
  const known = [
    `Prospect: ${a.contactName ?? "unknown"}`,
    a.company ? `Business: ${a.company}` : null,
    a.city || a.state ? `Location: ${[a.city, a.state].filter(Boolean).join(", ")}` : null,
    ...a.fields.map((f) => `${f.label}: ${f.value}`),
  ]
    .filter(Boolean)
    .join("\n");
  const prompt = `You prepare a sales closer at Paint Magnet, a marketing agency that gets painting contractors booked repaint estimates through Meta ads and appointment setting. Below is the transcript of the setting call (a setter qualifying the prospect) that led to a booked discovery call, plus what the CRM knows.

Write a brief the closer reads two minutes before the discovery call. Use only what the transcript and CRM data support. If something was not discussed, say "Not discussed on the call" instead of guessing. Be specific: use the prospect's own numbers and words where they gave them. Plain sentences, no markdown.

Call the save_brief tool with these fields:
- "overview": 2-3 sentences. Who this is and how the call went.
- "company": what the business is, size, team, services, service area, how long in business.
- "goals": what they want (revenue, jobs per month, growth, type of work).
- "situation": where they are now: current lead sources, marketing tried, agencies used, workload, revenue, pains.
- "objections": array of short strings. Concerns they raised or are likely to raise, each with the reason.
- "talkingPoints": array of short strings. What the closer should bring up or confirm on the discovery call.

CRM data:
${known}

Transcript:
${transcript.slice(0, 60_000)}`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": c.anthropicKey!,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 4000,
      tools: [BRIEF_TOOL],
      tool_choice: { type: "tool", name: BRIEF_TOOL.name },
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (res.status === 401) throw new Error("Claude rejected the API key. Replace it on the Connections page.");
  if (!res.ok) throw new Error(`Claude ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const body = (await res.json()) as {
    stop_reason?: string;
    content?: Array<{ type: string; text?: string; name?: string; input?: Record<string, unknown> }>;
  };
  let raw = body.content?.find((b) => b.type === "tool_use" && b.name === BRIEF_TOOL.name)?.input ?? null;
  if (raw === null) {
    const text = body.content?.filter((b) => b.type === "text").map((b) => b.text ?? "").join("") ?? "";
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    try {
      raw = start >= 0 && end > start ? (JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>) : null;
    } catch {
      raw = null;
    }
  }
  if (raw === null) {
    throw new Error(`Claude's answer could not be read (stop reason: ${body.stop_reason ?? "unknown"}). Try writing the brief again.`);
  }
  const str = (x: unknown) => (typeof x === "string" && x.trim() !== "" ? x.trim() : "Not discussed on the call");
  const list = (x: unknown) => (Array.isArray(x) ? x.map((i) => String(i).trim()).filter(Boolean).slice(0, 10) : []);
  return {
    overview: str(raw.overview),
    company: str(raw.company),
    goals: str(raw.goals),
    situation: str(raw.situation),
    objections: list(raw.objections),
    talkingPoints: list(raw.talkingPoints),
  };
}

export const generate = internalAction({
  args: { ghlId: v.string() },
  handler: async (ctx, args): Promise<null> => {
    const c: Ctx | null = await ctx.runQuery(internal.briefs.context, { ghlId: args.ghlId });
    if (c === null) return null;
    try {
      if (c.anthropicKey === null) throw new Error("No Claude API key yet. Add one on the Connections page.");
      if (!c.appointment.contactId) throw new Error("This appointment has no contact.");
      const pb = await fromProjectBlue(c);
      if (pb !== null) {
        const sections = await writeBrief(c, pb.text);
        await ctx.runMutation(internal.briefs.save, {
          ghlId: args.ghlId,
          status: "ready",
          callAt: pb.at,
          callSeconds: pb.seconds,
          transcriptSource: pb.source,
          transcript: pb.text.slice(0, 100_000),
          sections,
        });
        return null;
      }
      const call = await findCall(c);
      if (call === null) {
        await ctx.runMutation(internal.briefs.save, {
          ghlId: args.ghlId,
          status: "no_call",
          error: "No call of a minute or longer with this prospect was found yet in Project Blue or GHL.",
        });
        return null;
      }
      const { text, source } = await transcriptFor(c, call.id);
      const sections = await writeBrief(c, text);
      await ctx.runMutation(internal.briefs.save, {
        ghlId: args.ghlId,
        status: "ready",
        callAt: call.at,
        callSeconds: call.seconds,
        transcriptSource: source,
        transcript: text.slice(0, 100_000),
        sections,
      });
    } catch (err) {
      await ctx.runMutation(internal.briefs.save, {
        ghlId: args.ghlId,
        status: "failed",
        error: err instanceof Error ? err.message.slice(0, 300) : "The brief could not be written.",
      });
    }
    return null;
  },
});
