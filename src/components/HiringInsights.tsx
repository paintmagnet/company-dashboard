import { useState } from "react";
import { Columns } from "./Columns";

// A quick read of who is applying: where from, how they found us, what they
// expect to earn, how they rate themselves on the tools, and the flow per day.

type Applicant = {
  submittedAt: number | null; phone: string | null; location: string | null; heardFrom: string | null;
  wantsToEarn: string | null; earnsNow: string | null; worksEst: string | null; videoUrl: string | null;
  skills: Array<{ label: string; level: string }>; answers: Array<{ q: string; a: string }>; stage: string;
};

// Calling codes of the countries applicants usually come from; the rest fall back to the location text.
const CODES: Array<[string, string]> = [
  ["63", "Philippines"], ["20", "Egypt"], ["92", "Pakistan"], ["91", "India"], ["234", "Nigeria"], ["254", "Kenya"], ["27", "South Africa"],
  ["212", "Morocco"], ["216", "Tunisia"], ["962", "Jordan"], ["961", "Lebanon"], ["880", "Bangladesh"], ["94", "Sri Lanka"], ["62", "Indonesia"],
  ["60", "Malaysia"], ["84", "Vietnam"], ["52", "Mexico"], ["57", "Colombia"], ["54", "Argentina"], ["55", "Brazil"], ["58", "Venezuela"],
  ["51", "Peru"], ["233", "Ghana"], ["256", "Uganda"], ["44", "United Kingdom"], ["1", "US / Canada"], ["421", "Slovakia"], ["420", "Czechia"],
  ["381", "Serbia"], ["380", "Ukraine"], ["48", "Poland"], ["40", "Romania"], ["90", "Turkey"],
];
const NAMES = [...new Set(CODES.map(([, n]) => n)), "Canada", "United States", "USA"];

function countryOf(a: { phone: string | null; location: string | null }): string {
  const digits = a.phone?.match(/^\s*(?:\(?\+|00)\s*(\d{1,3})/)?.[1];
  if (digits) {
    const hit = CODES.filter(([c]) => digits.startsWith(c)).sort((x, y) => y[0].length - x[0].length)[0];
    if (hit) return hit[1];
  }
  const loc = (a.location ?? "").toLowerCase();
  const named = NAMES.find((n) => loc.includes(n.toLowerCase()));
  if (named) return named === "USA" || named === "United States" || named === "Canada" ? "US / Canada" : named;
  const tail = a.location?.split(",").pop()?.trim();
  return tail && tail.length > 1 ? tail.replace(/\b\w/g, (c) => c.toUpperCase()) : "Unknown";
}

function amount(s: string | null): number | null {
  const m = s?.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]) * (/\dk\b/i.test(s ?? "") ? 1000 : 1);
  return n >= 50 && n <= 20000 ? n : null; // hourly rates and typos would skew it
}
const median = (xs: number[]) => { if (xs.length === 0) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const yes = (s: string | null) => /^\s*(yes|yeah|yep|sure|of course|absolutely|definitely)/i.test(s ?? "");
const pct = (n: number, d: number) => (d === 0 ? "–" : `${Math.round((n / d) * 100)}%`);
const usd = (n: number | null) => (n === null ? "–" : `$${Math.round(n).toLocaleString("en-US")}`);

function tally(values: string[], top = 6): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  const sorted = [...m].sort((a, b) => b[1] - a[1]);
  if (sorted.length <= top) return sorted;
  const rest = sorted.slice(top - 1).reduce((t, [, n]) => t + n, 0);
  return [...sorted.slice(0, top - 1), ["Other", rest]];
}

