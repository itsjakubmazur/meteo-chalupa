// Vlastní SVG grafy. Barevnost je jen v datech: čára teploty a pásmo min–max
// se barví podle hodnoty (svislý gradient = teplotní škála), mřížka jsou jen
// vodorovné linky jako lamely meteorologické budky.

import { useId } from "react";
import type { Daily, Obs } from "../lib/data";
import { hourlyPrecip } from "../lib/derive";
import { hourOf, num, pragueDay } from "../lib/format";
import { useWidth } from "../lib/hooks";
import { gradientStops } from "../lib/tempScale";

type Pt = { x: number; y: number };

const PAD_L = 36;
const PAD_R = 8;

function niceStep(range: number, target = 5): number {
  if (range <= 6) return 1;
  if (range <= 12) return 2;
  if (range <= 30) return 5;
  return Math.ceil(range / target / 5) * 5;
}

function scaleLin(d0: number, d1: number, r0: number, r1: number) {
  const k = (r1 - r0) / (d1 - d0 || 1);
  return (v: number) => r0 + (v - d0) * k;
}

/** Hladká čára (monotónní kubika), mezery delší než gap rozdělí čáru. */
function pathFrom(points: (Pt | null)[]): string {
  let d = "";
  let run: Pt[] = [];
  const flush = () => {
    if (run.length === 1) d += `M${run[0].x},${run[0].y}h0.1`;
    else if (run.length > 1) d += monotone(run);
    run = [];
  };
  for (const p of points) {
    if (p) run.push(p);
    else flush();
  }
  flush();
  return d;
}

function monotone(p: Pt[]): string {
  const n = p.length;
  const dx: number[] = [], m: number[] = [], t: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = p[i + 1].x - p[i].x;
    m[i] = (p[i + 1].y - p[i].y) / (dx[i] || 1);
  }
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  let d = `M${p[0].x.toFixed(1)},${p[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${(p[i].x + h).toFixed(1)},${(p[i].y + t[i] * h).toFixed(1)} ${(p[i + 1].x - h).toFixed(1)},${(p[i + 1].y - t[i + 1] * h).toFixed(1)} ${p[i + 1].x.toFixed(1)},${p[i + 1].y.toFixed(1)}`;
  }
  return d;
}

function withGaps<T>(rows: T[], time: (r: T) => number, gapMs: number): (T | null)[] {
  const out: (T | null)[] = [];
  rows.forEach((r, i) => {
    if (i > 0 && time(r) - time(rows[i - 1]) > gapMs) out.push(null);
    out.push(r);
  });
  return out;
}

function TempGradient({ id, min, max, y0, y1 }: { id: string; min: number; max: number; y0: number; y1: number }) {
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={y0} y2={y1}>
      {gradientStops(min, max).map((s) => (
        <stop key={s.offset} offset={s.offset} stopColor={s.color} />
      ))}
    </linearGradient>
  );
}

function Louvers({ ticks, y, width, unit = "°" }: { ticks: number[]; y: (v: number) => number; width: number; unit?: string }) {
  return (
    <g className="axis">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={PAD_L} x2={width - PAD_R} y1={y(v)} y2={y(v)} className="louver" />
          <text x={PAD_L - 8} y={y(v)} dy="0.35em" textAnchor="end">
            {num(v, 0)}{unit}
          </text>
        </g>
      ))}
    </g>
  );
}

function ticksFor(min: number, max: number) {
  const step = niceStep(max - min);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) out.push(v);
  return { ticks: out, lo, hi };
}

