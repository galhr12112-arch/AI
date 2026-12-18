import { useMemo, useRef, useState } from "react";
import { fmt, shortDate } from "./util";

const W = 340;
const H = 180;
const PAD = { l: 36, r: 12, t: 12, b: 24 };

const dayNum = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;

function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

export interface WeightChartProps {
  points: { date: string; value: number; trend: number }[];
  projection?: { date: string; value: number }[];
  goal?: number | null;
  unit: string;
}

/** Weigh-ins (dots), smoothed trend (line) and optional forecast (dashed). */
export function WeightChart({ points, projection = [], goal, unit }: WeightChartProps) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const geo = useMemo(() => {
    const all = [...points.map((p) => p.date), ...projection.map((p) => p.date)];
    const x0 = dayNum(all[0]);
    const x1 = Math.max(dayNum(all[all.length - 1]), x0 + 7);
    const vals = [...points.flatMap((p) => [p.value, p.trend]), ...projection.map((p) => p.value), ...(goal != null ? [goal] : [])];
    let y0 = Math.min(...vals);
    let y1 = Math.max(...vals);
    const pad = Math.max(0.5, (y1 - y0) * 0.15);
    y0 -= pad;
    y1 += pad;
    const x = (d: string) => PAD.l + ((dayNum(d) - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
    return { x, y, ticks: niceTicks(y0, y1), x0, x1 };
  }, [points, projection, goal]);

  const trendPath = points.map((p, i) => `${i ? "L" : "M"}${geo.x(p.date).toFixed(1)},${geo.y(p.trend).toFixed(1)}`).join("");
  const projPath = projection.map((p, i) => `${i ? "L" : "M"}${geo.x(p.date).toFixed(1)},${geo.y(p.value).toFixed(1)}`).join("");

  function onMove(e: React.PointerEvent) {
    const svg = ref.current;
    if (!svg || !points.length) return;
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(geo.x(p.date) - px) < Math.abs(geo.x(points[best].date) - px)) best = i;
    });
    setHover(best);
  }

  const hp = hover != null ? points[hover] : null;
  const xLabels = [points[0]?.date, projection.length ? projection[projection.length - 1].date : points[points.length - 1]?.date].filter(Boolean) as string[];

  return (
    <div className="chart">
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Weight chart: ${points.length} weigh-ins${projection.length ? " with forecast" : ""}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {geo.ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={geo.y(t)} y2={geo.y(t)} className="grid" />
            <text x={PAD.l - 6} y={geo.y(t) + 4} className="axis" textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {xLabels.map((d, i) => (
          <text key={d + i} x={geo.x(d)} y={H - 6} className="axis" textAnchor={i === 0 ? "start" : "end"}>
            {shortDate(d)}
          </text>
        ))}
        {goal != null && (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={geo.y(goal)} y2={geo.y(goal)} className="goal-line" />
            <text x={PAD.l + 4} y={geo.y(goal) - 5} className="axis" textAnchor="start">
              Goal {goal}
            </text>
          </g>
        )}
        {projPath && <path d={projPath} className="proj-line" />}
        {points.map((p) => (
          <circle key={p.date} cx={geo.x(p.date)} cy={geo.y(p.value)} r={3} className="raw-dot" />
        ))}
        {points.length > 1 && <path d={trendPath} className="trend-line" />}
        {hp && (
          <g>
            <line x1={geo.x(hp.date)} x2={geo.x(hp.date)} y1={PAD.t} y2={H - PAD.b} className="crosshair" />
            <circle cx={geo.x(hp.date)} cy={geo.y(hp.trend)} r={4.5} className="hover-dot" />
          </g>
        )}
      </svg>
      {hp && (
        <div className="tooltip" style={{ left: `${(geo.x(hp.date) / W) * 100}%` }}>
          <b>{shortDate(hp.date)}</b>
          <span>
            Weighed {hp.value} {unit}
          </span>
          <span>
            Trend {hp.trend} {unit}
          </span>
        </div>
      )}
      <div className="legend">
        <span>
          <i className="lg-dot" /> Weigh-ins
        </span>
        <span>
          <i className="lg-line" /> Trend
        </span>
        {projection.length > 0 && (
          <span>
            <i className="lg-dash" /> Forecast
          </span>
        )}
      </div>
    </div>
  );
}

/** Daily calories as bars, with the target as a dashed reference line. */
export function CalorieBars({ days, target }: { days: { date: string; kcal: number }[]; target: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(target * 1.25, ...days.map((d) => d.kcal));
  const ticks = niceTicks(0, max, 3);
  const top = Math.max(max, ticks[ticks.length - 1]);
  const y = (v: number) => PAD.t + (1 - v / top) * (H - PAD.t - PAD.b);
  const n = days.length;
  const slot = (W - PAD.l - PAD.r) / n;
  const bw = Math.max(4, slot - 2); // 2px surface gap between bars
  const h = hover != null ? days[hover] : null;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Calories for the last ${n} days against a target of ${fmt(target)}`} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.l - 6} y={y(t) + 4} className="axis" textAnchor="end">
              {t >= 1000 ? `${t / 1000}k` : t}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = PAD.l + i * slot + 1;
          const top = y(d.kcal);
          const base = y(0);
          const hgt = Math.max(0, base - top);
          const r = Math.min(4, bw / 2, hgt);
          // Rounded data end, square at the baseline.
          const path = hgt > 0 ? `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${base} Z` : "";
          return (
            <g key={d.date} onPointerEnter={() => setHover(i)}>
              <rect x={PAD.l + i * slot} y={PAD.t} width={slot} height={H - PAD.t - PAD.b} fill="transparent" />
              {path && <path d={path} className={`cal-bar ${hover === i ? "hl" : ""}`} />}
            </g>
          );
        })}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(target)} y2={y(target)} className="target-line" />
        <text x={W - PAD.r} y={y(target) - 5} className="axis" textAnchor="end">
          Target {fmt(target)}
        </text>
        {[0, n - 1].map((i) => (
          <text key={i} x={PAD.l + i * slot + (i ? slot : 0)} y={H - 6} className="axis" textAnchor={i ? "end" : "start"}>
            {days[i] && shortDate(days[i].date)}
          </text>
        ))}
      </svg>
      {h && (
        <div className="tooltip" style={{ left: `${((PAD.l + (hover! + 0.5) * slot) / W) * 100}%` }}>
          <b>{shortDate(h.date)}</b>
          <span>{h.kcal ? `${fmt(h.kcal)} kcal` : "Nothing logged"}</span>
          {h.kcal > 0 && <span>{h.kcal > target ? `${fmt(h.kcal - target)} over` : `${fmt(target - h.kcal)} under`}</span>}
        </div>
      )}
    </div>
  );
}
