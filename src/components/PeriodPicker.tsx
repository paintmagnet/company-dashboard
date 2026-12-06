import { PERIODS, type PeriodKey } from "../lib/period";

export function PeriodPicker({ value, onChange }: { value: PeriodKey; onChange: (k: PeriodKey) => void }) {
  return (
    <div className="outline-hue flex w-fit flex-wrap gap-1 rounded-2xl p-1">
      {PERIODS.map((r) => (
        <button key={r.key} onClick={() => onChange(r.key)} aria-pressed={value === r.key} className={`rounded-xl px-3.5 py-1.5 text-sm ${value === r.key ? "hue-fill hue-glow font-semibold" : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"}`}>
          {r.label}
        </button>
      ))}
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