function Bars({ title, rows, total, note }: { title: string; rows: Array<[string, number]>; total: number; note?: string }) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return (
    <section className="card p-5">
      <h3 className="flex items-center gap-3 text-base font-semibold"><span className="accent-bar" />{title}</h3>
      {note && <p className="mt-0.5 text-xs text-slate-500">{note}</p>}
      {rows.length === 0 ? <p className="mt-3 text-sm text-slate-500">No answers yet.</p> : (
        <ul className="mt-4 space-y-3">
          {rows.map(([label, n]) => (
            <li key={label} title={`${label}: ${n}`}>
              <div className="flex items-baseline justify-between gap-3 text-sm"><span className="truncate">{label}</span><span className="shrink-0 tabular-nums"><b>{pct(n, total)}</b><span className="ml-1.5 text-xs text-slate-500">{n}</span></span></div>
              <div className="mt-1 h-2 rounded-full bg-zinc-100 dark:bg-zinc-800"><div className="hue-fill h-full rounded-full" style={{ width: `${Math.max(3, (n / max) * 100)}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const PAY_BANDS: Array<[string, number, number]> = [["Under $400", 0, 400], ["$400 – 699", 400, 700], ["$700 – 999", 700, 1000], ["$1,000 – 1,499", 1000, 1500], ["$1,500 – 2,499", 1500, 2500], ["$2,500 and up", 2500, Infinity]];

export function HiringInsights({ rows, days = 30 }: { rows: Applicant[]; days?: number }) {
  const [nowMs] = useState(() => Date.now());
  const n = rows.length;
  if (n === 0) return null;
  const now = new Date(nowMs);
  const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  const perDay = new Map<string, number>();
  for (const a of rows) if (a.submittedAt !== null && a.submittedAt >= start.getTime()) { const k = dayKey(new Date(a.submittedAt)); perDay.set(k, (perDay.get(k) ?? 0) + 1); }
  const series = Array.from({ length: days }, (_, i) => { const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i); return { date: dayKey(d), v: perDay.get(dayKey(d)) ?? 0 }; });
  const week = now.getTime() - 7 * 86_400_000;
  const thisWeek = rows.filter((a) => (a.submittedAt ?? 0) >= week).length;
  const lastWeek = rows.filter((a) => (a.submittedAt ?? 0) >= week - 7 * 86_400_000 && (a.submittedAt ?? 0) < week).length;

  const wants = rows.map((a) => amount(a.wantsToEarn)).filter((x): x is number => x !== null);
  const earns = rows.map((a) => amount(a.earnsNow)).filter((x): x is number => x !== null);
  const est = rows.filter((a) => a.worksEst !== null);
  const task = rows.map((a) => a.answers.find((x) => /test task/i.test(x.q))?.a ?? null).filter((x): x is string => x !== null);
  const reviewed = rows.filter((a) => a.stage !== "new");
  const passed = reviewed.filter((a) => !["rejected", "backup"].includes(a.stage));

  // Tools: share of applicants who say they are very experienced, per tool.
  const tools = new Map<string, { strong: number; any: number; total: number }>();
  for (const a of rows) for (const s of a.skills) {
    const t = tools.get(s.label) ?? { strong: 0, any: 0, total: 0 };
    t.total++;
    if (/very|expert|advanced/i.test(s.level)) t.strong++;
    if (!/^\s*(no|none|never)\b|no experience/i.test(s.level)) t.any++;
    tools.set(s.label, t);
  }
  const toolRows = [...tools].sort((a, b) => b[1].strong / b[1].total - a[1].strong / a[1].total);

  const tiles = [
    { label: "Applied in the last 7 days", value: String(thisWeek), note: lastWeek === 0 ? "none the week before" : `${thisWeek >= lastWeek ? "up" : "down"} from ${lastWeek} the week before` },
    { label: "Want to earn (median)", value: usd(median(wants)), note: earns.length ? `earn ${usd(median(earns))} now (median)` : `per month, from ${wants.length} answers` },
    { label: "Sent an intro video", value: pct(rows.filter((a) => a.videoUrl).length, n), note: `${rows.filter((a) => a.videoUrl).length} of ${n}` },
    { label: "Can work US Eastern hours", value: pct(est.filter((a) => yes(a.worksEst)).length, est.length), note: `of ${est.length} who answered` },
    task.length > 0
      ? { label: "Willing to do a test task", value: pct(task.filter((t) => yes(t)).length, task.length), note: `of ${task.length} who answered` }
      : { label: "Passed the first look", value: pct(passed.length, reviewed.length), note: reviewed.length ? `${passed.length} of ${reviewed.length} reviewed` : "nobody reviewed yet" },
  ];

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.label} className="card p-5">
            <div className="text-sm font-medium text-slate-600 dark:text-zinc-300">{t.label}</div>
            <div className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{t.value}</div>
            <div className="mt-0.5 text-xs text-slate-500">{t.note}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <Columns title={`Applications per day, last ${days} days`} total={String(series.reduce((t, d) => t + d.v, 0))} value="Applications" fill="fill-hue-1" format={(x) => String(Math.round(x))} days={series} />
        <Bars title="Where they're from" note="From the phone number's country code, else the location they typed." rows={tally(rows.map(countryOf))} total={n} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3 [&>*]:min-w-0">
        <Bars title="How they found us" rows={tally(rows.map((a) => a.heardFrom?.trim() || "Not answered").map((s) => s.charAt(0).toUpperCase() + s.slice(1)))} total={n} />
        <Bars title="Monthly pay they want" note={`${wants.length} of ${n} gave a usable number.`} rows={PAY_BANDS.map(([label, lo, hi]) => [label, wants.filter((w) => w >= lo && w < hi).length] as [string, number]).filter(([, c]) => c > 0)} total={wants.length} />
        <section className="card p-5">
          <h3 className="flex items-center gap-3 text-base font-semibold"><span className="accent-bar" />Tools, as they rate themselves</h3>
          <p className="mt-0.5 text-xs text-slate-500">Dark: very experienced. Light: some experience.</p>
          {toolRows.length === 0 ? <p className="mt-3 text-sm text-slate-500">This role's form asks no tool questions.</p> : (
            <ul className="mt-4 space-y-3">
              {toolRows.map(([label, t]) => (
                <li key={label} title={`${label}: ${t.strong} very experienced, ${t.any - t.strong} some, ${t.total - t.any} none`}>
                  <div className="flex items-baseline justify-between gap-3 text-sm"><span className="truncate">{label}</span><b className="tabular-nums">{pct(t.strong, t.total)}</b></div>
                  <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div className="hue-s2 h-full" style={{ width: `${(t.strong / t.total) * 100}%` }} />
                    <div className="hue-s5 h-full" style={{ width: `${((t.any - t.strong) / t.total) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
