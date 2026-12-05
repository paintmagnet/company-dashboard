import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, CircleCheck, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import { Columns } from "../components/Columns";
import { PeriodPicker, SyncDot } from "../components/PeriodPicker";
import { errorMessage } from "../lib/pages";
import { PERIODS, clock, dayLabel, money, num, share, shift, today, ymd, type PeriodKey } from "../lib/period";

type Call = {
  key: string; name: string; business: string | null; revenue: string | null; location: string | null;
  bookedDay: string | null; day: string; time: string | null; outcome: "show" | "noshow" | "pending"; closed: boolean;
  setter: string | null; campaign: string | null;
};

// Smallest shops first, the order the lead form offers them in.
const BANDS = ["0 to $10k/mo", "$10k - 25k/mo", "$25k - 50k/mo", "$50k - 100k/mo", "$100k+/mo"];
const bandRank = (b: string) => (BANDS.indexOf(b) < 0 ? 99 : BANDS.indexOf(b));

const STEPS = [
  { key: "leads", label: "Leads", note: "filled in the form", bar: "bg-[#257de0] dark:bg-[#338ced]" },
  { key: "intro", label: "Intro calls booked", note: "booked in this period", bar: "bg-[#f47230] dark:bg-[#e76624]" },
  { key: "discovery", label: "Discovery calls", note: "scheduled in this period", bar: "bg-[#6a4ce2] dark:bg-[#9887ef]" },
  { key: "shows", label: "Showed up", note: "marked Show", bar: "bg-[#00b894] dark:bg-[#00a888]" },
  { key: "closes", label: "Closed", note: "marked Closed", bar: "bg-[#008a17] dark:bg-[#0aac23]" },
] as const;

