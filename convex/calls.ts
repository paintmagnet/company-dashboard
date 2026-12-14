import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requirePage } from "./lib/permissions";

const API = "https://services.leadconnectorhq.com";
const DAY = 86_400_000;

/** Calendar day in US Eastern time, the team's working zone. */
export function easternDay(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  // DST: second Sunday of March 07:00 UTC to first Sunday of November 06:00 UTC.
  const nthSunday = (month: number, n: number) => {
    const first = new Date(Date.UTC(y, month, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + (n - 1) * 7;
  };
  const start = Date.UTC(y, 2, nthSunday(2, 2), 7);
  const end = Date.UTC(y, 10, nthSunday(10, 1), 6);
  const offset = ms >= start && ms < end ? 4 : 5;
  return new Date(ms - offset * 3_600_000).toISOString().slice(0, 10);
}

type Msg = {
  messageType?: string;
  direction?: string;
  status?: string;
  dateAdded?: string;
  userId?: string;
  body?: string;
  meta?: { call?: { duration?: number }; marketplace?: { appName?: string } };
};
type Row = { day: string; who: string; name: string; dials: number; connected: number; conversations: number; talkSeconds: number; inbound: number; firstAt?: number; lastAt?: number };

export const agencyConnections = internalQuery({
  args: {},
  handler: async (ctx): Promise<Array<{ _id: Id<"connections">; locationId: string; token: string; backfilled: boolean }>> => {
    const out = [];
    for (const c of await ctx.db.query("connections").collect()) {
      if (!c.active || c.kind !== "agency") continue;
      const st = await ctx.db.query("syncStatus").withIndex("by_key", (q) => q.eq("key", `calls:${c.locationId}`)).unique();
      out.push({ _id: c._id, locationId: c.locationId, token: c.token, backfilled: st?.ok === true && st.info === "backfilled" });
    }
    return out;
  },
});

export const saveDays = internalMutation({
  args: {
    locationId: v.string(),
    fromDay: v.string(),
    rows: v.array(
      v.object({
        day: v.string(), who: v.string(), name: v.string(), dials: v.number(), connected: v.number(),
        conversations: v.number(), talkSeconds: v.number(), inbound: v.number(),
        firstAt: v.optional(v.number()), lastAt: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args): Promise<null> => {
    const old = await ctx.db.query("callDays").withIndex("by_day", (q) => q.gte("day", args.fromDay)).collect();
    for (const r of old) if (r.locationId === args.locationId) await ctx.db.delete("callDays", r._id);
    for (const r of args.rows) await ctx.db.insert("callDays", { locationId: args.locationId, ...r });
    return null;
  },
});

/** Project Blue calls as its own webhook reported them (with real durations), from a time on. */
export const projectBlueSince = internalQuery({
  args: { fromMs: v.number() },
  handler: async (ctx, args) =>
    (await ctx.db.query("calls").collect())
      .filter((c) => c.at >= args.fromMs)
      .map((c) => ({ at: c.at, direction: c.direction ?? null, seconds: c.durationSeconds ?? 0, status: c.status ?? null })),
});

export const syncAll = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    const conns: Array<{ _id: Id<"connections">; locationId: string; token: string; backfilled: boolean }> =
      await ctx.runQuery(internal.calls.agencyConnections, {});
    for (const c of conns) {
      const key = `calls:${c.locationId}`;
      try {
        const now = Date.now();
        // First run goes back two months; afterwards the last ten days are recounted each time
        // (long enough that late Project Blue durations and fixes reach the whole recent week).
        const fromDay = easternDay(now - (c.backfilled ? 10 : 62) * DAY);
        const headers = { Authorization: `Bearer ${c.token}`, Version: "2021-04-15", Accept: "application/json" };
        const rows = new Map<string, Row>();
        const pbCalls: Array<{ at: number; direction: string | null; seconds: number; status: string | null }> =
          await ctx.runQuery(internal.calls.projectBlueSince, { fromMs: Date.parse(`${fromDay}T00:00:00-05:00`) });
        const pbCount = pbCalls.length > 0;
        const ghlPbDials = new Map<string, number>();
        for (const p of pbCalls) {
          const day = easternDay(p.at);
          if (day < fromDay) continue;
          const k = `${day}|projectblue`;
          const r = rows.get(k) ?? { day, who: "projectblue", name: "Project Blue", dials: 0, connected: 0, conversations: 0, talkSeconds: 0, inbound: 0 };
          if (p.direction === "inbound") r.inbound++;
          else {
            r.dials++;
            if (p.seconds >= 30 && !/voicemail/i.test(p.status ?? "")) r.connected++;
            if (p.seconds >= 120) r.conversations++;
            r.firstAt = Math.min(r.firstAt ?? p.at, p.at);
            r.lastAt = Math.max(r.lastAt ?? p.at, p.at);
          }
          r.talkSeconds += p.seconds;
          rows.set(k, r);
        }
        let cursor: string | undefined;
        let done = false;
        for (let page = 0; page < 60 && !done; page++) {
          const url = `${API}/conversations/messages/export?locationId=${c.locationId}&channel=Call&limit=500&sortOrder=desc${cursor ? `&cursor=${cursor}` : ""}`;
          const res = await fetch(url, { headers });
          if (res.status === 401 || res.status === 403) {
            throw new Error('The GHL token cannot read the call log. Create a new token with "View Conversations" and "View Conversation Messages" and use Replace token on the Connections page.');
          }
          if (!res.ok) throw new Error(`GHL ${res.status} while reading the call log`);
          const body = (await res.json()) as { messages?: Msg[]; nextCursor?: string };
          for (const m of body.messages ?? []) {
            const at = m.dateAdded ? Date.parse(m.dateAdded) : NaN;
            if (Number.isNaN(at)) continue;
            const day = easternDay(at);
            if (day < fromDay) { done = true; break; }
            const custom = m.messageType === "TYPE_CUSTOM_CALL";
            // Project Blue calls get their durations from its own webhook (GHL's copy has none usable);
            // GHL's copy only tells how many were dialled, in case the webhook missed some.
            if (custom && pbCount) {
              if (m.direction !== "inbound") ghlPbDials.set(day, (ghlPbDials.get(day) ?? 0) + 1);
              continue;
            }
            const who = custom ? "projectblue" : (m.userId ?? "unassigned");
            const k = `${day}|${who}`;
            const r = rows.get(k) ?? { day, who, name: custom ? (m.meta?.marketplace?.appName ?? "Other dialer") : who, dials: 0, connected: 0, conversations: 0, talkSeconds: 0, inbound: 0 };
            let seconds = m.meta?.call?.duration ?? 0;
            if (custom) {
              const d = m.body?.match(/Duration:\s*(?:(\d+)m\s*)?(\d+)s/i);
              if (d) seconds = +(d[1] ?? 0) * 60 + +d[2];
            }
            if (m.direction === "inbound") r.inbound++;
            else {
              r.dials++;
              if (seconds >= 30 && m.status !== "voicemail") r.connected++;
              if (seconds >= 120) r.conversations++;
              r.firstAt = Math.min(r.firstAt ?? at, at);
              r.lastAt = Math.max(r.lastAt ?? at, at);
            }
            r.talkSeconds += seconds;
            rows.set(k, r);
          }
          cursor = body.nextCursor;
          if (!cursor || (body.messages ?? []).length === 0) done = true;
        }
        // A day where GHL logged more Project Blue dials than the webhook delivered keeps GHL's count.
        for (const [day, n] of ghlPbDials) {
          const k = `${day}|projectblue`;
          const r = rows.get(k) ?? { day, who: "projectblue", name: "Project Blue", dials: 0, connected: 0, conversations: 0, talkSeconds: 0, inbound: 0 };
          if (n > r.dials) r.dials = n;
          rows.set(k, r);
        }
        // Names instead of user IDs, when the token may read users.
        try {
          const res = await fetch(`${API}/users/?locationId=${c.locationId}`, { headers: { ...headers, Version: "2021-07-28" } });
          if (res.ok) {
            const { users } = (await res.json()) as { users?: Array<{ id: string; name?: string; firstName?: string; lastName?: string }> };
            const names = new Map((users ?? []).map((u) => [u.id, u.name ?? [u.firstName, u.lastName].filter(Boolean).join(" ")]));
            for (const r of rows.values()) if (names.get(r.who)) r.name = names.get(r.who)!;
          }
        } catch {
          // Names are a nicety; IDs still identify the person.
        }
        for (const r of rows.values()) {
          if (r.who === "unassigned") r.name = "No user recorded";
          else if (r.name === r.who) r.name = `GHL user not on the team list (${r.who.slice(0, 6)})`;
        }
        const list = [...rows.values()];
        for (let i = 0; i < Math.max(1, list.length); i += 300) {
          await ctx.runMutation(internal.calls.saveDays, { locationId: c.locationId, fromDay: i === 0 ? fromDay : "9999", rows: list.slice(i, i + 300) });
        }
        await ctx.runMutation(internal.b2b.setStatus, { key, ok: true, info: "backfilled" });
      } catch (err) {
        await ctx.runMutation(internal.b2b.setStatus, { key, ok: false, error: err instanceof Error ? err.message.slice(0, 300) : "Could not read the call log" });
      }
    }
    return null;
  },
});

/** B2B setting page: phone activity per person per day, and what the booked calls turned into. */
export const overview = query({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    await requirePage(ctx, "setters");
    const days = await ctx.db.query("callDays").withIndex("by_day", (q) => q.gte("day", args.from).lte("day", args.to)).collect();
    const discovery = (await ctx.db.query("b2bCalls").withIndex("by_type", (q) => q.eq("type", "discovery")).collect()).filter(
      (c) => c.day >= args.from && c.day <= args.to,
    );
    const statuses: Array<Doc<"syncStatus">> = (await ctx.db.query("syncStatus").collect()).filter((s) => s.key.startsWith("calls:"));
    const agency = (await ctx.db.query("connections").collect()).some((c) => c.kind === "agency" && c.active);
    return {
      connected: agency,
      lastSyncAt: statuses.length ? Math.min(...statuses.map((s) => s.lastSyncAt)) : null,
      error: statuses.find((s) => !s.ok)?.error ?? null,
      days: days.map((d) => ({ day: d.day, who: d.who, name: d.name, dials: d.dials, connected: d.connected, conversations: d.conversations, talkSeconds: d.talkSeconds, inbound: d.inbound })),
      discovery: discovery.map((c) => ({ key: c.key, name: c.name, business: c.business ?? null, day: c.day, outcome: c.outcome, closed: c.closed, setter: c.setter ?? "Not recorded" })),
    };
  },
});

export const refresh = mutation({
  args: {},
  handler: async (ctx) => {
    await requirePage(ctx, "setters");
    await ctx.scheduler.runAfter(0, internal.calls.syncAll, {});
    await ctx.scheduler.runAfter(0, internal.b2bSync.run, {});
    return null;
  },
});
