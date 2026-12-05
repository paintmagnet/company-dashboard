import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight, ExternalLink, Mail, MapPin, Phone, RefreshCw, Video, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "../lib/pages";

type Kind = "agency" | "client";

type Appt = {
  _id: string;
  locationId: string;
  locationName: string;
  calendarName: string;
  category: string;
  title: string;
  startTime: number;
  endTime: number;
  status: string;
  address: string | null;
  notes: string | null;
  contactId: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  company: string | null;
  city: string | null;
  state: string | null;
  fields: Array<{ label: string; value: string }>;
  bookedAt: number | null;
  rescheduledAt: number | null;
};

type Cat = { key: string; label: string; dot: string; chip: string; on: boolean };

const CATS: Record<Kind, Cat[]> = {
  agency: [
    { key: "discovery", label: "Discovery", dot: "bg-violet-500", chip: "border-l-violet-500", on: true },
    { key: "intro", label: "Intro call", dot: "bg-indigo-500", chip: "border-l-indigo-500", on: true },
    { key: "followup", label: "Follow-up", dot: "bg-amber-500", chip: "border-l-amber-500", on: true },
    { key: "interview", label: "Interviews", dot: "bg-sky-500", chip: "border-l-sky-500", on: false },
    { key: "onboarding", label: "Onboarding", dot: "bg-emerald-500", chip: "border-l-emerald-500", on: false },
    { key: "callback", label: "Call backs", dot: "bg-zinc-400", chip: "border-l-zinc-400", on: false },
    { key: "other", label: "Other", dot: "bg-zinc-400", chip: "border-l-zinc-400", on: false },
  ],
  client: [
    { key: "appointment", label: "Appointments", dot: "bg-amber-500", chip: "border-l-amber-500", on: true },
    { key: "callback", label: "Call backs", dot: "bg-sky-500", chip: "border-l-sky-500", on: true },
  ],
};

const TEXT: Record<Kind, { title: string; blurb: string }> = {
  agency: { title: "Agency calendar", blurb: "Paint Magnet's own sales calls, straight from GoHighLevel." },
  client: { title: "Clients calendar", blurb: "Every client's appointments from their GoHighLevel sub-accounts." },
};

