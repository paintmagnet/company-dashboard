import { useEffect, useMemo, useState, Fragment } from "react";
import { Link } from "react-router-dom";
import { useAction, useMutation, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight, ExternalLink, FileText, Mail, MapPin, Phone, RefreshCw, Video, X } from "lucide-react";
import { toast } from "sonner";
import { IntroVideo } from "../components/IntroVideo";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "../lib/pages";

type Kind = "agency" | "client";

type Brief = {
  status: string;
  error: string | null;
  callAt: number | null;
  callSeconds: number | null;
  sections: {
    overview: string;
    company: string;
    goals: string;
    situation: string;
    objections: string[];
    talkingPoints: string[];
  } | null;
};

type Appt = {
  _id: string;
  ghlId: string;
  brief: Brief | null;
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

type Cat = { key: string; label: string; dot: string; chip: string; pill: string; on: boolean; sales?: boolean };

const PILL = {
  violet: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
  indigo: "bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200",
  amber: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  sky: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  emerald: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  zinc: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  // Sales calls are solid so they stand out; everything else is a plain white chip with a coloured dot.
  salesViolet: "bg-violet-600 text-white dark:bg-violet-500",
  salesOrange: "bg-orange-500 text-white dark:bg-orange-500",
  plain: "border border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300",
};

const CATS: Record<Kind, Cat[]> = {
  agency: [
    { pill: PILL.salesViolet, key: "discovery", label: "Discovery", dot: "bg-violet-600", chip: "border-l-violet-600", on: true, sales: true },
    { pill: PILL.salesOrange, key: "followup", label: "Follow-up", dot: "bg-orange-500", chip: "border-l-orange-500", on: true, sales: true },
    { pill: PILL.plain, key: "intro", label: "Intro call", dot: "bg-sky-500", chip: "border-l-zinc-300", on: true },
    { pill: PILL.plain, key: "interview", label: "Interviews", dot: "bg-emerald-500", chip: "border-l-zinc-300", on: true },
    { pill: PILL.plain, key: "onboarding", label: "Onboarding", dot: "bg-amber-500", chip: "border-l-zinc-300", on: false },
    { pill: PILL.plain, key: "callback", label: "Call backs", dot: "bg-zinc-400", chip: "border-l-zinc-300", on: false },
    { pill: PILL.plain, key: "other", label: "Other", dot: "bg-zinc-400", chip: "border-l-zinc-400", on: false },
  ],
  client: [
    { pill: PILL.amber, key: "appointment", label: "Appointments", dot: "bg-amber-500", chip: "border-l-amber-500", on: true },
    { pill: PILL.sky, key: "callback", label: "Call backs", dot: "bg-sky-500", chip: "border-l-sky-500", on: true },
  ],
};

const TEXT: Record<Kind, { title: string; blurb: string }> = {
  agency: { title: "Agency calendar", blurb: "Paint Magnet's own sales calls, straight from GoHighLevel." },
  client: { title: "Clients calendar", blurb: "Every client's appointments from their GoHighLevel sub-accounts." },
};

const STATUS: Record<string, { label: string; cls: string }> = {
  confirmed: { label: "Confirmed", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-600" },
  new: { label: "Unconfirmed", cls: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300" },
  showed: { label: "Showed", cls: "bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300" },
  noshow: { label: "No-show", cls: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-600" },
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

/** One call as a slim row: time, a colour bar for its kind, who, and what kind. Used in lists. */
function CallRow({ a, cat, showClient, onOpen }: { a: Appt; cat: Cat | undefined; showClient: boolean; onOpen: () => void }) {
  const off = a.status === "cancelled" || a.status === "invalid";
  const st = STATUS[a.status];
  const sub = [showClient ? a.locationName : null, a.company, [a.city, a.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  return (
    <button onClick={onOpen} className={`group flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/60 ${off ? "opacity-50" : ""}`}>
      <span className="w-16 shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">{time(a.startTime)}</span>
      <span className={`h-9 w-1 shrink-0 rounded-full ${cat?.dot ?? "bg-zinc-300"}`} />
      <span className="min-w-0 flex-1">
        <span className={`flex items-center gap-1.5 truncate text-sm font-medium ${off ? "line-through" : ""}`}>
          <span className="truncate">{a.contactName ?? a.title}</span>
          {a.brief?.status === "ready" && <FileText size={13} className="shrink-0 text-zinc-400" aria-label="Brief ready" />}
        </span>
        <span className="block truncate text-xs text-zinc-500">{[cat?.label, sub].filter(Boolean).join(" · ")}</span>
      </span>
      {a.status !== "confirmed" && st ? (
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${st.cls}`}>{st.label}</span>
      ) : cat?.sales ? (
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${cat.pill}`}>Sales call</span>
      ) : null}
      <ChevronRight size={15} className="shrink-0 text-zinc-300 group-hover:text-zinc-500" />
    </button>
  );
}

function Card({ a, cat, showClient, onOpen }: { a: Appt; cat: Cat | undefined; showClient: boolean; onOpen: () => void }) {
  const off = a.status === "cancelled" || a.status === "invalid";
  const st = STATUS[a.status];
  return (
    <button
      onClick={onOpen}
      className={`w-full rounded-lg border border-l-4 p-2 text-left text-xs shadow-sm hover:shadow ${cat?.sales ? "border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800" : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"} ${cat?.chip ?? "border-l-zinc-300"} ${off ? "opacity-50" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium text-zinc-500">
          {time(a.startTime)}
          {cat?.sales && <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${cat.pill}`}>Sales call</span>}
        </span>
        {a.status !== "confirmed" && st && <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${st.cls}`}>{st.label}</span>}
      </div>
      <div className={`mt-0.5 flex items-center gap-1 text-sm font-medium ${off ? "line-through" : ""}`}>
        <span className="truncate">{a.contactName ?? a.title}</span>
        {a.brief?.status === "ready" && <FileText size={12} className="shrink-0 text-zinc-400" aria-label="Brief ready" />}
      </div>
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

const BRIEF_BLOCKS = [
  { key: "overview", label: "Overview", cls: "border-zinc-300 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800/60" },
  { key: "company", label: "About the company", cls: "border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/50" },
  { key: "goals", label: "Their goals", cls: "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/50" },
  { key: "situation", label: "Current situation", cls: "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/50" },
  { key: "objections", label: "Objections that may come up", cls: "border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950/50" },
  { key: "talkingPoints", label: "Points to touch on", cls: "border-violet-300 bg-violet-50 dark:border-violet-800 dark:bg-violet-950/50" },
] as const;

/** For an interview booking: who the applicant is, their intro video and the quick facts to prep with. */
function InterviewPrep({ a }: { a: Appt }) {
  const res = useQuery(api.hiring.forInterview, { email: a.email ?? undefined, phone: a.phone ?? undefined });
  if (res === undefined) return <p className="mt-5 text-sm text-zinc-500">Looking up the application…</p>;
  if (!res.access) return null;
  const p = res.applicant;
  if (p === null) {
    return (
      <section className="mt-5 rounded-lg border border-dashed border-zinc-300 p-3 text-sm text-zinc-500 dark:border-zinc-700">
        No application found with this email or phone. They may have booked with a different email than they applied with.
      </section>
    );
  }
  const ans = (re: RegExp) => p.answers.find((x) => re.test(x.q))?.a ?? null;
  const background = ans(/experience|industr|background|tell us about/i);
  const goal = ans(/goal|motivat|why do you want|why are you/i);
  const strong = p.skills.filter((s) => /very|expert|advanced|highly|proficient/i.test(s.level)).map((s) => s.label);
  const weak = p.skills.filter((s) => /^\s*(no|none|never)\b|no experience/i.test(s.level)).map((s) => s.label);
  const usd = (x: string | null) => (x === null ? "?" : /^[\d.,\s]+$/.test(x) ? `$${x.trim()}` : x);
  const facts: Array<[string, string]> = [
    ["Pay", `earns ${usd(p.earnsNow)} now, wants ${usd(p.wantsToEarn)} in 6 months`],
    ["From", p.location ?? "?"],
    ["Can start", p.startWhen ?? "?"],
    ["US Eastern hours", p.worksEst ?? "?"],
    ...(strong.length > 0 ? [["Strong with", strong.join(", ")] as [string, string]] : []),
    ...(weak.length > 0 ? [["No experience with", weak.join(", ")] as [string, string]] : []),
  ];
  return (
    <section className="mt-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><FileText size={15} /> Interview prep</h3>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{p.role}</span>
        {p.aiScore !== null && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-semibold tabular-nums dark:bg-zinc-800">Claude {p.aiScore}/10</span>}
        {p.applications > 1 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">Applied {p.applications}×</span>}
        <a href={p.sheetUrl} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:underline dark:text-zinc-300"><ExternalLink size={12} />Sheet row</a>
      </div>
      {p.videoUrl ? <IntroVideo url={p.videoUrl} /> : <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">Video not submitted</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {facts.map(([k, val]) => (
          <Fragment key={k}><dt className="text-zinc-500">{k}</dt><dd>{val}</dd></Fragment>
        ))}
      </dl>
      {p.aiReason && <p className="rounded-lg bg-zinc-50 p-3 text-sm dark:bg-zinc-900"><span className="font-medium">Claude's read: </span>{p.aiReason}</p>}
      {background && <div><div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Their experience</div><p className="mt-1 whitespace-pre-line text-sm">{background}</p></div>}
      {goal && <div><div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">What they want</div><p className="mt-1 text-sm">{goal}</p></div>}
      {p.notes.length > 0 && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Team notes</div>
          <ul className="mt-1 space-y-1 text-sm">{p.notes.map((n) => <li key={`${n.at}${n.text}`}>{n.text}{n.by ? <span className="text-zinc-500"> · {n.by}</span> : null}</li>)}</ul>
        </div>
      )}
    </section>
  );
}

/** For a setting call the dialer never delivered: upload its recording, the dashboard transcribes it and writes the brief. */
function UploadRecording({ ghlId }: { ghlId: string }) {
  const upload = useAction(api.callUpload.upload);
  const [busy, setBusy] = useState(false);
  return (
    <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-950 hover:bg-amber-100 dark:bg-amber-900 dark:text-amber-50">
      {busy ? "Transcribing the call…" : "Upload call recording"}
      <input
        type="file"
        accept="audio/*,.mp3,.wav,.m4a"
        className="hidden"
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          try {
            const buf = new Uint8Array(await file.arrayBuffer());
            let bin = "";
            for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
            await upload({ ghlId, audioBase64: btoa(bin), contentType: file.type || "audio/mpeg", seconds: 0 });
            toast.success("Recording transcribed. Writing the brief");
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}

function BriefPanel({ a }: { a: Appt }) {
  const regenerate = useMutation(api.briefs.regenerate);
  const again = (label: string) => (
    <button
      className="text-xs text-zinc-500 underline-offset-2 hover:underline"
      onClick={() => regenerate({ ghlId: a.ghlId }).then(() => toast.success("Writing the brief")).catch((e) => toast.error(errorMessage(e)))}
    >
      {label}
    </button>
  );
  const b = a.brief;
  const ready = useQuery(api.briefs.readiness);
  const missing = ready === undefined || b?.status === "ready" ? [] : [
    ...(ready.claude ? [] : ["a Claude API key, which writes the brief"]),
    ...(ready.speech ? [] : ["a speech-to-text (Deepgram) key, because GoHighLevel does not transcribe your calls"]),
  ];
  return (
    <section className="mt-5">
      {missing.length > 0 && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
          Briefs can't be written yet. Still needed: {missing.join(", and ")}. Both are added on the <Link to="/connections" className="font-medium underline">Connections</Link> page.
        </div>
      )}
      <div className="mb-2 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><FileText size={15} /> Call brief</h3>
        {b?.status === "ready" ? again("Write again") : b?.status === "pending" ? null : again(b ? "Try again" : "Write the brief")}
      </div>
      {b === null ? (
        <p className="text-sm text-zinc-500">No brief yet for this call.</p>
      ) : b.status === "pending" ? (
        <p className="text-sm text-zinc-500">Reading the setting call and writing the brief…</p>
      ) : b.status !== "ready" || b.sections === null ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p>No brief: {b.error ?? "it could not be written."}</p>
          <UploadRecording ghlId={a.ghlId} />
        </div>
      ) : (
        <div className="space-y-2">
          {BRIEF_BLOCKS.map((blk) => {
            const val = b.sections![blk.key];
            return (
              <div key={blk.key} className={`rounded-lg border-l-4 p-3 ${blk.cls}`}>
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-300">{blk.label}</div>
                {Array.isArray(val) ? (
                  val.length === 0 ? <p className="mt-1 text-sm">None came up on the call.</p> : (
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{val.map((x) => <li key={x}>{x}</li>)}</ul>
                  )
                ) : (
                  <p className="mt-1 text-sm">{val}</p>
                )}
              </div>
            );
          })}
          {b.callAt !== null && (
            <p className="text-xs text-zinc-400">
              Written by Claude from the {Math.round((b.callSeconds ?? 0) / 60)}-minute call on {new Date(b.callAt).toLocaleDateString([], { month: "short", day: "numeric" })}. Check anything important against the recording.
            </p>
          )}
        </div>
      )}
    </section>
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
        className="h-full w-full max-w-xl overflow-y-auto border-l border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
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

        {(a.category === "discovery" || a.category === "followup") && <BriefPanel a={a} />}
        {a.category === "interview" && <InterviewPrep a={a} />}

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
  const [view, setView] = useState<"month" | "week" | "list">("month");
  const [monthStart, setMonthStart] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [dayOpen, setDayOpen] = useState<Date | null>(null);
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
  const [on, setOn] = useState<Set<string>>(() => new Set(cats.filter((c) => c.on).map((c) => c.key)));
  const [client, setClient] = useState("all");
  const [showCancelled, setShowCancelled] = useState(false);
  const [open, setOpen] = useState<Appt | null>(null);
  const now = useNow(30_000);

  const today = startOfDay(new Date(now));
  // The month grid always starts on a Monday and shows whole weeks.
  const gridStart = mondayOf(monthStart);
  const nextMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1);
  const gridWeeks = Math.ceil((nextMonth.getTime() - gridStart.getTime()) / (7 * DAY));
  const from = view === "month" ? gridStart.getTime() : view === "week" ? weekStart.getTime() : today.getTime();
  const to =
    view === "month"
      ? addDays(gridStart, gridWeeks * 7).getTime()
      : view === "week"
        ? addDays(weekStart, 7).getTime()
        : addDays(today, 30).getTime();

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
      <h1 className="text-3xl font-bold tracking-tight">{TEXT[kind].title}</h1>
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
          {(["month", "week", "list"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={`rounded-md px-3 py-1 ${view === v ? "hue-fill font-semibold" : "text-zinc-600 dark:text-zinc-400"}`}>
              {v === "month" ? "Month" : v === "week" ? "Week" : "Next 30 days"}
            </button>
          ))}
        </div>
        {view === "month" && (
          <div className="flex items-center gap-1">
            <button className="btn !p-1.5" onClick={() => setMonthStart(new Date(monthStart.getFullYear(), monthStart.getMonth() - 1, 1))} aria-label="Previous month"><ChevronLeft size={16} /></button>
            <button className="btn !px-3 !py-1.5" onClick={() => setMonthStart(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</button>
            <button className="btn !p-1.5" onClick={() => setMonthStart(nextMonth)} aria-label="Next month"><ChevronRight size={16} /></button>
            <span className="ml-2 text-base font-semibold">{monthStart.toLocaleDateString([], { month: "long", year: "numeric" })}</span>
          </div>
        )}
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
          {cats.map((c, i) => {
            const active = on.has(c.key);
            const heading = cats.some((x) => x.sales) && (i === 0 || !!cats[i - 1].sales !== !!c.sales)
              ? <span className={`text-xs font-medium text-zinc-500 ${i === 0 ? "" : "ml-2"}`}>{c.sales ? "Sales calls" : "Other calls"}</span>
              : null;
            return (
              <Fragment key={c.key}>
              {heading}
              <button
                key={c.key}
                onClick={() => setOn((prev) => { const n = new Set(prev); if (n.has(c.key)) n.delete(c.key); else n.add(c.key); return n; })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${active ? "border-zinc-400 bg-zinc-100 font-medium dark:border-zinc-500 dark:bg-zinc-800" : "border-zinc-200 text-zinc-400 dark:border-zinc-800"}`}
              >
                <span className={`h-2 w-2 ${c.sales ? "rounded-sm" : "rounded-full"} ${c.dot} ${active ? "" : "opacity-40"}`} />{c.label}
              </button>
              </Fragment>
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
      ) : view === "month" ? (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="grid grid-cols-7 border-b border-zinc-200 text-center text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-2">{d}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: gridWeeks * 7 }, (_, i) => addDays(gridStart, i)).map((d) => {
              const items = byDay(d);
              const isToday = d.getTime() === today.getTime();
              const inMonth = d.getMonth() === monthStart.getMonth();
              const MAX = 4;
              return (
                <div key={d.getTime()} className={`min-h-32 border-b border-r border-zinc-100 p-1.5 dark:border-zinc-800 ${inMonth ? "" : "bg-zinc-50/70 dark:bg-zinc-950/40"}`}>
                  <div className="mb-1 flex justify-end">
                    <span className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs ${isToday ? "hue-fill font-semibold" : inMonth ? "text-zinc-700 dark:text-zinc-300" : "text-zinc-400"}`}>
                      {d.getDate() === 1 ? d.toLocaleDateString([], { month: "short", day: "numeric" }) : d.getDate()}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {items.slice(0, MAX).map((a) => {
                      const off = a.status === "cancelled" || a.status === "invalid";
                      return (
                        <button
                          key={a._id}
                          onClick={() => setOpen(a)}
                          title={`${time(a.startTime)} ${a.contactName ?? a.title}`}
                          className={`flex w-full items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-xs hover:brightness-95 ${catOf(a)?.pill ?? PILL.plain} ${off ? "line-through opacity-50" : ""}`}
                        >
                          {!catOf(a)?.sales && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${catOf(a)?.dot ?? "bg-zinc-400"}`} />}
                          <span className="shrink-0 font-medium tabular-nums">{time(a.startTime).replace(" ", "").toLowerCase()}</span>
                          <span className="truncate">{a.contactName ?? a.title}{kind === "client" ? ` · ${a.locationName}` : ""}</span>
                          {a.brief?.status === "ready" && <FileText size={11} className="ml-auto shrink-0" aria-label="Brief ready" />}
                        </button>
                      );
                    })}
                    {items.length > MAX && (
                      <button className="px-1.5 text-xs font-medium text-zinc-500 hover:underline" onClick={() => setDayOpen(d)}>
                        +{items.length - MAX} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : view === "week" ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
          {days.map((d) => {
            const items = byDay(d);
            const isToday = d.getTime() === today.getTime();
            return (
              <div key={d.getTime()} className={`min-h-32 rounded-xl border p-2 ${isToday ? "border-[var(--h-mid)] hue-soft" : "border-zinc-200 dark:border-zinc-800"}`}>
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
              <div className="card divide-y divide-zinc-100 overflow-hidden dark:divide-zinc-800">
                {byDay(new Date(t)).map((a) => <CallRow key={a._id} a={a} cat={catOf(a)} showClient={kind === "client"} onOpen={() => setOpen(a)} />)}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-zinc-400">Times are shown in your time zone ({TZ}).</p>
      {dayOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/30 p-4" onClick={() => setDayOpen(null)}>
          <div className="card flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            {(() => {
              const items = byDay(dayOpen);
              const sales = items.filter((a) => catOf(a)?.sales).length;
              return (
                <div className="flex items-start justify-between border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
                  <div>
                    <h3 className="text-base font-semibold">{dayOpen.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</h3>
                    <p className="text-xs text-zinc-500">{items.length} {items.length === 1 ? "call" : "calls"}{sales > 0 ? `, ${sales} of them sales ${sales === 1 ? "call" : "calls"}` : ""}</p>
                  </div>
                  <button className="btn !border-0 !p-1.5" onClick={() => setDayOpen(null)} aria-label="Close"><X size={16} /></button>
                </div>
              );
            })()}
            <div className="divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
              {byDay(dayOpen).map((a) => (
                <CallRow key={a._id} a={a} cat={catOf(a)} showClient={kind === "client"} onOpen={() => { setDayOpen(null); setOpen(a); }} />
              ))}
            </div>
          </div>
        </div>
      )}
      {open && (() => {
        const live = (data ?? []).find((x) => x._id === open._id) ?? open;
        return <Details a={live} cat={catOf(live)} onClose={() => setOpen(null)} />;
      })()}
    </div>
  );
}
