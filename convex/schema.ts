import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Pages a person can be given access to. Keep in sync with src/lib/pages.ts.
export const pageKey = v.union(
  v.literal("calendar"),
  v.literal("agency-calendar"),
  v.literal("hiring"),
);

// "agency" = Paint Magnet's own sales calls; "client" = a client's appointments.
export const connectionKind = v.union(v.literal("agency"), v.literal("client"));

export const appointmentFields = {
  ghlId: v.string(),
  locationId: v.string(),
  locationName: v.string(),
  kind: connectionKind,
  calendarId: v.string(),
  calendarName: v.string(),
  // discovery | intro | followup | interview | onboarding | callback | appointment | other
  category: v.string(),
  title: v.string(),
  startTime: v.number(),
  endTime: v.number(),
  status: v.string(), // GHL appointmentStatus: confirmed, cancelled, showed, noshow, new, invalid
  address: v.optional(v.string()),
  notes: v.optional(v.string()),
  contactId: v.optional(v.string()),
  contactName: v.optional(v.string()),
  phone: v.optional(v.string()),
  email: v.optional(v.string()),
  company: v.optional(v.string()),
  city: v.optional(v.string()),
  state: v.optional(v.string()),
  // Contact custom fields with a value, in GHL's order.
  fields: v.array(v.object({ label: v.string(), value: v.string() })),
  bookedAt: v.optional(v.number()),
  updatedAt: v.optional(v.number()),
  rescheduledAt: v.optional(v.number()),
  syncedAt: v.number(),
};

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

  // One row per GoHighLevel sub-account the dashboard reads. `token` is that
  // sub-account's Private Integration token: written by owner-only mutations
  // and never returned by any query.
  connections: defineTable({
    locationId: v.string(),
    name: v.string(),
    kind: connectionKind,
    token: v.string(),
    active: v.boolean(),
    createdAt: v.number(),
    syncRequestedAt: v.optional(v.number()),
    lastSyncAt: v.optional(v.number()),
    lastSyncOk: v.optional(v.boolean()),
    lastError: v.optional(v.string()),
    eventCount: v.optional(v.number()),
  }).index("by_locationId", ["locationId"]),

  appointments: defineTable(appointmentFields)
    .index("by_ghlId", ["ghlId"])
    .index("by_kind_start", ["kind", "startTime"])
    .index("by_location_start", ["locationId", "startTime"]),
});
