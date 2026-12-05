import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "../lib/pages";

type Totals = { spend: number; impressions: number; clicks: number; leads: number };
type Account = {
  accountId: string;
  name: string;
  currency: string;
  timezone: string | null;
  status: number;
  lastSyncAt: number | null;
  lastError: string | null;
  total: Totals;
  days: Array<Totals & { date: string }>;
  campaigns: Array<Totals & { campaignId: string; name: string; status: string; dailyBudget: number | null }>;
};

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };

const RANGES = [
  { key: "today", label: "Today", from: () => new Date(), to: () => new Date() },
  { key: "yesterday", label: "Yesterday", from: () => daysAgo(1), to: () => daysAgo(1) },
  { key: "7d", label: "Last 7 days", from: () => daysAgo(6), to: () => new Date() },
  { key: "30d", label: "Last 30 days", from: () => daysAgo(29), to: () => new Date() },
  { key: "month", label: "This month", from: () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); }, to: () => new Date() },
] as const;

const ACCOUNT_STATUS: Record<number, string> = { 2: "Disabled", 3: "Unsettled (unpaid balance)", 7: "Pending review", 9: "In grace period", 101: "Closed" };

const money = (n: number, currency: string) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: n >= 1000 ? 0 : 2 }).format(n);
const num = (n: number) => new Intl.NumberFormat().format(Math.round(n));
const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

function metrics(t: Totals, currency: string) {
  return [
    { label: "Spend", value: money(t.spend, currency) },
    { label: "Leads", value: num(t.leads) },
    { label: "Cost per lead", value: t.leads > 0 ? money(t.spend / t.leads, currency) : "–" },
    { label: "Link clicks", value: num(t.clicks) },
    { label: "CTR (link)", value: t.impressions > 0 ? pct(t.clicks / t.impressions) : "–" },
    { label: "CPM", value: t.impressions > 0 ? money((t.spend / t.impressions) * 1000, currency) : "–" },
  ];
}