function Outcome({ c, past }: { c: Call; past: boolean }) {
  const [text, cls] = c.closed
    ? ["Closed", "bg-emerald-600 text-white"]
    : c.outcome === "show"
      ? ["Showed", "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"]
      : c.outcome === "noshow"
        ? ["No-show", "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"]
        : past
          ? ["Not marked", "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300"]
          : ["Upcoming", "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{text}</span>;
}

function Bars({ title, rows, hint }: { title: string; hint?: string; rows: Array<{ label: string; value: number; extra?: string; bar: string }> }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="card p-5">
      <h3 className="text-sm font-medium text-zinc-600 dark:text-zinc-300">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-zinc-500">{hint}</p>}
      {rows.length === 0 ? <p className="mt-3 text-sm text-zinc-500">Nothing in this period.</p> : (
        <ul className="mt-3 space-y-2.5">
          {rows.map((r) => (
            <li key={r.label} title={`${r.label}: ${r.value}`}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate">{r.label}</span>
                <span className="shrink-0 tabular-nums"><span className="font-semibold">{num(r.value)}</span>{r.extra && <span className="ml-2 text-xs text-zinc-500">{r.extra}</span>}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-zinc-100 dark:bg-zinc-800"><div className={`h-full rounded-full ${r.bar}`} style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function SalesPage({ isOwner }: { isOwner: boolean }) {
  const [periodKey, setPeriodKey] = useState<PeriodKey>("30d");
  const period = PERIODS.find((p) => p.key === periodKey)!;
  const from = period.from();
  const to = period.to();
  const span = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  const data = useQuery(api.b2b.overview, { from: ymd(from), to: ymd(to) });
  // Calls already on the books for the next two weeks, whatever period is picked.
  const ahead = useQuery(api.b2b.overview, { from: ymd(today()), to: ymd(shift(today(), 14)) });
  const refresh = useMutation(api.b2b.refresh);

  const header = (
    <header>
      <h1 className="text-2xl font-semibold">B2B sales</h1>
      <p className="mt-1 text-sm text-zinc-500">From ad spend to a signed painting contractor, step by step.</p>
    </header>
  );
  if (data === undefined) return <div className="space-y-6">{header}<div className="text-sm text-zinc-500">Loading…</div></div>;
  if (!data.connected || (data.lastSyncAt === null && data.leads.length === 0)) {
    return (
      <div className="space-y-6">
        {header}
        <div className="card p-8 text-center">
          <p className="mx-auto max-w-md text-sm text-zinc-500">
            {data.connected
              ? "The first read of the Leads and Sales Calls sheets is running. This page fills in within a few minutes."
              : "This page reads the “Paint Magnet - Leads” and “Paint Magnet - Sales Calls” sheets. Google Sheets isn't connected yet, so there is nothing to show."}
          </p>
          {isOwner && !data.connected && <Link to="/connections" className="btn-primary mt-4">Connect Google Sheets</Link>}
        </div>
      </div>
    );
  }

  const now = ymd(today());
  const currency = data.currency;
  const spend = data.spend.reduce((t: number, d: { spend: number }) => t + d.spend, 0);
  const discovery: Call[] = data.discovery;
  const held = discovery.filter((c) => c.outcome !== "pending");
  const counts = {
    leads: data.leads.length,
    intro: data.intro.length,
    discovery: discovery.length,
    shows: discovery.filter((c) => c.outcome === "show").length,
    closes: discovery.filter((c) => c.closed).length,
  };
  const noShows = discovery.filter((c) => c.outcome === "noshow").length;
  const unmarked = discovery.filter((c) => c.outcome === "pending" && c.day < now);
  const cost = (n: number) => (currency && n > 0 && spend > 0 ? money(spend / n, currency) : null);
  const top = Math.max(1, counts.leads, counts.intro);

  // Insights
  const alerts: string[] = [];
  const wins: string[] = [];
  if (data.ok === false) alerts.push(`The sheets could not be read on the last try, so this may be out of date. ${data.error ?? ""}`);
  if (unmarked.length > 0) alerts.push(`${unmarked.length} past discovery ${unmarked.length === 1 ? "call has" : "calls have"} no Show or No-Show in the sheet (${unmarked.slice(0, 3).map((c) => c.name).join(", ")}${unmarked.length > 3 ? "…" : ""}). Show rate and close rate leave them out.`);
  if (held.length >= 4 && noShows / held.length >= 0.5) alerts.push(`${noShows} of ${held.length} discovery calls with an outcome were no-shows (${share(noShows, held.length)}). Confirmation calls or texts the day before are the usual fix.`);
  if (counts.leads >= 20 && counts.intro / counts.leads < 0.3) alerts.push(`Only ${share(counts.intro, counts.leads)} of leads got an intro call booked.`);
  const small = data.leads.filter((l: { revenue: string | null }) => l.revenue === BANDS[0]).length;
  if (counts.leads >= 20 && small / counts.leads >= 0.6) alerts.push(`${share(small, counts.leads)} of leads say they make under $10k a month. The ads are pulling mostly very small shops.`);
  if (counts.closes > 0) wins.push(`${counts.closes} closed${cost(counts.closes) ? ` at ${cost(counts.closes)} of ad spend each` : ""}: ${discovery.filter((c) => c.closed).map((c) => c.business ?? c.name).join(", ")}.`);
  if (held.length >= 3 && counts.shows / held.length >= 0.6) wins.push(`${share(counts.shows, held.length)} of discovery calls with an outcome showed up.`);
  if (cost(counts.leads) && counts.leads >= 10) wins.push(`${num(counts.leads)} leads at ${cost(counts.leads)} each.`);
  const upcoming = ((ahead?.discovery ?? []) as Call[]).filter((c) => c.outcome === "pending").sort((a, b) => (a.day + (a.time ?? "")).localeCompare(b.day + (b.time ?? "")));
  if (upcoming.length > 0) wins.push(`${upcoming.length} discovery ${upcoming.length === 1 ? "call" : "calls"} on the books for the next two weeks.`);

  // Breakdowns
  const tally = <T,>(rows: T[], keyOf: (r: T) => string | null) => {
    const m = new Map<string, number>();
    for (const r of rows) { const k = keyOf(r) ?? "Not recorded"; m.set(k, (m.get(k) ?? 0) + 1); }
    return m;
  };
  const leadBands = tally(data.leads, (l: { revenue: string | null }) => l.revenue);
  const discBands = tally(discovery, (c) => c.revenue);
  const bands = [...leadBands.keys()].sort((a, b) => bandRank(a) - bandRank(b));
  const campaigns = [...tally(data.leads, (l: { campaign: string | null }) => l.campaign)].sort((a, b) => b[1] - a[1]);
  const ads = [...tally(data.leads, (l: { ad: string | null }) => l.ad)].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const setters = [...new Set(discovery.map((c) => c.setter ?? "Not recorded"))].map((s) => {
    const mine = discovery.filter((c) => (c.setter ?? "Not recorded") === s);
    const done = mine.filter((c) => c.outcome !== "pending");
    return { name: s, booked: mine.length, shows: mine.filter((c) => c.outcome === "show").length, noShows: mine.filter((c) => c.outcome === "noshow").length, closes: mine.filter((c) => c.closed).length, done: done.length };
  }).sort((a, b) => b.booked - a.booked);

  const days = Array.from({ length: span }, (_, i) => ymd(shift(from, i)));
  const perDay = (rows: Array<{ day: string }>) => { const m = new Map<string, number>(); for (const r of rows) m.set(r.day, (m.get(r.day) ?? 0) + 1); return days.map((d) => ({ date: d, v: m.get(d) ?? 0 })); };
  const introByBooked = data.intro.map((c: Call) => ({ day: c.bookedDay ?? c.day }));
  const recent = [...discovery].sort((a, b) => (b.day + (b.time ?? "")).localeCompare(a.day + (a.time ?? "")));
  const whole = (n: number) => (Number.isInteger(n) ? num(n) : n.toFixed(1));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {header}
        <SyncDot at={data.lastSyncAt} ok={data.ok !== false} onRefresh={() => refresh({}).then(() => toast.success("Reading the sheets again")).catch((e) => toast.error(errorMessage(e)))} />
      </div>
      <PeriodPicker value={periodKey} onChange={setPeriodKey} />

      {/* The pipeline: each step as wide as its count, with what it cost to get there */}
      <section className="overflow-hidden rounded-2xl bg-zinc-900 text-white dark:bg-zinc-950 dark:ring-1 dark:ring-zinc-800">
        <div className="h-1.5 bg-accent" />
        <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,15rem)_1fr]">
          <div>
            <div className="text-sm text-white/60">Ad spend behind it</div>
            <div className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">{currency ? money(spend, currency) : "–"}</div>
            <p className="mt-2 text-xs leading-relaxed text-white/50">
              {currency ? "Every Meta campaign except the hiring ones, same days." : "No ad spend in this period, or the accounts use different currencies."}
            </p>
            <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/10 pt-4">
              <div><div className="text-xs text-white/50">Show rate</div><div className="text-2xl font-semibold tabular-nums">{share(counts.shows, held.length)}</div><div className="text-[11px] text-white/40">{counts.shows} of {held.length} with an outcome</div></div>
              <div><div className="text-xs text-white/50">Close rate</div><div className="text-2xl font-semibold tabular-nums">{share(counts.closes, counts.shows)}</div><div className="text-[11px] text-white/40">{counts.closes} of {counts.shows} that showed</div></div>
            </div>
          </div>
          <ol className="space-y-2">
            {STEPS.map((s, i) => {
              const n = counts[s.key];
              const before = i === 0 ? null : counts[STEPS[i - 1].key];
              const c = cost(n);
              return (
                <li key={s.key} className="grid grid-cols-[9.5rem_1fr] items-center gap-3 sm:grid-cols-[11rem_1fr_9rem]">
                  <div><div className="text-sm font-medium">{s.label}</div><div className="text-[11px] text-white/40">{s.note}</div></div>
                  <div className="flex h-9 items-center gap-3 rounded-lg bg-white/5 pr-3">
                    <div className={`h-full rounded-lg ${s.bar}`} style={{ width: `${Math.max(1.5, (n / top) * 82)}%` }} />
                    <span className="text-lg font-semibold tabular-nums">{num(n)}</span>
                  </div>
                  <div className="col-span-2 -mt-1 text-xs text-white/60 sm:col-span-1 sm:mt-0 sm:text-right">
                    {c && <span className="font-medium text-white/90">{c} each</span>}
                    {before !== null && before > 0 && <span className="ml-2 sm:ml-0 sm:block">{share(n, before)} of the step before</span>}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {(alerts.length > 0 || wins.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 dark:border-amber-900/60 dark:bg-amber-950/30">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200"><AlertTriangle size={16} /> Needs a look</h3>
            {alerts.length === 0 ? <p className="mt-2 text-sm text-amber-900/70 dark:text-amber-200/70">Nothing stands out as a problem in this period.</p> : (
              <ul className="mt-2 space-y-2 text-sm text-amber-950 dark:text-amber-100">{alerts.map((a) => <li key={a} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />{a}</li>)}</ul>
            )}
          </section>
          <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200"><TrendingUp size={16} /> Working well</h3>
            {wins.length === 0 ? <p className="mt-2 text-sm text-emerald-900/70 dark:text-emerald-200/70">Nothing to call a win yet in this period.</p> : (
              <ul className="mt-2 space-y-2 text-sm text-emerald-950 dark:text-emerald-100">{wins.map((a) => <li key={a} className="flex gap-2"><CircleCheck size={15} className="mt-0.5 shrink-0 text-emerald-600" />{a}</li>)}</ul>
            )}
          </section>
        </div>
      )}

      {span > 1 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Columns title="Leads per day" total={num(counts.leads)} value="Leads" fill="fill-[#257de0] dark:fill-[#338ced]" format={whole} days={perDay(data.leads)} />
          <Columns title="Intro calls booked per day" total={num(counts.intro)} value="Booked" fill="fill-[#f47230] dark:fill-[#e76624]" format={whole} days={perDay(introByBooked)} />
          <Columns title="Discovery calls per day" total={num(counts.discovery)} value="Scheduled" fill="fill-[#6a4ce2] dark:fill-[#9887ef]" format={whole} days={perDay(discovery)} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Bars title="Leads by monthly revenue" hint="What the lead said on the form; right-hand number is how many reached a discovery call." rows={bands.map((b) => ({ label: b, value: leadBands.get(b)!, extra: `${discBands.get(b) ?? 0} discovery`, bar: "bg-[#257de0] dark:bg-[#338ced]" }))} />
        <Bars title="Leads by campaign" rows={campaigns.map(([label, value]) => ({ label, value, extra: share(value, counts.leads), bar: "bg-[#f47230] dark:bg-[#e76624]" }))} />
        <Bars title="Leads by ad" hint="Top six." rows={ads.map(([label, value]) => ({ label, value, extra: share(value, counts.leads), bar: "bg-[#00b894] dark:bg-[#00a888]" }))} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <section className="card p-5">
          <h3 className="text-sm font-medium text-zinc-600 dark:text-zinc-300">On the books, next two weeks</h3>
          {upcoming.length === 0 ? <p className="mt-3 text-sm text-zinc-500">No discovery calls scheduled in the sheet.</p> : (
            <ul className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
              {upcoming.map((c) => (
                <li key={c.key} className="flex items-center gap-3 py-2.5">
                  <div className="w-24 shrink-0 rounded-lg bg-[#6a4ce2]/10 px-2 py-1 text-center text-xs dark:bg-[#9887ef]/15">
                    <div className="font-semibold">{dayLabel(c.day)}</div><div className="text-zinc-500">{clock(c.time)}</div>
                  </div>
                  <div className="min-w-0 text-sm"><div className="truncate font-medium">{c.name}</div><div className="truncate text-xs text-zinc-500">{[c.business, c.revenue, c.setter && `set by ${c.setter}`].filter(Boolean).join(" · ")}</div></div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card overflow-hidden">
          <h3 className="px-5 pt-5 text-sm font-medium text-zinc-600 dark:text-zinc-300">Who set the discovery calls</h3>
          <div className="overflow-x-auto">
            <table className="mt-2 w-full text-sm">
              <thead><tr className="border-b border-zinc-200 dark:border-zinc-800">{["Setter", "Booked", "Showed", "No-show", "Show rate", "Closed"].map((h) => <th key={h} className="px-5 py-2 text-right text-xs font-medium text-zinc-500 first:text-left">{h}</th>)}</tr></thead>
              <tbody>
                {setters.length === 0 && <tr><td colSpan={6} className="px-5 py-4 text-zinc-500">No discovery calls in this period.</td></tr>}
                {setters.map((s) => (
                  <tr key={s.name} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                    <td className="px-5 py-2.5 font-medium">{s.name}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.booked}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.shows}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.noShows}</td>
                    <td className={`px-5 py-2.5 text-right font-medium tabular-nums ${s.done < 3 ? "text-zinc-500" : s.shows / s.done >= 0.5 ? "text-emerald-600" : "text-red-600"}`}>{share(s.shows, s.done)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.closes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card overflow-hidden">
        <h3 className="px-5 pt-5 text-sm font-medium text-zinc-600 dark:text-zinc-300">Discovery calls in this period</h3>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-sm">
            <thead><tr className="border-b border-zinc-200 dark:border-zinc-800">{["When", "Owner", "Business", "Revenue", "Setter", "Outcome"].map((h) => <th key={h} className="px-5 py-2 text-left text-xs font-medium text-zinc-500">{h}</th>)}</tr></thead>
            <tbody>
              {recent.length === 0 && <tr><td colSpan={6} className="px-5 py-4 text-zinc-500">No discovery calls in this period.</td></tr>}
              {recent.map((c) => (
                <tr key={c.key} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                  <td className="whitespace-nowrap px-5 py-2.5 tabular-nums">{dayLabel(c.day)} <span className="text-zinc-500">{clock(c.time)}</span></td>
                  <td className="px-5 py-2.5 font-medium">{c.name}</td>
                  <td className="px-5 py-2.5 text-zinc-600 dark:text-zinc-300">{c.business ?? "–"}</td>
                  <td className="whitespace-nowrap px-5 py-2.5 text-zinc-600 dark:text-zinc-300">{c.revenue ?? "–"}</td>
                  <td className="px-5 py-2.5 text-zinc-600 dark:text-zinc-300">{c.setter ?? "–"}</td>
                  <td className="px-5 py-2.5"><Outcome c={c} past={c.day < now} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
