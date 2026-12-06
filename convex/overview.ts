import { v } from "convex/values";
import { query } from "./_generated/server";
import { requirePage } from "./lib/permissions";

const OLD_STAGES: Record<string, string> = { shortlist: "qualified", interview: "interview_booked", test: "contacted" };

/**
 * The Overview page: one number or short list from each part of the business.
 * Days are YYYY-MM-DD (ads, sheets, calls); the *Ms bounds are the same period
 * in the viewer's clock, for appointments and applications.
 */
export const summary = query({
  args: {
    from: v.string(), to: v.string(), prevFrom: v.string(), prevTo: v.string(),
    fromMs: v.number(), toMs: v.number(), nowMs: v.number(),
  },
  handler: async (ctx, a) => {
    await requirePage(ctx, "overview");
    const integrations = new Map((await ctx.db.query("integrations").collect()).map((i) => [i.key, i]));
    const connections = (await ctx.db.query("connections").collect()).filter((c) => c.active);

    // ---- ads: every shown account, one currency, hiring campaigns left out of leads and spend
    const accounts = (await ctx.db.query("adAccounts").collect()).filter((x) => x.shown);
    const byCurrency = new Map<string, number>();
    const adRows: Array<{ currency: string; date: string; spend: number; leads: number }> = [];
    for (const acc of accounts) {
      const rows = await ctx.db
        .query("adDaily")
        .withIndex("by_account_date", (q) => q.eq("accountId", acc.accountId).gte("date", a.prevFrom).lte("date", a.to))
        .collect();
      for (const r of rows) {
        if (/hiring/i.test(r.campaignName)) continue;
        adRows.push({ currency: acc.currency, date: r.date, spend: r.spend, leads: r.leads });
        if (r.date >= a.from) byCurrency.set(acc.currency, (byCurrency.get(acc.currency) ?? 0) + r.spend);
      }
    }
    const currency = [...byCurrency].sort((x, y) => y[1] - x[1])[0]?.[0] ?? accounts[0]?.currency ?? "USD";
    const adDays = new Map<string, { spend: number; leads: number }>();
    const ads = { spend: 0, leads: 0, prevSpend: 0, prevLeads: 0 };
    for (const r of adRows) {
      if (r.currency !== currency) continue;
      if (r.date >= a.from) {
        ads.spend += r.spend; ads.leads += r.leads;
        const d = adDays.get(r.date) ?? { spend: 0, leads: 0 };
        d.spend += r.spend; d.leads += r.leads; adDays.set(r.date, d);
      } else if (r.date <= a.prevTo) { ads.prevSpend += r.spend; ads.prevLeads += r.leads; }
    }
    const meta = integrations.get("meta");

    // ---- sales sheets
    const leads = await ctx.db.query("b2bLeads").withIndex("by_day", (q) => q.gte("day", a.prevFrom).lte("day", a.to)).collect();
    const calls = await ctx.db.query("b2bCalls").collect();
    const inRange = (d: string | undefined) => d !== undefined && d >= a.from && d <= a.to;
    const discovery = calls.filter((c) => c.type === "discovery" && inRange(c.day));
    const sheetStatus = await ctx.db.query("syncStatus").withIndex("by_key", (q) => q.eq("key", "b2b")).unique();

    // ---- phones
    const callDays = await ctx.db.query("callDays").withIndex("by_day", (q) => q.gte("day", a.prevFrom).lte("day", a.to)).collect();
    const phone = { dials: 0, answered: 0, conversations: 0, talkSeconds: 0, prevDials: 0 };
    const dialDays = new Map<string, number>();
    for (const d of callDays) {
      if (d.day >= a.from) {
        phone.dials += d.dials; phone.answered += d.connected; phone.conversations += d.conversations; phone.talkSeconds += d.talkSeconds;
        dialDays.set(d.day, (dialDays.get(d.day) ?? 0) + d.dials);
      } else if (d.day <= a.prevTo) phone.prevDials += d.dials;
    }
    const callStatus = (await ctx.db.query("syncStatus").collect()).filter((s) => s.key.startsWith("calls:"));

    // ---- calendar: what is coming up, and how the period's sales calls went
    const soon = await ctx.db
      .query("appointments")
      .withIndex("by_kind_start", (q) => q.eq("kind", "agency").gte("startTime", a.nowMs).lte("startTime", a.nowMs + 7 * 86_400_000))
      .collect();
    const upcoming = [];
    for (const ap of soon.filter((x) => !["cancelled", "invalid"].includes(x.status)).slice(0, 8)) {
      const brief = await ctx.db.query("briefs").withIndex("by_ghlId", (q) => q.eq("ghlId", ap.ghlId)).unique();
      upcoming.push({
        ghlId: ap.ghlId, startTime: ap.startTime, category: ap.category, calendarName: ap.calendarName,
        who: ap.contactName ?? ap.title, company: ap.company ?? null, hasBrief: brief !== null && brief.status === "ready",
      });
    }
    const held = await ctx.db
      .query("appointments")
      .withIndex("by_kind_start", (q) => q.eq("kind", "agency").gte("startTime", a.fromMs).lte("startTime", a.toMs))
      .collect();
    const salesCalls = held.filter((x) => ["discovery", "followup"].includes(x.category) && !["cancelled", "invalid"].includes(x.status));

    // ---- hiring
    const applicants = await ctx.db.query("applicants").collect();
    const reviews = new Map((await ctx.db.query("applicantReviews").collect()).map((r) => [r.submissionId, OLD_STAGES[r.stage] ?? r.stage]));
    const stage = (k: string) => applicants.filter((x) => (reviews.get(x.submissionId) ?? "new") === k).length;
    const roles = new Map<string, number>();
    for (const x of applicants) roles.set(x.role, (roles.get(x.role) ?? 0) + 1);

    return {
      ads: {
        connected: meta !== undefined, ok: meta?.lastSyncOk !== false, currency, ...ads,
        days: [...adDays].map(([date, d]) => ({ date, ...d })),
      },
      sales: {
        connected: integrations.has("google_sa"), ok: sheetStatus?.ok !== false, synced: sheetStatus !== null,
        leads: leads.filter((l) => l.day >= a.from).length,
        prevLeads: leads.filter((l) => l.day <= a.prevTo).length,
        intro: calls.filter((c) => c.type === "intro" && inRange(c.bookedDay ?? c.day)).length,
        discovery: discovery.length,
        shows: discovery.filter((c) => c.outcome === "show").length,
        noShows: discovery.filter((c) => c.outcome === "noshow").length,
        closes: discovery.filter((c) => c.closed).length,
      },
      phone: {
        connected: connections.some((c) => c.kind === "agency"), error: callStatus.find((s) => !s.ok)?.error ?? null, ...phone,
        days: [...dialDays].map(([date, dials]) => ({ date, dials })),
      },
      calendar: {
        connected: connections.some((c) => c.kind === "agency"),
        upcoming,
        salesCalls: salesCalls.length,
        showed: salesCalls.filter((x) => x.status === "showed").length,
        noShow: salesCalls.filter((x) => x.status === "noshow").length,
      },
      hiring: {
        connected: integrations.has("google_sa"),
        total: applicants.length,
        fresh: applicants.filter((x) => (x.submittedAt ?? 0) >= a.fromMs && (x.submittedAt ?? 0) <= a.toMs).length,
        waiting: stage("new"),
        qualified: stage("qualified"),
        interviews: stage("interview_sent") + stage("interview_booked"),
        hired: stage("hired"),
        roles: [...roles].map(([role, count]) => ({ role, count })).sort((x, y) => y.count - x.count),
      },
      // What is still switched off, so the gaps on this page explain themselves.
      missing: {
        meta: meta === undefined,
        google: !integrations.has("google_sa"),
        claude: !integrations.has("anthropic"),
        agencyGhl: !connections.some((c) => c.kind === "agency"),
        clientGhl: !connections.some((c) => c.kind === "client"),
      },
    };
  },
});