function Metrics({ t, currency, big }: { t: Totals; currency: string; big?: boolean }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
      {metrics(t, currency).map((m) => (
        <div key={m.label}>
          <dt className="text-xs text-zinc-500">{m.label}</dt>
          <dd className={`${big ? "text-2xl" : "text-lg"} font-semibold`}>{m.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const th = "px-3 py-2 text-right text-xs font-medium text-zinc-500 first:text-left";
const td = "px-3 py-2 text-right first:text-left";

function AccountCard({ a }: { a: Account }) {
  const [tab, setTab] = useState<"campaigns" | "days" | null>("campaigns");
  const bad = ACCOUNT_STATUS[a.status];
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">
          {a.name} <span className="ml-1 text-xs font-normal text-zinc-400">{a.currency} · act_{a.accountId}</span>
        </h2>
        {bad && <span className="rounded bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950 dark:text-red-300">{bad}</span>}
      </div>
      {a.lastError ? (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          This account could not be read, so its numbers may be out of date. {a.lastError}
        </p>
      ) : a.lastSyncAt === null ? (
        <p className="mt-3 text-sm text-zinc-500">First sync running…</p>
      ) : null}
      <div className="mt-4"><Metrics t={a.total} currency={a.currency} /></div>

      <div className="mt-4 flex gap-4 border-t border-zinc-100 pt-3 text-sm dark:border-zinc-800">
        {(["campaigns", "days"] as const).map((k) => (
          <button key={k} className="inline-flex items-center gap-1 text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white" onClick={() => setTab(tab === k ? null : k)}>
            {tab === k ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            {k === "campaigns" ? `Campaigns (${a.campaigns.length})` : `By day (${a.days.length})`}
          </button>
        ))}
      </div>

      {tab === "campaigns" && (
        a.campaigns.length === 0 ? <p className="mt-3 text-sm text-zinc-500">No campaigns spent in this period.</p> : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Campaign</th><th className={th}>Status</th><th className={th}>Budget/day</th><th className={th}>Spend</th><th className={th}>Leads</th><th className={th}>Cost/lead</th><th className={th}>Clicks</th><th className={th}>CTR</th></tr></thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {a.campaigns.map((c) => (
                  <tr key={c.campaignId}>
                    <td className={`${td} max-w-xs truncate`} title={c.name}>{c.name}</td>
                    <td className={td}>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${c.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"}`}>
                        {c.status === "ACTIVE" ? "Active" : c.status.replace(/_/g, " ").toLowerCase()}
                      </span>
                    </td>
                    <td className={td}>{c.dailyBudget !== null ? money(c.dailyBudget, a.currency) : "–"}</td>
                    <td className={td}>{money(c.spend, a.currency)}</td>
                    <td className={td}>{num(c.leads)}</td>
                    <td className={td}>{c.leads > 0 ? money(c.spend / c.leads, a.currency) : "–"}</td>
                    <td className={td}>{num(c.clicks)}</td>
                    <td className={td}>{c.impressions > 0 ? pct(c.clicks / c.impressions) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {tab === "days" && (
        a.days.length === 0 ? <p className="mt-3 text-sm text-zinc-500">No spend in this period.</p> : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Day</th><th className={th}>Spend</th><th className={th}>Leads</th><th className={th}>Cost/lead</th><th className={th}>Clicks</th><th className={th}>Impressions</th></tr></thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {[...a.days].reverse().map((d) => (
                  <tr key={d.date}>
                    <td className={td}>{new Date(d.date + "T12:00:00").toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}</td>
                    <td className={td}>{money(d.spend, a.currency)}</td>
                    <td className={td}>{num(d.leads)}</td>
                    <td className={td}>{d.leads > 0 ? money(d.spend / d.leads, a.currency) : "–"}</td>
                    <td className={td}>{num(d.clicks)}</td>
                    <td className={td}>{num(d.impressions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </section>
  );
}

export default function AdsPage({ isOwner }: { isOwner: boolean }) {
  const [rangeKey, setRangeKey] = useState<(typeof RANGES)[number]["key"]>("7d");
  const range = RANGES.find((r) => r.key === rangeKey)!;
  const data = useQuery(api.ads.overview, { from: ymd(range.from()), to: ymd(range.to()) });
  const refresh = useMutation(api.ads.refresh);

  const header = (
    <header>
      <h1 className="text-2xl font-semibold">Ad accounts</h1>
      <p className="mt-1 text-sm text-zinc-500">Spend, leads and costs from Meta Ads, per account and campaign.</p>
    </header>
  );
  if (data === undefined) return <div className="space-y-6">{header}<div className="text-sm text-zinc-500">Loading…</div></div>;

  if (!data.connected) {
    return (
      <div className="space-y-6">
        {header}
        <div className="card p-8 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Not connected yet
          </span>
          <p className="mx-auto mt-4 max-w-md text-sm text-zinc-500">Meta Ads isn't connected yet, so there are no numbers to show.</p>
          {isOwner && <Link to="/connections" className="btn-primary mt-4">Connect Meta Ads</Link>}
        </div>
      </div>
    );
  }

  const accounts: Account[] = data.accounts;
  const currencies = [...new Set(accounts.map((a) => a.currency))];
  const totalFor = (currency: string) =>
    accounts.filter((a) => a.currency === currency).reduce<Totals>(
      (t, a) => ({ spend: t.spend + a.total.spend, impressions: t.impressions + a.total.impressions, clicks: t.clicks + a.total.clicks, leads: t.leads + a.total.leads }),
      { spend: 0, impressions: 0, clicks: 0, leads: 0 },
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {header}
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${data.lastSyncOk === false ? "bg-red-500" : data.lastSyncAt === null ? "bg-amber-500" : "bg-emerald-500"}`} />
            {data.lastSyncOk === false ? "Sync problem" : data.lastSyncAt === null ? "First sync running…" : `Synced ${new Date(data.lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
          </span>
          <button className="btn !px-2 !py-1 text-xs" onClick={() => refresh({}).then(() => toast.success("Refreshing from Meta")).catch((e) => toast.error(errorMessage(e)))}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {data.lastSyncOk === false && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          Meta could not be reached, so these numbers may be out of date. {data.lastError}
          {isOwner && <> <Link to="/connections" className="underline">Check the connection</Link>.</>}
        </div>
      )}

      <div className="card flex flex-wrap items-center gap-2 p-3">
        {RANGES.map((r) => (
          <button key={r.key} onClick={() => setRangeKey(r.key)} className={`rounded-lg px-3 py-1.5 text-sm ${rangeKey === r.key ? "bg-zinc-900 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"}`}>
            {r.label}
          </button>
        ))}
        <span className="ml-auto text-xs text-zinc-400">Meta keeps updating a day's numbers for a while. Each account's days follow its own time zone.</span>
      </div>

      {accounts.length === 0 ? (
        <div className="card p-8 text-center text-sm text-zinc-500">
          No ad accounts are switched on yet.{isOwner && <> Choose which to show on the <Link to="/connections" className="underline">Connections</Link> page.</>}
        </div>
      ) : (
        <>
          {accounts.length > 1 && currencies.map((c) => (
            <section key={c} className="card border-accent/60 p-5">
              <h2 className="mb-3 text-sm font-medium text-zinc-500">All accounts{currencies.length > 1 ? ` in ${c}` : ""} · {range.label.toLowerCase()}</h2>
              <Metrics t={totalFor(c)} currency={c} big />
            </section>
          ))}
          {accounts.map((a) => <AccountCard key={a.accountId} a={a} />)}
        </>
      )}
    </div>
  );
}
