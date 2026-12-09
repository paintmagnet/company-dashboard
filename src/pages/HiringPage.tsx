import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import {
  Brain, Briefcase, CalendarDays, ChevronDown, ChevronRight, CircleCheck, Clapperboard, ClipboardCheck, Clock, DollarSign, ExternalLink,
  Headset, LayoutGrid, ListChecks, Mail, Send, Settings2, SkipForward, MapPin, Monitor, Phone, Play, RefreshCw, Search, Sparkles, StickyNote, Target, TrendingUp, UserCog, Users, Wrench, X,
  type LucideIcon,
  Sheet,
  VideoOff,
} from "lucide-react";
import { IntroVideo as Video } from "../components/IntroVideo";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "../lib/pages";
import { HiringInsights } from "../components/HiringInsights";

type Note = { id: string; text: string; by: string | null; at: number };
type Applicant = {
  submissionId: string; role: string; sheetUrl: string; applications: number; submittedAt: number | null; name: string; email: string | null; phone: string | null;
  location: string | null; videoUrl: string | null; startWhen: string | null; heardFrom: string | null; earnsNow: string | null;
  wantsToEarn: string | null; worksEst: string | null; skills: Array<{ label: string; level: string }>; answers: Array<{ q: string; a: string }>;
  stage: string; rating: number | null; notes: Note[]; aiScore: number | null; aiReason: string | null;
  invite: { status: string; at: number | null; by: string | null; error: string | null } | null;
};

// ---------------------------------------------------------------- pipeline stages and roles

