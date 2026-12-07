import { useLayoutEffect, useRef, useState } from "react";

const shortDate = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const longDate = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

/** One measure per day as thin columns, with the value on hover. `v: null` means "nothing to show that day". */
export function Columns({ title, total, days, value, format, fill }: {
  title: string;
  total: string;
  days: Array<{ date: string; v: number | null }>;
  value: string;
  format: (n: number) => string;
  fill: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(480);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const H = 230, L = 44, R = 8, T = 10, B = 24;
  const max = niceMax(Math.max(0, ...days.map((d) => d.v ?? 0)));
  const band = (w - L - R) / Math.max(1, days.length);
  const bw = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const every = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor((w - L - R) / 64))));
  const h = hover !== null ? days[hover] : null;
  return (
    <section className="card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="flex items-center gap-3 text-base font-semibold"><span className="accent-bar" />{title}</h3>
        <span className="shrink-0 whitespace-nowrap text-lg font-semibold tabular-nums">{total}</span>
      </div>
      <div ref={box} className="relative mt-3" onPointerLeave={() => setHover(null)}>
        <svg width={w} height={H} role="img" aria-label={`${title}: ${total} in total`}>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={L} x2={w - R} y1={y(max * f)} y2={y(max * f)} className="stroke-zinc-200 dark:stroke-zinc-800" strokeDasharray={f === 0 ? undefined : "2 4"} />
              <text x={L - 8} y={y(max * f) + 4} textAnchor="end" className="fill-zinc-400 text-[11px] tabular-nums">{format(max * f)}</text>
            </g>
          ))}
          {days.map((d, i) => {
            const x = L + band * i + (band - bw) / 2;
            const top = d.v === null ? y(0) : Math.min(y(d.v), y(0) - (d.v > 0 ? 2 : 0));
            const r = Math.min(4, bw / 2, (y(0) - top) / 2);
            return (
              <g key={d.date}>
                {d.v !== null && d.v > 0 && (
                  <path
                    d={`M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y(0)} Z`}
                    className={`${fill} ${hover !== null && hover !== i ? "opacity-40" : ""}`}
                  />
                )}
                {i % every === 0 && (
                  <text x={L + band * i + band / 2} y={H - 6} textAnchor="middle" className="fill-zinc-400 text-[11px]">{shortDate(d.date)}</text>
                )}
                <rect x={L + band * i} y={T} width={band} height={H - T - B} fill="transparent" onPointerMove={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs shadow-md dark:border-zinc-700 dark:bg-zinc-800"
            style={{ left: Math.min(w - 70, Math.max(70, L + band * hover + band / 2)) }}
          >
            <div className="text-sm font-semibold tabular-nums">{h.v === null ? "–" : format(h.v)}</div>
            <div className="text-zinc-500">{value} · {longDate(h.date)}</div>
          </div>
        )}
      </div>
    </section>
  );
}

