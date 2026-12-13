import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requirePage } from "./lib/permissions";

export const LEADS_SHEET = "1YZAa99BXOmBfZcLQsI3Xdhg0Ar669s-MtCwBaOaMLx4"; // "Paint Magnet - Leads"
export const SALES_SHEET = "1CRLxP_ER7zT4QnMxav6JIT_tcb6fydu4m-g8RISgni0"; // "Paint Magnet - Sales Calls"

const lead = {
  key: v.string(), day: v.string(), sort: v.number(), source: v.string(), name: v.string(),
  business: v.optional(v.string()), location: v.optional(v.string()), revenue: v.optional(v.string()),
  workers: v.optional(v.string()), campaign: v.optional(v.string()), adset: v.optional(v.string()),
  ad: v.optional(v.string()), platform: v.optional(v.string()), contactId: v.optional(v.string()),
};
const call = {
  key: v.string(), type: v.union(v.literal("intro"), v.literal("discovery")), name: v.string(),
  business: v.optional(v.string()), revenue: v.optional(v.string()), location: v.optional(v.string()),
  bookedDay: v.optional(v.string()), day: v.string(), sort: v.number(), time: v.optional(v.string()),
  outcome: v.union(v.literal("show"), v.literal("noshow"), v.literal("pending")), closed: v.boolean(),
  setter: v.optional(v.string()), campaign: v.optional(v.string()), contactId: v.optional(v.string()),
};

/** B2B sales page: everything between ad spend and a closed deal for [from, to]. */
export const overview = query({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    await requirePage(ctx, "sales");
    const inRange = (d: string | undefined) => d !== undefined && d >= args.from && d <= args.to;
    const leads = await ctx.db
      .query("b2bLeads")
      .withIndex("by_day", (q) => q.gte("day", args.from).lte("day", args.to))
      .collect();
    const calls = await ctx.db.query("b2bCalls").collect();
    const intro = calls.filter((c) => c.type === "intro" && inRange(c.bookedDay ?? c.day));
    const discovery = calls.filter((c) => c.type === "discovery" && inRange(c.day));

    // Ad spend on the same days, without the hiring campaigns.
    const accounts = (await ctx.db.query("adAccounts").collect()).filter((a) => a.shown);
    const spendByDay = new Map<string, number>();
    const currencies = new Set<string>();
    for (const a of accounts) {
      const rows = await ctx.db
        .query("adDaily")
        .withIndex("by_account_date", (q) => q.eq("accountId", a.accountId).gte("date", args.from).lte("date", args.to))
        .collect();
      for (const r of rows) {
        if (/hiring/i.test(r.campaignName) || r.spend === 0) continue;
        currencies.add(a.currency);
        spendByDay.set(r.date, (spendByDay.get(r.date) ?? 0) + r.spend);
      }
    }
    const status = await ctx.db.query("syncStatus").withIndex("by_key", (q) => q.eq("key", "b2b")).unique();
    const google = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "google_sa")).unique();
    const pick = (c: (typeof calls)[number]) => ({
      key: c.key, name: c.name, business: c.business ?? null, revenue: c.revenue ?? null, location: c.location ?? null,
      bookedDay: c.bookedDay ?? null, day: c.day, time: c.time ?? null, outcome: c.outcome, closed: c.closed,
      setter: c.setter ?? null, campaign: c.campaign ?? null,
    });
    return {
      connected: google !== null,
      lastSyncAt: status?.lastSyncAt ?? null,
      ok: status?.ok ?? null,
      error: status?.error ?? null,
      // One currency only: mixing them into one total would be meaningless.
      currency: currencies.size === 1 ? [...currencies][0] : null,
      spend: [...spendByDay].map(([date, spend]) => ({ date, spend })),
      leads: leads.map((l) => ({ key: l.key, day: l.day, source: l.source, name: l.name, business: l.business ?? null, revenue: l.revenue ?? null, campaign: l.campaign?.trim() ?? null, ad: l.ad ?? null })),
      intro: intro.map(pick),
      discovery: discovery.map(pick),
    };
  },
});

export const refresh = mutation({
  args: {},
  handler: async (ctx) => {
    await requirePage(ctx, "sales");
    await ctx.scheduler.runAfter(0, internal.b2bSync.run, {});
    return null;
  },
});

export const googleKey = internalQuery({
  args: {},
  handler: async (ctx): Promise<string | null> => {
    const sa = await ctx.db.query("integrations").withIndex("by_key", (q) => q.eq("key", "google_sa")).unique();
    return sa?.token ?? null;
  },
});

/** Hash of the sheets at the last successful write, so an unchanged sheet is not rewritten. */
export const lastHash = internalQuery({
  args: {},
  handler: async (ctx): Promise<string | null> => {
    const row = await ctx.db.query("syncStatus").withIndex("by_key", (q) => q.eq("key", "b2b")).unique();
    return row?.hash ?? null;
  },
});

/** Replaces one table with what the sheet holds now. `first` clears the old rows. */
export const replaceLeads = internalMutation({
  args: { first: v.boolean(), rows: v.array(v.object(lead)) },
  handler: async (ctx, args): Promise<null> => {
    if (args.first) for (const r of await ctx.db.query("b2bLeads").collect()) await ctx.db.delete("b2bLeads", r._id);
    for (const r of args.rows) await ctx.db.insert("b2bLeads", r);
    return null;
  },
});

export const replaceCalls = internalMutation({
  args: { first: v.boolean(), rows: v.array(v.object(call)) },
  handler: async (ctx, args): Promise<null> => {
    if (args.first) for (const r of await ctx.db.query("b2bCalls").collect()) await ctx.db.delete("b2bCalls", r._id);
    for (const r of args.rows) await ctx.db.insert("b2bCalls", r);
    return null;
  },
});

export const setStatus = internalMutation({
  args: { key: v.string(), ok: v.boolean(), error: v.optional(v.string()), info: v.optional(v.string()), hash: v.optional(v.string()) },
  handler: async (ctx, args): Promise<null> => {
    const existing = await ctx.db.query("syncStatus").withIndex("by_key", (q) => q.eq("key", args.key)).unique();
    const fields = { lastSyncAt: Date.now(), ok: args.ok, error: args.ok ? undefined : args.error, ...(args.info !== undefined ? { info: args.info } : {}), ...(args.hash !== undefined ? { hash: args.hash } : {}) };
    if (existing === null) await ctx.db.insert("syncStatus", { key: args.key, ...fields });
    else await ctx.db.patch("syncStatus", existing._id, fields);
    return null;
  },
});
