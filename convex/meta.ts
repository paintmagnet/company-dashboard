import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";

// Meta rejects unversioned Ads calls as "deprecated", so the version is pinned.
// When Meta retires it, the sync error names the version to move to.
const GRAPH = "https://graph.facebook.com/v27.0";
const DAYS_BACK = 62; // two full 30-day periods, so "last 30 days" can be compared with the 30 before

type Paged<T> = { data: T[]; paging?: { next?: string } };
type MetaAccount = { account_id: string; name?: string; currency?: string; timezone_name?: string; account_status?: number };
type MetaCampaign = { id: string; name?: string; effective_status?: string; daily_budget?: string };
type MetaInsight = {
  date_start: string;
  campaign_id?: string;
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  inline_link_clicks?: string;
  actions?: Array<{ action_type: string; value: string }>;
};

async function graph<T>(token: string, url: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
  if (!res.ok || body.error) {
    const msg = body.error?.message ?? `HTTP ${res.status}`;
    if (body.error?.code === 190) throw new Error("Meta says the token is invalid or expired. Create a new one.");
    throw new Error(`Meta: ${msg}`.slice(0, 280));
  }
  return body;
}

async function all<T>(token: string, firstUrl: string, maxPages = 20): Promise<T[]> {
  const out: T[] = [];
  let url: string | undefined = firstUrl;
  for (let i = 0; url && i < maxPages; i++) {
    const page: Paged<T> = await graph<Paged<T>>(token, url);
    out.push(...page.data);
    url = page.paging?.next;
  }
  return out;
}