const STAGES = [
  { key: "new", label: "New", dot: "bg-zinc-400", pill: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200" },
  { key: "qualified", label: "Qualified", dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-600" },
  { key: "contacted", label: "Contacted", dot: "bg-amber-500", pill: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  { key: "interview_sent", label: "Interview sent", dot: "bg-sky-500", pill: "bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300" },
  { key: "interview_booked", label: "Interview booked", dot: "bg-violet-500", pill: "bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300" },
  { key: "hired", label: "Hired", dot: "bg-green-600", pill: "bg-green-600 text-white" },
  { key: "fired", label: "Fired", dot: "bg-orange-600", pill: "bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-300" },
  { key: "rejected", label: "Rejected", dot: "bg-red-500", pill: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-600" },
  { key: "backup", label: "Backup", dot: "bg-slate-500", pill: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
] as const;
// A light wash of each stage's colour for its tab (the dots above use the same hues).
const STAGE_TINT: Record<string, string> = {
  new: "#71717a", qualified: "#10b981", contacted: "#f59e0b", interview_sent: "#0ea5e9", interview_booked: "#8b5cf6",
  hired: "#16a34a", fired: "#ea580c", rejected: "#ef4444", backup: "#64748b",
};
const STAGE_ICONS: Record<string, LucideIcon> = { new: Sparkles, qualified: CircleCheck, contacted: Mail, interview_sent: Send, interview_booked: CalendarDays, hired: CircleCheck, fired: X, rejected: X, backup: StickyNote };
const stageOf = (key: string) => STAGES.find((s) => s.key === key) ?? STAGES[0];
// The stages a role card lists; the rest are one click away on the role's own page.
const CARD_STAGES = ["new", "qualified", "interview_sent", "interview_booked", "hired", "rejected"];

type RoleLook = { icon: LucideIcon; blurb: string; head: string; soft: string; ink: string; edge: string };
const ROLE_LOOKS: Record<string, RoleLook> = {
  "Virtual Assistant": { icon: UserCog, blurb: "Operations support", head: "from-violet-500 to-purple-700", soft: "bg-violet-50 dark:bg-violet-950/40", ink: "text-violet-700 dark:text-violet-300", edge: "border-l-violet-500" },
  "B2B Setter": { icon: Briefcase, blurb: "Books contractors onto sales calls", head: "from-sky-500 to-blue-700", soft: "bg-sky-50 dark:bg-sky-950/40", ink: "text-sky-700 dark:text-sky-300", edge: "border-l-sky-500" },
  "Client Sales Rep": { icon: Headset, blurb: "Books estimates with homeowners", head: "from-teal-500 to-emerald-700", soft: "bg-emerald-50 dark:bg-emerald-950/40", ink: "text-emerald-700 dark:text-emerald-600", edge: "border-l-emerald-500" },
  "Media Buyer": { icon: TrendingUp, blurb: "Runs the Meta ads", head: "from-orange-500 to-red-600", soft: "bg-orange-50 dark:bg-orange-950/40", ink: "text-orange-700 dark:text-orange-300", edge: "border-l-orange-500" },
  "Video Editor": { icon: Clapperboard, blurb: "Edits the ad videos", head: "from-amber-500 to-orange-700", soft: "bg-amber-50 dark:bg-amber-950/40", ink: "text-amber-800 dark:text-amber-300", edge: "border-l-amber-500" },
};
const EXTRA_LOOKS: RoleLook[] = [
  { icon: Monitor, blurb: "Applications", head: "from-pink-500 to-rose-700", soft: "bg-pink-50 dark:bg-pink-950/40", ink: "text-pink-700 dark:text-pink-300", edge: "border-l-pink-500" },
  { icon: Users, blurb: "Applications", head: "from-indigo-500 to-indigo-800", soft: "bg-indigo-50 dark:bg-indigo-950/40", ink: "text-indigo-700 dark:text-indigo-300", edge: "border-l-indigo-500" },
];

// ---------------------------------------------------------------- reading an application

const find = (a: Applicant, re: RegExp) => a.answers.find((x) => re.test(x.q))?.a ?? null;
const testTask = (a: Applicant) => { const t = find(a, /test task/i); return t !== null && /^\s*(no answer|n\/?a|-)?\s*$/i.test(t) ? null : t; };
const willingToTest = (a: Applicant) => /^\s*(yes|yeah|sure|of course|absolutely)/i.test(testTask(a) ?? "");
const motivation = (a: Applicant) => find(a, /goal|motivat|why do you want|why are you/i);
const background = (a: Applicant) => find(a, /experience|industr|background|tell us about/i);
const money = (s: string | null) => (s === null ? null : /^[\d.,\s]+$/.test(s) ? `$${s.trim()}` : s);
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
const day = (ms: number | null) => (ms === null ? "–" : new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }));

/** 0 = none, 2 = some, 3 = strong; anything unrecognised counts as a little. */
function level(text: string): { n: number; tone: string; bar: string; box: string } {
  const strong = { n: 3, tone: "text-emerald-700 dark:text-emerald-600", bar: "bg-emerald-500", box: "bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900" };
  const some = { n: 2, tone: "text-amber-700 dark:text-amber-300", bar: "bg-amber-500", box: "bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:border-amber-900" };
  const none = { n: 0, tone: "text-zinc-500", bar: "bg-zinc-400", box: "bg-zinc-50 border-zinc-200 dark:bg-zinc-800/60 dark:border-zinc-700" };
  if (/^\s*(no|none|never)\b|no experience|not experienced/i.test(text)) return none;
  if (/very|expert|advanced|highly|proficient/i.test(text)) return strong;
  if (/some|basic|intermediate|familiar|moderate/i.test(text)) return some;
  return { ...some, n: 1 };
}
const knows = (a: Applicant, tool: RegExp) => a.skills.some((s) => tool.test(s.label) && level(s.level).n > 0);

// ---------------------------------------------------------------- video, next steps, invite

function InviteLine({ a }: { a: Applicant }) {
  if (a.invite === null) return null;
  const at = a.invite.at === null ? "" : new Date(a.invite.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  if (a.invite.status === "sending") return <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><Send size={13} className="animate-pulse" />Sending the invite…</span>;
  if (a.invite.status === "failed") return <span className="inline-flex items-start gap-1.5 text-xs text-red-600"><Send size={13} className="mt-0.5 shrink-0" />{a.invite.error ?? "The invite was not sent."}</span>;
  return <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300"><CircleCheck size={13} />Invite emailed {at}{a.invite.by ? ` by ${a.invite.by}` : ""}</span>;
}

/** The buttons that move an applicant to the next step of the pipeline. */
function StageActions({ a, onInvite }: { a: Applicant; onInvite: () => void }) {
  const update = useMutation(api.hiring.update);
  const move = (stage: string, done: string) => update({ submissionId: a.submissionId, stage }).then(() => toast.success(done)).catch((e) => toast.error(errorMessage(e)));
  const qualify = <button key="q" className="btn-primary" onClick={() => move("qualified", `${a.name} is qualified`)}><CircleCheck size={15} />Qualify</button>;
  const invite = (label: string, primary: boolean) => <button key="i" className={primary ? "btn-primary" : "btn"} disabled={a.invite?.status === "sending"} onClick={onInvite}><Send size={15} />{label}</button>;
  const backup = <button key="b" className="btn" onClick={() => move("backup", `${a.name} moved to Backup`)}>Backup</button>;
  const reject = <button key="r" className="btn text-red-600 dark:text-red-400" onClick={() => move("rejected", `${a.name} rejected`)}><X size={15} />Reject</button>;
  if (a.videoUrl === null && ["new", "contacted", "backup"].includes(a.stage)) {
    // No intro video: it can't move forward, only be parked or rejected.
    return <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">{a.stage === "backup" ? reject : [backup, reject]}</div>;
  }
  const steps: Record<string, React.ReactNode[]> = {
    new: [invite("Invite now", false), qualify, backup, reject],
    contacted: [invite("Invite now", false), qualify, backup, reject],
    backup: [invite("Invite now", false), qualify, reject],
    qualified: [invite("Send interview invite", true), backup, reject],
    interview_sent: [<button key="k" className="btn-primary" onClick={() => move("interview_booked", "Marked as interview booked")}><CalendarDays size={15} />Mark interview booked</button>, invite("Send the invite again", false), reject],
    interview_booked: [<button key="h" className="btn-primary" onClick={() => move("hired", `${a.name} hired`)}><CircleCheck size={15} />Hire</button>, reject],
    hired: [<button key="f" className="btn" onClick={() => move("fired", "Marked as fired")}>Mark as fired</button>],
    fired: [<button key="n" className="btn" onClick={() => move("new", "Moved back to New")}>Move back to New</button>],
    rejected: [<button key="n" className="btn" onClick={() => move("new", "Moved back to New")}>Move back to New</button>],
  };
  return <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">{steps[a.stage] ?? steps.new}</div>;
}

// How a role is named in the invite email (same map as ROLE_TITLES in convex/hiring.ts).
const ROLE_TITLES: Record<string, string> = { "Client Sales Rep": "Client Sales Rep / Appointment Setter" };

const fillInvite = (text: string, a: Applicant, link: string) =>
  text.replaceAll("{first_name}", a.name.trim().split(/\s+/)[0] ?? "").replaceAll("{name}", a.name.trim()).replaceAll("{role}", ROLE_TITLES[a.role] ?? a.role).replaceAll("{link}", link);

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button aria-label="Close" className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div role="dialog" aria-label={title} className={`card relative max-h-[90vh] w-full overflow-y-auto p-6 ${wide ? "max-w-2xl" : "max-w-xl"}`}>
        <div className="mb-4 flex items-center gap-3"><span className="accent-bar" /><h2 className="flex-1 text-lg font-semibold">{title}</h2><button aria-label="Close" onClick={onClose} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

/** Shows the exact email before it goes out; nothing is sent until Send is pressed. */
type Compose = { id: string; mode: "invite" | "message" };

/** Ready-made one-off emails; the text stays editable before sending. */
const QUICK_MESSAGES: Array<{ label: string; subject: string; body: (first: string) => string }> = [
  {
    label: "Loom link not working",
    subject: "Your intro video link",
    body: (first) => `Hi ${first},\n\nI just received your application, but the Loom video link is not working. Would you mind sending a new one?\n\nThanks,\nEmanuel`,
  },
  {
    label: "No video sent",
    subject: "Your intro video",
    body: (first) => `Hi ${first},\n\nThanks for applying. I couldn't find an intro video in your application. Could you record a short Loom introducing yourself and send me the link?\n\nThanks,\nEmanuel`,
  },
];

/**
 * One email to one applicant. "invite" starts from the saved invite template and moves them to Interview sent;
 * "message" is any other email and changes nothing else. Either way the text can be changed for this email only.
 */
function ComposeDialog({ a, mode, isOwner, onClose, onSettings }: { a: Applicant; mode: "invite" | "message"; isOwner: boolean; onClose: () => void; onSettings: () => void }) {
  const cfg = useQuery(api.hiring.invite);
  if (cfg === undefined) return <Modal title={mode === "invite" ? "Interview invite" : "Email"} onClose={onClose}><p className="text-sm text-slate-500">Loading…</p></Modal>;
  const link = cfg.settings.links[a.role] || cfg.settings.link;
  const blocker = !a.email
    ? "This applicant has no email address in the application."
    : cfg.from === null
      ? "Gmail isn't connected yet, so the dashboard can't send email."
      : mode === "invite" && link === ""
        ? `No interview booking link is set${cfg.settings.link === "" ? "" : ` for ${a.role}`}.`
        : null;
  if (blocker) {
    return (
      <Modal title={mode === "invite" ? `Interview invite for ${a.name}` : `Email ${a.name}`} onClose={onClose}>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
          <p>{blocker}</p>
          {isOwner && cfg.from === null && a.email && <Link to="/connections" className="btn-primary mt-3">Connect Gmail</Link>}
          {isOwner && cfg.from !== null && a.email && mode === "invite" && <button className="btn-primary mt-3" onClick={onSettings}>Set the booking link</button>}
          {!isOwner && <p className="mt-2">Ask the owner to set this up.</p>}
        </div>
      </Modal>
    );
  }
  return (
    <ComposeForm
      key={mode}
      a={a}
      mode={mode}
      from={cfg.from ?? ""}
      gmailError={cfg.gmailError}
      isOwner={isOwner}
      onSettings={onSettings}
      onClose={onClose}
      initial={mode === "invite" ? { subject: fillInvite(cfg.settings.subject, a, link), body: fillInvite(cfg.settings.body, a, link) } : { subject: "", body: "" }}
    />
  );
}

function ComposeForm({ a, mode, from, gmailError, isOwner, onSettings, onClose, initial }: {
  a: Applicant; mode: "invite" | "message"; from: string; gmailError: string | null; isOwner: boolean; onSettings: () => void; onClose: () => void; initial: { subject: string; body: string };
}) {
  const send = useMutation(api.hiring.sendInvite);
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const first = a.name.trim().split(/\s+/)[0] ?? "";
  const edited = mode === "invite" && (f.subject !== initial.subject || f.body !== initial.body);
  const ready = f.subject.trim() !== "" && f.body.trim() !== "";
  return (
    <Modal title={mode === "invite" ? `Interview invite for ${a.name}` : `Email ${a.name}`} onClose={onClose} wide>
      <dl className="space-y-1.5 text-sm">
        <div className="grid grid-cols-[4.5rem_1fr] gap-2"><dt className="text-slate-500">From</dt><dd>{from}</dd></div>
        <div className="grid grid-cols-[4.5rem_1fr] gap-2"><dt className="text-slate-500">To</dt><dd>{a.name} &lt;{a.email}&gt;</dd></div>
      </dl>
      {mode === "message" && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Start from:</span>
          {QUICK_MESSAGES.map((q) => (
            <button key={q.label} className="pill" onClick={() => setF({ subject: q.subject, body: q.body(first) })}>{q.label}</button>
          ))}
        </div>
      )}
      <div className="mt-4 space-y-3">
        <div><label className="label" htmlFor="c-subject">Subject</label><input id="c-subject" className="input" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></div>
        <div><label className="label" htmlFor="c-body">Text</label><textarea id="c-body" className="input min-h-56 font-sans leading-relaxed" value={f.body} placeholder={`Hi ${first},`} onChange={(e) => setF({ ...f, body: e.target.value })} /></div>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {mode === "invite"
          ? <>Changes here are for this email only. {edited && <button className="underline" onClick={() => setF(initial)}>Undo my changes</button>}</>
          : "Sent from your Gmail. Their stage doesn't change; the email is added to their notes."}
      </p>
      {gmailError && <p className="mt-3 text-sm text-red-600">The last send had a problem: {gmailError}</p>}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        {isOwner && mode === "invite" && <button className="btn mr-auto" onClick={onSettings}><Settings2 size={15} />Edit the saved template</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button
          className="btn-primary"
          disabled={busy || !ready}
          onClick={() => {
            setBusy(true);
            const args = mode === "invite"
              ? { submissionId: a.submissionId, kind: "invite" as const, ...(edited ? { subject: f.subject, body: f.body } : {}) }
              : { submissionId: a.submissionId, kind: "message" as const, subject: f.subject, body: f.body };
            send(args)
              .then(() => { toast.success(mode === "invite" ? `Sending the invite to ${a.name}` : `Sending your email to ${a.name}`); onClose(); })
              .catch((e) => { toast.error(errorMessage(e)); setBusy(false); });
          }}
        >
          <Send size={15} />{busy ? "Sending…" : "Send the email"}
        </button>
      </div>
    </Modal>
  );
}

/** Opens a one-off email to the applicant. */
function EmailButton({ a, onEmail, compact = false }: { a: Applicant; onEmail: () => void; compact?: boolean }) {
  if (!a.email) return null;
  return <button className="btn shrink-0" onClick={onEmail} title="Send this applicant a custom email" aria-label="Email"><Mail size={15} /><span className={compact ? "hidden 2xl:inline" : ""}>Email</span></button>;
}

function InviteSettings({ roles, onClose }: { roles: string[]; onClose: () => void }) {
  const cfg = useQuery(api.hiring.invite);
  if (cfg === undefined) return <Modal title="Invite email" onClose={onClose} wide><p className="text-sm text-slate-500">Loading…</p></Modal>;
  return <InviteForm key="form" roles={roles} from={cfg.from} initial={cfg.settings} onClose={onClose} />;
}

function InviteForm({ roles, from, initial, onClose }: { roles: string[]; from: string | null; initial: { subject: string; body: string; link: string; links: Record<string, string> }; onClose: () => void }) {
  const save = useMutation(api.hiring.saveInvite);
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Invite email" onClose={onClose} wide>
      <p className="text-sm text-slate-500">{from ? <>Sent from <b className="text-slate-800 dark:text-zinc-200">{from}</b>.</> : <>Gmail isn't connected yet. <Link to="/connections" className="hue-text font-medium underline">Connect it</Link> so invites can be sent.</>} In the text, {"{first_name}"}, {"{role}"} and {"{link}"} are filled in for each applicant.</p>
      <div className="mt-4 space-y-4">
        <div><label className="label" htmlFor="inv-link">Interview booking link (used for every role unless one is set below)</label><input id="inv-link" className="input" placeholder="https://…" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></div>
        <details className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-700" open={Object.keys(f.links).length > 0}>
          <summary className="cursor-pointer text-sm font-medium">A different link per role</summary>
          <div className="mt-3 space-y-3">{roles.map((r) => <div key={r}><label className="label" htmlFor={`inv-${r}`}>{r}</label><input id={`inv-${r}`} className="input" placeholder="Leave empty to use the link above" value={f.links[r] ?? ""} onChange={(e) => setF({ ...f, links: { ...f.links, [r]: e.target.value } })} /></div>)}</div>
        </details>
        <div><label className="label" htmlFor="inv-subject">Subject</label><input id="inv-subject" className="input" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></div>
        <div><label className="label" htmlFor="inv-body">Text</label><textarea id="inv-body" className="input min-h-64 font-sans leading-relaxed" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={() => { setBusy(true); save(f).then(() => { toast.success("Invite email saved"); onClose(); }).catch((e) => { toast.error(errorMessage(e)); setBusy(false); }); }}>Save</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- small pieces

function StagePill({ stage }: { stage: string }) {
  const s = stageOf(stage);
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${s.pill}`}><span className={`h-1.5 w-1.5 rounded-full ${stage === "hired" ? "bg-white" : s.dot}`} />{s.label}</span>;
}

function Score({ n }: { n: number }) {
  const tone = n >= 8 ? "bg-emerald-600 text-white" : n >= 5 ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300";
  return <span title="Claude's read of the written answers, 1 to 10. It has not watched the video." className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${tone}`}><Brain size={12} />{n}/10</span>;
}

function Chip({ active, onClick, children, tint }: { active: boolean; onClick: () => void; children: React.ReactNode; tint?: string }) {
  const style = tint === undefined ? undefined : ({
    background: active ? "#ffffff" : `color-mix(in srgb, ${tint} 9%, #f6f7f9)`,
    borderColor: active ? `color-mix(in srgb, ${tint} 55%, #ffffff)` : `color-mix(in srgb, ${tint} 18%, transparent)`,
    boxShadow: active ? `0 0 0 3px color-mix(in srgb, ${tint} 14%, transparent)` : undefined,
    "--tint": tint,
  } as React.CSSProperties);
  return (
    <button onClick={onClick} aria-pressed={active} className={`pill ${tint ? "pill-tint" : ""}`} style={style}>
      {children}
    </button>
  );
}

function Card({ a, look, onOpen, onInvite, onEmail }: { a: Applicant; look: RoleLook; onOpen: () => void; onInvite: () => void; onEmail: () => void }) {
  const [playing, setPlaying] = useState(false);
  const why = motivation(a);
  const past = background(a);
  const task = testTask(a);
  return (
    <article className={`card border-l-4 transition hover:shadow-md ${look.edge}`}>
    <button onClick={onOpen} className="block w-full p-5 pb-4 text-left" aria-label={`Open ${a.name}`}>
      <div className="flex items-start gap-4">
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-sm font-semibold text-white ${look.head}`}>{initials(a.name)}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-semibold">{a.name}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${look.soft} ${look.ink}`}>{a.role}</span>
            {task !== null && <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"><ClipboardCheck size={12} />Test task: {willingToTest(a) ? "yes" : task.slice(0, 24)}</span>}
            {a.aiScore !== null && <Score n={a.aiScore} />}
            {a.applications > 1 && <span title="Applied more than once; shown as one applicant" className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">Applied {a.applications}×</span>}
            {a.videoUrl === null && <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950 dark:text-red-300"><VideoOff size={12} />No video</span>}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-zinc-500">
            {a.email && <span className="inline-flex items-center gap-1.5"><Mail size={13} />{a.email}</span>}
            {a.phone && <span className="inline-flex items-center gap-1.5"><Phone size={13} />{a.phone}</span>}
            {a.location && <span className="inline-flex items-center gap-1.5"><MapPin size={13} />{a.location}</span>}
          </div>
        </div>
        <div className="shrink-0 text-right"><StagePill stage={a.stage} /><div className="mt-1 text-xs text-zinc-500">{day(a.submittedAt)}</div></div>
      </div>
      {(a.earnsNow || a.wantsToEarn || why) && (
        <div className="mt-4 space-y-2 border-t border-dashed border-zinc-200 pt-3 text-sm dark:border-zinc-800">
          {(a.earnsNow || a.wantsToEarn) && (
            <div className="flex items-center gap-2"><DollarSign size={15} className="shrink-0 text-emerald-600" /><span className="text-zinc-600 dark:text-zinc-300">Earns <b className="text-zinc-900 dark:text-white">{money(a.earnsNow) ?? "not given"}</b> now, wants <b className="text-zinc-900 dark:text-white">{money(a.wantsToEarn) ?? "not given"}</b> in 6 months</span></div>
          )}
          {why && <div className="flex items-start gap-2"><Target size={15} className="mt-0.5 shrink-0 text-orange-500" /><span className="line-clamp-1 text-zinc-600 dark:text-zinc-300">{why}</span></div>}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {a.skills.map((s) => { const l = level(s.level); return <span key={s.label} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${l.box}`}><span className={`h-1.5 w-1.5 rounded-full ${l.bar}`} /><b>{s.label}</b><span className={l.tone}>{s.level}</span></span>; })}
        {past && <span className="inline-flex max-w-xs items-center gap-1.5 truncate rounded-full bg-sky-50 px-2.5 py-1 text-xs text-sky-800 dark:bg-sky-950/50 dark:text-sky-200"><Briefcase size={12} className="shrink-0" /><span className="truncate">{past}</span></span>}
        {a.startWhen && <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-1 text-xs text-violet-800 dark:bg-violet-950/50 dark:text-violet-200"><CalendarDays size={12} />Start: {a.startWhen}</span>}
        {a.worksEst && <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"><Clock size={12} />US Eastern hours: {a.worksEst}</span>}
      </div>
    </button>
    {playing && a.videoUrl && <div className="px-5 pb-4"><Video url={a.videoUrl} /></div>}
    <div className="flex flex-nowrap items-center gap-2 border-t border-zinc-100 px-5 py-3 dark:border-zinc-800">
      {a.videoUrl ? (
        <button className="btn min-w-36 flex-1 justify-center whitespace-nowrap py-2.5" aria-expanded={playing} onClick={() => setPlaying(!playing)}>
          <Play size={16} />{playing ? "Hide the video" : "Watch the video"}
        </button>
      ) : (
        <span className="inline-flex min-w-36 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-red-200 bg-red-50 py-2.5 text-sm font-semibold text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          <VideoOff size={16} />Video not submitted
        </span>
      )}
      <InviteLine a={a} />
      <SheetLink a={a} compact />
      <EmailButton a={a} onEmail={onEmail} compact />
      <StageActions a={a} onInvite={onInvite} />
    </div>
    </article>
  );
}

// ---------------------------------------------------------------- the applicant panel

function Section({ icon: Icon, tint, title, children }: { icon: LucideIcon; tint: string; title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-zinc-200 px-6 py-5 dark:border-zinc-800">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Icon size={16} className={tint} />{title}</h3>
      {children}
    </section>
  );
}

/** Opens the applicant's own row in the Google Sheet, highlighted. */
function SheetLink({ a, compact = false }: { a: Applicant; compact?: boolean }) {
  return (
    <a
      href={a.sheetUrl}
      target="_blank"
      rel="noreferrer"
      title="Opens the spreadsheet on this applicant's row"
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
    >
      <Sheet size={15} /><span className={compact ? "hidden 2xl:inline" : ""}>Sheet row</span>
    </a>
  );
}

function Drawer({ a, look, onClose, onInvite, onEmail }: { a: Applicant; look: RoleLook; onClose: () => void; onInvite: () => void; onEmail: () => void }) {
  const update = useMutation(api.hiring.update);
  const addNote = useMutation(api.hiring.addNote);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const task = testTask(a);
  const why = motivation(a);
  const other = a.answers.filter((x) => x.a !== task && x.a !== why);
  const facts: Array<[LucideIcon, string, React.ReactNode]> = [
    [Mail, "Email", a.email ? <a className="text-blue-600 hover:underline dark:text-blue-400" href={`mailto:${a.email}`}>{a.email}</a> : "–"],
    [Phone, "Phone", a.phone ?? "–"],
    [MapPin, "Location", a.location ?? "–"],
    [CalendarDays, "Applied", day(a.submittedAt)],
    [Clock, "US Eastern hours", a.worksEst ?? "–"],
    [CalendarDays, "Can start", a.startWhen ?? "–"],
    [Sparkles, "Found us on", a.heardFrom ?? "–"],
  ];
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button aria-label="Close" className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="relative h-full w-full max-w-xl overflow-y-auto bg-white shadow-2xl dark:bg-zinc-950">
        <div className="p-6">
          <div className="flex items-start gap-4">
            <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-lg font-semibold text-white ${look.head}`}>{initials(a.name)}</div>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-semibold">{a.name}</h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${look.soft} ${look.ink}`}>{a.role}</span>
                <SheetLink a={a} />
                <label className="relative">
                  <span className="sr-only">Stage</span>
                  <select value={a.stage} onChange={(e) => update({ submissionId: a.submissionId, stage: e.target.value }).catch((err) => toast.error(errorMessage(err)))}
                    className={`cursor-pointer appearance-none rounded-full py-1 pl-3 pr-7 text-xs font-medium outline-none ${stageOf(a.stage).pill}`}>
                    {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                  <ChevronDown size={12} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                </label>
                {a.aiScore !== null && <Score n={a.aiScore} />}
              </div>
            </div>
            <button aria-label="Close" onClick={onClose} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"><X size={18} /></button>
          </div>

          <div className="mt-5 flex items-center gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-zinc-200/70 dark:bg-zinc-800"><ClipboardCheck size={18} className="text-zinc-600 dark:text-zinc-300" /></div>
            <div className="min-w-0"><div className="font-semibold">Test task: {task === null ? "no answer" : willingToTest(a) ? "willing" : "see answer"}</div><div className="truncate text-sm text-zinc-500">{task ?? "No answer about a test task in this application."}</div></div>
          </div>
          <div className="mt-3">{a.videoUrl ? <Video url={a.videoUrl} /> : <div className="rounded-xl border border-dashed border-zinc-300 p-4 text-sm text-zinc-500 dark:border-zinc-700">Video not submitted. The application has no intro video link.</div>}</div>
          <div className="mt-5 rounded-xl bg-zinc-50 p-4 dark:bg-zinc-900">
            <div className="mb-2 text-xs font-medium text-slate-500">Next step</div>
            <div className="flex flex-wrap items-center gap-2"><StageActions a={a} onInvite={onInvite} /><EmailButton a={a} onEmail={onEmail} /></div>
            {a.invite && <div className="mt-2.5"><InviteLine a={a} /></div>}
          </div>
        </div>

        {a.aiReason && (
          <Section icon={Brain} tint="text-emerald-600" title="Claude's first read">
            <p className="rounded-xl bg-emerald-50 p-4 text-sm leading-relaxed text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100">{a.aiReason}</p>
            <p className="mt-2 text-xs text-zinc-500">From the written answers only. Claude has not watched the video.</p>
          </Section>
        )}

        <Section icon={Mail} tint="text-blue-600" title="Contact">
          <dl className="space-y-2.5 text-sm">
            {facts.map(([Icon, label, value]) => (
              <div key={label} className="grid grid-cols-[1.25rem_8.5rem_1fr] items-center gap-2"><Icon size={15} className="text-zinc-400" /><dt className="text-zinc-500">{label}</dt><dd className="min-w-0 break-words">{value}</dd></div>
            ))}
          </dl>
        </Section>

        {a.skills.length > 0 && (
          <Section icon={Wrench} tint="text-violet-600" title="Tools">
            <div className="grid gap-3 sm:grid-cols-2">
              {a.skills.map((s) => {
                const l = level(s.level);
                return (
                  <div key={s.label} className={`rounded-xl border p-3.5 ${l.box}`}>
                    <div className="text-sm text-zinc-600 dark:text-zinc-300">{s.label}</div>
                    <div className={`font-semibold ${l.tone}`}>{s.level}</div>
                    <div className="mt-2 flex gap-1.5">{[1, 2, 3].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= l.n ? l.bar : "bg-zinc-200 dark:bg-zinc-700"}`} />)}</div>
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {why && <Section icon={Target} tint="text-orange-500" title="Motivation"><p className="whitespace-pre-wrap text-sm leading-relaxed">{why}</p></Section>}

        {(a.earnsNow || a.wantsToEarn) && (
          <Section icon={DollarSign} tint="text-emerald-600" title="Pay">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-sky-50 p-4 text-center dark:border-emerald-900 dark:from-emerald-950/40 dark:to-sky-950/40">
              <div><div className="text-xs text-zinc-500">Earns now</div><div className="text-2xl font-semibold text-emerald-700 dark:text-emerald-600">{money(a.earnsNow) ?? "–"}</div></div>
              <ChevronRight size={18} className="text-zinc-400" />
              <div><div className="text-xs text-zinc-500">Wants in 6 months</div><div className="text-2xl font-semibold text-blue-700 dark:text-blue-300">{money(a.wantsToEarn) ?? "–"}</div></div>
            </div>
          </Section>
        )}

        {other.length > 0 && (
          <Section icon={Briefcase} tint="text-sky-600" title="The rest of the application">
            <dl className="space-y-4 text-sm">{other.map((x) => <div key={x.q}><dt className="text-xs font-medium text-zinc-500">{x.q}</dt><dd className="mt-1 whitespace-pre-wrap leading-relaxed">{/^https?:\/\/\S+$/.test(x.a) ? <a className="break-all text-blue-600 hover:underline dark:text-blue-400" href={x.a} target="_blank" rel="noreferrer">{x.a}</a> : x.a}</dd></div>)}</dl>
          </Section>
        )}

        <Section icon={StickyNote} tint="text-rose-500" title={`Notes (${a.notes.length})`}>
          {a.notes.length > 0 && (
            <ul className="mb-3 space-y-2">
              {a.notes.map((n) => <li key={n.id} className="rounded-xl bg-amber-50 p-3 text-sm dark:bg-amber-950/30"><p className="whitespace-pre-wrap">{n.text}</p><p className="mt-1 text-xs text-zinc-500">{n.by ?? "Someone"} · {new Date(n.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p></li>)}
            </ul>
          )}
          <textarea className="input min-h-24" placeholder="Add a note about this applicant…" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-primary mt-2 w-full" disabled={saving || note.trim() === ""} onClick={() => { setSaving(true); addNote({ submissionId: a.submissionId, text: note }).then(() => setNote("")).catch((e) => toast.error(errorMessage(e))).finally(() => setSaving(false)); }}>
            Add note
          </button>
        </Section>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- qualification screen

/** One new applicant at a time: watch, read, tick the criteria, decide. */
function Screening({ queue, criteria, lookOf, onOpen }: { queue: Applicant[]; criteria: Record<string, string[]>; lookOf: (role: string) => RoleLook; onOpen: (id: string) => void }) {
  const [skipped, setSkipped] = useState(0);
  if (queue.length === 0) return <div className="card p-10 text-center"><CircleCheck size={28} className="mx-auto text-emerald-600" /><p className="mt-3 font-semibold">Nobody is waiting for a first look.</p><p className="mt-1 text-sm text-slate-500">New applications show up here as they come in.</p></div>;
  const a = queue[skipped % queue.length];
  return <ScreenOne key={a.submissionId} a={a} left={queue.length} look={lookOf(a.role)} criteria={criteria[a.role] ?? []} onSkip={() => setSkipped(skipped + 1)} onOpen={() => onOpen(a.submissionId)} />;
}

function ScreenOne({ a, left, look, criteria, onSkip, onOpen }: { a: Applicant; left: number; look: RoleLook; criteria: string[]; onSkip: () => void; onOpen: () => void }) {
  const update = useMutation(api.hiring.update);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const decide = (stage: string, done: string) => update({ submissionId: a.submissionId, stage }).then(() => toast.success(done)).catch((e) => toast.error(errorMessage(e)));
  const task = testTask(a);
  const why = motivation(a);
  const rest = a.answers.filter((x) => x.a !== task && x.a !== why);
  const met = criteria.filter((c) => ticked[c]).length;
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-4 p-6">
        <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-lg font-semibold text-white ${look.head}`}>{initials(a.name)}</div>
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-bold">{a.name}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${look.soft} ${look.ink}`}>{a.role}</span>
            {a.aiScore !== null && <Score n={a.aiScore} />}
            {a.location && <span className="inline-flex items-center gap-1"><MapPin size={13} />{a.location}</span>}
            <span>applied {day(a.submittedAt)}</span>
          </div>
        </div>
        <div className="text-right text-sm text-slate-500"><b className="text-2xl tabular-nums text-slate-900 dark:text-white">{left}</b><div>left to screen</div></div>
      </div>

      <div className="grid gap-6 border-t border-zinc-200/80 p-6 lg:grid-cols-2 dark:border-zinc-800">
        <div className="min-w-0 space-y-5">
          {a.videoUrl ? <Video url={a.videoUrl} /> : <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-zinc-300 text-sm text-slate-500 dark:border-zinc-700">Video not submitted</div>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {[["Earns now", money(a.earnsNow) ?? "–"], ["Wants in 6 months", money(a.wantsToEarn) ?? "–"], ["Can start", a.startWhen ?? "–"], ["US Eastern hours", a.worksEst ?? "–"], ["Test task", task === null ? "no answer" : willingToTest(a) ? "willing" : task], ["Found us on", a.heardFrom ?? "–"]].map(([k, v]) => (
              <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold">{v}</dd></div>
            ))}
          </dl>
          {a.skills.length > 0 && <div className="flex flex-wrap gap-2">{a.skills.map((sk) => { const l = level(sk.level); return <span key={sk.label} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${l.box}`}><span className={`h-1.5 w-1.5 rounded-full ${l.bar}`} /><b>{sk.label}</b><span className={l.tone}>{sk.level}</span></span>; })}</div>}
          {a.aiReason && <p className="rounded-xl bg-emerald-50 p-4 text-sm leading-relaxed text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100"><b>Claude's first read: </b>{a.aiReason} <span className="text-emerald-800/70 dark:text-emerald-200/70">(Written answers only; it has not watched the video.)</span></p>}
        </div>

        <div className="min-w-0 space-y-5">
          {criteria.length > 0 && (
            <fieldset className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-700">
              <legend className="px-1 text-sm font-semibold">What makes a qualified {a.role} <span className="font-normal text-slate-500">({met} of {criteria.length} ticked)</span></legend>
              <div className="space-y-2.5">
                {criteria.map((c) => (
                  <label key={c} className="flex cursor-pointer items-start gap-3 text-sm">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={ticked[c] ?? false} onChange={(e) => setTicked({ ...ticked, [c]: e.target.checked })} />
                    <span className={ticked[c] ? "text-slate-900 dark:text-white" : "text-slate-600 dark:text-zinc-300"}>{c}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {why && <div><h3 className="text-xs font-medium text-slate-500">Motivation</h3><p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{why}</p></div>}
          {rest.map((x) => <div key={x.q}><h3 className="text-xs font-medium text-slate-500">{x.q}</h3><p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{x.a}</p></div>)}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200/80 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <button className="btn" onClick={onOpen}>Open the full profile</button>
        <span className="flex-1" />
        <button className="btn text-red-600 dark:text-red-400" onClick={() => decide("rejected", `${a.name} rejected`)}><X size={15} />Reject</button>
        <button className="btn" onClick={() => decide("backup", `${a.name} moved to Backup`)}>Backup</button>
        <button className="btn" onClick={onSkip}><SkipForward size={15} />Skip for now</button>
        {a.videoUrl === null ? (
          <span className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"><VideoOff size={16} />No video, can't qualify</span>
        ) : (
          <button className="btn-primary !px-6 !py-2.5 !text-base" onClick={() => decide("qualified", `${a.name} is qualified`)}><CircleCheck size={17} />Qualify</button>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- page

export default function HiringPage({ isOwner }: { isOwner: boolean }) {
  const applicants = useQuery(api.hiring.list) as Applicant[] | undefined;
  const sources = useQuery(api.hiring.sources);
  const refresh = useMutation(api.hiring.refresh);
  const [view, setView] = useState<string>("overview"); // overview | recent | best | <role>
  const [stage, setStage] = useState<string>("new");
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<{ test: boolean; video: boolean; est: boolean; slack: boolean }>({ test: false, video: false, est: false, slack: false });
  const [openId, setOpenId] = useState<string | null>(null);
  const [showCriteria, setShowCriteria] = useState(false);
  const [compose, setCompose] = useState<Compose | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [screenRole, setScreenRole] = useState("all");
  const [weekAgo] = useState(() => Date.now() - 7 * 86_400_000);

  const roles = useMemo(() => {
    const names = new Set<string>([...(sources?.sheets ?? []).map((s) => s.role), ...(applicants ?? []).map((a) => a.role)]);
    const known = Object.keys(ROLE_LOOKS).filter((r) => names.has(r));
    return [...known, ...[...names].filter((r) => !ROLE_LOOKS[r]).sort()];
  }, [sources, applicants]);
  const lookOf = (role: string): RoleLook => ROLE_LOOKS[role] ?? EXTRA_LOOKS[Math.max(0, roles.filter((r) => !ROLE_LOOKS[r]).indexOf(role)) % EXTRA_LOOKS.length];

  const header = (
    <header>
      <h1 className="text-3xl font-bold tracking-tight">Hiring pipeline</h1>
      <p className="mt-1 text-zinc-500">{applicants && applicants.length > 0 ? <><b className="text-amber-500">{applicants.length}</b> applicants across {roles.length} roles</> : "Everyone who applied, role by role."}</p>
    </header>
  );
  if (applicants === undefined || sources === undefined) return <div className="space-y-6">{header}<div className="text-sm text-zinc-500">Loading…</div></div>;
  if (!sources.connected) {
    return (
      <div className="space-y-6">
        {header}
        <div className="card p-8 text-center">
          <p className="mx-auto max-w-md text-sm text-zinc-500">The application spreadsheets aren't connected yet, so there are no applicants to show.</p>
          {isOwner && <Link to="/connections" className="btn-primary mt-4">Connect Google Sheets</Link>}
        </div>
      </div>
    );
  }

  const all = applicants;
  const count = (rows: Applicant[], key: string) => rows.filter((a) => a.stage === key).length;
  const failed = sources.sheets.filter((s) => s.lastError);
  const open = openId === null ? null : all.find((a) => a.submissionId === openId) ?? null;
  const isRole = !["overview", "recent", "best", "screen"].includes(view);
  const inRole = isRole ? all.filter((a) => a.role === view) : [];
  const needle = q.trim().toLowerCase();
  const matches = (a: Applicant) =>
    (needle === "" || [a.name, a.email, a.location, a.phone].some((x) => x?.toLowerCase().includes(needle))) &&
    (!only.test || willingToTest(a)) && (!only.video || a.videoUrl !== null) && (!only.est || /^\s*yes/i.test(a.worksEst ?? "")) && (!only.slack || knows(a, /slack/i));

  let shown: Applicant[] = [];
  if (view === "overview") shown = needle === "" ? [] : all.filter(matches);
  else if (view === "recent") shown = all.filter((a) => (a.submittedAt ?? 0) >= weekAgo).filter(matches);
  else if (view === "best") shown = all.filter((a) => (a.aiScore ?? 0) >= 8 && ["new", "qualified", "contacted"].includes(a.stage)).sort((x, y) => (y.aiScore ?? 0) - (x.aiScore ?? 0)).filter(matches);
  else shown = inRole.filter((a) => stage === "all" || a.stage === stage).filter(matches);
  const page = shown.slice(0, 60);
  const sheetOf = (role: string) => sources.sheets.find((s) => s.role === role)?.sheetId;

  const tiles = [
    { label: "Total applicants", value: all.length, icon: Users, cls: "bg-white border-zinc-200 dark:bg-zinc-900 dark:border-zinc-800", ink: "" },
    { label: "Qualified", value: count(all, "qualified"), icon: CircleCheck, cls: "bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900", ink: "text-emerald-700 dark:text-emerald-600" },
    { label: "Interviews", value: count(all, "interview_sent") + count(all, "interview_booked"), icon: CalendarDays, cls: "bg-violet-50 border-violet-200 dark:bg-violet-950/40 dark:border-violet-900", ink: "text-violet-700 dark:text-violet-300" },
    { label: "Hired", value: count(all, "hired"), icon: CircleCheck, cls: "bg-green-50 border-green-200 dark:bg-green-950/40 dark:border-green-900", ink: "text-green-700 dark:text-green-300" },
  ];
  const filters = (
    <div className="flex flex-wrap gap-2">
      <Chip active={only.test} onClick={() => setOnly({ ...only, test: !only.test })}><ClipboardCheck size={14} />Willing to do a test task</Chip>
      <Chip active={only.video} onClick={() => setOnly({ ...only, video: !only.video })}><Play size={14} />Sent an intro video</Chip>
      <Chip active={only.est} onClick={() => setOnly({ ...only, est: !only.est })}><Clock size={14} />Works US Eastern hours</Chip>
      <Chip active={only.slack} onClick={() => setOnly({ ...only, slack: !only.slack })}><Wrench size={14} />Knows Slack</Chip>
    </div>
  );
  const search = (placeholder: string) => (
    <label className="relative block max-w-2xl">
      <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400" />
      <input className="input !rounded-xl !py-3 !pl-11 shadow-sm" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
    </label>
  );
  const cards = (empty: string) => (
    <div className="space-y-3">
      <p className="text-sm text-zinc-500">Showing {page.length} of {shown.length} {shown.length === 1 ? "applicant" : "applicants"}</p>
      {page.map((a) => <Card key={a.submissionId} a={a} look={lookOf(a.role)} onOpen={() => setOpenId(a.submissionId)} onInvite={() => setCompose({ id: a.submissionId, mode: "invite" })} onEmail={() => setCompose({ id: a.submissionId, mode: "message" })} />)}
      {shown.length === 0 && <div className="card p-8 text-center text-sm text-zinc-500">{empty}</div>}
      {shown.length > page.length && <p className="text-center text-sm text-zinc-500">Search or filter to narrow down the other {shown.length - page.length}.</p>}
    </div>
  );
  const look = isRole ? lookOf(view) : null;
  const criteria: string[] = isRole ? (sources.criteria as Record<string, string[]>)[view] ?? [] : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {header}
        <div className="flex items-center gap-3 text-sm text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${sources.lastSyncOk === false ? "bg-red-500" : sources.lastSyncAt === null ? "bg-amber-500" : "bg-emerald-500"}`} />
            {sources.lastSyncOk === false ? "Sync problem" : sources.lastSyncAt === null ? "First sync running…" : `Synced ${new Date(sources.lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
          </span>
          <button className="btn" onClick={() => refresh({}).then(() => toast.success("Reading the sheets again")).catch((e) => toast.error(errorMessage(e)))}><RefreshCw size={15} />Sync sheets</button>
          {isOwner && <button className="btn" onClick={() => setSettingsOpen(true)}><Settings2 size={15} />Invite email</button>}
        </div>
      </div>

      {sources.lastSyncOk === false && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">The sheets could not be read, so this list may be out of date. {sources.lastError}</div>}
      {failed.map((s) => <div key={s.sheetId} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"><b>{s.role}</b> applications could not be read. {s.lastError}</div>)}

      {/* Left: the views, then the roles, as a list (like the HR dashboard). Right: the chosen view. */}
      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Hiring views" className="lg:sticky lg:top-6 lg:self-start">
        <div className="card p-2">
          {[{ key: "overview", label: "Overview", icon: LayoutGrid, n: all.length }, { key: "recent", label: "Recent", icon: Clock, n: all.filter((a) => (a.submittedAt ?? 0) >= weekAgo).length }, { key: "screen", label: "Qualification screen", icon: ListChecks, n: all.filter((a) => a.stage === "new").length }, { key: "best", label: "Best applicants (AI)", icon: Brain, n: all.filter((a) => (a.aiScore ?? 0) >= 8).length }].map((t) => (
            <button key={t.key} onClick={() => { setView(t.key); setQ(""); }} aria-current={view === t.key ? "page" : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${view === t.key ? "bg-zinc-100 font-semibold text-zinc-900 dark:bg-zinc-800 dark:text-white" : "font-medium text-slate-600 hover:bg-zinc-50 dark:text-zinc-400 dark:hover:bg-zinc-800/60"}`}>
              <t.icon size={17} className="shrink-0 opacity-75" /><span className="flex-1 truncate">{t.label}</span><span className="text-xs tabular-nums text-slate-500">{t.n}</span>
            </button>
          ))}
          <div className="mx-3 mb-1 mt-4 border-t border-zinc-100 pt-3 text-xs font-semibold text-slate-500 dark:border-zinc-800">Roles</div>
          {roles.map((r) => {
            const L = lookOf(r);
            const n = all.filter((a) => a.role === r).length;
            const fresh = all.filter((a) => a.role === r && a.stage === "new").length;
            return (
              <button key={r} onClick={() => { setView(r); setStage("new"); setQ(""); setShowCriteria(false); }} aria-current={view === r ? "page" : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${view === r ? "bg-zinc-100 font-semibold text-zinc-900 dark:bg-zinc-800 dark:text-white" : "font-medium text-slate-600 hover:bg-zinc-50 dark:text-zinc-400 dark:hover:bg-zinc-800/60"}`}>
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white ${L.head}`}><L.icon size={15} /></span>
                <span className="flex-1 truncate">{r}</span>
                <span className="text-right text-xs tabular-nums"><span className="text-slate-700 dark:text-zinc-300">{n}</span>{fresh > 0 && <span className="block text-[10px] text-emerald-600">{fresh} new</span>}</span>
              </button>
            );
          })}
        </div>
      </nav>
      <div className="min-w-0 space-y-5">

      {view === "overview" && (
        <>
          {search("Search applicants by name, email or location…")}
          {needle !== "" ? cards("Nobody matches that search.") : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {tiles.map((t) => (
                  <div key={t.label} className={`rounded-2xl border p-5 ${t.cls}`}>
                    <div className="flex items-center gap-2 text-sm font-medium text-zinc-600 dark:text-zinc-300"><t.icon size={16} />{t.label}</div>
                    <div className={`mt-2 text-4xl font-bold tabular-nums ${t.ink}`}>{t.value}</div>
                  </div>
                ))}
              </div>
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {roles.map((r) => {
                  const L = lookOf(r);
                  const mine = all.filter((a) => a.role === r);
                  return (
                    <button key={r} onClick={() => { setView(r); setStage("new"); }} className="card overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-lg">
                      <div className={`flex items-center gap-4 bg-gradient-to-r p-5 text-white ${L.head}`}>
                        <L.icon size={24} className="shrink-0 opacity-90" />
                        <div className="min-w-0 flex-1"><div className="truncate text-xl font-bold">{r}</div><div className="truncate text-sm text-slate-800 dark:text-zinc-200">{L.blurb}</div></div>
                        <div className="text-4xl font-bold tabular-nums">{mine.length}</div>
                      </div>
                      <ul className="space-y-3 p-5">
                        {CARD_STAGES.map((k) => { const s = stageOf(k); return <li key={k} className="flex items-center gap-3"><span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} /><span className="flex-1 text-zinc-600 dark:text-zinc-300">{s.label}</span><span className="font-semibold tabular-nums">{count(mine, k)}</span></li>; })}
                      </ul>
                      <div className="flex items-center justify-end gap-1 px-5 pb-4 text-sm font-medium text-zinc-600 dark:text-zinc-300">View pipeline <ChevronRight size={15} /></div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {view === "recent" && <>{search("Search the last 7 days…")}{filters}{cards("Nobody has applied in the last 7 days.")}</>}

      {view === "screen" && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1 text-sm text-slate-500">New applicants one at a time, best written answers first. Watch the video, tick what fits, decide.</p>
            <label className="flex items-center gap-2 text-sm"><span className="text-slate-500">Role</span>
              <select className="input !w-auto" value={screenRole} onChange={(e) => setScreenRole(e.target.value)}><option value="all">All roles</option>{roles.map((r) => <option key={r} value={r}>{r}</option>)}</select>
            </label>
          </div>
          <Screening
            queue={all.filter((a) => a.stage === "new" && (screenRole === "all" || a.role === screenRole)).sort((x, y) => (y.aiScore ?? 0) - (x.aiScore ?? 0) || (y.submittedAt ?? 0) - (x.submittedAt ?? 0))}
            criteria={sources.criteria as Record<string, string[]>} lookOf={lookOf} onOpen={setOpenId}
          />
        </>
      )}

      {view === "best" && (
        <>
          <p className="text-sm text-zinc-500">Applicants Claude scored 8 or higher from their written answers and who haven't been interviewed yet. It has not watched the videos.</p>
          {!sources.scoring ? (
            <div className="card p-8 text-center text-sm text-zinc-500">Scoring is off because no Claude API key is saved.{isOwner && <> <Link to="/connections" className="underline">Add one on Connections</Link>.</>}</div>
          ) : cards("Nobody has scored 8 or higher yet. New applicants are scored a few at a time after each sync.")}
        </>
      )}

      {isRole && look && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <div className={`flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br text-white ${look.head}`}><look.icon size={26} /></div>
              <div><h2 className="text-2xl font-bold">{view}</h2><p className="text-zinc-500"><b className="text-amber-500">{inRole.length}</b> applicants · {look.blurb}</p></div>
            </div>
            {sheetOf(view) && <a className="btn" href={`https://docs.google.com/spreadsheets/d/${sheetOf(view)}`} target="_blank" rel="noreferrer">Open sheet <ExternalLink size={14} /></a>}
          </div>

          {inRole.length > 0 && (
            <details className="group" open>
              <summary className="mb-3 flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-slate-600 dark:text-zinc-300"><ChevronDown size={16} className="transition group-open:rotate-0 -rotate-90" />Who is applying</summary>
              <HiringInsights rows={inRole} />
            </details>
          )}

          {criteria.length > 0 && (
            <div className="card">
              <button className="flex w-full items-center gap-3 p-4 text-left font-semibold" aria-expanded={showCriteria} onClick={() => setShowCriteria(!showCriteria)}>
                <CircleCheck size={18} className="text-emerald-600" /><span className="flex-1">What makes a qualified {view}</span><ChevronDown size={18} className={`transition ${showCriteria ? "rotate-180" : ""}`} />
              </button>
              {showCriteria && <ul className="space-y-2 border-t border-zinc-200 p-4 text-sm dark:border-zinc-800">{criteria.map((c) => <li key={c} className="flex gap-2"><CircleCheck size={15} className="mt-0.5 shrink-0 text-emerald-600" />{c}</li>)}</ul>}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Chip active={stage === "all"} onClick={() => setStage("all")}><Users size={14} />All<span className="count">{inRole.length}</span></Chip>
            {STAGES.map((s) => <Chip key={s.key} tint={STAGE_TINT[s.key]} active={stage === s.key} onClick={() => setStage(s.key)}>{(() => { const I = STAGE_ICONS[s.key] ?? Users; return <I size={15} style={{ color: STAGE_TINT[s.key] }} />; })()}{s.label}<span className="count">{count(inRole, s.key)}</span></Chip>)}
          </div>
          {search("Search by name, email or location…")}
          {filters}
          {cards(stage === "all" ? "No applicants match." : `Nobody is in “${stageOf(stage).label}” right now.`)}
        </>
      )}

      </div>
      </div>

      {open && <Drawer key={open.submissionId} a={open} look={lookOf(open.role)} onClose={() => setOpenId(null)} onInvite={() => setCompose({ id: open.submissionId, mode: "invite" })} onEmail={() => setCompose({ id: open.submissionId, mode: "message" })} />}
      {compose !== null && !settingsOpen && (() => { const who = all.find((x) => x.submissionId === compose.id); return who ? <ComposeDialog a={who} mode={compose.mode} isOwner={isOwner} onClose={() => setCompose(null)} onSettings={() => setSettingsOpen(true)} /> : null; })()}
      {settingsOpen && <InviteSettings roles={roles} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
