import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { appointmentFields } from "./schema";

const API = "https://services.leadconnectorhq.com";
const DAY = 24 * 60 * 60 * 1000;
const WINDOW_PAST = 45 * DAY;
const WINDOW_FUTURE = 90 * DAY;
const MAX_CONTACT_FETCHES = 200;

// ---------------------------------------------------------------- mapping

/** Calendar name -> category shown in the dashboard. */
export function categoryFor(kind: "agency" | "client", calendarName: string): string {
  const n = calendarName.toLowerCase();
  if (kind === "agency") {
    if (n.includes("discovery")) return "discovery";
    if (n.includes("intro")) return "intro";
    if (n.includes("follow")) return "followup";
    if (n.includes("interview")) return "interview";
    if (n.includes("onboarding")) return "onboarding";
    if (n.includes("call back") || n.includes("callback")) return "callback";
    return "other";
  }
  if (n.includes("call back") || n.includes("callback") || n.includes("personal")) return "callback";
  return "appointment";
}

// Leftovers from the detailing template and internal plumbing: never shown.
const HIDDEN_FIELD = /vehicle|^contact id$|multi dropdown|in shop/i;

type GhlEvent = {
  id: string;
  calendarId: string;
  contactId?: string;
  title?: string;
  startTime: string;
  endTime: string;
  appointmentStatus?: string;
  address?: string;
  notes?: string;
  dateAdded?: string;
  dateUpdated?: string;
  rescheduledAt?: string;
  deleted?: boolean;
  appointmentMeta?: { defaultFormDetails?: { firstName?: string; lastName?: string; email?: string; phone?: string } };
};
type GhlContact = {
  firstName?: string;
  lastName?: string;
  name?: string;
  email?: string;
  phone?: string;
  companyName?: string;
  city?: string;
  state?: string;
  customFields?: Array<{ id: string; value?: unknown }>;
};
type FieldDef = { id: string; name: string; dataType?: string; position?: number };

function ms(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? undefined : t;
}

function clean(s: string | undefined | null): string | undefined {
  const t = (s ?? "").trim();
  return t === "" ? undefined : t;
}

function fieldValue(def: FieldDef, raw: unknown): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (Array.isArray(raw)) return clean(raw.map(String).join(", "));
  if (def.dataType === "DATE") {
    const t = typeof raw === "number" ? raw : Date.parse(String(raw));
    if (!Number.isNaN(t)) return new Date(t).toISOString().slice(0, 10);
  }
  if (typeof raw === "object") return clean(JSON.stringify(raw));
  return clean(String(raw));
}

async function ghlGet<T>(token: string, path: string, version: string): Promise<T> {
  const res = await fetch(API + path, {
    headers: { Authorization: `Bearer ${token}`, Version: version, Accept: "application/json" },
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 200);
    if (res.status === 401) throw new Error("GHL rejected the token (401). Check it was copied in full.");
    if (res.status === 403) throw new Error(`GHL says the token lacks a permission (403) for ${path.split("?")[0]}.`);
    throw new Error(`GHL ${res.status} on ${path.split("?")[0]}: ${body}`);
  }
  return (await res.json()) as T;
}

// ---------------------------------------------------------------- queries / mutations used by the sync

export const connection = internalQuery({
  args: { connectionId: v.id("connections") },
  handler: async (ctx, args): Promise<Doc<"connections"> | null> => {
    return await ctx.db.get("connections", args.connectionId);
  },
});

export const activeConnectionIds = internalQuery({
  args: {},
  handler: async (ctx): Promise<Array<Id<"connections">>> => {
    const rows = await ctx.db.query("connections").collect();
    return rows.filter((c) => c.active).map((c) => c._id);
  },
});

/** What we already hold for a location inside the sync window. */
export const known = internalQuery({
  args: { locationId: v.string(), from: v.number() },
  handler: async (ctx, args): Promise<Array<{ ghlId: string; updatedAt: number | null; hasContact: boolean }>> => {
    const rows = await ctx.db
      .query("appointments")
      .withIndex("by_location_start", (q) => q.eq("locationId", args.locationId).gte("startTime", args.from))
      .collect();
    return rows.map((r) => ({
      ghlId: r.ghlId,
      updatedAt: r.updatedAt ?? null,
      hasContact: r.contactName !== undefined,
    }));
  },
});

export const upsert = internalMutation({
  args: { rows: v.array(v.object(appointmentFields)) },
  handler: async (ctx, args): Promise<null> => {
    for (const row of args.rows) {
      const existing = await ctx.db
        .query("appointments")
        .withIndex("by_ghlId", (q) => q.eq("ghlId", row.ghlId))
        .unique();
      if (existing === null) await ctx.db.insert("appointments", row);
      else await ctx.db.replace("appointments", existing._id, row);
    }
    return null;
  },
});

