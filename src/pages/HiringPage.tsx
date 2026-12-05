import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { Clock, ExternalLink, LayoutGrid, List, Mail, MapPin, MessageCircle, Play, RefreshCw, Search, Sparkles, Star, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import { Columns } from "../components/Columns";
import { errorMessage } from "../lib/pages";

type Applicant = {
  submissionId: string;
  role: string;
  submittedAt: number | null;
  name: string;
  email: string | null;
  phone: string | null;
  location: string | null;
  videoUrl: string | null;
  startWhen: string | null;
  heardFrom: string | null;
  earnsNow: string | null;
  wantsToEarn: string | null;
  worksEst: string | null;
  skills: Array<{ label: string; level: string }>;
  answers: Array<{ q: string; a: string }>;
  stage: string;
  rating: number | null;
  notes: string;
  aiScore: number | null;
  aiReason: string | null;
};

const STAGES = [
  { key: "new", label: "New", hint: "Not looked at yet", top: "border-t-sky-500", dot: "bg-sky-500", soft: "bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200" },
  { key: "shortlist", label: "Shortlisted", hint: "Worth a closer look", top: "border-t-violet-500", dot: "bg-violet-500", soft: "bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-200" },
  { key: "interview", label: "Interview", hint: "Invited or booked", top: "border-t-amber-500", dot: "bg-amber-500", soft: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  { key: "test", label: "Test task", hint: "Doing or sent the task", top: "border-t-orange-500", dot: "bg-orange-500", soft: "bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-200" },
  { key: "hired", label: "Hired", hint: "On the team", top: "border-t-emerald-500", dot: "bg-emerald-500", soft: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  { key: "rejected", label: "Not a fit", hint: "Passed on", top: "border-t-zinc-400", dot: "bg-zinc-400", soft: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400" },
] as const;
const stageOf = (key: string) => STAGES.find((s) => s.key === key) ?? STAGES[0];

// A role keeps its colour whichever roles are on screen.
const ROLE_HUES = ["bg-[#257de0]", "bg-[#f47230]", "bg-[#00b894]", "bg-[#f2a600]", "bg-[#ee7fac]", "bg-[#008a17]", "bg-[#6a4ce2]", "bg-[#ec4647]"];

const LEVEL: Record<string, string> = {
  "very experienced": "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  "some experience": "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  "no experience": "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
};

function ago(t: number | null): string {
  if (t === null) return "date unknown";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 14) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
}

function ScoreBadge({ score }: { score: number | null }) {
  if (score === null) return null;
  const cls = score >= 8 ? "bg-emerald-600 text-white" : score >= 5 ? "bg-amber-400 text-amber-950" : "bg-zinc-300 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200";
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${cls}`} title="Claude's fit score from the written answers, out of 10">
      <Sparkles size={11} />{score}
    </span>
  );
}

const loomEmbed = (url: string | null) => {
  const m = url?.match(/loom\.com\/(?:share|embed)\/([a-f0-9]{20,})/i);
  return m ? `https://www.loom.com/embed/${m[1]}` : null;
};
const digits = (p: string | null) => (p ?? "").replace(/\D/g, "");

function Card({ a, hue, onOpen }: { a: Applicant; hue: string; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="w-full rounded-xl border border-zinc-200 bg-white p-3 text-left shadow-sm hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-600">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-semibold">{a.name}</span>
        <ScoreBadge score={a.aiScore} />
      </div>
      <div className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500"><span className={`h-2 w-2 rounded-full ${hue}`} />{a.role}</div>
      {a.location && <div className="mt-1 flex items-center gap-1 truncate text-xs text-zinc-500"><MapPin size={12} className="shrink-0" />{a.location}</div>}
      <div className="mt-2 flex items-center justify-between text-xs text-zinc-400">
        <span className="inline-flex items-center gap-1"><Clock size={12} />{ago(a.submittedAt)}</span>
        <span className="flex items-center gap-2">
          {a.rating !== null && <span className="inline-flex items-center gap-0.5 text-amber-500"><Star size={12} fill="currentColor" />{a.rating}</span>}
          {a.videoUrl && <Play size={12} aria-label="Has an intro video" />}
        </span>
      </div>
    </button>
  );
}

function Drawer({ a, hue, onClose }: { a: Applicant; hue: string; onClose: () => void }) {
  const update = useMutation(api.hiring.update);
  const [notes, setNotes] = useState(a.notes);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const save = (patch: { stage?: string; rating?: number | null; notes?: string }, ok: string) =>
    update({ submissionId: a.submissionId, ...patch }).then(() => toast.success(ok)).catch((e) => toast.error(errorMessage(e)));
  const embed = loomEmbed(a.videoUrl);
  const facts = [
    ["Can start", a.startWhen],
    ["US Eastern hours", a.worksEst],
    ["Earns now", a.earnsNow ? `$${a.earnsNow.replace(/^\$/, "")}/mo` : null],
    ["Wants in 6 months", a.wantsToEarn ? `$${a.wantsToEarn.replace(/^\$/, "")}/mo` : null],
    ["Found us on", a.heardFrom],
    ["Applied", a.submittedAt ? new Date(a.submittedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : null],
  ].filter((f): f is [string, string] => Boolean(f[1]));

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/40" onClick={onClose}>
      <aside className="h-full w-full max-w-2xl overflow-y-auto bg-white shadow-xl dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
        <div className={`h-1.5 ${hue}`} />
        <div className="p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-zinc-500"><span className={`h-2 w-2 rounded-full ${hue}`} />{a.role}</div>
              <h2 className="mt-1 text-2xl font-semibold">{a.name}</h2>
              {a.location && <div className="mt-0.5 flex items-center gap-1 text-sm text-zinc-500"><MapPin size={14} />{a.location}</div>}
            </div>
            <button className="btn !border-0 !p-2" onClick={onClose} aria-label="Close"><X size={18} /></button>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {a.email && <a className="btn" href={`mailto:${a.email}`}><Mail size={15} />{a.email}</a>}
            {digits(a.phone) && <a className="btn" href={`https://wa.me/${digits(a.phone)}`} target="_blank" rel="noreferrer"><MessageCircle size={15} />WhatsApp {a.phone}</a>}
          </div>

          {/* Where they are in the process */}
          <div className="mt-5">
            <div className="mb-1.5 text-xs font-medium text-zinc-500">Move to</div>
            <div className="flex flex-wrap gap-1.5">
              {STAGES.map((s) => (
                <button
                  key={s.key}
                  onClick={() => a.stage !== s.key && save({ stage: s.key }, `${a.name} moved to ${s.label}`)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${a.stage === s.key ? `border-transparent font-semibold ${s.soft}` : "border-zinc-200 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-400"}`}
                >
                  <span className={`h-2 w-2 rounded-full ${s.dot}`} />{s.label}
                </button>
              ))}
            </div>
          </div>

          {a.aiScore !== null && (
            <div className="mt-5 rounded-xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-900/60 dark:bg-violet-950/30">
              <div className="flex items-center gap-2 text-sm font-semibold text-violet-900 dark:text-violet-200"><Sparkles size={15} /> Claude's first read: {a.aiScore} out of 10</div>
              <p className="mt-1 text-sm text-violet-950 dark:text-violet-100">{a.aiReason}</p>
              <p className="mt-2 text-xs text-violet-900/60 dark:text-violet-200/60">From the written answers only. Claude has not watched the video.</p>
            </div>
          )}

          {a.videoUrl && (
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-500">
                <span>Intro video</span>
                <a className="inline-flex items-center gap-1 hover:underline" href={a.videoUrl} target="_blank" rel="noreferrer">Open in a new tab <ExternalLink size={12} /></a>
              </div>
              {embed ? (
                <div className="aspect-video overflow-hidden rounded-xl bg-black"><iframe src={embed} className="h-full w-full" allowFullScreen title={`${a.name}'s intro video`} /></div>
              ) : (
                <a className="btn" href={a.videoUrl} target="_blank" rel="noreferrer"><Play size={15} />Watch the video they sent</a>
              )}
            </div>
          )}

          <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {facts.map(([k, val]) => (
              <div key={k} className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-800/60"><dt className="text-xs text-zinc-500">{k}</dt><dd className="mt-0.5 text-sm font-medium">{val}</dd></div>
            ))}
          </dl>

          {a.skills.length > 0 && (
            <div className="mt-5">
              <div className="mb-1.5 text-xs font-medium text-zinc-500">Tools and skills, in their own rating</div>
              <div className="flex flex-wrap gap-1.5">
                {a.skills.map((s) => (
                  <span key={s.label} className={`rounded-full px-2.5 py-1 text-xs ${LEVEL[s.level.toLowerCase()] ?? "bg-zinc-100 text-zinc-600"}`} title={s.level}>
                    <b className="font-semibold">{s.label}</b> · {s.level.replace(/ experienced?| experience/i, "").trim() || s.level}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Your rating</span>
              {a.rating !== null && <button className="hover:underline" onClick={() => save({ rating: null }, "Rating cleared")}>Clear</button>}
            </div>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} onClick={() => save({ rating: n }, `Rated ${n} of 5`)} aria-label={`${n} of 5`} className={n <= (a.rating ?? 0) ? "text-amber-500" : "text-zinc-300 hover:text-amber-400 dark:text-zinc-600"}>
                  <Star size={24} fill={n <= (a.rating ?? 0) ? "currentColor" : "none"} />
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5">
            <label className="label" htmlFor="notes">Notes for the team</label>
            <textarea id="notes" className="input min-h-24" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== a.notes && save({ notes }, "Notes saved")} placeholder="What stood out in the video, what to ask in the interview…" />
          </div>

          <div className="mt-6 space-y-4">
            {a.answers.map((x) => (
              <div key={x.q}>
                <div className="text-xs font-medium text-zinc-500">{x.q}</div>
                <p className="mt-1 whitespace-pre-wrap text-sm">{x.a}</p>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}

export default function HiringPage({ isOwner }: { isOwner: boolean }) {
  const sources = useQuery(api.hiring.sources);
  const data: Applicant[] | undefined = useQuery(api.hiring.list);
  const refresh = useMutation(api.hiring.refresh);
  const [role, setRole] = useState<string | null>(null);
  const [view, setView] = useState<"board" | "list">("board");
  const [sort, setSort] = useState<"newest" | "score">("newest");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const roles = useMemo(() => (sources?.sheets ?? []).map((s) => s.role).sort(), [sources]);
  const hueOf = (r: string) => ROLE_HUES[roles.indexOf(r)] ?? "bg-zinc-400";
  const all = useMemo(() => data ?? [], [data]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all
      .filter((a) => role === null || a.role === role)
      .filter((a) => needle === "" || [a.name, a.email, a.location].some((f) => f?.toLowerCase().includes(needle)))
      .sort((x, y) => (sort === "score" ? (y.aiScore ?? -1) - (x.aiScore ?? -1) : 0) || (y.submittedAt ?? 0) - (x.submittedAt ?? 0));
  }, [all, role, q, sort]);
  const open = all.find((a) => a.submissionId === openId) ?? null;

  const header = (
    <header>
      <h1 className="text-2xl font-semibold">Hiring</h1>
      <p className="mt-1 text-sm text-zinc-500">Everyone who applied, where each of them stands, and who to look at first.</p>
    </header>
  );
  if (sources === undefined || data === undefined) return <div className="space-y-6">{header}<div className="text-sm text-zinc-500">Loading…</div></div>;
  if (!sources.connected) {
    return (
      <div className="space-y-6">
        {header}
        <div className="card p-8 text-center">
          <p className="mx-auto max-w-md text-sm text-zinc-500">
            The application spreadsheets aren't connected yet, so there are no applicants to show.
          </p>
          {isOwner && <Link to="/connections" className="btn-primary mt-4">Connect the spreadsheets</Link>}
        </div>
      </div>
    );
  }

  const inRole = all.filter((a) => role === null || a.role === role);
  const day = 86_400_000;
  const count = (keys: string[]) => inRole.filter((a) => keys.includes(a.stage)).length;
  const tiles = [
    { label: "Applied in the last 24 hours", value: inRole.filter((a) => a.submittedAt !== null && now - a.submittedAt < day).length, cls: "bg-sky-50 text-sky-950 dark:bg-sky-950/40 dark:text-sky-100", bar: "bg-sky-500" },
    { label: "Waiting for a first look", value: count(["new"]), cls: "bg-violet-50 text-violet-950 dark:bg-violet-950/40 dark:text-violet-100", bar: "bg-violet-500" },
    { label: "In progress", value: count(["shortlist", "interview", "test"]), cls: "bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100", bar: "bg-amber-500" },
    { label: "Hired", value: count(["hired"]), cls: "bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100", bar: "bg-emerald-500" },
  ];
  const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
  const perDay = Array.from({ length: 14 }, (_, i) => {
    const date = ymd(now - (13 - i) * day);
    return { date, v: inRole.filter((a) => a.submittedAt !== null && ymd(a.submittedAt) === date).length };
  });
  const bySource = [...inRole.reduce((m, a) => m.set(a.heardFrom ?? "Not said", (m.get(a.heardFrom ?? "Not said") ?? 0) + 1), new Map<string, number>())].sort((x, y) => y[1] - x[1]);
  const top = inRole.filter((a) => a.stage === "new" && (a.aiScore ?? 0) >= 8).slice(0, 3);
  const failed = sources.sheets.filter((s) => s.lastError !== null);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {header}
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${sources.lastSyncOk === false || failed.length ? "bg-red-500" : sources.lastSyncAt === null ? "bg-amber-500" : "bg-emerald-500"}`} />
            {sources.lastSyncOk === false ? "Sync problem" : sources.lastSyncAt === null ? "First sync running…" : `Updated ${new Date(sources.lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
          </span>
          <button className="btn !px-2 !py-1 text-xs" onClick={() => refresh({}).then(() => toast.success("Reading the spreadsheets")).catch((e) => toast.error(errorMessage(e)))}><RefreshCw size={13} /> Refresh</button>
        </div>
      </div>

      {sources.lastSyncOk === false && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">The spreadsheets could not be read, so this list may be out of date. {sources.lastError}</div>}
      {failed.map((s) => <div key={s.sheetId} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"><b>{s.role}</b> applications could not be read. {s.lastError}</div>)}

      {/* Roles */}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setRole(null)} className={`rounded-full border px-3.5 py-1.5 text-sm ${role === null ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900" : "border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"}`}>
          All roles <span className="ml-1 opacity-60">{all.length}</span>
        </button>
        {roles.map((r) => (
          <button key={r} onClick={() => setRole(role === r ? null : r)} className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm ${role === r ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900" : "border-zinc-300 text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${hueOf(r)}`} />{r} <span className="opacity-60">{all.filter((a) => a.role === r).length}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className={`relative overflow-hidden rounded-xl p-4 ${t.cls}`}>
            <div className={`absolute inset-y-0 left-0 w-1.5 ${t.bar}`} />
            <div className="pl-2"><div className="text-3xl font-semibold tabular-nums">{t.value}</div><div className="text-sm opacity-80">{t.label}</div></div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Columns title="Applications per day, last 14 days" total={String(perDay.reduce((t, d) => t + d.v, 0))} value="Applications" fill="fill-[#257de0] dark:fill-[#338ced]" format={(n) => (Number.isInteger(n) ? String(n) : n.toFixed(1))} days={perDay} />
        </div>
        <section className="card p-5">
          <h3 className="text-sm font-medium text-zinc-600 dark:text-zinc-300">Where they found us</h3>
          <div className="mt-3 space-y-2.5">
            {bySource.length === 0 ? <p className="text-sm text-zinc-500">No applications yet.</p> : bySource.slice(0, 6).map(([name, n]) => (
              <div key={name}>
                <div className="flex justify-between text-sm"><span>{name}</span><span className="tabular-nums text-zinc-500">{n}</span></div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"><div className="h-full rounded-full bg-[#f47230] dark:bg-[#e76624]" style={{ width: `${(n / bySource[0][1]) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {top.length > 0 && (
        <section className="rounded-xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-900/60 dark:bg-violet-950/30">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-violet-900 dark:text-violet-200"><Sparkles size={15} /> Look at these first</h3>
          <div className="mt-3 grid gap-2 md:grid-cols-3">
            {top.map((a) => (
              <button key={a.submissionId} onClick={() => setOpenId(a.submissionId)} className="rounded-lg bg-white p-3 text-left text-sm shadow-sm hover:shadow dark:bg-zinc-900">
                <div className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{a.name}</span><ScoreBadge score={a.aiScore} /></div>
                <p className="mt-1 line-clamp-2 text-xs text-zinc-600 dark:text-zinc-400">{a.aiReason}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input className="input !w-64 !pl-9" placeholder="Search name, email, city" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input !w-auto" value={sort} onChange={(e) => setSort(e.target.value as "newest" | "score")}>
          <option value="newest">Newest first</option>
          <option value="score">Best fit first</option>
        </select>
        <div className="ml-auto flex rounded-lg border border-zinc-300 p-0.5 text-sm dark:border-zinc-700">
          {([["board", "Board", LayoutGrid], ["list", "List", List]] as const).map(([k, label, Icon]) => (
            <button key={k} onClick={() => setView(k)} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 ${view === k ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-600 dark:text-zinc-400"}`}><Icon size={14} />{label}</button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="card p-8 text-center text-sm text-zinc-500">{all.length === 0 ? "No applications in the spreadsheets yet." : "No applicant matches this role or search."}</div>
      ) : view === "board" ? (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {STAGES.map((s) => {
            const items = shown.filter((a) => a.stage === s.key);
            return (
              <div key={s.key} className={`w-64 shrink-0 rounded-xl border border-t-4 border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900/40 ${s.top}`}>
                <div className="flex items-baseline justify-between px-1 pb-2 pt-1">
                  <span className="text-sm font-semibold">{s.label}</span>
                  <span className="text-xs tabular-nums text-zinc-500">{items.length}</span>
                </div>
                <div className="space-y-2">
                  {items.length === 0 ? <p className="px-1 pb-2 text-xs text-zinc-400">{s.hint}</p> : items.map((a) => <Card key={a.submissionId} a={a} hue={hueOf(a.role)} onOpen={() => setOpenId(a.submissionId)} />)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-zinc-500"><th className="px-4 py-2 font-medium">Applicant</th><th className="px-4 py-2 font-medium">Role</th><th className="px-4 py-2 font-medium">Stage</th><th className="px-4 py-2 font-medium">Fit</th><th className="px-4 py-2 font-medium">Can start</th><th className="px-4 py-2 font-medium">Applied</th></tr></thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {shown.map((a) => {
                const s = stageOf(a.stage);
                return (
                  <tr key={a.submissionId} onClick={() => setOpenId(a.submissionId)} className="cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="px-4 py-2.5"><div className="font-medium">{a.name}</div><div className="text-xs text-zinc-500">{a.location}</div></td>
                    <td className="px-4 py-2.5"><span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${hueOf(a.role)}`} />{a.role}</span></td>
                    <td className="px-4 py-2.5"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.soft}`}>{s.label}</span></td>
                    <td className="px-4 py-2.5"><ScoreBadge score={a.aiScore} /></td>
                    <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">{a.startWhen ?? "–"}</td>
                    <td className="px-4 py-2.5 text-zinc-500">{ago(a.submittedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {open && <Drawer key={open.submissionId} a={open} hue={hueOf(open.role)} onClose={() => setOpenId(null)} />}
    </div>
  );
}
