import { PERIODS, type PeriodKey } from "../lib/period";

export function PeriodPicker({ value, onChange }: { value: PeriodKey; onChange: (k: PeriodKey) => void }) {
  return (
    <div className="flex w-fit flex-wrap gap-1 rounded-2xl bg-[#f2f3f5] p-1 dark:bg-zinc-800">
      {PERIODS.map((r) => (
        <button key={r.key} onClick={() => onChange(r.key)} aria-pressed={value === r.key} className={`rounded-xl border px-3.5 py-1.5 text-sm transition ${value === r.key ? "border-zinc-200 bg-white font-semibold text-zinc-900 shadow-[0_1px_2px_rgba(16,24,40,.06),0_4px_10px_-4px_rgba(16,24,40,.14)] dark:border-zinc-600 dark:bg-zinc-700 dark:text-white" : "border-transparent font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"}`}>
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
