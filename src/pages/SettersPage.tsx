import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, CircleCheck, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import { Columns } from "../components/Columns";
import { PeriodPicker, SyncDot } from "../components/PeriodPicker";
import { errorMessage } from "../lib/pages";
import { PERIODS, dayLabel, duration, num, share, shift, today as todayDate, ymd, type PeriodKey } from "../lib/period";

type DayRow = { day: string; who: string; name: string; dials: number; connected: number; conversations: number; talkSeconds: number; inbound: number };
type Disc = { key: string; name: string; business: string | null; day: string; outcome: "show" | "noshow" | "pending"; closed: boolean; setter: string };

// Fixed order, never cycled: a person keeps their colour whatever the period.
const HUES = [
  { bar: "bg-[#257de0] dark:bg-[#338ced]", tint: "bg-[#257de0]/10 dark:bg-[#338ced]/15", cell: "37,125,224" },
  { bar: "bg-[#f47230] dark:bg-[#e76624]", tint: "bg-[#f47230]/10 dark:bg-[#e76624]/15", cell: "244,114,48" },
  { bar: "bg-[#00b894] dark:bg-[#00a888]", tint: "bg-[#00b894]/10 dark:bg-[#00a888]/15", cell: "0,184,148" },
  { bar: "bg-[#6a4ce2] dark:bg-[#9887ef]", tint: "bg-[#6a4ce2]/10 dark:bg-[#9887ef]/15", cell: "106,76,226" },
  { bar: "bg-[#ee7fac] dark:bg-[#e24d8b]", tint: "bg-[#ee7fac]/10 dark:bg-[#e24d8b]/15", cell: "238,127,172" },
  { bar: "bg-[#f2a600] dark:bg-[#d28e05]", tint: "bg-[#f2a600]/10 dark:bg-[#d28e05]/15", cell: "242,166,0" },
];
const OTHER = { bar: "bg-zinc-400", tint: "bg-zinc-100 dark:bg-zinc-800", cell: "113,113,122" };

const add = (rows: DayRow[]) => rows.reduce((t, r) => ({ dials: t.dials + r.dials, connected: t.connected + r.connected, conversations: t.conversations + r.conversations, talkSeconds: t.talkSeconds + r.talkSeconds, inbound: t.inbound + r.inbound }), { dials: 0, connected: 0, conversations: 0, talkSeconds: 0, inbound: 0 });
const isWeekday = (d: string) => { const n = new Date(d + "T12:00:00").getDay(); return n >= 1 && n <= 5; };

