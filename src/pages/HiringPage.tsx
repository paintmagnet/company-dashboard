import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import {
  Brain, Briefcase, CalendarDays, ChevronDown, ChevronRight, CircleCheck, Clapperboard, ClipboardCheck, Clock, DollarSign, ExternalLink,
  Headset, LayoutGrid, Mail, MapPin, Monitor, Phone, Play, RefreshCw, Search, Sparkles, StickyNote, Target, TrendingUp, UserCog, Users, Wrench, X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "../lib/pages";

type Note = { id: string; text: string; by: string | null; at: number };
type Applicant = {
  submissionId: string; role: string; submittedAt: number | null; name: string; email: string | null; phone: string | null;
  location: string | null; videoUrl: string | null; startWhen: string | null; heardFrom: string | null; earnsNow: string | null;
  wantsToEarn: string | null; worksEst: string | null; skills: Array<{ label: string; level: string }>; answers: Array<{ q: string; a: string }>;
  stage: string; rating: number | null; notes: Note[]; aiScore: number | null; aiReason: string | null;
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

// ---------------------------------------------------------------- small pieces

function StagePill({ stage }: { stage: string }) {
  const s = stageOf(stage);
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${s.pill}`}><span className={`h-1.5 w-1.5 rounded-full ${stage === "hired" ? "bg-white" : s.dot}`} />{s.label}</span>;
}

function Score({ n }: { n: number }) {
  const tone = n >= 8 ? "bg-emerald-600 text-white" : n >= 5 ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300";
  return <span title="Claude's read of the written answers, 1 to 10. It has not watched the video." className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${tone}`}><Brain size={12} />{n}/10</span>;
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={active} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${active ? "chip-on" : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"}`}>
      {children}
    </button>
  );
}

function Card({ a, look, onOpen }: { a: Applicant; look: RoleLook; onOpen: () => void }) {
  const why = motivation(a);
  const past = background(a);
  const task = testTask(a);
  return (
    <button onClick={onOpen} className={`card block w-full border-l-4 p-5 text-left transition hover:shadow-md ${look.edge}`}>
      <div className="flex items-start gap-4">
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-sm font-semibold text-white ${look.head}`}>{initials(a.name)}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-semibold">{a.name}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${look.soft} ${look.ink}`}>{a.role}</span>
            {task !== null && <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"><ClipboardCheck size={12} />Test task: {willingToTest(a) ? "yes" : task.slice(0, 24)}</span>}
            {a.aiScore !== null && <Score n={a.aiScore} />}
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

function Drawer({ a, look, onClose }: { a: Applicant; look: RoleLook; onClose: () => void }) {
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
          {a.videoUrl ? (
            <a href={a.videoUrl} target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-3 rounded-xl border border-violet-200 bg-violet-50 p-4 hover:bg-violet-100 dark:border-violet-900 dark:bg-violet-950/40">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-200/70 dark:bg-violet-900"><Play size={18} className="text-violet-700 dark:text-violet-200" /></div>
              <div className="min-w-0 flex-1"><div className="font-semibold text-violet-800 dark:text-violet-200">Watch the intro video</div><div className="truncate text-sm text-violet-600 dark:text-violet-300">{a.videoUrl}</div></div>
              <ExternalLink size={16} className="shrink-0 text-violet-500" />
            </a>
          ) : <div className="mt-3 rounded-xl border border-dashed border-zinc-300 p-4 text-sm text-zinc-500 dark:border-zinc-700">No intro video link in the application.</div>}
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
  const isRole = !["overview", "recent", "best"].includes(view);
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
      {page.map((a) => <Card key={a.submissionId} a={a} look={lookOf(a.role)} onOpen={() => setOpenId(a.submissionId)} />)}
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
        </div>
      </div>

      {sources.lastSyncOk === false && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">The sheets could not be read, so this list may be out of date. {sources.lastError}</div>}
      {failed.map((s) => <div key={s.sheetId} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"><b>{s.role}</b> applications could not be read. {s.lastError}</div>)}

      {/* Where you are: overview, the two shortcuts, then one tab per role */}
      <nav className="flex flex-wrap gap-2">
        {[{ key: "overview", label: "Overview", icon: LayoutGrid, n: all.length }, { key: "recent", label: "Recent", icon: Clock, n: all.filter((a) => (a.submittedAt ?? 0) >= weekAgo).length }, { key: "best", label: "Best applicants (AI)", icon: Brain, n: all.filter((a) => (a.aiScore ?? 0) >= 8).length }].map((t) => (
          <Chip key={t.key} active={view === t.key} onClick={() => { setView(t.key); setQ(""); }}><t.icon size={15} />{t.label}<span className="text-xs tabular-nums opacity-70">{t.n}</span></Chip>
        ))}
        <span className="mx-1 w-px self-stretch bg-zinc-200 dark:bg-zinc-800" />
        {roles.map((r) => { const I = lookOf(r).icon; return <Chip key={r} active={view === r} onClick={() => { setView(r); setStage("new"); setQ(""); setShowCriteria(false); }}><I size={15} />{r}<span className="text-xs tabular-nums opacity-70">{all.filter((a) => a.role === r).length}</span></Chip>; })}
      </nav>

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

          {criteria.length > 0 && (
            <div className="card">
              <button className="flex w-full items-center gap-3 p-4 text-left font-semibold" aria-expanded={showCriteria} onClick={() => setShowCriteria(!showCriteria)}>
                <CircleCheck size={18} className="text-emerald-600" /><span className="flex-1">What makes a qualified {view}</span><ChevronDown size={18} className={`transition ${showCriteria ? "rotate-180" : ""}`} />
              </button>
              {showCriteria && <ul className="space-y-2 border-t border-zinc-200 p-4 text-sm dark:border-zinc-800">{criteria.map((c) => <li key={c} className="flex gap-2"><CircleCheck size={15} className="mt-0.5 shrink-0 text-emerald-600" />{c}</li>)}</ul>}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Chip active={stage === "all"} onClick={() => setStage("all")}><Users size={14} />All<span className="text-xs tabular-nums opacity-70">{inRole.length}</span></Chip>
            {STAGES.map((s) => <Chip key={s.key} active={stage === s.key} onClick={() => setStage(s.key)}><span className={`h-2 w-2 rounded-full ${s.dot}`} />{s.label}<span className="text-xs tabular-nums opacity-70">{count(inRole, s.key)}</span></Chip>)}
          </div>
          {search("Search by name, email or location…")}
          {filters}
          {cards(stage === "all" ? "No applicants match." : `Nobody is in “${stageOf(stage).label}” right now.`)}
        </>
      )}

      {open && <Drawer key={open.submissionId} a={open} look={lookOf(open.role)} onClose={() => setOpenId(null)} />}
    </div>
  );
}
