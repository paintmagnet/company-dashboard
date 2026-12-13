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
  sheetGid: v.optional(v.number()),
  sheetRow: v.optional(v.number()),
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

/** The intro-video answer only counts when it is an actual link ("N/A", "will send later" etc. do not). */
function videoLink(raw: string | undefined): string | null {
  const t = (raw ?? "").trim().split(/\s+/).find((w) => /^(https?:\/\/|www\.)/i.test(w) || /^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S+/i.test(w));
  if (t === undefined) return null;
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

/** Stages that need an intro video first. */
const NEEDS_VIDEO = ["qualified", "interview_sent", "interview_booked", "hired"];

/** How far along a stage is, so a repeat application shows the copy the team got furthest with. */
const PROGRESS: Record<string, number> = { new: 0, rejected: 1, backup: 2, qualified: 3, contacted: 4, interview_sent: 5, interview_booked: 6, fired: 7, hired: 8 };

/**
 * People who applied more than once (same role and same email, or phone when there is no email) are shown
 * once: the copy that got furthest in the pipeline, else the newest, with every note and a count of applications.
 */
function mergeRepeats<T extends { role: string; email: string | null; phone: string | null; stage: string; submittedAt: number | null; notes: unknown[] }>(
  rows: T[],
): Array<T & { applications: number }> {
  const groups = new Map<string, T[]>();
  const out: Array<T & { applications: number }> = [];
  for (const r of rows) {
    const who = r.email?.trim().toLowerCase() || (r.phone ?? "").replace(/\D/g, "").slice(-10);
    if (!who) {
      out.push({ ...r, applications: 1 });
      continue;
    }
    const key = `${r.role}|${who}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  for (const g of groups.values()) {
    const best = [...g].sort((x, y) => (PROGRESS[y.stage] ?? 0) - (PROGRESS[x.stage] ?? 0) || (y.submittedAt ?? 0) - (x.submittedAt ?? 0))[0];
    out.push({ ...best, notes: g.flatMap((x) => x.notes), applications: g.length });
  }
  return out.sort((x, y) => (y.submittedAt ?? 0) - (x.submittedAt ?? 0));
}

/**
 * Who is behind an Interview-calendar booking: the applicant with that email (else phone), with what an
 * interviewer needs to prep. Only for people who can see Hiring; others get { access: false }.
 */
export const forInterview = query({
  args: { email: v.optional(v.string()), phone: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const me = await requirePage(ctx, "agency-calendar");
    if (me.role !== "owner" && !me.pages.includes("hiring")) return { access: false as const, applicant: null };
    const email = args.email?.trim().toLowerCase() ?? "";
    const phone = (args.phone ?? "").replace(/\D/g, "").slice(-10);
    if (email === "" && phone.length < 7) return { access: true as const, applicant: null };
    const all = await ctx.db.query("applicants").collect();
    const byEmail = email === "" ? [] : all.filter((a) => a.email?.trim().toLowerCase() === email);
    const hits = byEmail.length > 0 ? byEmail : phone.length >= 7 ? all.filter((a) => (a.phone ?? "").replace(/\D/g, "").slice(-10) === phone) : [];
    if (hits.length === 0) return { access: true as const, applicant: null };
    const withReview = await Promise.all(hits.map(async (a) => ({ a, r: await review(ctx, a.submissionId) })));
    const stageOf = (r: Doc<"applicantReviews"> | null) => OLD_STAGES[r?.stage ?? ""] ?? r?.stage ?? "new";
    const best = withReview.sort((x, y) => (PROGRESS[stageOf(y.r)] ?? 0) - (PROGRESS[stageOf(x.r)] ?? 0) || (y.a.submittedAt ?? 0) - (x.a.submittedAt ?? 0))[0];
    const notes = [];
    for (const h of hits) {
      for (const n of await ctx.db.query("applicantNotes").withIndex("by_submissionId", (q) => q.eq("submissionId", h.submissionId)).collect()) {
        notes.push({ text: n.text, by: n.by ?? null, at: n.at });
      }
    }
    const { a, r } = best;
    if (r?.notes) notes.push({ text: r.notes, by: r.updatedBy ?? null, at: r.updatedAt });
    return {
      access: true as const,
      applicant: {
        submissionId: a.submissionId,
        name: a.name,
        role: a.role,
        stage: stageOf(r),
        applications: hits.length,
        submittedAt: a.submittedAt ?? null,
        location: a.location ?? null,
        earnsNow: a.earnsNow ?? null,
        wantsToEarn: a.wantsToEarn ?? null,
        startWhen: a.startWhen ?? null,
        worksEst: a.worksEst ?? null,
        videoUrl: videoLink(a.videoUrl),
        skills: a.skills,
        answers: a.answers,
        aiScore: r?.aiScore ?? null,
        aiReason: r?.aiReason ?? null,
        notes: notes.sort((x, y) => y.at - x.at),
        sheetUrl:
          `https://docs.google.com/spreadsheets/d/${a.sheetId}/edit` +
          (a.sheetGid !== undefined ? `#gid=${a.sheetGid}${a.sheetRow !== undefined ? `&range=A${a.sheetRow}` : ""}` : ""),
      },
    };
  },
});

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
    const rows = applicants
      .map((a) => {
        const r = reviews.get(a.submissionId);
        return {
          submissionId: a.submissionId,
          role: a.role,
          sheetUrl:
            `https://docs.google.com/spreadsheets/d/${a.sheetId}/edit` +
            (a.sheetGid !== undefined ? `#gid=${a.sheetGid}${a.sheetRow !== undefined ? `&range=A${a.sheetRow}` : ""}` : ""),
          submittedAt: a.submittedAt ?? null,
          name: a.name,
          email: a.email ?? null,
          phone: a.phone ?? null,
          location: a.location ?? null,
          videoUrl: videoLink(a.videoUrl),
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
          invite: r?.inviteStatus ? { status: r.inviteStatus, at: r.inviteAt ?? null, by: r.inviteBy ?? null, error: r.inviteError ?? null } : null,
          aiScore: r?.aiScore ?? null,
          aiReason: r?.aiReason ?? null,
        };
      })
      .sort((x, y) => (y.submittedAt ?? 0) - (x.submittedAt ?? 0));
    return mergeRepeats(rows);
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
    if (args.stage !== undefined && NEEDS_VIDEO.includes(args.stage) && videoLink(applicant.videoUrl) === null) {
      throw new ConvexError("This applicant has not submitted an intro video, so they can't be qualified.");
    }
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

