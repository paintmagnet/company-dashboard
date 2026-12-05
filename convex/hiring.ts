import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { requireOwner, requirePage } from "./lib/permissions";

const SA = "google_sa";
export const STAGES = ["new", "qualified", "contacted", "interview_sent", "interview_booked", "hired", "fired", "rejected", "backup"] as const;
// Stage names used before the pipeline was widened.
const OLD_STAGES: Record<string, string> = { shortlist: "qualified", interview: "interview_booked", test: "contacted" };

/** What a good applicant looks like per role. Shown on the page and given to Claude for the fit score. */
export const CRITERIA: Record<string, string[]> = {
  "Client Sales Rep": ["Has booked appointments or sold by phone to homeowners (B2C) before", "Can work US Eastern hours", "Clear, confident spoken English in the intro video", "Can start within two weeks"],
  "B2B Setter": ["Phone sales or appointment-setting experience with business owners", "Can work US Eastern hours", "Clear, confident spoken English in the intro video", "Comfortable with a dialer and a CRM (GoHighLevel a plus)"],
  "Video Editor": ["Has edited short ads for social media", "Willing to do a test edit", "Fast turnaround and takes revisions well"],
  "Media Buyer": ["Has run Meta ads hands-on across several accounts", "Local service business experience", "Can explain results in plain numbers"],
  "Virtual Assistant": ["Has built GoHighLevel automations", "Has worked with US clients", "Comfortable in Slack and Google Sheets"],
};

/** "Hiring Applications" directory sheet in the Paint Magnet Drive. */
export const DIRECTORY_SHEET = "1nckXjv7clBR_mATDCpfr1KnXQc0i4rA-W5TQ3eTATiU";

/** The role sheets the directory linked to on 2026-12-05. The directory can add more. */
export const DEFAULT_SHEETS: Array<{ sheetId: string; role: string }> = [
  { sheetId: "1VBQpV4Li-KcJTYZygXoWfxf6AJFXxmOHfe81J3CRBrk", role: "Client Sales Rep" },
  { sheetId: "1rLbzRvpCQDzMYFN-YHPh54o2X-tMShp1PUkeU2-DM08", role: "Video Editor" },
  { sheetId: "1eeDtElWOHcYTIAqJTyj0i2QUtcpFzlNh-2oYF9K0LZ8", role: "B2B Setter" },
  { sheetId: "1viWvQyaZ_rsIb6LcZ_paMCUecIvWp2KE64vch1Q5Vog", role: "Media Buyer" },
  { sheetId: "1by6EeGtD3beB8Lb2HE1eY5ob00aMuKpxP6Ho4QRlLNA", role: "Virtual Assistant" },
];

const applicantRow = {
  submissionId: v.string(),
  sheetId: v.string(),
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
};

// ---------------------------------------------------------------- the Hiring page

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePage(ctx, "hiring");
    const applicants = await ctx.db.query("applicants").collect();
    const reviews = new Map((await ctx.db.query("applicantReviews").collect()).map((r) => [r.submissionId, r]));
    const notes = new Map<string, Array<{ id: string; text: string; by: string | null; at: number }>>();
    for (const n of await ctx.db.query("applicantNotes").collect()) {
      notes.set(n.submissionId, [...(notes.get(n.submissionId) ?? []), { id: n._id, text: n.text, by: n.by ?? null, at: n.at }]);
    }
    return applicants
      .map((a) => {
        const r = reviews.get(a.submissionId);
        return {
          submissionId: a.submissionId,
          role: a.role,
          submittedAt: a.submittedAt ?? null,
          name: a.name,
          email: a.email ?? null,
          phone: a.phone ?? null,
          location: a.location ?? null,
          videoUrl: a.videoUrl ?? null,
          startWhen: a.startWhen ?? null,
          heardFrom: a.heardFrom ?? null,
          earnsNow: a.earnsNow ?? null,
          wantsToEarn: a.wantsToEarn ?? null,
          worksEst: a.worksEst ?? null,
          skills: a.skills,
          answers: a.answers,
          stage: OLD_STAGES[r?.stage ?? ""] ?? r?.stage ?? "new",
          rating: r?.rating ?? null,
          notes: [
            ...(r?.notes ? [{ id: "first", text: r.notes, by: r.updatedBy ?? null, at: r.updatedAt }] : []),
            ...(notes.get(a.submissionId) ?? []),
          ],
          aiScore: r?.aiScore ?? null,
          aiReason: r?.aiReason ?? null,
        };
      })
      .sort((x, y) => (y.submittedAt ?? 0) - (x.submittedAt ?? 0));
  },
});

