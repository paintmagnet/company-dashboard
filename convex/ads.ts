import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { requireOwner, requirePage } from "./lib/permissions";

type Totals = { spend: number; impressions: number; clicks: number; leads: number };
const zero = (): Totals => ({ spend: 0, impressions: 0, clicks: 0, leads: 0 });
function add(t: Totals, r: Totals) {
  t.spend += r.spend;
  t.impressions += r.impressions;
  t.clicks += r.clicks;
  t.leads += r.leads;
}

/** Ad accounts page: every shown account with totals, days and campaigns for [from, to]. */
export const overview = query({
  args: { from: v.string(), to: v.string() }, // YYYY-MM-DD, inclusive
  handler: async (ctx, args) => {
    await requirePage(ctx, "ads");
    const integration = await ctx.db
      .query("integrations")
      .withIndex("by_key", (q) => q.eq("key", "meta"))
      .unique();
    const accounts = (await ctx.db.query("adAccounts").collect())
      .filter((a) => a.shown)
      .sort((a, b) => a.name.localeCompare(b.name));

    const out = [];
    for (const a of accounts) {
      const rows = await ctx.db
        .query("adDaily")
        .withIndex("by_account_date", (q) =>
          q.eq("accountId", a.accountId).gte("date", args.from).lte("date", args.to),
        )
        .collect();
      const campaigns = await ctx.db
        .query("adCampaigns")
        .withIndex("by_account", (q) => q.eq("accountId", a.accountId))
        .collect();
      const statusOf = new Map(campaigns.map((c) => [c.campaignId, c]));

      const total = zero();
      const byDay = new Map<string, Totals>();
      const byCampaign = new Map<string, Totals & { name: string }>();
      for (const r of rows) {
        add(total, r);
        if (!byDay.has(r.date)) byDay.set(r.date, zero());
        add(byDay.get(r.date)!, r);
        if (!byCampaign.has(r.campaignId)) byCampaign.set(r.campaignId, { ...zero(), name: r.campaignName });
        add(byCampaign.get(r.campaignId)!, r);
      }
      // Live campaigns with no spend in the range still belong in the table.
      for (const c of campaigns) {
        if (c.status === "ACTIVE" && !byCampaign.has(c.campaignId)) {
          byCampaign.set(c.campaignId, { ...zero(), name: c.name });
        }
      }
      out.push({
        accountId: a.accountId,
        name: a.name,
        currency: a.currency,
        timezone: a.timezone ?? null,
        status: a.status,
        lastSyncAt: a.lastSyncAt ?? null,
        lastError: a.lastError ?? null,
        total,
        days: [...byDay.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([date, t]) => ({ date, ...t })),
        campaigns: [...byCampaign.entries()]
          .map(([campaignId, t]) => ({
            campaignId,
            name: statusOf.get(campaignId)?.name ?? t.name,
            status: statusOf.get(campaignId)?.status ?? "UNKNOWN",
            dailyBudget: statusOf.get(campaignId)?.dailyBudget ?? null,
            spend: t.spend,
            impressions: t.impressions,
            clicks: t.clicks,
            leads: t.leads,
          }))
          .sort((x, y) => y.spend - x.spend),
      });
    }
    return {
      connected: integration !== null,
      lastSyncAt: integration?.lastSyncAt ?? null,
      lastSyncOk: integration?.lastSyncOk ?? null,
      lastError: integration?.lastError ?? null,
      accounts: out,
    };
  },
});

export const refresh = mutation({
  args: {},
  handler: async (ctx) => {
    await requirePage(ctx, "ads");
    await ctx.scheduler.runAfter(0, internal.meta.requestSync, {});
    return null;
  },
});

/** Connections page: Meta status and every account the token can see. Owner only. Never returns the token. */
export const connection = query({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const integration = await ctx.db
      .query("integrations")
      .withIndex("by_key", (q) => q.eq("key", "meta"))
      .unique();
    const accounts = await ctx.db.query("adAccounts").collect();
    return {
      connected: integration !== null,
      lastSyncAt: integration?.lastSyncAt ?? null,
      lastSyncOk: integration?.lastSyncOk ?? null,
      lastError: integration?.lastError ?? null,
      accounts: accounts
        .sort((a, b) => Number(b.shown) - Number(a.shown) || a.name.localeCompare(b.name))
        .map((a) => ({
          accountId: a.accountId,
          name: a.name,
          currency: a.currency,
          status: a.status,
          shown: a.shown,
          lastError: a.lastError ?? null,
        })),
    };
  },
});

export const saveToken = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const token = args.token.trim();
    if (token.length < 50 || /\s/.test(token)) throw new ConvexError("That doesn't look like a Meta access token");
    const existing = await ctx.db
      .query("integrations")
      .withIndex("by_key", (q) => q.eq("key", "meta"))
      .unique();
    if (existing === null) await ctx.db.insert("integrations", { key: "meta", token });
    else await ctx.db.patch("integrations", existing._id, { token, lastError: undefined, syncRequestedAt: undefined });
    await ctx.scheduler.runAfter(0, internal.meta.requestSync, {});
    return null;
  },
});

export const setShown = mutation({
  args: { accountId: v.string(), shown: v.boolean() },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const account = await ctx.db
      .query("adAccounts")
      .withIndex("by_accountId", (q) => q.eq("accountId", args.accountId))
      .unique();
    if (account === null) throw new ConvexError("Ad account not found");
    await ctx.db.patch("adAccounts", account._id, { shown: args.shown });
    if (args.shown) await ctx.scheduler.runAfter(0, internal.meta.syncAll, {});
    return null;
  },
});

/** Disconnect Meta. Synced numbers stay until the accounts are hidden or it is reconnected. */
export const disconnect = mutation({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const existing = await ctx.db
      .query("integrations")
      .withIndex("by_key", (q) => q.eq("key", "meta"))
      .unique();
    if (existing !== null) await ctx.db.delete("integrations", existing._id);
    return null;
  },
});