export default function SettersPage({ isOwner }: { isOwner: boolean }) {
  const [periodKey, setPeriodKey] = useState<PeriodKey>("7d");
  const period = PERIODS.find((p) => p.key === periodKey)!;
  const from = period.from();
  const to = period.to();
  const span = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  const data = useQuery(api.calls.overview, { from: ymd(from), to: ymd(to) });
  const before = useQuery(api.calls.overview, { from: ymd(shift(from, -span)), to: ymd(shift(from, -1)) });
  const refresh = useMutation(api.calls.refresh);

  const header = (
    <header>
      <h1 className="text-2xl font-semibold">B2B setting</h1>
      <p className="mt-1 text-sm text-zinc-500">How much the phones are being worked, and what the booked calls turned into.</p>
    </header>
  );
  if (data === undefined) return <div className="space-y-6">{header}<div className="text-sm text-zinc-500">Loading…</div></div>;
  const problem = data.error && (
    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
      The call log could not be read{data.days.length > 0 ? ", so these numbers may be out of date" : ""}. {data.error}
      {isOwner && <> <Link to="/connections" className="underline">Open Connections</Link>.</>}
    </div>
  );
  if (!data.connected || (data.days.length === 0 && data.discovery.length === 0 && (data.lastSyncAt === null || data.error))) {
    return (
      <div className="space-y-6">
        {header}
        {problem || (
          <div className="card p-8 text-center">
            <p className="mx-auto max-w-md text-sm text-zinc-500">
              {data.connected ? "The first read of the GoHighLevel call log is running. This page fills in within a few minutes." : "This page counts calls from the Paint Magnet GoHighLevel account, which isn't connected yet."}
            </p>
            {isOwner && !data.connected && <Link to="/connections" className="btn-primary mt-4">Connect GoHighLevel</Link>}
          </div>
        )}
      </div>
    );
  }

  const rows: DayRow[] = data.days;
  const discovery: Disc[] = data.discovery;
  const total = add(rows);
  const prev = before ? add(before.days) : null;
  const days = Array.from({ length: span }, (_, i) => ymd(shift(from, i)));
  const byDay = (pick: (r: DayRow) => number) => { const m = new Map<string, number>(); for (const r of rows) m.set(r.day, (m.get(r.day) ?? 0) + pick(r)); return days.map((d) => ({ date: d, v: m.get(d) ?? 0 })); };

  const ids = [...new Set(rows.map((r) => r.who))].sort();
  const hueOf = (who: string) => HUES[ids.indexOf(who)] ?? OTHER;
  const people = ids.map((who) => {
    const mine = rows.filter((r) => r.who === who);
    return { who, name: mine[0].name, ...add(mine), activeDays: mine.filter((r) => r.dials > 0).length, byDay: new Map(mine.map((r) => [r.day, r])) };
  }).filter((p) => p.dials > 0).sort((a, b) => b.dials - a.dials);
  const maxDials = Math.max(1, ...people.map((p) => p.dials));
  const maxCell = Math.max(1, ...rows.map((r) => r.dials));

  const held = discovery.filter((c) => c.outcome !== "pending");
  const shows = discovery.filter((c) => c.outcome === "show").length;
  const setters = [...new Set(discovery.map((c) => c.setter))].map((s) => {
    const mine = discovery.filter((c) => c.setter === s);
    const done = mine.filter((c) => c.outcome !== "pending").length;
    return { name: s, booked: mine.length, shows: mine.filter((c) => c.outcome === "show").length, noShows: mine.filter((c) => c.outcome === "noshow").length, closes: mine.filter((c) => c.closed).length, done };
  }).sort((a, b) => b.booked - a.booked);

  const alerts: string[] = [];
  const wins: string[] = [];
  const today = ymd(todayDate());
  const silent = days.filter((d) => isWeekday(d) && d < today && !rows.some((r) => r.day === d && r.dials > 0));
  if (silent.length > 0) alerts.push(`No outbound calls on ${silent.length === 1 ? dayLabel(silent[0]) : `${silent.length} weekdays (${silent.slice(0, 3).map(dayLabel).join(", ")}${silent.length > 3 ? "…" : ""})`}.`);
  if (total.dials >= 50 && total.connected / total.dials < 0.08) alerts.push(`Only ${share(total.connected, total.dials)} of dials turned into a call of 30 seconds or more. Worth checking the numbers being called from and the time of day.`);
  if (prev && prev.dials >= 20 && total.dials < prev.dials * 0.7) alerts.push(`${num(total.dials)} dials, down from ${num(prev.dials)} in the ${span} days before.`);
  if (held.length >= 4 && (held.length - shows) / held.length >= 0.5) alerts.push(`${held.length - shows} of ${held.length} discovery calls with an outcome were no-shows.`);
  if (prev && prev.dials >= 20 && total.dials > prev.dials * 1.2) wins.push(`${num(total.dials)} dials, up from ${num(prev.dials)} in the ${span} days before.`);
  if (prev && prev.conversations > 0 && total.conversations > prev.conversations) wins.push(`${total.conversations - prev.conversations} more conversations of 2 minutes or longer than the period before.`);
  const best = byDay((r) => r.dials).sort((a, b) => b.v - a.v)[0];
  if (best && best.v > 0 && span > 1) wins.push(`Busiest day: ${dayLabel(best.date)} with ${num(best.v)} dials.`);
  if (discovery.length > 0 && total.dials > 0) wins.push(`${discovery.length} discovery ${discovery.length === 1 ? "call" : "calls"} scheduled in this period: one for every ${num(total.dials / discovery.length)} dials.`);

  const change = (now: number, was: number | undefined) => (was === undefined || was === 0 ? null : Math.round(((now - was) / was) * 100));
  const whole = (n: number) => (Number.isInteger(n) ? num(n) : n.toFixed(1));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {header}
        <SyncDot at={data.lastSyncAt} ok={!data.error} onRefresh={() => refresh({}).then(() => toast.success("Reading the call log again")).catch((e) => toast.error(errorMessage(e)))} />
      </div>
      {problem}
      <PeriodPicker value={periodKey} onChange={setPeriodKey} />

      <section className="overflow-hidden rounded-2xl bg-zinc-900 text-white dark:bg-zinc-950 dark:ring-1 dark:ring-zinc-800">
        <div className="h-1.5 bg-accent" />
        <div className="grid gap-px bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Dials", value: num(total.dials), note: "outbound calls placed", d: change(total.dials, prev?.dials) },
            { label: "Connected", value: num(total.connected), note: `30 seconds or longer · ${share(total.connected, total.dials)} of dials`, d: change(total.connected, prev?.connected) },
            { label: "Conversations", value: num(total.conversations), note: `2 minutes or longer · ${share(total.conversations, total.dials)} of dials`, d: change(total.conversations, prev?.conversations) },
            { label: "Time on the phone", value: duration(total.talkSeconds), note: `${num(total.inbound)} inbound calls on top`, d: change(total.talkSeconds, prev?.talkSeconds) },
          ].map((k) => (
            <div key={k.label} className="bg-zinc-900 p-6 dark:bg-zinc-950">
              <div className="text-sm text-white/60">{k.label}</div>
              <div className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">{k.value}</div>
              <div className="mt-1 text-xs text-white/50">{k.note}</div>
              <div className={`mt-2 text-xs font-medium ${k.d === null ? "text-white/40" : k.d >= 0 ? "text-emerald-300" : "text-red-300"}`}>
                {k.d === null ? "no earlier period to compare" : k.d === 0 ? "same as the period before" : `${Math.abs(k.d)}% ${k.d > 0 ? "more" : "less"} than the period before`}
              </div>
            </div>
          ))}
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

      {/* Who made the calls */}
      <section>
        <h3 className="text-sm font-medium text-zinc-600 dark:text-zinc-300">Who made the calls</h3>
        <p className="mt-0.5 text-xs text-zinc-500">GoHighLevel's own dialer records the person. Calls placed through Project Blue arrive without one, so they are counted together.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {people.map((p) => {
            const hue = hueOf(p.who);
            return (
              <div key={p.who} className={`relative overflow-hidden rounded-xl p-4 ${hue.tint}`}>
                <div className={`absolute inset-y-0 left-0 w-1.5 ${hue.bar}`} />
                <div className="pl-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="truncate font-semibold">{p.name}</div>
                    <div className="shrink-0 text-xs text-zinc-600 dark:text-zinc-400">{p.activeDays} {p.activeDays === 1 ? "day" : "days"} on the phone</div>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2"><span className="text-3xl font-semibold tabular-nums">{num(p.dials)}</span><span className="text-sm text-zinc-600 dark:text-zinc-400">dials{p.activeDays > 0 ? ` · ${num(p.dials / p.activeDays)} a day` : ""}</span></div>
                  <div className="mt-2 h-2 rounded-full bg-white/70 dark:bg-black/30"><div className={`h-full rounded-full ${hue.bar}`} style={{ width: `${Math.max(2, (p.dials / maxDials) * 100)}%` }} /></div>
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                    <div><dt className="text-xs text-zinc-600 dark:text-zinc-400">Connected</dt><dd className="font-semibold tabular-nums">{num(p.connected)} <span className="text-xs font-normal text-zinc-500">{share(p.connected, p.dials)}</span></dd></div>
                    <div><dt className="text-xs text-zinc-600 dark:text-zinc-400">2 min+</dt><dd className="font-semibold tabular-nums">{num(p.conversations)}</dd></div>
                    <div><dt className="text-xs text-zinc-600 dark:text-zinc-400">On the phone</dt><dd className="font-semibold tabular-nums">{duration(p.talkSeconds)}</dd></div>
                  </dl>
                </div>
              </div>
            );
          })}
          {people.length === 0 && <div className="card p-5 text-sm text-zinc-500">No calls in this period.</div>}
        </div>
      </section>

      {span > 1 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Columns title="Dials per day" total={num(total.dials)} value="Dials" fill="fill-[#257de0] dark:fill-[#338ced]" format={whole} days={byDay((r) => r.dials)} />
          <Columns title="Conversations per day (2 min+)" total={num(total.conversations)} value="Conversations" fill="fill-[#00b894] dark:fill-[#00a888]" format={whole} days={byDay((r) => r.conversations)} />
          <Columns title="Minutes on the phone per day" total={duration(total.talkSeconds)} value="Minutes" fill="fill-[#6a4ce2] dark:fill-[#9887ef]" format={(n) => num(n)} days={byDay((r) => r.talkSeconds / 60)} />
        </div>
      )}

      {/* Day by day, person by person: darker means more dials */}
      {span > 1 && people.length > 0 && (
        <section className="card overflow-hidden">
          <h3 className="px-5 pt-5 text-sm font-medium text-zinc-600 dark:text-zinc-300">Dials by person and day</h3>
          <div className="overflow-x-auto px-5 pb-5">
            <table className="mt-3 border-separate border-spacing-1 text-xs">
              <thead><tr><th />{days.map((d) => <th key={d} className="min-w-9 font-normal text-zinc-500">{new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "narrow" })}<br />{+d.slice(8)}</th>)}</tr></thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.who}>
                    <th className="whitespace-nowrap pr-3 text-left text-sm font-medium">{p.name}</th>
                    {days.map((d) => {
                      const r = p.byDay.get(d);
                      const n = r?.dials ?? 0;
                      return (
                        <td key={d} title={`${p.name}, ${dayLabel(d)}: ${n} dials${r ? `, ${r.connected} connected, ${duration(r.talkSeconds)} on the phone` : ""}`}
                          className={`h-9 rounded-md text-center tabular-nums ${n === 0 ? "bg-zinc-100 text-zinc-400 dark:bg-zinc-800" : n / maxCell > 0.55 ? "text-white" : ""}`}
                          style={n > 0 ? { backgroundColor: `rgba(${hueOf(p.who).cell},${0.18 + 0.82 * (n / maxCell)})` } : undefined}>
                          {n || "·"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card overflow-hidden">
        <h3 className="px-5 pt-5 text-sm font-medium text-zinc-600 dark:text-zinc-300">What the booked discovery calls turned into</h3>
        <p className="px-5 text-xs text-zinc-500">From the “Discovery Calls Booked” tab of the Sales Calls sheet, by the day the call was scheduled for. Names are as typed in the Setter column.</p>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-sm">
            <thead><tr className="border-b border-zinc-200 dark:border-zinc-800">{["Setter", "Booked", "Showed", "No-show", "Not marked", "Show rate", "Closed"].map((h) => <th key={h} className="px-5 py-2 text-right text-xs font-medium text-zinc-500 first:text-left">{h}</th>)}</tr></thead>
            <tbody>
              {setters.length === 0 && <tr><td colSpan={7} className="px-5 py-4 text-zinc-500">No discovery calls in this period, or the Google Sheets connection isn't set up yet.</td></tr>}
              {setters.map((s) => (
                <tr key={s.name} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                  <td className="px-5 py-2.5 font-medium">{s.name}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{s.booked}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{s.shows}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{s.noShows}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums text-zinc-500">{s.booked - s.done}</td>
                  <td className={`px-5 py-2.5 text-right font-medium tabular-nums ${s.done < 3 ? "text-zinc-500" : s.shows / s.done >= 0.5 ? "text-emerald-600" : "text-red-600"}`}>{share(s.shows, s.done)}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{s.closes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