// ---------------------------------------------------------------- interview invite

const WHATSAPP = "+1 (646) 964-3282";
const OLD_SUBJECT = "Interview for the {role} role at Paint Magnet";
const OLD_LINE = "If none of the times fit, just reply to this email.";

export type InviteSettings = { subject: string; body: string; link: string; links: Record<string, string> };
const DEFAULT_INVITE: InviteSettings = {
  subject: "I want to hire you: quick interview",
  body: [
    "Hi {first_name},",
    "",
    "Thanks for applying for the {role} role at Paint Magnet. We liked your application and would like to invite you to a short interview.",
    "",
    "Please pick a time that works for you here:",
    "{link}",
    "",
    `If you have any questions, message us on WhatsApp: ${WHATSAPP}`,
    "",
    "Emanuel Wetter",
    "Founder & CEO, Paint Magnet",
  ].join("\n"),
  // The Paint Magnet GHL "Interview" calendar, so bookings come back through the GHL sync.
  link: "https://api.leadconnectorhq.com/widget/booking/tGUCkbOetGZtzQlfO47G",
  links: {},
};

async function inviteConfig(ctx: QueryCtx): Promise<InviteSettings> {
  const row = await ctx.db.query("settings").withIndex("by_key", (q) => q.eq("key", "invite")).unique();
  if (row === null) return DEFAULT_INVITE;
  const saved = { ...DEFAULT_INVITE, ...(JSON.parse(row.value) as Partial<InviteSettings>) };
  // Owner asked (2026-12-09) to swap the "reply to this email" line for the WhatsApp Business number.
  // and (same day) for a short "I want to hire you" subject.
  if (saved.subject === OLD_SUBJECT) saved.subject = DEFAULT_INVITE.subject;
  saved.body = saved.body.replace(/Emanuel Wetter\nPaint Magnet\s*$/, "Emanuel Wetter\nFounder & CEO, Paint Magnet");
  return { ...saved, body: saved.body.replace(OLD_LINE, `If you have any questions, message us on WhatsApp: ${WHATSAPP}`) };
}

/** How a role is named in the invite email, where it differs from the dashboard (keep in step with HiringPage.tsx). */
export const ROLE_TITLES: Record<string, string> = { "Client Sales Rep": "Client Sales Rep / Appointment Setter" };

const fill = (text: string, a: { name: string; role: string }, link: string) =>
  text
    .replaceAll("{first_name}", a.name.trim().split(/\s+/)[0] ?? "")
    .replaceAll("{name}", a.name.trim())
    .replaceAll("{role}", ROLE_TITLES[a.role] ?? a.role)
    .replaceAll("{link}", link);

/** The invite email as it will be sent, and whether sending is possible right now. */
export const invite = query({
  args: {},
  handler: async (ctx) => {
    await requirePage(ctx, "hiring");
    const account = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail")).unique();
    return {
      settings: await inviteConfig(ctx),
      from: account === null ? null : (JSON.parse(account.token) as { email: string }).email,
      gmailError: account?.lastError ?? null,
    };
  },
});