const STATUS: Record<string, { label: string; cls: string }> = {
  confirmed: { label: "Confirmed", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" },
  new: { label: "Unconfirmed", cls: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300" },
  showed: { label: "Showed", cls: "bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300" },
  noshow: { label: "No-show", cls: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300" },
  cancelled: { label: "Cancelled", cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400" },
  invalid: { label: "Invalid", cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400" },
};

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const mondayOf = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayLabel = (d: Date) => d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

function ago(t: number, now: number): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

function useNow(everyMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

function Card({ a, cat, showClient, onOpen }: { a: Appt; cat: Cat | undefined; showClient: boolean; onOpen: () => void }) {
  const off = a.status === "cancelled" || a.status === "invalid";
  const st = STATUS[a.status];
  return (
    <button
      onClick={onOpen}
      className={`w-full rounded-lg border border-l-4 border-zinc-200 bg-white p-2 text-left text-xs shadow-sm hover:border-zinc-300 hover:shadow dark:border-zinc-800 dark:bg-zinc-900 ${cat?.chip ?? "border-l-zinc-400"} ${off ? "opacity-50" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-zinc-500">{time(a.startTime)}</span>
        {a.status !== "confirmed" && st && <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${st.cls}`}>{st.label}</span>}
      </div>
      <div className={`mt-0.5 truncate text-sm font-medium ${off ? "line-through" : ""}`}>{a.contactName ?? a.title}</div>
      <div className="truncate text-zinc-500">
        {[showClient ? a.locationName : null, a.company, cat?.label, [a.city, a.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
      </div>
    </button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-3 py-1.5 text-sm">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="col-span-2 whitespace-pre-wrap break-words">{children}</dd>
    </div>
  );
}

function Details({ a, cat, onClose }: { a: Appt; cat: Cat | undefined; onClose: () => void }) {
  const st = STATUS[a.status] ?? { label: a.status, cls: "bg-zinc-100 text-zinc-600" };
  const start = new Date(a.startTime);
  const isLink = a.address !== null && /^https?:\/\//.test(a.address);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside
        className="h-full w-full max-w-md overflow-y-auto border-l border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <span className={`h-2 w-2 rounded-full ${cat?.dot ?? "bg-zinc-400"}`} />
              {cat?.label ?? a.calendarName} · {a.locationName}
            </div>
            <h2 className="mt-1 text-xl font-semibold">{a.contactName ?? a.title}</h2>
            {a.company && <div className="text-sm text-zinc-500">{a.company}</div>}
          </div>
          <button className="btn !border-0 !p-2" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="mt-4 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-800/60">
          <div className="text-sm font-medium">
            {start.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}
          </div>
          <div className="text-sm text-zinc-600 dark:text-zinc-300">
            {time(a.startTime)} to {time(a.endTime)} <span className="text-zinc-400">({TZ})</span>
          </div>
          <span className={`mt-2 inline-block rounded px-2 py-0.5 text-xs font-medium ${st.cls}`}>{st.label}</span>
          {a.rescheduledAt && <span className="ml-2 text-xs text-zinc-500">Rescheduled {new Date(a.rescheduledAt).toLocaleDateString()}</span>}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {a.phone && <a className="btn" href={`tel:${a.phone}`}><Phone size={15} />{a.phone}</a>}
          {a.email && <a className="btn" href={`mailto:${a.email}`}><Mail size={15} />Email</a>}
          {isLink && <a className="btn-primary" href={a.address!} target="_blank" rel="noreferrer"><Video size={15} />Join meeting</a>}
        </div>

        <dl className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800">
          {a.email && <Row label="Email">{a.email}</Row>}
          {(a.city || a.state) && <Row label="Location">{[a.city, a.state].filter(Boolean).join(", ")}</Row>}
          {a.address && !isLink && <Row label="Where"><span className="inline-flex items-start gap-1"><MapPin size={14} className="mt-0.5 shrink-0" />{a.address}</span></Row>}
          <Row label="Calendar">{a.calendarName}</Row>
          {a.bookedAt && <Row label="Booked on">{new Date(a.bookedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</Row>}
          {a.fields.map((f) => <Row key={f.label} label={f.label}>{f.value}</Row>)}
          {a.notes && <Row label="Appointment notes">{a.notes}</Row>}
        </dl>

        {a.contactId && (
          <a
            className="mt-5 inline-flex items-center gap-1 text-sm text-zinc-500 underline-offset-2 hover:underline"
            href={`https://app.gohighlevel.com/v2/location/${a.locationId}/contacts/detail/${a.contactId}`}
            target="_blank"
            rel="noreferrer"
          >
            Open contact in GoHighLevel <ExternalLink size={14} />
          </a>
        )}
      </aside>
    </div>
  );
}

export default function CalendarPage({ kind, isOwner }: { kind: Kind; isOwner: boolean }) {
  const cats = CATS[kind];
  const [view, setView] = useState<"week" | "list">("week");
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
  const [on, setOn] = useState<Set<string>>(() => new Set(cats.filter((c) => c.on).map((c) => c.key)));
  const [client, setClient] = useState("all");
  const [showCancelled, setShowCancelled] = useState(false);
  const [open, setOpen] = useState<Appt | null>(null);
  const now = useNow(30_000);

  const today = startOfDay(new Date(now));
  const from = view === "week" ? weekStart.getTime() : today.getTime();
  const to = view === "week" ? addDays(weekStart, 7).getTime() : addDays(today, 30).getTime();

  const sources = useQuery(api.appointments.sources, { kind });
  const data: Appt[] | undefined = useQuery(api.appointments.list, { kind, from, to });
  const refresh = useMutation(api.appointments.refresh);

  const visible = useMemo(
    () =>
      (data ?? [])
        .filter((a) => on.has(a.category))
        .filter((a) => client === "all" || a.locationId === client)
        .filter((a) => showCancelled || (a.status !== "cancelled" && a.status !== "invalid"))
        .sort((a, b) => a.startTime - b.startTime),
    [data, on, client, showCancelled],
  );
  const catOf = (a: Appt) => cats.find((c) => c.key === a.category);
  const days = view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)) : [];
  const byDay = (d: Date) => visible.filter((a) => a.startTime >= d.getTime() && a.startTime < d.getTime() + DAY);

  const header = (
    <header>
      <h1 className="text-2xl font-semibold">{TEXT[kind].title}</h1>
      <p className="mt-1 text-sm text-zinc-500">{TEXT[kind].blurb}</p>
    </header>
  );

  if (sources === undefined) return <div className="space-y-6">{header}<div className="text-sm text-zinc-500">Loading…</div></div>;

  if (sources.length === 0) {
    return (
      <div className="space-y-6">
        {header}
        <div className="card p-8 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Not connected yet
          </span>
          <p className="mx-auto mt-4 max-w-md text-sm text-zinc-500">
            No GoHighLevel account is connected to this calendar yet, so there is nothing to show.
          </p>
          {isOwner && <Link to="/connections" className="btn-primary mt-4">Connect GoHighLevel</Link>}
        </div>
      </div>
    );
  }

  const failed = sources.filter((s) => s.lastSyncOk === false);
  const synced = sources.map((s) => s.lastSyncAt).filter((t): t is number => t !== null);
  const oldest = synced.length === sources.length ? Math.min(...synced) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {header}
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${failed.length ? "bg-red-500" : oldest === null ? "bg-amber-500" : "bg-emerald-500"}`} />
            {failed.length ? "Sync problem" : oldest === null ? "First sync running…" : `Live · synced ${ago(oldest, now)}`}
          </span>
          <button
            className="btn !px-2 !py-1 text-xs"
            onClick={() => refresh({ kind }).then(() => toast.success("Refreshing from GoHighLevel")).catch((e) => toast.error(errorMessage(e)))}
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {failed.map((s) => (
        <div key={s.locationId} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <b>{s.name}</b> could not sync, so its appointments may be out of date. {s.lastError}
          {isOwner && <> <Link to="/connections" className="underline">Check the connection</Link>.</>}
        </div>
      ))}

      <div className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-3">
        <div className="flex rounded-lg border border-zinc-300 p-0.5 text-sm dark:border-zinc-700">
          {(["week", "list"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={`rounded-md px-3 py-1 ${view === v ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-600 dark:text-zinc-400"}`}>
              {v === "week" ? "Week" : "Next 30 days"}
            </button>
          ))}
        </div>
        {view === "week" && (
          <div className="flex items-center gap-1">
            <button className="btn !p-1.5" onClick={() => setWeekStart(addDays(weekStart, -7))} aria-label="Previous week"><ChevronLeft size={16} /></button>
            <button className="btn !px-3 !py-1.5" onClick={() => setWeekStart(mondayOf(new Date()))}>This week</button>
            <button className="btn !p-1.5" onClick={() => setWeekStart(addDays(weekStart, 7))} aria-label="Next week"><ChevronRight size={16} /></button>
            <span className="ml-2 text-sm font-medium">
              {weekStart.toLocaleDateString([], { month: "short", day: "numeric" })} to {addDays(weekStart, 6).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {cats.map((c) => {
            const active = on.has(c.key);
            return (
              <button
                key={c.key}
                onClick={() => setOn((prev) => { const n = new Set(prev); if (n.has(c.key)) n.delete(c.key); else n.add(c.key); return n; })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${active ? "border-zinc-400 bg-zinc-100 font-medium dark:border-zinc-500 dark:bg-zinc-800" : "border-zinc-200 text-zinc-400 dark:border-zinc-800"}`}
              >
                <span className={`h-2 w-2 rounded-full ${c.dot} ${active ? "" : "opacity-40"}`} />{c.label}
              </button>
            );
          })}
        </div>
        {kind === "client" && sources.length > 1 && (
          <select className="input !w-auto !py-1.5" value={client} onChange={(e) => setClient(e.target.value)}>
            <option value="all">All clients</option>
            {sources.map((s) => <option key={s.locationId} value={s.locationId}>{s.name}</option>)}
          </select>
        )}
        <label className="ml-auto flex items-center gap-2 text-xs text-zinc-500">
          <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Show cancelled
        </label>
      </div>

      {data === undefined ? (
        <div className="text-sm text-zinc-500">Loading…</div>
      ) : view === "week" ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
          {days.map((d) => {
            const items = byDay(d);
            const isToday = d.getTime() === today.getTime();
            return (
              <div key={d.getTime()} className={`min-h-32 rounded-xl border p-2 ${isToday ? "border-accent bg-accent/5" : "border-zinc-200 dark:border-zinc-800"}`}>
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <span className={`text-xs font-semibold uppercase tracking-wide ${isToday ? "text-zinc-900 dark:text-white" : "text-zinc-500"}`}>
                    {d.toLocaleDateString([], { weekday: "short" })} {d.getDate()}
                  </span>
                  {items.length > 0 && <span className="text-xs text-zinc-400">{items.length}</span>}
                </div>
                <div className="space-y-2">
                  {items.map((a) => <Card key={a._id} a={a} cat={catOf(a)} showClient={kind === "client"} onOpen={() => setOpen(a)} />)}
                </div>
              </div>
            );
          })}
        </div>
      ) : visible.length === 0 ? (
        <div className="card p-8 text-center text-sm text-zinc-500">Nothing booked in the next 30 days for these filters.</div>
      ) : (
        <div className="space-y-4">
          {Array.from(new Set(visible.map((a) => startOfDay(new Date(a.startTime)).getTime()))).map((t) => (
            <div key={t}>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{dayLabel(new Date(t))}</div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {byDay(new Date(t)).map((a) => <Card key={a._id} a={a} cat={catOf(a)} showClient={kind === "client"} onOpen={() => setOpen(a)} />)}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-zinc-400">Times are shown in your time zone ({TZ}).</p>
      {open && <Details a={open} cat={catOf(open)} onClose={() => setOpen(null)} />}
    </div>
  );
}