/** Where applications come from and how fresh they are. */
export const sources = query({
  args: {},
  handler: async (ctx) => {
    await requirePage(ctx, "hiring");
    const sa = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", SA)).unique();
    const sheets = await ctx.db.query("hiringSheets").collect();
    return {
      connected: sa !== null,
      scoring: (await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "anthropic")).unique()) !== null,
      criteria: CRITERIA,
      lastSyncAt: sa?.lastSyncAt ?? null,
      lastSyncOk: sa?.lastSyncOk ?? null,
      lastError: sa?.lastError ?? null,
      sheets: sheets
        .sort((a, b) => a.role.localeCompare(b.role))
        .map((s) => ({ sheetId: s.sheetId, role: s.role, count: s.count ?? 0, lastError: s.lastError ?? null })),
    };
  },
});

async function review(ctx: QueryCtx, submissionId: string): Promise<Doc<"applicantReviews"> | null> {
  return await ctx.db
    .query("applicantReviews")
    .withIndex("by_submissionId", (q) => q.eq("submissionId", submissionId))
    .unique();
}

/** Stage, stars and notes are all "what we think of this applicant": one mutation. */
export const update = mutation({
  args: {
    submissionId: v.string(),
    stage: v.optional(v.string()),
    rating: v.optional(v.union(v.number(), v.null())),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const me = await requirePage(ctx, "hiring");
    if (args.stage !== undefined && !(STAGES as readonly string[]).includes(args.stage)) throw new ConvexError("Unknown stage");
    if (args.rating !== undefined && args.rating !== null && (args.rating < 1 || args.rating > 5)) throw new ConvexError("Rating is 1 to 5");
    const applicant = await ctx.db
      .query("applicants")
      .withIndex("by_submissionId", (q) => q.eq("submissionId", args.submissionId))
      .unique();
    if (applicant === null) throw new ConvexError("Applicant not found");
    const existing = await review(ctx, args.submissionId);
    const patch = {
      ...(args.stage !== undefined ? { stage: args.stage } : {}),
      ...(args.rating !== undefined ? { rating: args.rating ?? undefined } : {}),
      ...(args.notes !== undefined ? { notes: args.notes.slice(0, 5000) } : {}),
      updatedAt: Date.now(),
      updatedBy: me.name,
    };
    if (existing === null) await ctx.db.insert("applicantReviews", { submissionId: args.submissionId, stage: "new", ...patch });
    else await ctx.db.patch("applicantReviews", existing._id, patch);
    return null;
  },
});

export const addNote = mutation({
  args: { submissionId: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    const me = await requirePage(ctx, "hiring");
    const text = args.text.trim().slice(0, 4000);
    if (text === "") throw new ConvexError("Write the note first");
    const applicant = await ctx.db.query("applicants").withIndex("by_submissionId", (q) => q.eq("submissionId", args.submissionId)).unique();
    if (applicant === null) throw new ConvexError("Applicant not found");
    await ctx.db.insert("applicantNotes", { submissionId: args.submissionId, text, by: me.name, at: Date.now() });
    return null;
  },
});

export const refresh = mutation({
  args: {},
  handler: async (ctx) => {
    await requirePage(ctx, "hiring");
    await ctx.scheduler.runAfter(0, internal.hiringSync.run, {});
    return null;
  },
});

// ---------------------------------------------------------------- Connections page (owner)

/** Never returns the key itself, only the robot account's email (needed to share sheets with it). */
export const connection = query({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const sa = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", SA)).unique();
    if (sa === null) return { connected: false as const };
    let email = "";
    try {
      email = (JSON.parse(sa.token) as { client_email?: string }).client_email ?? "";
    } catch {
      // Stored key is unreadable: shown as connected with no email, sync will report the error.
    }
    const sheets = await ctx.db.query("hiringSheets").collect();
    return {
      connected: true as const,
      email,
      lastSyncAt: sa.lastSyncAt ?? null,
      lastSyncOk: sa.lastSyncOk ?? null,
      lastError: sa.lastError ?? null,
      sheets: sheets.map((s) => ({ role: s.role, count: s.count ?? 0, lastError: s.lastError ?? null })),
    };
  },
});