/** Drop appointments GHL no longer returns (deleted there). */
export const removeMissing = internalMutation({
  args: { ghlIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<null> => {
    for (const ghlId of args.ghlIds) {
      const existing = await ctx.db
        .query("appointments")
        .withIndex("by_ghlId", (q) => q.eq("ghlId", ghlId))
        .unique();
      if (existing !== null) await ctx.db.delete("appointments", existing._id);
    }
    return null;
  },
});

export const finish = internalMutation({
  args: {
    connectionId: v.id("connections"),
    ok: v.boolean(),
    error: v.optional(v.string()),
    eventCount: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<null> => {
    const conn = await ctx.db.get("connections", args.connectionId);
    if (conn === null) return null;
    await ctx.db.patch("connections", args.connectionId, {
      lastSyncAt: Date.now(),
      lastSyncOk: args.ok,
      lastError: args.ok ? undefined : args.error,
      ...(args.eventCount !== undefined ? { eventCount: args.eventCount } : {}),
    });
    return null;
  },
});

/** Deletes a removed location's appointments in batches. */
export const purgeLocation = internalMutation({
  args: { locationId: v.string() },
  handler: async (ctx, args): Promise<null> => {
    const rows = await ctx.db
      .query("appointments")
      .withIndex("by_location_start", (q) => q.eq("locationId", args.locationId))
      .take(200);
    for (const r of rows) await ctx.db.delete("appointments", r._id);
    if (rows.length === 200) {
      await ctx.scheduler.runAfter(0, internal.ghl.purgeLocation, { locationId: args.locationId });
    }
    return null;
  },
});

/**
 * Asks for a sync soon. Several pokes within a few seconds (webhook bursts)
 * collapse into one run.
 */
export const requestSync = internalMutation({
  args: { locationId: v.optional(v.string()) },
  handler: async (ctx, args): Promise<null> => {
    const all = await ctx.db.query("connections").collect();
    const targets = all.filter(
      (c) => c.active && (args.locationId === undefined || c.locationId === args.locationId),
    );
    const now = Date.now();
    for (const c of targets) {
      if (c.syncRequestedAt !== undefined && now - c.syncRequestedAt < 10_000) continue;
      await ctx.db.patch("connections", c._id, { syncRequestedAt: now });
      await ctx.scheduler.runAfter(2_000, internal.ghl.syncLocation, { connectionId: c._id });
    }
    return null;
  },
});

// ---------------------------------------------------------------- the sync

export const syncAll = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    const ids: Array<Id<"connections">> = await ctx.runQuery(internal.ghl.activeConnectionIds, {});
    for (const connectionId of ids) {
      await ctx.scheduler.runAfter(0, internal.ghl.syncLocation, { connectionId });
    }
    return null;
  },
});

