import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Pages a person can be given access to. Keep in sync with src/lib/pages.ts.
export const pageKey = v.union(
  v.literal("calendar"),
  v.literal("agency-calendar"),
  v.literal("hiring"),
  v.literal("ads"),
  v.literal("overview"),
  v.literal("clients"),
  v.literal("sales"),
  v.literal("setters"),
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
    authId: v.optional(v.string()), // Supabase Auth user id of this person's login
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

  // Third-party keys that are not per-sub-account, one row per key name:
  // "meta" (Meta access token), "anthropic" (Claude API key), "deepgram"
  // (speech-to-text key), "projectblue_hook" (secret in the webhook URL),
  // "google_sa" (the Google service account's JSON key, for reading Sheets). Owner-only writes, never returned by any query.
  integrations: defineTable({
    key: v.string(),
    token: v.string(),
    syncRequestedAt: v.optional(v.number()),
    lastSyncAt: v.optional(v.number()),
    lastSyncOk: v.optional(v.boolean()),
    lastError: v.optional(v.string()),
  }).index("by_key", ["key"]),

  // Every Meta ad account the token can see. `shown` decides if it appears on
  // the Ad accounts page.
  adAccounts: defineTable({
    accountId: v.string(), // digits only, no "act_"
    name: v.string(),
    currency: v.string(),
    timezone: v.optional(v.string()),
    status: v.number(), // Meta account_status: 1 active, 2 disabled, 3 unsettled, ...
    shown: v.boolean(),
    lastSyncAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
  }).index("by_accountId", ["accountId"]),

  adCampaigns: defineTable({
    accountId: v.string(),
    campaignId: v.string(),
    name: v.string(),
    status: v.string(), // effective_status
    dailyBudget: v.optional(v.number()), // in the account currency
  }).index("by_account", ["accountId"]),

  // One row per account, campaign and day (the account's own time zone).
  adDaily: defineTable({
    accountId: v.string(),
    date: v.string(), // YYYY-MM-DD
    campaignId: v.string(),
    campaignName: v.string(),
    spend: v.number(),
    impressions: v.number(),
    clicks: v.number(), // link clicks
    leads: v.number(),
  }).index("by_account_date", ["accountId", "date"]),

  // "Paint Magnet - Leads" sheet, tab "all leads". Replaced wholesale on every sync.
  b2bLeads: defineTable({
    key: v.string(),
    day: v.string(), // YYYY-MM-DD as written in the sheet
    sort: v.number(),
    source: v.string(),
    name: v.string(),
    business: v.optional(v.string()),
    location: v.optional(v.string()),
    revenue: v.optional(v.string()),
    workers: v.optional(v.string()),
    campaign: v.optional(v.string()),
    adset: v.optional(v.string()),
    ad: v.optional(v.string()),
    platform: v.optional(v.string()),
    contactId: v.optional(v.string()),
  }).index("by_day", ["day"]),

  // "Paint Magnet - Sales Calls" sheet, tabs "Intro Calls Booked" and
  // "Discovery Calls Booked". Replaced wholesale on every sync.
  b2bCalls: defineTable({
    key: v.string(),
    type: v.union(v.literal("intro"), v.literal("discovery")),
    name: v.string(),
    business: v.optional(v.string()),
    revenue: v.optional(v.string()),
    location: v.optional(v.string()),
    bookedDay: v.optional(v.string()),
    day: v.string(),
    sort: v.number(),
    time: v.optional(v.string()),
    outcome: v.union(v.literal("show"), v.literal("noshow"), v.literal("pending")),
    closed: v.boolean(),
    setter: v.optional(v.string()),
    campaign: v.optional(v.string()),
    contactId: v.optional(v.string()),
  }).index("by_type", ["type"]),

  // Phone activity per person per day (US Eastern), counted from GHL's call log.
  callDays: defineTable({
    locationId: v.string(),
    day: v.string(),
    who: v.string(), // GHL user id, "projectblue" or "unassigned"
    name: v.string(),
    dials: v.number(),
    connected: v.number(), // 30s+ and not a voicemail
    conversations: v.number(), // 2 min+
    talkSeconds: v.number(),
    inbound: v.number(),
    firstAt: v.optional(v.number()),
    lastAt: v.optional(v.number()),
  }).index("by_day", ["day"]),

  // Freshness of background syncs that have no row of their own: "b2b", "calls:<locationId>".
  syncStatus: defineTable({
    key: v.string(),
    lastSyncAt: v.number(),
    ok: v.boolean(),
    error: v.optional(v.string()),
    info: v.optional(v.string()),
    hash: v.optional(v.string()),
  }).index("by_key", ["key"]),

  // Google Sheets that hold job applications (one per role). Filled from the
  // hiring directory sheet plus the defaults in convex/hiring.ts.
  hiringSheets: defineTable({
    sheetId: v.string(),
    role: v.string(),
    count: v.optional(v.number()),
    lastSyncAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    // Hash of the parsed rows at the last full write: an unchanged sheet is not rewritten.
    hash: v.optional(v.string()),
  }).index("by_sheetId", ["sheetId"]),

  // One row per application, copied from the role's sheet. Replaced on every
  // sync, so nothing the team decides is stored here (see applicantReviews).
  applicants: defineTable({
    submissionId: v.string(),
    sheetId: v.string(),
    sheetGid: v.optional(v.number()), // the tab, for a link straight to the row
    sheetRow: v.optional(v.number()), // 1-based row in that tab
    role: v.string(),
    submittedAt: v.optional(v.number()),
    name: v.string(),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    location: v.optional(v.string()),
    videoUrl: v.optional(v.string()),
    startWhen: v.optional(v.string()),
    heardFrom: v.optional(v.string()),
    earnsNow: v.optional(v.string()),
    wantsToEarn: v.optional(v.string()),
    worksEst: v.optional(v.string()),
    skills: v.array(v.object({ label: v.string(), level: v.string() })),
    answers: v.array(v.object({ q: v.string(), a: v.string() })),
    syncedAt: v.number(),
  })
    .index("by_submissionId", ["submissionId"])
    .index("by_role", ["role"]),

  // What the team decided about an applicant, plus Claude's first read.
  applicantReviews: defineTable({
    submissionId: v.string(),
    // see STAGES in convex/hiring.ts
    stage: v.string(),
    rating: v.optional(v.number()), // 1-5 stars, given by a person
    notes: v.optional(v.string()),
    updatedAt: v.number(),
    updatedBy: v.optional(v.string()),
    aiScore: v.optional(v.number()), // 1-10
    aiReason: v.optional(v.string()),
    aiAt: v.optional(v.number()),
    // Interview invite email: "sending" | "sent" | "failed"
    inviteStatus: v.optional(v.string()),
    inviteAt: v.optional(v.number()),
    inviteBy: v.optional(v.string()),
    inviteError: v.optional(v.string()),
  }).index("by_submissionId", ["submissionId"]),

  // Small non-secret settings, one JSON value per key ("invite": the interview invite email).
  settings: defineTable({ key: v.string(), value: v.string() }).index("by_key", ["key"]),

  applicantNotes: defineTable({
    submissionId: v.string(),
    text: v.string(),
    by: v.optional(v.string()),
    at: v.number(),
  }).index("by_submissionId", ["submissionId"]),

  // Dialer calls reported by Project Blue's webhook, keyed by the prospect's
  // number so a brief can find the setting call.
  calls: defineTable({
    pbId: v.string(),
    phone: v.string(), // last 10 digits of the prospect's number
    direction: v.optional(v.string()),
    status: v.optional(v.string()),
    durationSeconds: v.optional(v.number()),
    at: v.number(),
    recordingUrl: v.optional(v.string()),
    transcript: v.optional(v.string()),
    disposition: v.optional(v.string()),
  })
    .index("by_pbId", ["pbId"])
    .index("by_phone", ["phone"]),

  // AI brief of the setting call behind a booked sales call. Kept apart from
  // `appointments` because the GHL sync replaces those rows wholesale.
  briefs: defineTable({
    ghlId: v.string(), // the appointment
    locationId: v.string(),
    contactId: v.string(),
    // pending | ready | no_call | failed
    status: v.string(),
    error: v.optional(v.string()),
    attempts: v.number(),
    updatedAt: v.number(),
    callAt: v.optional(v.number()),
    callSeconds: v.optional(v.number()),
    transcriptSource: v.optional(v.string()), // projectblue | ghl | deepgram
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
  }).index("by_ghlId", ["ghlId"]),

  appointments: defineTable(appointmentFields)
    .index("by_ghlId", ["ghlId"])
    .index("by_kind_start", ["kind", "startTime"])
    .index("by_location_start", ["locationId", "startTime"]),
});
