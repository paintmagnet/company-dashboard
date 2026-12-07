import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { PRESETS, QUICK_KEYS, customRange, daysIn, preset, shift, today, ymd, type Range } from "../lib/period";

const parse = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };

/**
 * Quick buttons for the common periods, plus "More" with the other presets and
 * a from/to calendar. `maxDays` limits how far back the page's data goes.
 */
export function PeriodPicker({ value, onChange, maxDays }: { value: Range; onChange: (r: Range) => void; maxDays?: number }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(ymd(value.from));
  const [to, setTo] = useState(ymd(value.to));
  const box = useRef<HTMLDivElement>(null);
  const earliest = maxDays ? shift(today(), -(maxDays - 1)) : null;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  const fits = (key: string) => !earliest || preset(key).from >= earliest;
  const quick = QUICK_KEYS.filter(fits);
  const more = PRESETS.filter((p) => !QUICK_KEYS.includes(p.key) && fits(p.key));
  const inMore = !QUICK_KEYS.includes(value.key);
  const pick = (r: Range) => { onChange(r); setOpen(false); };
  const btn = (on: boolean) => `rounded-xl border px-3.5 py-1.5 text-sm transition ${on ? "border-zinc-300 bg-white font-semibold text-zinc-900 shadow-[0_1px_2px_rgba(16,24,40,.08)] dark:border-zinc-600 dark:bg-zinc-700 dark:text-white" : "border-transparent font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"}`;
  const valid = from !== "" && to !== "" && (!earliest || parse(from) >= earliest) && parse(to) <= today();

  return (
    <div ref={box} className="relative w-fit">
      <div className="flex flex-wrap gap-1 rounded-2xl bg-[#eef0f3] p-1 dark:bg-zinc-800">
        {quick.map((k) => <button key={k} onClick={() => pick(preset(k))} aria-pressed={value.key === k} className={btn(value.key === k)}>{preset(k).label}</button>)}
        <button onClick={() => { setFrom(ymd(value.from)); setTo(ymd(value.to)); setOpen(!open); }} aria-expanded={open} aria-pressed={inMore} className={`${btn(inMore)} inline-flex items-center gap-1.5`}>
          <CalendarDays size={15} />{inMore ? value.label : "More"}<ChevronDown size={14} className={`transition ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      {open && (
        <div role="dialog" aria-label="Pick a period" className="card absolute right-0 z-30 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] p-4 sm:left-auto">
          <div className="grid grid-cols-2 gap-1">
            {more.map((p) => (
              <button key={p.key} onClick={() => pick(preset(p.key))} className={`rounded-lg px-3 py-2 text-left text-sm ${value.key === p.key ? "bg-zinc-100 font-semibold dark:bg-zinc-800" : "hover:bg-zinc-50 dark:hover:bg-zinc-800/60"}`}>{p.label}</button>
            ))}
          </div>
          <div className="mt-4 border-t border-zinc-100 pt-4 dark:border-zinc-800">
            <div className="mb-2 text-sm font-semibold">Custom dates</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-500">From<input type="date" className="input mt-1" value={from} min={earliest ? ymd(earliest) : undefined} max={ymd(today())} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="text-xs text-slate-500">To<input type="date" className="input mt-1" value={to} min={earliest ? ymd(earliest) : undefined} max={ymd(today())} onChange={(e) => setTo(e.target.value)} /></label>
            </div>
            {maxDays && <p className="mt-2 text-xs text-slate-500">This page keeps the last {maxDays} days.</p>}
            <div className="mt-3 flex justify-end gap-2">
              <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn-primary" disabled={!valid} onClick={() => pick(customRange(parse(from), parse(to)))}>Show {valid ? `${daysIn(customRange(parse(from), parse(to)))} days` : ""}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function SyncDot({ at, ok, onRefresh }: { at: number | null; ok: boolean; onRefresh: () => void }) {
  return (
    <div className="flex items-center gap-3 text-xs text-zinc-500">
      <span className="inline-flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${!ok ? "bg-red-500" : at === null ? "bg-amber-500" : "bg-emerald-500"}`} />
        {!ok ? "Sync problem" : at === null ? "First sync running…" : `Updated ${new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
      </span>
      <button className="btn !px-2 !py-1 text-xs" onClick={onRefresh}>Refresh</button>
    </div>
  );
}