export const saveInvite = mutation({
  args: { subject: v.string(), body: v.string(), link: v.string(), links: v.record(v.string(), v.string()) },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const url = (u: string) => u.trim() === "" || /^https:\/\/\S+$/.test(u.trim());
    if (!url(args.link) || Object.values(args.links).some((u) => !url(u))) throw new ConvexError("A booking link has to start with https://");
    if (args.subject.trim() === "" || args.body.trim() === "") throw new ConvexError("The email needs a subject and a text");
    if (!args.body.includes("{link}")) throw new ConvexError("The text has to contain {link}, where the booking link goes");
    const links: Record<string, string> = {};
    for (const [role, u] of Object.entries(args.links)) if (u.trim() !== "") links[role] = u.trim();
    const value = JSON.stringify({ subject: args.subject.trim().slice(0, 200), body: args.body.slice(0, 5000), link: args.link.trim(), links } satisfies InviteSettings);
    const row = await ctx.db.query("settings").withIndex("by_key", (q) => q.eq("key", "invite")).unique();
    if (row === null) await ctx.db.insert("settings", { key: "invite", value });
    else await ctx.db.patch("settings", row._id, { value });
    return null;
  },
});

/** Emails the applicant the interview booking link from the connected Gmail, then moves them to "Interview sent". */
/**
 * Emails one applicant from the owner's Gmail. kind "invite" (default) is the interview invite and moves them to
 * "Interview sent"; kind "message" is any other email and leaves the stage alone. subject/body, when given, are
 * the text as edited in the dialog for this one email; the saved template is not changed.
 */
export const sendInvite = mutation({
  args: {
    submissionId: v.string(),
    kind: v.optional(v.union(v.literal("invite"), v.literal("message"))),
    subject: v.optional(v.string()),
    body: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const me = await requirePage(ctx, "hiring");
    const kind = args.kind ?? "invite";
    const applicant = await ctx.db.query("applicants").withIndex("by_submissionId", (q) => q.eq("submissionId", args.submissionId)).unique();
    if (applicant === null) throw new ConvexError("Applicant not found");
    if (kind === "invite" && videoLink(applicant.videoUrl) === null) throw new ConvexError("This applicant has not submitted an intro video, so they can't be invited.");
    const to = applicant.email?.trim() ?? "";
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) throw new ConvexError("This applicant has no usable email address");
    if ((await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "gmail")).unique()) === null) throw new ConvexError("Gmail isn't connected yet. The owner connects it on the Connections page.");
    const subjectIn = args.subject?.trim() ?? "";
    const bodyIn = args.body?.trim() ?? "";
    if (kind === "message") {
      if (subjectIn === "" || bodyIn === "") throw new ConvexError("Write a subject and a message first.");
      if (subjectIn.length > 200 || bodyIn.length > 10_000) throw new ConvexError("That email is too long.");
      await ctx.scheduler.runAfter(0, internal.gmail.sendInvite, {
        submissionId: args.submissionId, to, name: applicant.name, by: me.name, subject: subjectIn, body: bodyIn, kind,
      });
      return null;
    }
    const cfg = await inviteConfig(ctx);
    const link = cfg.links[applicant.role] || cfg.link;
    if (link === "") throw new ConvexError("No interview booking link is set yet. The owner sets it under Invite email on the Hiring page.");
    const existing = await review(ctx, args.submissionId);
    if (existing?.inviteStatus === "sending" && Date.now() - (existing.inviteAt ?? 0) < 120_000) throw new ConvexError("An invite to this applicant is being sent right now");
    const patch = { inviteStatus: "sending", inviteAt: Date.now(), inviteBy: me.name, inviteError: undefined, updatedAt: Date.now(), updatedBy: me.name };
    if (existing === null) await ctx.db.insert("applicantReviews", { submissionId: args.submissionId, stage: "new", ...patch });
    else await ctx.db.patch("applicantReviews", existing._id, patch);
    await ctx.scheduler.runAfter(0, internal.gmail.sendInvite, {
      submissionId: args.submissionId, to, name: applicant.name, by: me.name,
      subject: subjectIn !== "" ? subjectIn : fill(cfg.subject, applicant, link),
      body: bodyIn !== "" ? bodyIn : fill(cfg.body, applicant, link),
      kind,
    });
    return null;
  },
});