export const saveServiceAccount = mutation({
  args: { json: v.string() },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    let parsed: { client_email?: unknown; private_key?: unknown };
    try {
      parsed = JSON.parse(args.json) as typeof parsed;
    } catch {
      throw new ConvexError("That isn't the JSON key file. Paste the whole contents of the .json file Google downloaded.");
    }
    if (typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string") {
      throw new ConvexError("The JSON is missing client_email or private_key. Use a service account key file.");
    }
    const existing = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", SA)).unique();
    if (existing === null) await ctx.db.insert("integrations", { key: SA, token: args.json.trim() });
    else await ctx.db.patch("integrations", existing._id, { token: args.json.trim(), lastError: undefined });
    await ctx.scheduler.runAfter(0, internal.hiringSync.run, {});
    return null;
  },
});

export const removeServiceAccount = mutation({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const existing = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", SA)).unique();
    if (existing !== null) await ctx.db.delete("integrations", existing._id);
    return null;
  },
});

// ---------------------------------------------------------------- used by the sync

export const syncState = internalQuery({
  args: {},
  handler: async (ctx): Promise<{ key: string; anthropicKey: string | null; sheets: Array<{ sheetId: string; role: string }> } | null> => {
    const sa = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", SA)).unique();
    if (sa === null) return null;
    const claude = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "anthropic")).unique();
    const known = await ctx.db.query("hiringSheets").collect();
    const sheets = new Map(DEFAULT_SHEETS.map((s) => [s.sheetId, s.role]));
    for (const k of known) if (!sheets.has(k.sheetId)) sheets.set(k.sheetId, k.role);
    return { key: sa.token, anthropicKey: claude?.token ?? null, sheets: [...sheets].map(([sheetId, role]) => ({ sheetId, role })) };
  },
});

export const saveSheet = internalMutation({
  args: {
    sheetId: v.string(),
    role: v.string(),
    total: v.optional(v.number()), // applicants in the whole sheet (rows arrive in chunks)
    error: v.optional(v.string()),
    rows: v.array(v.object(applicantRow)),
  },
  handler: async (ctx, args): Promise<null> => {
    const now = Date.now();
    if (args.error === undefined) {
      for (const row of args.rows) {
        const existing = await ctx.db
          .query("applicants")
          .withIndex("by_submissionId", (q) => q.eq("submissionId", row.submissionId))
          .unique();
        if (existing === null) await ctx.db.insert("applicants", { ...row, syncedAt: now });
        else await ctx.db.replace("applicants", existing._id, { ...row, syncedAt: now });
      }
    }
    const sheet = await ctx.db.query("hiringSheets").withIndex("by_sheetId", (q) => q.eq("sheetId", args.sheetId)).unique();
    const fields = {
      role: args.role,
      lastSyncAt: now,
      lastError: args.error,
      ...(args.error === undefined ? { count: args.total ?? args.rows.length } : {}),
    };
    if (sheet === null) await ctx.db.insert("hiringSheets", { sheetId: args.sheetId, ...fields });
    else await ctx.db.patch("hiringSheets", sheet._id, fields);
    return null;
  },
});

export const finish = internalMutation({
  args: { ok: v.boolean(), error: v.optional(v.string()) },
  handler: async (ctx, args): Promise<null> => {
    const sa = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", SA)).unique();
    if (sa === null) return null;
    await ctx.db.patch("integrations", sa._id, { lastSyncAt: Date.now(), lastSyncOk: args.ok, lastError: args.ok ? undefined : args.error });
    return null;
  },
});

/** Applicants Claude has not read yet (newest first, a few per run). */
export const unscored = internalQuery({
  args: {},
  handler: async (ctx): Promise<Array<Doc<"applicants">>> => {
    const applicants = await ctx.db.query("applicants").collect();
    const scored = new Set((await ctx.db.query("applicantReviews").collect()).filter((r) => r.aiAt !== undefined).map((r) => r.submissionId));
    return applicants
      .filter((a) => !scored.has(a.submissionId))
      .sort((x, y) => (y.submittedAt ?? 0) - (x.submittedAt ?? 0))
      .slice(0, 8);
  },
});

export const saveScore = internalMutation({
  args: { submissionId: v.string(), score: v.number(), reason: v.string() },
  handler: async (ctx, args): Promise<null> => {
    const existing = await review(ctx, args.submissionId);
    const patch = { aiScore: args.score, aiReason: args.reason, aiAt: Date.now() };
    if (existing === null) await ctx.db.insert("applicantReviews", { submissionId: args.submissionId, stage: "new", updatedAt: Date.now(), ...patch });
    else await ctx.db.patch("applicantReviews", existing._id, patch);
    return null;
  },
});
