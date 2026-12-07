import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarDays, MapPin } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { useStableQuery } from "../lib/useStableQuery";
import { Columns } from "../components/Columns";
import { PeriodPicker } from "../components/PeriodPicker";
import { preset, num, share, shift, ymd, type Range } from "../lib/period";

type Client = {
  locationId: string; name: string; active: boolean; lastSyncAt: number | null; lastError: string | null;
  booked: number; cancelled: number; showed: number; noShow: number; unmarked: number; bookedAt: number[]; starts: number[];
  upcomingCount: number; upcoming: Array<{ ghlId: string; startTime: number; who: string; calendarName: string; place: string | null }>;
};

export default function ClientsPage({ isOwner }: { isOwner: boolean }) {
  const [range, setRange] = useState<Range>(() => preset("30d"));
  const [nowMs] = useState(() => Math.floor(Date.now() / 300_000) * 300_000);
  const from = range.from;
  const to = range.to;
  const span = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  const { data, stale } = useStableQuery(api.clients.overview, { fromMs: from.getTime(), toMs: shift(to, 1).getTime() - 1, nowMs });

  const header = (
    <header>
      <h1 className="text-3xl font-bold tracking-tight">Client overview</h1>
      <p className="mt-1 text-slate-500">What we booked for each client, how those appointments went, and what is coming up.</p>
    </header>
  );
  if (data === undefined) return <div className="space-y-6">{header}<div className="text-sm text-slate-500">Loading…</div></div>;
  const clients: Client[] = data.clients;
  if (clients.length === 0) {
    return (
      <div className="space-y-6">
        {header}
        <div className="card p-8 text-center">
          <p className="mx-auto max-w-md text-sm text-slate-500">No client GoHighLevel account is connected yet. Each client shows up here as soon as their sub-account is added.</p>
          {isOwner && <Link to="/connections" className="btn-primary mt-4">Connect a client</Link>}
        </div>
      </div>
    );
  }

  const days = Array.from({ length: span }, (_, i) => ymd(shift(from, i)));
  const perDay = (stamps: number[]) => { const m = new Map<string, number>(); for (const t of stamps) { const k = ymd(new Date(t)); m.set(k, (m.get(k) ?? 0) + 1); } return days.map((d) => ({ date: d, v: m.get(d) ?? 0 })); };
  const whole = (n: number) => (Number.isInteger(n) ? num(n) : n.toFixed(1));
  const sum = (pick: (c: Client) => number) => clients.reduce((t, c) => t + pick(c), 0);
  const decided = sum((c) => c.showed + c.noShow);
  const when = (ms: number) => new Date(ms).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  return (
    <div className={`space-y-6 transition-opacity duration-150 ${stale ? "opacity-75" : ""}`} aria-busy={stale}>
      <div className="flex flex-wrap items-end justify-between gap-4">{header}<PeriodPicker value={range} onChange={setRange} /></div>

      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Clients connected", value: num(clients.length), note: `${clients.filter((c) => c.active).length} syncing` },
          { label: "Appointments in this period", value: num(sum((c) => c.booked)), note: `${num(sum((c) => c.cancelled))} more were cancelled` },
          { label: "Show rate", value: share(sum((c) => c.showed), decided), note: `${sum((c) => c.showed)} of ${decided} marked showed or no-show` },
          { label: "Coming up", value: num(sum((c) => c.upcomingCount)), note: "booked for the next 14 days" },
        ].map((k) => (
          <div key={k.label} className="card p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-zinc-300"><span className="hue-fill hue-glow h-2.5 w-2.5 rounded-full" />{k.label}</div>
            <div className="mt-1 text-5xl font-extrabold tracking-tight tabular-nums">{k.value}</div>
            <div className="mt-1 text-xs text-slate-500">{k.note}</div>
          </div>
        ))}
      </div>

      {clients.map((c) => {
        const done = c.showed + c.noShow;
        return (
          <section key={c.locationId} className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 p-6 pb-0">
              <span className="accent-bar" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-bold">{c.name}</h2>
                <p className="text-xs text-slate-500">{!c.active ? "Sync is switched off" : c.lastSyncAt === null ? "First sync running…" : `Synced ${new Date(c.lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}</p>
              </div>
              <Link to="/calendar" className="btn"><CalendarDays size={15} />Open calendar</Link>
            </div>
            {c.lastError && <p className="mx-6 mt-4 flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"><AlertTriangle size={16} className="mt-0.5 shrink-0" />This account could not sync, so these numbers may be out of date. {c.lastError}</p>}

            <dl className="grid grid-cols-2 gap-px bg-zinc-200/80 dark:bg-zinc-800 sm:grid-cols-3 lg:grid-cols-6 mt-6 border-y border-zinc-200/80 dark:border-zinc-800">
              {[
                ["Appointments", num(c.booked), "in this period"],
                ["Showed", num(c.showed), "marked in GoHighLevel"],
                ["No-show", num(c.noShow), "marked in GoHighLevel"],
                ["Show rate", share(c.showed, done), done === 0 ? "nothing marked yet" : `${c.showed} of ${done} marked`],
                ["Not marked", num(c.unmarked), "past, no outcome set"],
                ["Coming up", num(c.upcomingCount), "next 14 days"],
              ].map(([label, value, note]) => (
                <div key={label} className="bg-white p-5 dark:bg-zinc-900"><dt className="text-xs text-slate-500">{label}</dt><dd className="text-3xl font-bold tabular-nums">{value}</dd><dd className="text-xs text-slate-500">{note}</dd></div>
              ))}
            </dl>
            {c.unmarked >= 3 && <p className="mx-6 mt-4 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{c.unmarked} past appointments have no showed or no-show set in GoHighLevel, so the show rate leaves them out.</p>}

            <div className="grid gap-5 p-6 lg:grid-cols-3 [&>*]:min-w-0">
              {span > 1 && <Columns title="Bookings made per day" total={num(c.bookedAt.length)} value="Booked" fill="fill-hue-1" format={whole} days={perDay(c.bookedAt)} />}
              {span > 1 && <Columns title="Appointments per day" total={num(c.booked)} value="Appointments" fill="fill-hue-2" format={whole} days={perDay(c.starts)} />}
              <div className="card p-5">
                <h3 className="flex items-center gap-3 text-base font-semibold"><span className="accent-bar" />Next appointments</h3>
                {c.upcoming.length === 0 ? <p className="mt-3 text-sm text-slate-500">Nothing booked for the next 14 days.</p> : (
                  <ul className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
                    {c.upcoming.map((u) => (
                      <li key={u.ghlId} className="py-2.5">
                        <div className="flex items-baseline justify-between gap-3"><span className="truncate text-sm font-semibold">{u.who}</span><span className="shrink-0 text-xs text-slate-500">{when(u.startTime)}</span></div>
                        {u.place && <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><MapPin size={12} />{u.place}</div>}
                      </li>
                    ))}
                  </ul>
                )}
                {c.upcomingCount > c.upcoming.length && <p className="mt-2 text-xs text-slate-500">and {c.upcomingCount - c.upcoming.length} more.</p>}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