export const inviteResult = internalMutation({
  args: { submissionId: v.string(), by: v.string(), error: v.optional(v.string()), kind: v.optional(v.string()), subject: v.optional(v.string()) },
  handler: async (ctx, args): Promise<null> => {
    if (args.kind === "message") {
      // A one-off email: only a note, so it shows on the applicant and nothing else changes.
      const text = args.error === undefined ? `Email sent: "${args.subject ?? ""}"` : `Email "${args.subject ?? ""}" was not sent. ${args.error}`;
      await ctx.db.insert("applicantNotes", { submissionId: args.submissionId, text: text.slice(0, 500), by: args.by, at: Date.now() });
      return null;
    }
    const r = await review(ctx, args.submissionId);
    if (r === null) return null;
    if (args.error !== undefined) {
      await ctx.db.patch("applicantReviews", r._id, { inviteStatus: "failed", inviteError: args.error, inviteAt: Date.now() });
      return null;
    }
    // Only move people forward: someone already booked or hired stays where they are.
    const early = ["new", "qualified", "contacted", "backup", "shortlist", "test"].includes(r.stage);
    await ctx.db.patch("applicantReviews", r._id, { inviteStatus: "sent", inviteError: undefined, inviteAt: Date.now(), ...(early ? { stage: "interview_sent", updatedAt: Date.now(), updatedBy: args.by } : {}) });
    await ctx.db.insert("applicantNotes", { submissionId: args.submissionId, text: "Interview invite emailed.", by: args.by, at: Date.now() });
    return null;
  },
});

/** Invited applicants who have since booked on the GHL Interview calendar move to "Interview booked". */
export const matchInterviews = internalMutation({
  args: {},
  handler: async (ctx): Promise<null> => {
    const waiting = (await ctx.db.query("applicantReviews").collect()).filter((r) => r.stage === "interview_sent");
    if (waiting.length === 0) return null;
    const booked = new Set<string>();
    const appts = await ctx.db.query("appointments").withIndex("by_kind_start", (q) => q.eq("kind", "agency").gte("startTime", Date.now() - 30 * 86_400_000)).collect();
    for (const ap of appts) if (ap.category === "interview" && !["cancelled", "invalid"].includes(ap.status) && ap.email) booked.add(ap.email.trim().toLowerCase());
    for (const r of waiting) {
      const applicant = await ctx.db.query("applicants").withIndex("by_submissionId", (q) => q.eq("submissionId", r.submissionId)).unique();
      const email = applicant?.email?.trim().toLowerCase();
      if (!email || !booked.has(email) || (r.inviteAt ?? 0) === 0) continue;
      await ctx.db.patch("applicantReviews", r._id, { stage: "interview_booked", updatedAt: Date.now(), updatedBy: "GoHighLevel" });
      await ctx.db.insert("applicantNotes", { submissionId: r.submissionId, text: "Booked an interview on the GoHighLevel Interview calendar.", by: "GoHighLevel", at: Date.now() });
    }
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
  handler: async (ctx): Promise<{ key: string; anthropicKey: string | null; sheets: Array<{ sheetId: string; role: string }>; hashes: Record<string, string> } | null> => {
    const sa = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", SA)).unique();
    if (sa === null) return null;
    const claude = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "anthropic")).unique();
    const known = await ctx.db.query("hiringSheets").collect();
    const sheets = new Map(DEFAULT_SHEETS.map((s) => [s.sheetId, s.role]));
    for (const k of known) if (!sheets.has(k.sheetId)) sheets.set(k.sheetId, k.role);
    const hashes: Record<string, string> = {};
    for (const k of known) if (k.hash !== undefined) hashes[k.sheetId] = k.hash;
    return { key: sa.token, anthropicKey: claude?.token ?? null, sheets: [...sheets].map(([sheetId, role]) => ({ sheetId, role })), hashes };
  },
});

/** True when a stored applicant already holds exactly these sheet values (writing it again would only cost I/O). */
function sameRow(existing: Doc<"applicants">, row: Record<string, unknown>): boolean {
  const { _id, _creationTime, syncedAt, ...stored } = existing as Doc<"applicants"> & { syncedAt?: number };
  void _id; void _creationTime; void syncedAt;
  const norm = (o: Record<string, unknown>) =>
    JSON.stringify(Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => [k, o[k]]));
  return norm(stored as Record<string, unknown>) === norm(row);
}

export const saveSheet = internalMutation({
  args: {
    sheetId: v.string(),
    role: v.string(),
    total: v.optional(v.number()), // applicants in the whole sheet (rows arrive in chunks)
    error: v.optional(v.string()),
    hash: v.optional(v.string()), // sent with the last chunk only, once every row is written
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
        else if (!sameRow(existing, row)) await ctx.db.replace("applicants", existing._id, { ...row, syncedAt: now });
      }
    }
    const sheet = await ctx.db.query("hiringSheets").withIndex("by_sheetId", (q) => q.eq("sheetId", args.sheetId)).unique();
    const fields = {
      role: args.role,
      lastSyncAt: now,
      lastError: args.error,
      ...(args.error === undefined ? { count: args.total ?? args.rows.length } : {}),
      ...(args.hash !== undefined ? { hash: args.hash } : {}),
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
