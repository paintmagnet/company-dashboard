import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CircleCheck, Minus, RefreshCw, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "../lib/pages";

type Totals = { spend: number; impressions: number; clicks: number; leads: number };
type Day = Totals & { date: string };
type Campaign = Totals & { campaignId: string; name: string; status: string; dailyBudget: number | null };
type Account = {
  accountId: string;
  name: string;
  currency: string;
  timezone: string | null;
  status: number;
  lastSyncAt: number | null;
  lastError: string | null;
  total: Totals;
  days: Day[];
  campaigns: Campaign[];
};

// ---------------------------------------------------------------- dates & formats

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const shift = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const today = () => shift(new Date(), 0);

const RANGES = [
  { key: "today", label: "Today", from: () => today(), to: () => today() },
  { key: "yesterday", label: "Yesterday", from: () => shift(today(), -1), to: () => shift(today(), -1) },
  { key: "7d", label: "Last 7 days", from: () => shift(today(), -6), to: () => today() },
  { key: "14d", label: "Last 14 days", from: () => shift(today(), -13), to: () => today() },
  { key: "30d", label: "Last 30 days", from: () => shift(today(), -29), to: () => today() },
  { key: "month", label: "This month", from: () => new Date(today().getFullYear(), today().getMonth(), 1), to: () => today() },
] as const;

const money = (n: number, currency: string, whole = false) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: whole || n >= 1000 ? 0 : 2 }).format(n);
const num = (n: number) => new Intl.NumberFormat("en-US").format(Math.round(n));
const pct = (n: number) => `${(n * 100).toFixed(2)}%`;
const shortDate = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const longDate = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

const zero = (): Totals => ({ spend: 0, impressions: 0, clicks: 0, leads: 0 });
const sum = (rows: Totals[]): Totals =>
  rows.reduce<Totals>((t, r) => ({ spend: t.spend + r.spend, impressions: t.impressions + r.impressions, clicks: t.clicks + r.clicks, leads: t.leads + r.leads }), zero());
const cpl = (t: Totals) => (t.leads > 0 ? t.spend / t.leads : null);

// Fixed order, never cycled: an account keeps its colour whatever the filter.
const ACCOUNT_HUES = [
  { dot: "bg-[#257de0] dark:bg-[#338ced]", bar: "bg-[#257de0] dark:bg-[#338ced]" },
  { dot: "bg-[#f47230] dark:bg-[#e76624]", bar: "bg-[#f47230] dark:bg-[#e76624]" },
  { dot: "bg-[#00b894] dark:bg-[#00a888]", bar: "bg-[#00b894] dark:bg-[#00a888]" },
  { dot: "bg-[#f2a600] dark:bg-[#d28e05]", bar: "bg-[#f2a600] dark:bg-[#d28e05]" },
  { dot: "bg-[#ee7fac] dark:bg-[#e24d8b]", bar: "bg-[#ee7fac] dark:bg-[#e24d8b]" },
  { dot: "bg-[#008a17] dark:bg-[#0aac23]", bar: "bg-[#008a17] dark:bg-[#0aac23]" },
  { dot: "bg-[#6a4ce2] dark:bg-[#9887ef]", bar: "bg-[#6a4ce2] dark:bg-[#9887ef]" },
  { dot: "bg-[#ec4647] dark:bg-[#eb6263]", bar: "bg-[#ec4647] dark:bg-[#eb6263]" },
];
const OTHER_HUE = { dot: "bg-zinc-400", bar: "bg-zinc-400" };

const ACCOUNT_STATUS: Record<number, string> = { 2: "Disabled by Meta", 3: "Unpaid balance", 7: "Pending review", 9: "In grace period", 101: "Closed" };

// ---------------------------------------------------------------- column chart

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

