import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, ChevronRight, CircleCheck, FileText, Minus, Plug } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { useStableQuery } from "../lib/useStableQuery";
import { Columns } from "../components/Columns";
import { PeriodPicker } from "../components/PeriodPicker";
import { preset, duration, money, num, share, shift, ymd, type Range } from "../lib/period";

const CATEGORY: Record<string, string> = { discovery: "Discovery call", intro: "Intro call", followup: "Follow-up call", interview: "Interview", onboarding: "Onboarding", callback: "Call back", other: "Call" };

function Delta({ now, was, goodWhen }: { now: number | null; was: number | null; goodWhen: "up" | "down" | "neutral" }) {
  if (now === null || was === null || was === 0) return <span className="text-xs text-slate-500">no earlier period to compare</span>;
  const change = (now - was) / was;
  const flat = Math.abs(change) < 0.005;
  const good = goodWhen === "neutral" || flat ? null : (change > 0) === (goodWhen === "up");
  const Icon = flat ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${good === null ? "text-slate-500" : good ? "text-emerald-600" : "text-red-600"}`}>
      <Icon size={14} />{flat ? "same as the period before" : `${Math.abs(change * 100).toFixed(0)}% ${change > 0 ? "more" : "less"} than the period before`}
    </span>
  );
}

function Head({ title, hint, to }: { title: string; hint?: string; to?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="accent-bar" />
      <div className="min-w-0 flex-1"><h2 className="text-base font-semibold">{title}</h2>{hint && <p className="text-xs text-slate-500">{hint}</p>}</div>
      {to && <Link to={to} className="hue-text inline-flex shrink-0 items-center gap-0.5 text-sm font-medium hover:underline">Open<ChevronRight size={15} /></Link>}
    </div>
  );
}

function Off({ children, to, isOwner }: { children: React.ReactNode; to: string; isOwner: boolean }) {
  return <p className="mt-4 rounded-xl border border-dashed border-zinc-300 p-4 text-sm text-slate-500 dark:border-zinc-700">{children}{isOwner && <> <Link to={to} className="hue-text font-medium underline">Connect it</Link>.</>}</p>;
}

export default function OverviewPage({ isOwner, firstName }: { isOwner: boolean; firstName: string }) {
  const [range, setRange] = useState<Range>(() => preset("7d"));
  const [nowMs] = useState(() => Math.floor(Date.now() / 300_000) * 300_000);
  const from = range.from;
  const to = range.to;
  const span = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  const { data: d, stale } = useStableQuery(api.overview.summary, {
    from: ymd(from), to: ymd(to), prevFrom: ymd(shift(from, -span)), prevTo: ymd(shift(from, -1)),
    fromMs: from.getTime(), toMs: shift(to, 1).getTime() - 1, nowMs,
  });

  const header = (
    <header>
      <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
      <p className="mt-1 text-slate-500">Hi {firstName}. Ads, sales, phones and hiring in one look.</p>
    </header>
  );
  if (d === undefined) return <div className="space-y-6">{header}<div className="text-sm text-slate-500">Loading…</div></div>;

  const cur = d.ads.currency;
  const cpl = d.ads.leads > 0 ? d.ads.spend / d.ads.leads : null;
  const prevCpl = d.ads.prevLeads > 0 ? d.ads.prevSpend / d.ads.prevLeads : null;
  const days = Array.from({ length: span }, (_, i) => ymd(shift(from, i)));
  const adDay = new Map<string, { spend: number; leads: number }>(d.ads.days.map((x: { date: string; spend: number; leads: number }) => [x.date, x]));
  const dialDay = new Map<string, number>(d.phone.days.map((x: { date: string; dials: number }) => [x.date, x.dials]));
  const whole = (n: number) => (Number.isInteger(n) ? num(n) : n.toFixed(1));
  const na = "–";

  const tiles = [
    { label: "Ad spend", value: d.ads.connected ? money(d.ads.spend, cur) : na, note: "Meta ads, hiring campaigns left out", now: d.ads.spend, was: d.ads.prevSpend, good: "neutral" as const, on: d.ads.connected },
    { label: "Leads from ads", value: d.ads.connected ? num(d.ads.leads) : na, note: "as counted by Meta", now: d.ads.leads, was: d.ads.prevLeads, good: "up" as const, on: d.ads.connected },
    { label: "Cost per lead", value: cpl === null ? na : money(cpl, cur), note: "spend divided by leads", now: cpl, was: prevCpl, good: "down" as const, on: d.ads.connected },
    { label: "Dials", value: d.phone.connected ? num(d.phone.dials) : na, note: `${num(d.phone.conversations)} conversations of 2 min+ · ${duration(d.phone.talkSeconds)} on the phone`, now: d.phone.dials, was: d.phone.prevDials, good: "up" as const, on: d.phone.connected },
  ];

  const steps = [
    { label: "Leads", n: d.sales.leads, cls: "hue-s1" },
    { label: "Intro calls booked", n: d.sales.intro, cls: "hue-s2" },
    { label: "Discovery calls", n: d.sales.discovery, cls: "hue-s3" },
    { label: "Showed up", n: d.sales.shows, cls: "hue-s4" },
    { label: "Closed", n: d.sales.closes, cls: "hue-s5" },
  ];
  const top = Math.max(1, ...steps.map((s) => s.n));
  const heldOutcome = d.sales.shows + d.sales.noShows;

  // Things worth acting on, worked out from the numbers.
  const alerts: string[] = [];
  const wins: string[] = [];
  if (d.ads.connected && !d.ads.ok) alerts.push("Meta could not be reached on the last sync, so the ad numbers may be out of date.");
  if (d.phone.error) alerts.push(`The call log could not be read. ${d.phone.error}`);
  if (d.sales.connected && !d.sales.ok) alerts.push("The sales sheets could not be read on the last try.");
  if (d.ads.connected && d.ads.spend >= 20 && d.ads.leads === 0) alerts.push(`${money(d.ads.spend, cur)} spent on ads without a single lead in this period.`);
  if (cpl !== null && prevCpl !== null && cpl > prevCpl * 1.25) alerts.push(`Leads got more expensive: ${money(cpl, cur)} each, up from ${money(prevCpl, cur)}.`);
  if (heldOutcome >= 4 && d.sales.noShows / heldOutcome >= 0.5) alerts.push(`${d.sales.noShows} of ${heldOutcome} discovery calls with an outcome were no-shows.`);
  if (d.phone.connected && d.phone.prevDials >= 20 && d.phone.dials < d.phone.prevDials * 0.7) alerts.push(`${num(d.phone.dials)} dials, down from ${num(d.phone.prevDials)} in the period before.`);
  const noBrief = d.calendar.upcoming.filter((u: { category: string; hasBrief: boolean }) => ["discovery", "followup"].includes(u.category) && !u.hasBrief).length;
  if (noBrief > 0) alerts.push(`${noBrief} upcoming sales ${noBrief === 1 ? "call has" : "calls have"} no call brief yet${d.missing.claude ? " (no Claude API key is saved, so briefs are off)" : ""}.`);
  if (d.hiring.waiting >= 15) alerts.push(`${d.hiring.waiting} applicants are still waiting for a first look.`);
  if (cpl !== null && prevCpl !== null && cpl < prevCpl * 0.9) wins.push(`Leads got cheaper: ${money(cpl, cur)} each, down from ${money(prevCpl, cur)}.`);
  if (d.ads.prevLeads > 0 && d.ads.leads > d.ads.prevLeads) wins.push(`${d.ads.leads - d.ads.prevLeads} more leads than in the period before.`);
  if (d.sales.closes > 0) wins.push(`${d.sales.closes} closed ${d.sales.closes === 1 ? "deal" : "deals"} in this period.`);
  if (d.phone.prevDials >= 20 && d.phone.dials > d.phone.prevDials * 1.2) wins.push(`${num(d.phone.dials)} dials, up from ${num(d.phone.prevDials)}.`);
  if (d.hiring.hired > 0) wins.push(`${d.hiring.hired} ${d.hiring.hired === 1 ? "person" : "people"} hired through the pipeline.`);

  const todo = [
    d.missing.agencyGhl && "the Paint Magnet GoHighLevel account (calendar and call log)",
    d.missing.meta && "Meta Ads (spend and leads)",
    d.missing.google && "Google Sheets (B2B sales and Hiring)",
    d.missing.claude && "a Claude API key (call briefs and applicant scores)",
    d.missing.clientGhl && "a client's GoHighLevel account (Clients calendar)",
  ].filter((x): x is string => typeof x === "string");

  const when = (ms: number) => {
    const t = new Date(ms);
    const dayDiff = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() - shift(new Date(nowMs), 0).getTime()) / 86_400_000);
    const dayText = dayDiff === 0 ? "Today" : dayDiff === 1 ? "Tomorrow" : t.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    return { dayText, time: t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) };
  };

  return (
    <div className={`space-y-6 transition-opacity duration-150 ${stale ? "opacity-75" : ""}`} aria-busy={stale}>
      <div className="flex flex-wrap items-end justify-between gap-4">{header}<PeriodPicker value={range} onChange={setRange} /></div>

      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((k) => (
          <div key={k.label} className="card p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-zinc-300"><span className="hue-fill hue-glow h-2.5 w-2.5 rounded-full" />{k.label}</div>
            <div className="mt-1 text-5xl font-extrabold tracking-tight tabular-nums">{k.value}</div>
            <div className="mt-1 text-xs text-slate-500">{k.on ? k.note : "not connected yet"}</div>
            {k.on && <div className="mt-2"><Delta now={k.now} was={k.was} goodWhen={k.good} /></div>}
          </div>
        ))}
      </div>

      {(alerts.length > 0 || wins.length > 0) && (
        <div className={`grid gap-5 ${alerts.length > 0 && wins.length > 0 ? "lg:grid-cols-2" : ""}`}>
          {alerts.length > 0 && (
          <section className="rounded-[22px] border border-amber-200 bg-amber-50 p-5 dark:border-amber-900/60 dark:bg-amber-950/30">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200"><AlertTriangle size={16} />Needs a look</h2>
            {alerts.length === 0 ? <p className="mt-2 text-sm text-amber-900/80 dark:text-amber-200/70">Nothing stands out as a problem in this period.</p> : (
              <ul className="mt-2 space-y-2 text-sm text-amber-950 dark:text-amber-100">{alerts.map((x) => <li key={x} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />{x}</li>)}</ul>
            )}
          </section>
          )}
          {wins.length > 0 && (
          <section className="rounded-[22px] border border-emerald-200 bg-emerald-50 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200"><CircleCheck size={16} />Working well</h2>
            {wins.length === 0 ? <p className="mt-2 text-sm text-emerald-900/80 dark:text-emerald-200/70">Nothing to call a win yet in this period.</p> : (
              <ul className="mt-2 space-y-2 text-sm text-emerald-950 dark:text-emerald-100">{wins.map((x) => <li key={x} className="flex gap-2"><CircleCheck size={15} className="mt-0.5 shrink-0 text-emerald-600" />{x}</li>)}</ul>
            )}
          </section>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-6">
          <Head title="From lead to signed client" hint="From the Leads and Sales Calls sheets" to="/sales" />
          {!d.sales.connected ? <Off to="/connections" isOwner={isOwner}>Google Sheets isn't connected yet, so the pipeline can't be shown.</Off> : !d.sales.synced ? <p className="mt-4 text-sm text-slate-500">The first read of the sheets is running.</p> : (
            <>
              <ol className="mt-5 space-y-3">
                {steps.map((s, i) => (
                  <li key={s.label} className="grid grid-cols-[9.5rem_1fr_5.5rem] items-center gap-3">
                    <span className="text-sm text-slate-600 dark:text-zinc-300">{s.label}</span>
                    <div className="h-6 rounded-md bg-zinc-100 dark:bg-zinc-800"><div className={`h-full rounded-md ${s.cls}`} style={{ width: `${Math.max(s.n > 0 ? 2 : 0, (s.n / top) * 100)}%` }} /></div>
                    <span className="text-right"><b className="text-lg tabular-nums">{num(s.n)}</b>{i > 0 && steps[i - 1].n > 0 && <span className="ml-1.5 text-xs text-slate-500">{share(s.n, steps[i - 1].n)}</span>}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-xs text-slate-500">Show rate {share(d.sales.shows, heldOutcome)} ({d.sales.shows} of {heldOutcome} calls with an outcome). Percentages compare each step with the one above.</p>
            </>
          )}
        </section>

        <section className="card p-6">
          <Head title="Coming up" hint="Agency calls in the next 7 days" to="/agency-calendar" />
          {!d.calendar.connected ? <Off to="/connections" isOwner={isOwner}>The Paint Magnet GoHighLevel account isn't connected yet.</Off> : d.calendar.upcoming.length === 0 ? <p className="mt-4 text-sm text-slate-500">Nothing booked for the next 7 days.</p> : (
            <ul className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800">
              {d.calendar.upcoming.map((u: { ghlId: string; startTime: number; category: string; who: string; company: string | null; hasBrief: boolean }) => {
                const w = when(u.startTime);
                return (
                  <li key={u.ghlId} className="flex items-center gap-3 py-2.5">
                    <div className="hue-soft w-24 shrink-0 rounded-xl px-2 py-1.5 text-center text-xs"><div className="font-semibold">{w.dayText}</div><div className="text-slate-500">{w.time}</div></div>
                    <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{u.who}</div><div className="truncate text-xs text-slate-500">{[CATEGORY[u.category] ?? "Call", u.company].filter(Boolean).join(" · ")}</div></div>
                    {u.hasBrief && <span className="hue-soft hue-text inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs font-medium"><FileText size={12} />Brief ready</span>}
                  </li>
                );
              })}
            </ul>
          )}
          {d.calendar.connected && d.calendar.salesCalls > 0 && <p className="mt-3 text-xs text-slate-500">In this period: {d.calendar.salesCalls} sales calls on the calendar, {d.calendar.showed} marked showed, {d.calendar.noShow} no-show.</p>}
        </section>
      </div>

      {span > 1 && (d.ads.connected || d.phone.connected) && (
        <div className="grid gap-5 lg:grid-cols-3">
          {d.ads.connected && <Columns title="Ad spend per day" total={money(d.ads.spend, cur)} value="Spent" fill="fill-hue-1" format={(n) => money(n, cur, n >= 100)} days={days.map((x) => ({ date: x, v: adDay.get(x)?.spend ?? 0 }))} />}
          {d.ads.connected && <Columns title="Leads per day" total={num(d.ads.leads)} value="Leads" fill="fill-hue-2" format={whole} days={days.map((x) => ({ date: x, v: adDay.get(x)?.leads ?? 0 }))} />}
          {d.phone.connected && <Columns title="Dials per day" total={num(d.phone.dials)} value="Dials" fill="fill-hue-3" format={whole} days={days.map((x) => ({ date: x, v: dialDay.get(x) ?? 0 }))} />}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-6">
          <Head title="Hiring" hint="Applications from the role sheets" to="/hiring" />
          {!d.hiring.connected ? <Off to="/connections" isOwner={isOwner}>Google Sheets isn't connected yet, so there are no applicants to show.</Off> : (
            <>
              <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[["Applicants", d.hiring.total], ["New in this period", d.hiring.fresh], ["Waiting for a look", d.hiring.waiting], ["In interviews", d.hiring.interviews]].map(([label, n]) => (
                  <div key={label as string}><dt className="text-xs text-slate-500">{label}</dt><dd className="text-3xl font-bold tabular-nums">{num(n as number)}</dd></div>
                ))}
              </dl>
              {d.hiring.roles.length > 0 && (
                <ul className="mt-5 space-y-2.5">
                  {d.hiring.roles.map((r: { role: string; count: number }) => (
                    <li key={r.role} className="grid grid-cols-[9.5rem_1fr_3rem] items-center gap-3 text-sm"><span className="truncate text-slate-600 dark:text-zinc-300">{r.role}</span><div className="h-2.5 rounded-full bg-zinc-100 dark:bg-zinc-800"><div className="hue-fill h-full rounded-full" style={{ width: `${(r.count / Math.max(1, d.hiring.roles[0].count)) * 100}%` }} /></div><b className="text-right tabular-nums">{r.count}</b></li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section className="card p-6">
          <Head title="Phones" hint="From the GoHighLevel call log" to="/setters" />
          {!d.phone.connected ? <Off to="/connections" isOwner={isOwner}>The Paint Magnet GoHighLevel account isn't connected yet.</Off> : (
            <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-5">
              {[["Dials", num(d.phone.dials), "outbound calls placed"], ["Connected", num(d.phone.answered), `30 seconds or longer · ${share(d.phone.answered, d.phone.dials)} of dials`], ["Conversations", num(d.phone.conversations), "2 minutes or longer"], ["On the phone", duration(d.phone.talkSeconds), "talk time, inbound included"]].map(([label, value, note]) => (
                <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="text-3xl font-bold tabular-nums">{value}</dd><dd className="text-xs text-slate-500">{note}</dd></div>
              ))}
            </dl>
          )}
          {isOwner && todo.length > 0 && (
            <div className="mt-6 rounded-xl border border-dashed border-zinc-300 p-4 dark:border-zinc-700">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><Plug size={15} />Still to connect</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-zinc-300">{todo.map((x) => <li key={x}>{x}</li>)}</ul>
              <Link to="/connections" className="btn-primary mt-3">Open Connections</Link>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
