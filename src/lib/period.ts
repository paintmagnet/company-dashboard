export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const shift = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const today = () => shift(new Date(), 0);

export type Range = { key: string; label: string; from: Date; to: Date };

const startOfWeek = (d: Date) => shift(d, -((d.getDay() + 6) % 7)); // weeks start on Monday
const PRESET_LIST: Array<{ key: string; label: string; from: () => Date; to: () => Date }> = [
  { key: "today", label: "Today", from: () => today(), to: () => today() },
  { key: "yesterday", label: "Yesterday", from: () => shift(today(), -1), to: () => shift(today(), -1) },
  { key: "7d", label: "Last 7 days", from: () => shift(today(), -6), to: () => today() },
  { key: "14d", label: "Last 14 days", from: () => shift(today(), -13), to: () => today() },
  { key: "30d", label: "Last 30 days", from: () => shift(today(), -29), to: () => today() },
  { key: "week", label: "This week", from: () => startOfWeek(today()), to: () => today() },
  { key: "lastweek", label: "Last week", from: () => shift(startOfWeek(today()), -7), to: () => shift(startOfWeek(today()), -1) },
  { key: "month", label: "This month", from: () => new Date(today().getFullYear(), today().getMonth(), 1), to: () => today() },
  { key: "last", label: "Last month", from: () => new Date(today().getFullYear(), today().getMonth() - 1, 1), to: () => new Date(today().getFullYear(), today().getMonth(), 0) },
  { key: "60d", label: "Last 60 days", from: () => shift(today(), -59), to: () => today() },
  { key: "90d", label: "Last 90 days", from: () => shift(today(), -89), to: () => today() },
  { key: "year", label: "This year", from: () => new Date(today().getFullYear(), 0, 1), to: () => today() },
];
/** The ones shown as buttons; the rest sit in the "More" menu with the calendar. */
export const QUICK_KEYS = ["today", "yesterday", "7d", "30d", "month", "last"];
export const PRESETS = PRESET_LIST;

export function preset(key: string): Range {
  const p = PRESET_LIST.find((x) => x.key === key) ?? PRESET_LIST[2];
  return { key: p.key, label: p.label, from: p.from(), to: p.to() };
}
export function customRange(from: Date, to: Date): Range {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== today().getFullYear() ? { year: "numeric" } : {}) });
  return { key: "custom", label: ymd(a) === ymd(b) ? fmt(a) : `${fmt(a)} – ${fmt(b)}`, from: a, to: b };
}
export const daysIn = (r: Range) => Math.round((r.to.getTime() - r.from.getTime()) / 86_400_000) + 1;

export const money = (n: number, currency: string, whole = false) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: whole || n >= 1000 ? 0 : 2 }).format(n);
export const num = (n: number) => new Intl.NumberFormat("en-US").format(Math.round(n));
export const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–");
export const dayLabel = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
export const clock = (t: string | null) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const duration = (seconds: number) => {
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};