export const syncLocation = internalAction({
  args: { connectionId: v.id("connections") },
  handler: async (ctx, args): Promise<null> => {
    const conn: Doc<"connections"> | null = await ctx.runQuery(internal.ghl.connection, {
      connectionId: args.connectionId,
    });
    if (conn === null || !conn.active) return null;
    const { token, locationId } = conn;
    const now = Date.now();
    const from = now - WINDOW_PAST;
    const to = now + WINDOW_FUTURE;

    try {
      const [{ calendars }, { customFields }] = await Promise.all([
        ghlGet<{ calendars: Array<{ id: string; name: string; isActive?: boolean }> }>(
          token,
          `/calendars/?locationId=${locationId}`,
          "2021-04-15",
        ),
        ghlGet<{ customFields: FieldDef[] }>(
          token,
          `/locations/${locationId}/customFields?model=contact`,
          "2021-07-28",
        ),
      ]);
      const defs = new Map(customFields.map((f) => [f.id, f]));

      const events: Array<GhlEvent & { calendarName: string }> = [];
      for (const cal of calendars) {
        const { events: got } = await ghlGet<{ events: GhlEvent[] }>(
          token,
          `/calendars/events?locationId=${locationId}&calendarId=${cal.id}&startTime=${from}&endTime=${to}`,
          "2021-04-15",
        );
        for (const e of got) if (!e.deleted) events.push({ ...e, calendarName: cal.name });
      }

      const knownRows: Array<{ ghlId: string; updatedAt: number | null; hasContact: boolean }> =
        await ctx.runQuery(internal.ghl.known, { locationId, from: from - DAY });
      const knownById = new Map(knownRows.map((k) => [k.ghlId, k]));

      // Fetch the contact when the appointment is new or changed, or is coming
      // up (so notes and lead details added after booking still arrive).
      const wanted = new Set<string>();
      for (const e of events) {
        if (!e.contactId) continue;
        const k = knownById.get(e.id);
        const start = ms(e.startTime) ?? 0;
        const changed = !k || !k.hasContact || k.updatedAt !== (ms(e.dateUpdated) ?? null);
        if (changed || start > now - DAY) wanted.add(e.contactId);
        if (wanted.size >= MAX_CONTACT_FETCHES) break;
      }
      const contacts = new Map<string, GhlContact>();
      const ids = [...wanted];
      for (let i = 0; i < ids.length; i += 5) {
        await Promise.all(
          ids.slice(i, i + 5).map(async (id) => {
            try {
              const { contact } = await ghlGet<{ contact: GhlContact }>(token, `/contacts/${id}`, "2021-07-28");
              contacts.set(id, contact);
            } catch {
              // A deleted or unreadable contact must not fail the whole sync.
            }
          }),
        );
      }

      const rows = [];
      for (const e of events) {
        const start = ms(e.startTime);
        const end = ms(e.endTime);
        if (start === undefined || end === undefined) continue;
        const c = e.contactId ? contacts.get(e.contactId) : undefined;
        // Unchanged past appointment whose contact we skipped: keep what we have.
        if (e.contactId && !c && knownById.get(e.id)?.hasContact) continue;
        const form = e.appointmentMeta?.defaultFormDetails;
        const fields: Array<{ label: string; value: string; position: number }> = [];
        for (const cf of c?.customFields ?? []) {
          const def = defs.get(cf.id);
          if (!def || HIDDEN_FIELD.test(def.name)) continue;
          const value = fieldValue(def, cf.value);
          if (value !== undefined) fields.push({ label: def.name, value, position: def.position ?? 0 });
        }
        fields.sort((a, b) => a.position - b.position);
        rows.push({
          ghlId: e.id,
          locationId,
          locationName: conn.name,
          kind: conn.kind,
          calendarId: e.calendarId,
          calendarName: e.calendarName,
          category: categoryFor(conn.kind, e.calendarName),
          title: clean(e.title) ?? "Appointment",
          startTime: start,
          endTime: end,
          status: e.appointmentStatus ?? "confirmed",
          address: clean(e.address),
          notes: clean(e.notes),
          contactId: e.contactId,
          contactName:
            clean(c?.name) ??
            clean([c?.firstName, c?.lastName].filter(Boolean).join(" ")) ??
            clean([form?.firstName, form?.lastName].filter(Boolean).join(" ")),
          phone: clean(c?.phone) ?? clean(form?.phone),
          email: clean(c?.email) ?? clean(form?.email),
          company: clean(c?.companyName),
          city: clean(c?.city),
          state: clean(c?.state),
          fields: fields.map(({ label, value }) => ({ label, value })),
          bookedAt: ms(e.dateAdded),
          updatedAt: ms(e.dateUpdated),
          rescheduledAt: ms(e.rescheduledAt),
          syncedAt: now,
        });
      }

      for (let i = 0; i < rows.length; i += 40) {
        await ctx.runMutation(internal.ghl.upsert, { rows: rows.slice(i, i + 40) });
      }
      const live = new Set(events.map((e) => e.id));
      const gone = knownRows.filter((k) => !live.has(k.ghlId)).map((k) => k.ghlId);
      for (let i = 0; i < gone.length; i += 100) {
        await ctx.runMutation(internal.ghl.removeMissing, { ghlIds: gone.slice(i, i + 100) });
      }
      // Upcoming sales calls get an AI brief of the setting call behind them.
      if (conn.kind === "agency") {
        const candidates = events
          .filter((e) => {
            const cat = categoryFor("agency", e.calendarName);
            const start = ms(e.startTime) ?? 0;
            return (
              (cat === "discovery" || cat === "followup") &&
              e.contactId !== undefined &&
              e.appointmentStatus !== "cancelled" &&
              start > now - DAY
            );
          })
          .map((e) => ({ ghlId: e.id, locationId, contactId: e.contactId! }));
        if (candidates.length > 0) await ctx.runMutation(internal.briefs.enqueue, { candidates });
      }
      await ctx.runMutation(internal.ghl.finish, {
        connectionId: args.connectionId,
        ok: true,
        eventCount: events.length,
      });
    } catch (err) {
      await ctx.runMutation(internal.ghl.finish, {
        connectionId: args.connectionId,
        ok: false,
        error: err instanceof Error ? err.message.slice(0, 300) : "Sync failed",
      });
    }
    return null;
  },
});