/** Meta reports leads under several action types; "lead" is the combined one. */
function leadsOf(actions: MetaInsight["actions"]): number {
  if (!actions) return 0;
  const get = (t: string) => Number(actions.find((a) => a.action_type === t)?.value ?? 0);
  return (
    get("lead") ||
    get("onsite_conversion.lead_grouped") + get("offsite_conversion.fb_pixel_lead")
  );
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

// ---------------------------------------------------------------- storage

export const state = internalQuery({
  args: {},
  handler: async (ctx): Promise<{ token: string; shown: string[] } | null> => {
    const row = await ctx.db
      .query("integrations")
      .withIndex("by_key", (q) => q.eq("key", "meta"))
      .unique();
    if (row === null) return null;
    const accounts = await ctx.db.query("adAccounts").collect();
    return { token: row.token, shown: accounts.filter((a) => a.shown).map((a) => a.accountId) };
  },
});

export const saveAccounts = internalMutation({
  args: {
    accounts: v.array(
      v.object({
        accountId: v.string(),
        name: v.string(),
        currency: v.string(),
        timezone: v.optional(v.string()),
        status: v.number(),
      }),
    ),
  },
  handler: async (ctx, args): Promise<string[]> => {
    const shown: string[] = [];
    for (const a of args.accounts) {
      const existing = await ctx.db
        .query("adAccounts")
        .withIndex("by_accountId", (q) => q.eq("accountId", a.accountId))
        .unique();
      if (existing === null) {
        // New accounts show by default when Meta says they are active.
        const show = a.status === 1;
        await ctx.db.insert("adAccounts", { ...a, shown: show });
        if (show) shown.push(a.accountId);
      } else {
        await ctx.db.patch("adAccounts", existing._id, a);
        if (existing.shown) shown.push(a.accountId);
      }
    }
    return shown;
  },
});

export const saveAccountData = internalMutation({
  args: {
    accountId: v.string(),
    since: v.string(),
    error: v.optional(v.string()),
    campaigns: v.array(
      v.object({ campaignId: v.string(), name: v.string(), status: v.string(), dailyBudget: v.optional(v.number()) }),
    ),
    rows: v.array(
      v.object({
        date: v.string(),
        campaignId: v.string(),
        campaignName: v.string(),
        spend: v.number(),
        impressions: v.number(),
        clicks: v.number(),
        leads: v.number(),
      }),
    ),
  },
  handler: async (ctx, args): Promise<null> => {
    const account = await ctx.db
      .query("adAccounts")
      .withIndex("by_accountId", (q) => q.eq("accountId", args.accountId))
      .unique();
    if (account === null) return null;
    if (args.error !== undefined) {
      await ctx.db.patch("adAccounts", account._id, { lastError: args.error, lastSyncAt: Date.now() });
      return null;
    }
    // Replace the whole window in one transaction, so readers never see a gap.
    const old = await ctx.db
      .query("adDaily")
      .withIndex("by_account_date", (q) => q.eq("accountId", args.accountId).gte("date", args.since))
      .collect();
    for (const r of old) await ctx.db.delete("adDaily", r._id);
    for (const r of args.rows) await ctx.db.insert("adDaily", { accountId: args.accountId, ...r });
    const oldCampaigns = await ctx.db
      .query("adCampaigns")
      .withIndex("by_account", (q) => q.eq("accountId", args.accountId))
      .collect();
    for (const c of oldCampaigns) await ctx.db.delete("adCampaigns", c._id);
    for (const c of args.campaigns) await ctx.db.insert("adCampaigns", { accountId: args.accountId, ...c });
    await ctx.db.patch("adAccounts", account._id, { lastError: undefined, lastSyncAt: Date.now() });
    return null;
  },
});

export const finish = internalMutation({
  args: { ok: v.boolean(), error: v.optional(v.string()) },
  handler: async (ctx, args): Promise<null> => {
    const row = await ctx.db
      .query("integrations")
      .withIndex("by_key", (q) => q.eq("key", "meta"))
      .unique();
    if (row === null) return null;
    await ctx.db.patch("integrations", row._id, {
      lastSyncAt: Date.now(),
      lastSyncOk: args.ok,
      lastError: args.ok ? undefined : args.error,
    });
    return null;
  },
});

/** Asks for a sync soon; repeated asks within 20 seconds collapse into one. */
export const requestSync = internalMutation({
  args: {},
  handler: async (ctx): Promise<null> => {
    const row = await ctx.db
      .query("integrations")
      .withIndex("by_key", (q) => q.eq("key", "meta"))
      .unique();
    if (row === null) return null;
    const now = Date.now();
    if (row.syncRequestedAt !== undefined && now - row.syncRequestedAt < 20_000) return null;
    await ctx.db.patch("integrations", row._id, { syncRequestedAt: now });
    await ctx.scheduler.runAfter(0, internal.meta.syncAll, {});
    return null;
  },
});

// ---------------------------------------------------------------- the sync

export const syncAll = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    const st: { token: string; shown: string[] } | null = await ctx.runQuery(internal.meta.state, {});
    if (st === null) return null;
    const { token } = st;
    try {
      const accounts = await all<MetaAccount>(
        token,
        `${GRAPH}/me/adaccounts?fields=account_id,name,currency,timezone_name,account_status&limit=200`,
      );
      const shown: string[] = await ctx.runMutation(internal.meta.saveAccounts, {
        accounts: accounts.map((a) => ({
          accountId: a.account_id,
          name: a.name?.trim() || `Account ${a.account_id}`,
          currency: a.currency ?? "USD",
          timezone: a.timezone_name,
          status: a.account_status ?? 0,
        })),
      });

      const until = new Date(Date.now() + 86_400_000); // tomorrow UTC covers "today" in any zone
      const since = ymd(new Date(Date.now() - DAYS_BACK * 86_400_000));
      const range = encodeURIComponent(JSON.stringify({ since, until: ymd(until) }));

      for (const accountId of shown) {
        try {
          const [insights, campaigns] = await Promise.all([
            all<MetaInsight>(
              token,
              `${GRAPH}/act_${accountId}/insights?level=campaign&time_increment=1&time_range=${range}` +
                `&fields=campaign_id,campaign_name,spend,impressions,inline_link_clicks,actions&limit=500`,
            ),
            all<MetaCampaign>(
              token,
              `${GRAPH}/act_${accountId}/campaigns?fields=id,name,effective_status,daily_budget&limit=200`,
            ),
          ]);
          await ctx.runMutation(internal.meta.saveAccountData, {
            accountId,
            since,
            campaigns: campaigns.map((c) => ({
              campaignId: c.id,
              name: c.name ?? c.id,
              status: c.effective_status ?? "UNKNOWN",
              // Meta returns budgets in the currency's smallest unit.
              dailyBudget: c.daily_budget ? Number(c.daily_budget) / 100 : undefined,
            })),
            rows: insights.map((r) => ({
              date: r.date_start,
              campaignId: r.campaign_id ?? "unknown",
              campaignName: r.campaign_name ?? "Unknown campaign",
              spend: Number(r.spend ?? 0),
              impressions: Number(r.impressions ?? 0),
              clicks: Number(r.inline_link_clicks ?? 0),
              leads: leadsOf(r.actions),
            })),
          });
        } catch (err) {
          await ctx.runMutation(internal.meta.saveAccountData, {
            accountId,
            since,
            campaigns: [],
            rows: [],
            error: err instanceof Error ? err.message : "Sync failed",
          });
        }
      }
      await ctx.runMutation(internal.meta.finish, { ok: true });
    } catch (err) {
      await ctx.runMutation(internal.meta.finish, {
        ok: false,
        error: err instanceof Error ? err.message : "Sync failed",
      });
    }
    return null;
  },
});
