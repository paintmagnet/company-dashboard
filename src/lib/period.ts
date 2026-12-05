export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const shift = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const today = () => shift(new Date(), 0);

export const PERIODS = [
  { key: "7d", label: "Last 7 days", from: () => shift(today(), -6), to: () => today() },
  { key: "30d", label: "Last 30 days", from: () => shift(today(), -29), to: () => today() },
  { key: "month", label: "This month", from: () => new Date(today().getFullYear(), today().getMonth(), 1), to: () => today() },
  { key: "last", label: "Last month", from: () => new Date(today().getFullYear(), today().getMonth() - 1, 1), to: () => new Date(today().getFullYear(), today().getMonth(), 0) },
  { key: "60d", label: "Last 60 days", from: () => shift(today(), -59), to: () => today() },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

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