// ── Křivka teploty + srážky (Teď a Den) ──────────────────────────────────────
export function TempCurve({
  obs, from, to, height = 260, compare, label,
}: {
  obs: Obs[];
  from: number;
  to: number;
  height?: number;
  /** loňská data posunutá na stejnou časovou osu */
  compare?: Obs[];
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = useId().replace(/:/g, "");
  const temps = obs.map((o) => o.temp_c).filter((v): v is number => v !== null);
  const ctemps = (compare ?? []).map((o) => o.temp_c).filter((v): v is number => v !== null);
  const rain = hourlyPrecip(obs);
  const rainMax = Math.max(2, ...rain.map((r) => r.mm));
  const hasRain = rain.some((r) => r.mm > 0.05);

  const RAIN_H = 44;
  const top = 12, bottom = height - RAIN_H - 28;
  const all = [...temps, ...ctemps];
  const { ticks, lo, hi } = all.length ? ticksFor(Math.min(...all), Math.max(...all)) : { ticks: [0, 5], lo: 0, hi: 5 };
  const x = scaleLin(from, to, PAD_L, Math.max(PAD_L + 1, width - PAD_R));
  const y = scaleLin(lo, hi, bottom, top);

  const pts = withGaps(obs.filter((o) => o.temp_c !== null), (o) => Date.parse(o.obs_time), 40 * 60000)
    .map((o) => (o ? { x: x(Date.parse(o.obs_time)), y: y(o.temp_c!) } : null));
  const line = pathFrom(pts);
  const firstPt = pts.find(Boolean), lastPt = [...pts].reverse().find(Boolean);
  const area = firstPt && lastPt && !pts.includes(null)
    ? `${line}L${lastPt.x},${bottom}L${firstPt.x},${bottom}Z` : "";
  const cmp = compare?.length
    ? pathFrom(withGaps(compare.filter((o) => o.temp_c !== null), (o) => Date.parse(o.obs_time), 90 * 60000)
        .map((o) => (o ? { x: x(Date.parse(o.obs_time)), y: y(o.temp_c!) } : null)))
    : "";

  // popisky času: každé 3 h (na úzkém displeji 6 h)
  const stepH = width < 360 ? 6 : 3;
  const hourTicks: number[] = [];
  for (let t = Math.ceil(from / 3600000) * 3600000; t <= to; t += 3600000) {
    if (hourOf(t) % stepH === 0) hourTicks.push(t);
  }
  const rainTop = height - RAIN_H - 4, rainBottom = height - 26;
  const barW = Math.max(2, ((x(from + 3600000) - x(from)) * 0.55));

  return (
    <div ref={ref} className="chart" role="img" aria-label={label}>
      {width > 0 && (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          <defs>
            <TempGradient id={`g${id}`} min={lo} max={hi} y0={top} y1={bottom} />
          </defs>
          <Louvers ticks={ticks} y={y} width={width} />
          {area && <path d={area} fill={`url(#g${id})`} opacity={0.14} />}
          {cmp && <path d={cmp} className="compare-line" />}
          <path d={line} fill="none" stroke={`url(#g${id})`} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          {lastPt && to >= Date.now() - 3600000 && (
            <circle cx={lastPt.x} cy={lastPt.y} r={4.5} fill="var(--paper)" stroke={`url(#g${id})`} strokeWidth={3} />
          )}
          <line x1={PAD_L} x2={width - PAD_R} y1={rainBottom} y2={rainBottom} className="baseline" />
          {rain.map((r) => r.mm > 0.05 && (
            <rect key={r.t} className="rain-bar" x={x(r.t + 1800000) - barW / 2} width={barW}
              y={rainBottom - (r.mm / rainMax) * (rainBottom - rainTop)} height={(r.mm / rainMax) * (rainBottom - rainTop)} rx={1.5} />
          ))}
          <text x={PAD_L - 8} y={rainTop + 6} textAnchor="end" className="axis-text">mm</text>
          {!hasRain && (
            <text x={PAD_L + 4} y={rainBottom - 8} className="axis-text">bez srážek</text>
          )}
          {hourTicks.map((t) => (
            <text key={t} x={x(t)} y={height - 6} textAnchor="middle" className="axis-text">{hourOf(t)}</text>
          ))}
        </svg>
      )}
    </div>
  );
}

// ── Jednoduchá čára (vlhkost, tlak, vítr v pohledu Den) ──────────────────────
export function LineChart({
  obs, from, to, field, unit, height = 120, label, gust, compare,
}: {
  obs: Obs[]; from: number; to: number; field: keyof Obs; unit: string; height?: number; label: string;
  gust?: boolean; compare?: Obs[];
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const vals = obs.map((o) => o[field] as number | null).filter((v): v is number => v !== null);
  const gusts = gust ? obs.map((o) => o.wind_gust_kmh).filter((v): v is number => v !== null) : [];
  const cvals = (compare ?? []).map((o) => o[field] as number | null).filter((v): v is number => v !== null);
  const all = [...vals, ...gusts, ...cvals];
  if (!all.length) return <p className="muted chart-empty">{label}: žádná data</p>;
  const top = 10, bottom = height - 24;
  const { ticks, lo, hi } = ticksFor(Math.min(...all), Math.max(...all));
  const x = scaleLin(from, to, PAD_L, Math.max(PAD_L + 1, width - PAD_R));
  const y = scaleLin(lo, hi, bottom, top);
  const mk = (rows: Obs[], f: keyof Obs) => pathFrom(
    withGaps(rows.filter((o) => o[f] !== null), (o) => Date.parse(o.obs_time), 40 * 60000)
      .map((o) => (o ? { x: x(Date.parse(o.obs_time)), y: y(o[f] as number) } : null)));
  const hourTicks: number[] = [];
  for (let t = Math.ceil(from / 3600000) * 3600000; t <= to; t += 3600000) if (hourOf(t) % 6 === 0) hourTicks.push(t);
  const shown = ticks.length > 4 ? ticks.filter((_, i) => i % 2 === 0) : ticks;

  return (
    <div ref={ref} className="chart" role="img" aria-label={label}>
      {width > 0 && (
        <svg width={width} height={height}>
          <Louvers ticks={shown} y={y} width={width} unit="" />
          {compare && <path d={mk(compare, field)} className="compare-line" />}
          {gust && obs.map((o, i) => o.wind_gust_kmh !== null && i % 3 === 0 && (
            <circle key={o.obs_time} cx={x(Date.parse(o.obs_time))} cy={y(o.wind_gust_kmh)} r={1.6} className="gust-dot" />
          ))}
          <path d={mk(obs, field)} className="ink-line" />
          {hourTicks.map((t) => (
            <text key={t} x={x(t)} y={height - 6} textAnchor="middle" className="axis-text">{hourOf(t)}</text>
          ))}
          <text x={width - PAD_R} y={top - 1} textAnchor="end" className="axis-text">{unit}</text>
        </svg>
      )}
    </div>
  );
}

// ── Měsíční pásmo min–max + srážky (moment č. 2) ─────────────────────────────
export function MonthBand({
  days, daily, compare, height = 280, label, onPick,
}: {
  days: string[];
  daily: Daily[];
  compare?: Daily[];
  height?: number;
  label: string;
  onPick?: (day: string) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = useId().replace(/:/g, "");
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const byDom = new Map((compare ?? []).map((d) => [Number(d.day.slice(8, 10)), d]));
  const vals = [...daily, ...(compare ?? [])].flatMap((d) => [d.temp_min, d.temp_max]).filter((v): v is number => v !== null);
  const RAIN_H = 50;
  const top = 12, bottom = height - RAIN_H - 30;
  const { ticks, lo, hi } = vals.length ? ticksFor(Math.min(...vals), Math.max(...vals)) : { ticks: [0, 5], lo: 0, hi: 5 };
  const n = days.length;
  const slot = (Math.max(PAD_L + 1, width - PAD_R) - PAD_L) / n;
  const cx = (i: number) => PAD_L + slot * (i + 0.5);
  const y = scaleLin(lo, hi, bottom, top);

  // pásmo jako souvislá plocha; dny bez dat ho rozdělí
  const segs: { i: number; d: Daily }[][] = [];
  let cur: { i: number; d: Daily }[] = [];
  days.forEach((day, i) => {
    const d = byDay.get(day);
    if (d && d.temp_min !== null && d.temp_max !== null) cur.push({ i, d });
    else if (cur.length) { segs.push(cur); cur = []; }
  });
  if (cur.length) segs.push(cur);
  const bandPath = segs.map((s) => {
    if (s.length === 1) {
      const { i, d } = s[0];
      const w = Math.max(3, slot * 0.5);
      return `M${cx(i) - w / 2},${y(d.temp_max!)}H${cx(i) + w / 2}V${y(d.temp_min!)}H${cx(i) - w / 2}Z`;
    }
    const upper = monotone(s.map(({ i, d }) => ({ x: cx(i), y: y(d.temp_max!) })));
    const lower = monotone([...s].reverse().map(({ i, d }) => ({ x: cx(i), y: y(d.temp_min!) })));
    return `${upper}L${lower.slice(1)}Z`;
  }).join("");

  const cmpMax = compare?.length ? pathFrom(days.map((day, i) => {
    const d = byDom.get(Number(day.slice(8, 10)));
    return d?.temp_max != null ? { x: cx(i), y: y(d.temp_max) } : null;
  })) : "";
  const cmpMin = compare?.length ? pathFrom(days.map((day, i) => {
    const d = byDom.get(Number(day.slice(8, 10)));
    return d?.temp_min != null ? { x: cx(i), y: y(d.temp_min) } : null;
  })) : "";

  const rainMax = Math.max(5, ...daily.map((d) => d.precip_mm ?? 0));
  const rainBottom = height - 28, rainTop = height - RAIN_H - 8;
  const today = pragueDay();

  return (
    <div ref={ref} className="chart" role="img" aria-label={label}>
      {width > 0 && (
        <svg width={width} height={height}>
          <defs><TempGradient id={`m${id}`} min={lo} max={hi} y0={top} y1={bottom} /></defs>
          <Louvers ticks={ticks} y={y} width={width} />
          <path d={bandPath} fill={`url(#m${id})`} />
          {cmpMax && <path d={cmpMax} className="compare-line" />}
          {cmpMin && <path d={cmpMin} className="compare-line" />}
          <line x1={PAD_L} x2={width - PAD_R} y1={rainBottom} y2={rainBottom} className="baseline" />
          {days.map((day, i) => {
            const mm = byDay.get(day)?.precip_mm ?? 0;
            if (mm < 0.1) return null;
            const h = (mm / rainMax) * (rainBottom - rainTop);
            return <rect key={day} className="rain-bar" x={cx(i) - slot * 0.3} width={slot * 0.6} y={rainBottom - h} height={h} rx={1.5} />;
          })}
          <text x={PAD_L - 8} y={rainTop + 6} textAnchor="end" className="axis-text">mm</text>
          {days.map((day, i) => {
            const dom = Number(day.slice(8, 10));
            const show = dom === 1 || dom % 5 === 0;
            return show ? (
              <text key={day} x={cx(i)} y={height - 8} textAnchor="middle"
                className={day === today ? "axis-text today" : "axis-text"}>{dom}</text>
            ) : null;
          })}
          {onPick && days.map((day, i) => byDay.has(day) && (
            <rect key={`hit${day}`} x={cx(i) - slot / 2} width={slot} y={top} height={rainBottom - top}
              fill="transparent" style={{ cursor: "pointer" }} onClick={() => onPick(day)}>
              <title>{day}</title>
            </rect>
          ))}
        </svg>
      )}
    </div>
  );
}

// ── Rok: měsíční průměry (tečka) s rozsahem průměrných min–max + úhrny ───────
export function YearChart({
  months, compare, height = 260, label, onPick,
}: {
  months: { month: number; avg: number | null; maxAvg: number | null; minAvg: number | null; precip: number; days: number }[];
  compare?: { month: number; avg: number | null }[];
  height?: number;
  label: string;
  onPick?: (m: number) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = useId().replace(/:/g, "");
  const vals = months.flatMap((m) => [m.minAvg, m.maxAvg]).concat((compare ?? []).map((c) => c.avg))
    .filter((v): v is number => v !== null);
  const RAIN_H = 50;
  const top = 12, bottom = height - RAIN_H - 30;
  const { ticks, lo, hi } = vals.length ? ticksFor(Math.min(...vals), Math.max(...vals)) : { ticks: [0, 5], lo: 0, hi: 5 };
  const slot = (Math.max(PAD_L + 1, width - PAD_R) - PAD_L) / 12;
  const cx = (m: number) => PAD_L + slot * (m - 0.5);
  const y = scaleLin(lo, hi, bottom, top);
  const rainMax = Math.max(20, ...months.map((m) => m.precip));
  const rainBottom = height - 28, rainTop = height - RAIN_H - 8;
  const LETTERS = ["led", "úno", "bře", "dub", "kvě", "čvn", "čvc", "srp", "zář", "říj", "lis", "pro"];
  const cmp = compare ? pathFrom(compare.map((c) => (c.avg !== null ? { x: cx(c.month), y: y(c.avg) } : null))) : "";

  return (
    <div ref={ref} className="chart" role="img" aria-label={label}>
      {width > 0 && (
        <svg width={width} height={height}>
          <defs><TempGradient id={`y${id}`} min={lo} max={hi} y0={top} y1={bottom} /></defs>
          <Louvers ticks={ticks} y={y} width={width} />
          {cmp && <path d={cmp} className="compare-line" />}
          {months.map((m) => m.minAvg !== null && m.maxAvg !== null && (
            <g key={m.month}>
              <rect x={cx(m.month) - Math.min(9, slot * 0.28)} width={Math.min(18, slot * 0.56)}
                y={y(m.maxAvg)} height={Math.max(2, y(m.minAvg) - y(m.maxAvg))} rx={4}
                fill={`url(#y${id})`} />
              {m.avg !== null && <circle cx={cx(m.month)} cy={y(m.avg)} r={3} fill="var(--paper)" />}
            </g>
          ))}
          <line x1={PAD_L} x2={width - PAD_R} y1={rainBottom} y2={rainBottom} className="baseline" />
          {months.map((m) => m.precip > 0 && (
            <rect key={`r${m.month}`} className="rain-bar" x={cx(m.month) - slot * 0.3} width={slot * 0.6}
              y={rainBottom - (m.precip / rainMax) * (rainBottom - rainTop)}
              height={(m.precip / rainMax) * (rainBottom - rainTop)} rx={1.5} />
          ))}
          <text x={PAD_L - 8} y={rainTop + 6} textAnchor="end" className="axis-text">mm</text>
          {months.map((m) => (
            <text key={`l${m.month}`} x={cx(m.month)} y={height - 8} textAnchor="middle" className="axis-text">
              {width < 420 ? m.month : LETTERS[m.month - 1]}
            </text>
          ))}
          {onPick && months.map((m) => m.days > 0 && (
            <rect key={`h${m.month}`} x={cx(m.month) - slot / 2} width={slot} y={top} height={rainBottom - top}
              fill="transparent" style={{ cursor: "pointer" }} onClick={() => onPick(m.month)} />
          ))}
        </svg>
      )}
    </div>
  );
}