function Columns({ title, total, days, value, format, fill }: {
  title: string;
  total: string;
  days: Array<{ date: string; v: number | null }>;
  value: string;
  format: (n: number) => string;
  fill: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(480);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const H = 190, L = 44, R = 8, T = 10, B = 24;
  const max = niceMax(Math.max(0, ...days.map((d) => d.v ?? 0)));
  const band = (w - L - R) / Math.max(1, days.length);
  const bw = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const every = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor((w - L - R) / 64))));
  const h = hover !== null ? days[hover] : null;
  return (
    <section className="card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-medium text-zinc-600 dark:text-zinc-300">{title}</h3>
        <span className="text-lg font-semibold tabular-nums">{total}</span>
      </div>
      <div ref={box} className="relative mt-3" onPointerLeave={() => setHover(null)}>
        <svg width={w} height={H} role="img" aria-label={`${title}: ${total} in total`}>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={L} x2={w - R} y1={y(max * f)} y2={y(max * f)} className="stroke-zinc-200 dark:stroke-zinc-800" strokeDasharray={f === 0 ? undefined : "2 4"} />
              <text x={L - 8} y={y(max * f) + 4} textAnchor="end" className="fill-zinc-400 text-[11px] tabular-nums">{format(max * f)}</text>
            </g>
          ))}
          {days.map((d, i) => {
            const x = L + band * i + (band - bw) / 2;
            const top = d.v === null ? y(0) : Math.min(y(d.v), y(0) - (d.v > 0 ? 2 : 0));
            const r = Math.min(4, bw / 2, (y(0) - top) / 2);
            return (
              <g key={d.date}>
                {d.v !== null && d.v > 0 && (
                  <path
                    d={`M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y(0)} Z`}
                    className={`${fill} ${hover !== null && hover !== i ? "opacity-40" : ""}`}
                  />
                )}
                {i % every === 0 && (
                  <text x={L + band * i + band / 2} y={H - 6} textAnchor="middle" className="fill-zinc-400 text-[11px]">{shortDate(d.date)}</text>
                )}
                <rect x={L + band * i} y={T} width={band} height={H - T - B} fill="transparent" onPointerMove={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs shadow-md dark:border-zinc-700 dark:bg-zinc-800"
            style={{ left: Math.min(w - 70, Math.max(70, L + band * hover + band / 2)) }}
          >
            <div className="text-sm font-semibold tabular-nums">{h.v === null ? "No leads" : format(h.v)}</div>
            <div className="text-zinc-500">{value} · {longDate(h.date)}</div>
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- small pieces

function Delta({ now, before, goodWhen }: { now: number | null; before: number | null; goodWhen: "up" | "down" | "neutral" }) {
  if (now === null || before === null || before === 0) return <span className="text-xs text-white/40">no earlier period to compare</span>;
  const change = (now - before) / before;
  const flat = Math.abs(change) < 0.005;
  const good = goodWhen === "neutral" || flat ? null : (change > 0) === (goodWhen === "up");
  const Icon = flat ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${good === null ? "text-white/60" : good ? "text-emerald-300" : "text-red-300"}`}>
      <Icon size={14} /> {flat ? "no change" : `${Math.abs(change * 100).toFixed(0)}% ${change > 0 ? "more" : "less"}`} than the period before
    </span>
  );
}

const th = "px-3 py-2 text-right text-xs font-medium text-zinc-500 first:text-left";
const td = "px-3 py-2.5 text-right tabular-nums first:text-left";

function StatusPill({ status }: { status: string }) {
  const active = status === "ACTIVE";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-zinc-400"}`} />
      {active ? "Active" : status.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}
    </span>
  );
}

// ---------------------------------------------------------------- page

export default function AdsPage({ isOwner }: { isOwner: boolean }) {
  const [rangeKey, setRangeKey] = useState<(typeof RANGES)[number]["key"]>("7d");
  const [only, setOnly] = useState<string | null>(null);
  const range = RANGES.find((r) => r.key === rangeKey)!;
  const from = range.from();
  const to = range.to();
  const span = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;

  const data = useQuery(api.ads.overview, { from: ymd(from), to: ymd(to) });
  const before = useQuery(api.ads.overview, { from: ymd(shift(from, -span)), to: ymd(shift(from, -1)) });
  const todayData = useQuery(api.ads.overview, { from: ymd(today()), to: ymd(today()) });
  const refresh = useMutation(api.ads.refresh);

  const all: Account[] = useMemo(() => data?.accounts ?? [], [data]);
  const hueOf = useMemo(() => {
    const ids = all.map((a) => a.accountId).sort();
    return (id: string) => ACCOUNT_HUES[ids.indexOf(id)] ?? OTHER_HUE;
  }, [all]);

  const header = (
    <header>
      <h1 className="text-2xl font-semibold">Ad accounts</h1>
      <p className="mt-1 text-sm text-zinc-500">What the Meta ads cost and what they brought in.</p>
    </header>
  );
  if (data === undefined) return <div className="space-y-6">{header}<div className="text-sm text-zinc-500">Loading…</div></div>;
  if (!data.connected) {
    return (
      <div className="space-y-6">
        {header}
        <div className="card p-8 text-center">
          <p className="mx-auto max-w-md text-sm text-zinc-500">Meta Ads isn't connected yet, so there are no numbers to show.</p>
          {isOwner && <Link to="/connections" className="btn-primary mt-4">Connect Meta Ads</Link>}
        </div>
      </div>
    );
  }

  // One currency at a time: totals across currencies would be meaningless.
  const byCurrency = new Map<string, number>();
  for (const a of all) byCurrency.set(a.currency, (byCurrency.get(a.currency) ?? 0) + a.total.spend + 0.001);
  const currency = [...byCurrency.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "USD";
  const inCurrency = all.filter((a) => a.currency === currency);
  const picked = inCurrency.filter((a) => only === null || a.accountId === only);
  const pickedIds = new Set(picked.map((a) => a.accountId));
  const prev = (before?.accounts ?? []).filter((a: Account) => pickedIds.has(a.accountId));
  const nowToday = (todayData?.accounts ?? []).filter((a: Account) => pickedIds.has(a.accountId));

  const total = sum(picked.map((a) => a.total));
  const prevTotal = before === undefined ? null : sum(prev.map((a: Account) => a.total));
  const spending = inCurrency.filter((a) => a.total.spend > 0);
  const quiet = all.filter((a) => a.total.spend === 0);

  // Every day of the range, including days with nothing.
  const dayMap = new Map<string, Totals>();
  for (const a of picked) for (const d of a.days) dayMap.set(d.date, sum([dayMap.get(d.date) ?? zero(), d]));
  const days = Array.from({ length: span }, (_, i) => {
    const date = ymd(shift(from, i));
    return { date, ...(dayMap.get(date) ?? zero()) };
  });

  // Budget pacing: what the live campaigns may spend per day against today so far.
  const liveBudget = picked.flatMap((a) => a.campaigns).filter((c) => c.status === "ACTIVE").reduce((t, c) => t + (c.dailyBudget ?? 0), 0);
  const spentToday = sum(nowToday.map((a: Account) => a.total)).spend;

  const campaigns = picked
    .flatMap((a) => a.campaigns.map((c) => ({ ...c, account: a })))
    .sort((x, y) => y.spend - x.spend || Number(y.status === "ACTIVE") - Number(x.status === "ACTIVE"));
  const blended = cpl(total);
  const maxSpend = Math.max(1, ...campaigns.map((c) => c.spend));

  // Things worth a look, worked out from the numbers rather than left to the reader.
  const alerts: string[] = [];
  const wins: string[] = [];
  for (const a of picked) {
    if (ACCOUNT_STATUS[a.status]) alerts.push(`${a.name}: ${ACCOUNT_STATUS[a.status].toLowerCase()}, so its ads cannot run.`);
    if (a.lastError) alerts.push(`${a.name} could not be read from Meta: ${a.lastError}`);
  }
  for (const c of campaigns) {
    const isHiring = /hiring/i.test(c.name);
    if (c.status === "ACTIVE" && c.spend === 0 && span >= 2) alerts.push(`"${c.name}" is switched on but has spent nothing in this period.`);
    if (!isHiring && c.leads === 0 && c.spend >= 20) alerts.push(`"${c.name}" has spent ${money(c.spend, currency)} without a single lead.`);
    const cc = cpl(c);
    if (!isHiring && cc !== null && blended !== null && c.leads >= 3 && cc > blended * 1.5) {
      alerts.push(`"${c.name}" pays ${money(cc, currency)} per lead, well above the ${money(blended, currency)} average.`);
    }
  }
  const withLeads = campaigns.filter((c) => c.leads >= 3).sort((x, y) => cpl(x)! - cpl(y)!);
  if (withLeads[0]) wins.push(`"${withLeads[0].name}" has the cheapest leads: ${money(cpl(withLeads[0])!, currency)} each, ${withLeads[0].leads} so far.`);
  const byCtr = campaigns.filter((c) => c.impressions >= 1000).sort((x, y) => y.clicks / y.impressions - x.clicks / x.impressions);
  if (byCtr[0]) wins.push(`"${byCtr[0].name}" gets the most clicks per view (${pct(byCtr[0].clicks / byCtr[0].impressions)}).`);
  if (prevTotal && prevTotal.leads > 0 && total.leads > prevTotal.leads) wins.push(`${total.leads - prevTotal.leads} more leads than in the ${span} days before.`);
  const prevCpl = prevTotal ? cpl(prevTotal) : null;
  if (blended !== null && prevCpl !== null && blended < prevCpl * 0.95) wins.push(`Leads got cheaper: ${money(blended, currency)} each, down from ${money(prevCpl, currency)}.`);

  const funnel = [
    { label: "Saw an ad", value: total.impressions, tint: "bg-[#257de0]/15 dark:bg-[#338ced]/25", bar: "bg-[#257de0] dark:bg-[#338ced]" },
    { label: "Clicked through", value: total.clicks, tint: "bg-[#f47230]/15 dark:bg-[#e76624]/25", bar: "bg-[#f47230] dark:bg-[#e76624]" },
    { label: "Became a lead", value: total.leads, tint: "bg-[#00b894]/15 dark:bg-[#00a888]/25", bar: "bg-[#00b894] dark:bg-[#00a888]" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {header}
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${data.lastSyncOk === false ? "bg-red-500" : data.lastSyncAt === null ? "bg-amber-500" : "bg-emerald-500"}`} />
            {data.lastSyncOk === false ? "Sync problem" : data.lastSyncAt === null ? "First sync running…" : `Updated ${new Date(data.lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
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

      {/* Filters: period, then which account */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex flex-wrap gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800/70">
          {RANGES.map((r) => (
            <button key={r.key} onClick={() => setRangeKey(r.key)} className={`rounded-lg px-3 py-1.5 text-sm ${rangeKey === r.key ? "bg-white font-medium shadow-sm dark:bg-zinc-950" : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"}`}>
              {r.label}
            </button>
          ))}
        </div>
        {spending.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button onClick={() => setOnly(null)} className={`rounded-full border px-3 py-1 text-sm ${only === null ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900" : "border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"}`}>All accounts</button>
            {spending.map((a) => (
              <button key={a.accountId} onClick={() => setOnly(only === a.accountId ? null : a.accountId)} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm ${only === a.accountId ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900" : "border-zinc-300 text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"}`}>
                <span className={`h-2.5 w-2.5 rounded-full ${hueOf(a.accountId).dot}`} />{a.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* The answer first: what it cost, what it brought, what each lead cost */}
      <section className="overflow-hidden rounded-2xl bg-zinc-900 text-white dark:bg-zinc-950 dark:ring-1 dark:ring-zinc-800">
        <div className="h-1.5 bg-accent" />
        <div className="grid gap-px bg-white/10 md:grid-cols-3">
          {[
            { label: "Spent", value: money(total.spend, currency), now: total.spend, was: prevTotal?.spend ?? null, good: "neutral" as const },
            { label: "Leads", value: num(total.leads), now: total.leads, was: prevTotal?.leads ?? null, good: "up" as const },
            { label: "Cost per lead", value: blended === null ? "–" : money(blended, currency), now: blended, was: prevCpl, good: "down" as const },
          ].map((k) => (
            <div key={k.label} className="bg-zinc-900 p-6 dark:bg-zinc-950">
              <div className="text-sm text-white/60">{k.label}</div>
              <div className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">{k.value}</div>
              <div className="mt-2"><Delta now={k.now} before={k.was} goodWhen={k.good} /></div>
            </div>
          ))}
        </div>
        <div className="grid gap-px border-t border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Link clicks", value: num(total.clicks) },
            { label: "Click-through rate", value: total.impressions > 0 ? pct(total.clicks / total.impressions) : "–" },
            { label: "Cost per 1,000 views", value: total.impressions > 0 ? money((total.spend / total.impressions) * 1000, currency) : "–" },
          ].map((k) => (
            <div key={k.label} className="bg-zinc-900 px-6 py-4 dark:bg-zinc-950">
              <div className="text-xs text-white/50">{k.label}</div>
              <div className="text-lg font-semibold tabular-nums">{k.value}</div>
            </div>
          ))}
          <div className="bg-zinc-900 px-6 py-4 dark:bg-zinc-950">
            <div className="flex items-baseline justify-between text-xs text-white/50">
              <span>Spent today of the daily budget</span>
              <span className="tabular-nums text-white/80">{money(spentToday, currency)} / {liveBudget > 0 ? money(liveBudget, currency, true) : "no budget set"}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-accent" style={{ width: `${liveBudget > 0 ? Math.min(100, (spentToday / liveBudget) * 100) : 0}%` }} />
            </div>
          </div>
        </div>
      </section>

      {/* What needs a look, and what is working */}
      {(alerts.length > 0 || wins.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 dark:border-amber-900/60 dark:bg-amber-950/30">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200"><AlertTriangle size={16} /> Needs a look</h3>
            {alerts.length === 0 ? <p className="mt-2 text-sm text-amber-900/70 dark:text-amber-200/70">Nothing stands out as a problem in this period.</p> : (
              <ul className="mt-2 space-y-2 text-sm text-amber-950 dark:text-amber-100">{alerts.slice(0, 6).map((a) => <li key={a} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />{a}</li>)}</ul>
            )}
          </section>
          <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200"><TrendingUp size={16} /> Working well</h3>
            {wins.length === 0 ? <p className="mt-2 text-sm text-emerald-900/70 dark:text-emerald-200/70">Not enough leads yet in this period to call a winner.</p> : (
              <ul className="mt-2 space-y-2 text-sm text-emerald-950 dark:text-emerald-100">{wins.map((a) => <li key={a} className="flex gap-2"><CircleCheck size={15} className="mt-0.5 shrink-0 text-emerald-600" />{a}</li>)}</ul>
            )}
          </section>
        </div>
      )}

      {/* Day by day */}
      {span > 1 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Columns title="Spend per day" total={money(total.spend, currency)} value="Spent" fill="fill-[#257de0] dark:fill-[#338ced]" format={(n) => money(n, currency, n >= 100)} days={days.map((d) => ({ date: d.date, v: d.spend }))} />
          <Columns title="Leads per day" total={num(total.leads)} value="Leads" fill="fill-[#00b894] dark:fill-[#00a888]" format={(n) => (Number.isInteger(n) ? num(n) : n.toFixed(1))} days={days.map((d) => ({ date: d.date, v: d.leads }))} />
          <Columns title="Cost per lead, each day" total={blended === null ? "–" : money(blended, currency)} value="Per lead" fill="fill-[#6a4ce2] dark:fill-[#9887ef]" format={(n) => money(n, currency, n >= 100)} days={days.map((d) => ({ date: d.date, v: d.leads > 0 ? d.spend / d.leads : null }))} />
        </div>
      )}

      {/* From view to lead */}
      <section className="card p-5">
        <h3 className="text-sm font-medium text-zinc-600 dark:text-zinc-300">From seeing an ad to becoming a lead</h3>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {funnel.map((f, i) => {
            const prevStep = i === 0 ? null : funnel[i - 1].value;
            return (
              <div key={f.label} className={`relative overflow-hidden rounded-xl p-4 ${f.tint}`}>
                <div className={`absolute inset-y-0 left-0 w-1.5 ${f.bar}`} />
                <div className="pl-2">
                  <div className="text-sm text-zinc-600 dark:text-zinc-300">{f.label}</div>
                  <div className="text-2xl font-semibold tabular-nums">{num(f.value)}</div>
                  <div className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                    {prevStep === null ? `${money(total.spend, currency)} spent to reach them` : prevStep > 0 ? `${pct(f.value / prevStep)} of the step before` : "–"}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Accounts side by side */}
      {only === null && spending.length > 1 && (
        <section className="card p-5">
          <h3 className="text-sm font-medium text-zinc-600 dark:text-zinc-300">Where the money went</h3>
          <div className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full">
            {spending.map((a) => <div key={a.accountId} className={hueOf(a.accountId).bar} style={{ width: `${(a.total.spend / Math.max(0.01, total.spend)) * 100}%` }} title={`${a.name}: ${money(a.total.spend, currency)}`} />)}
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {spending.map((a) => (
              <button key={a.accountId} onClick={() => setOnly(a.accountId)} className="rounded-xl border border-zinc-200 p-4 text-left hover:border-zinc-400 dark:border-zinc-800 dark:hover:border-zinc-600">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-sm font-semibold"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${hueOf(a.accountId).dot}`} /><span className="truncate">{a.name}</span></span>
                  <span className="text-xs text-zinc-500 tabular-nums">{((a.total.spend / Math.max(0.01, total.spend)) * 100).toFixed(0)}% of spend</span>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                  <div><dt className="text-xs text-zinc-500">Spent</dt><dd className="font-semibold tabular-nums">{money(a.total.spend, currency)}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Leads</dt><dd className="font-semibold tabular-nums">{num(a.total.leads)}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Per lead</dt><dd className="font-semibold tabular-nums">{cpl(a.total) === null ? "–" : money(cpl(a.total)!, currency)}</dd></div>
                </dl>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Campaigns */}
      <section className="card overflow-hidden">
        <div className="flex items-baseline justify-between px-5 pt-5">
          <h3 className="text-sm font-medium text-zinc-600 dark:text-zinc-300">Campaigns</h3>
          <span className="text-xs text-zinc-400">{campaigns.filter((c) => c.status === "ACTIVE").length} running · {campaigns.length} in this period</span>
        </div>
        {campaigns.length === 0 ? <p className="p-5 text-sm text-zinc-500">No campaign spent anything in this period.</p> : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Campaign</th><th className={th}>Status</th><th className={th}>Budget a day</th><th className={`${th} w-56`}>Spent</th><th className={th}>Leads</th><th className={th}>Per lead</th><th className={th}>Clicks</th><th className={th}>CTR</th></tr></thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {campaigns.map((c) => {
                  const cc = cpl(c);
                  const verdict = cc === null || blended === null || c.leads < 3 ? null : cc <= blended * 0.85 ? "good" : cc >= blended * 1.5 ? "bad" : null;
                  return (
                    <tr key={c.account.accountId + c.campaignId} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                      <td className={`${td} max-w-sm`}>
                        <div className="truncate font-medium" title={c.name}>{c.name}</div>
                        <div className="flex items-center gap-1.5 text-xs text-zinc-500"><span className={`h-2 w-2 rounded-full ${hueOf(c.account.accountId).dot}`} />{c.account.name}</div>
                      </td>
                      <td className={td}><StatusPill status={c.status} /></td>
                      <td className={td}>{c.dailyBudget !== null ? money(c.dailyBudget, currency, true) : "–"}</td>
                      <td className={td}>
                        <div className="flex items-center justify-end gap-2">
                          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"><div className={`h-full rounded-full ${hueOf(c.account.accountId).bar}`} style={{ width: `${(c.spend / maxSpend) * 100}%` }} /></div>
                          <span className="w-20">{money(c.spend, currency)}</span>
                        </div>
                      </td>
                      <td className={td}>{num(c.leads)}</td>
                      <td className={td}>
                        {cc === null ? "–" : (
                          <span className={verdict === "good" ? "rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : verdict === "bad" ? "rounded bg-red-50 px-1.5 py-0.5 font-medium text-red-700 dark:bg-red-950 dark:text-red-300" : ""}>
                            {money(cc, currency)}
                          </span>
                        )}
                      </td>
                      <td className={td}>{num(c.clicks)}</td>
                      <td className={td}>{c.impressions > 0 ? pct(c.clicks / c.impressions) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-zinc-100 px-5 py-3 text-xs text-zinc-400 dark:border-zinc-800">
          Green and red cost per lead means clearly cheaper or dearer than the {blended === null ? "average" : `${money(blended, currency)} average`}, for campaigns with 3 or more leads. Hiring campaigns count applications, not leads, so they show 0 here.
        </p>
      </section>

      {/* Day table: every number in the charts, readable without hovering */}
      {span > 1 && (
        <details className="card p-5">
          <summary className="cursor-pointer text-sm font-medium text-zinc-600 dark:text-zinc-300">The same numbers as a table, day by day</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Day</th><th className={th}>Spent</th><th className={th}>Leads</th><th className={th}>Per lead</th><th className={th}>Clicks</th><th className={th}>Views</th></tr></thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {[...days].reverse().map((d) => (
                  <tr key={d.date}><td className={td}>{longDate(d.date)}</td><td className={td}>{money(d.spend, currency)}</td><td className={td}>{num(d.leads)}</td><td className={td}>{d.leads > 0 ? money(d.spend / d.leads, currency) : "–"}</td><td className={td}>{num(d.clicks)}</td><td className={td}>{num(d.impressions)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {quiet.length > 0 && (
        <p className="text-xs text-zinc-400">
          No spend in this period: {quiet.map((a) => `${a.name}${ACCOUNT_STATUS[a.status] ? ` (${ACCOUNT_STATUS[a.status].toLowerCase()})` : ""}`).join(", ")}.
          {isOwner && <> Hide accounts you don't use on the <Link to="/connections" className="underline">Connections</Link> page.</>}
        </p>
      )}
      {byCurrency.size > 1 && <p className="text-xs text-zinc-400">Showing {currency} accounts only. Accounts in other currencies are left out of these totals.</p>}
    </div>
  );
}
