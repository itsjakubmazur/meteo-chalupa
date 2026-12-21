// Vlastní SVG grafy. Barevnost je jen v datech: čára teploty a pásmo min–max
// se barví podle hodnoty (svislý gradient = teplotní škála), mřížka jsou jen
// vodorovné linky jako lamely meteorologické budky.
// Každý graf jde „projet“ prstem nebo myší, hodnoty se ukážou v jeho hlavičce.
// Animace náběhu jsou jen v CSS (třídy draw, grow, wipe…) a vypne je reduced motion.

import { useId } from "react";
import type { Daily, Obs } from "../lib/data";
import { hourlyPrecip } from "../lib/derive";
import type { HourFc } from "../lib/forecast";
import { MONTHS, addDays, clock, dayShort, hourOf, num, pragueDay, temp } from "../lib/format";
import { useWidth } from "../lib/hooks";
import { station } from "../lib/station";
import { gradientStops, tempColor } from "../lib/tempScale";
import { ChartHead, nearest, useScrub, type Cursor } from "./scrub";

type Pt = { x: number; y: number };

const PAD_L = 36;
const PAD_R = 8;
const HOUR = 3600000;
const WD = ["ne", "po", "út", "st", "čt", "pá", "so"];
const weekday = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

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

/** Souvislé úseky bodů (null = mezera). */
function runsOf(points: (Pt | null)[]): Pt[][] {
  const out: Pt[][] = [];
  let run: Pt[] = [];
  for (const p of points) {
    if (p) run.push(p);
    else if (run.length) { out.push(run); run = []; }
  }
  if (run.length) out.push(run);
  return out;
}

function lineOf(runs: Pt[][]): string {
  return runs.map((r) => (r.length === 1 ? `M${r[0].x},${r[0].y}h0.1` : monotone(r))).join("");
}

function areaOf(runs: Pt[][], base: number): string {
  return runs.filter((r) => r.length > 1)
    .map((r) => `${monotone(r)}L${r[r.length - 1].x.toFixed(1)},${base}L${r[0].x.toFixed(1)},${base}Z`).join("");
}

/** Hladká čára (monotónní kubika). */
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

/** Osa s rozumným minimálním rozsahem, aby šum o pár desetin nevypadal jako výkyvy. */
function ticksFor(min: number, max: number, minRange = 0) {
  if (max - min < minRange) {
    const mid = (min + max) / 2;
    min = mid - minRange / 2;
    max = mid + minRange / 2;
  }
  const step = niceStep(max - min);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) out.push(v);
  return { ticks: out, lo, hi };
}

/** "14:35", "včera 23:10" nebo "3. 7. 14:35"; den grafu (ref) se nevypisuje */
function when(t: number, ref: number): string {
  const day = pragueDay(t), base = pragueDay(ref);
  const isToday = base === pragueDay();
  const prefix = day === base ? ""
    : isToday && day === addDays(base, -1) ? "včera "
    : isToday && day === addDays(base, 1) ? "zítra "
    : `${dayShort(day)} `;
  return prefix + clock(t);
}

const timeOf = (o: Obs) => Date.parse(o.obs_time);
const clampX = (v: number, width: number) => Math.min(width - PAD_R - 14, Math.max(PAD_L + 14, v));

/** Převod x → čas a zpět pro časové grafy (Teď, Den). */
function timeScrub(times: number[], from: number, to: number, maxGap = 45 * 60000) {
  return {
    toValue: (x: number, w: number) => {
      if (!times.length || w <= PAD_L + PAD_R) return null;
      const t = from + ((x - PAD_L) / (w - PAD_L - PAD_R)) * (to - from);
      const i = nearest(times, Math.min(to, Math.max(from, t)));
      return Math.abs(times[i] - t) <= maxGap || x < PAD_L || x > w - PAD_R ? times[i] : null;
    },
    step: (v: number | null, dir: 1 | -1) => {
      if (!times.length) return null;
      if (v === null) return dir > 0 ? times[0] : times[times.length - 1];
      const i = Math.min(times.length - 1, Math.max(0, nearest(times, v) + dir));
      return times[i];
    },
  };
}

// ── Křivka teploty + srážky (Teď a Den) ──────────────────────────────────────
export function TempCurve({
  obs, from, to, height = 250, compare, label, title, cursor, live, forecast, refTime,
}: {
  obs: Obs[];
  from: number;
  to: number;
  height?: number;
  /** loňská data posunutá na stejnou časovou osu */
  compare?: Obs[];
  label: string;
  title: string;
  cursor?: Cursor;
  /** tečka na konci čáry = poslední měření */
  live?: boolean;
  /** předpověď navázaná na stanici, kreslí se čárkovaně za posledním měřením */
  forecast?: HourFc[];
  /** vůči kterému dni psát „včera / zítra“ (výchozí: den grafu) */
  refTime?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = useId().replace(/:/g, "");
  const series = obs.filter((o) => o.temp_c !== null);
  const times = series.map(timeOf);
  const cseries = (compare ?? []).filter((o) => o.temp_c !== null);
  const ctimes = cseries.map(timeOf);
  // stanice bez srážkoměru: jen srážky z předpovědi
  const rain = station().rain ? hourlyPrecip(obs) : [];
  const lastT = times.length ? times[times.length - 1] : -Infinity;
  const fc = (forecast ?? []).filter((h) => h.t > lastT + 10 * 60000 && h.t <= to);
  const ftimes = fc.map((h) => h.t);
  const fRain = fc.filter((h) => h.precip > 0.05);
  const rainMax = Math.max(2, ...rain.map((r) => r.mm), ...fRain.map((h) => h.precip));
  const hasRain = rain.some((r) => r.mm > 0.05) || fRain.length > 0;
  const refT = refTime ?? to - 1;

  const RAIN_H = 44;
  const top = 18, bottom = height - RAIN_H - 28;
  const all = [...series, ...cseries].map((o) => o.temp_c!).concat(fc.map((h) => h.temp));
  const { ticks, lo, hi } = all.length ? ticksFor(Math.min(...all), Math.max(...all), 6) : { ticks: [0, 5], lo: 0, hi: 5 };
  const x = scaleLin(from, to, PAD_L, Math.max(PAD_L + 1, width - PAD_R));
  const y = scaleLin(lo, hi, bottom, top);

  const runs = runsOf(withGaps(series, timeOf, 40 * 60000).map((o) => (o ? { x: x(timeOf(o)), y: y(o.temp_c!) } : null)));
  const line = lineOf(runs);
  const area = areaOf(runs, bottom);
  const lastPt = runs.at(-1)?.at(-1);
  const fcLine = lastPt && fc.length ? lineOf([[lastPt, ...fc.map((h) => ({ x: x(h.t), y: y(h.temp) }))]]) : "";
  const cmp = cseries.length
    ? lineOf(runsOf(withGaps(cseries, timeOf, 90 * 60000).map((o) => (o ? { x: x(timeOf(o)), y: y(o.temp_c!) } : null))))
    : "";

  // nejteplejší a nejchladnější bod okna
  let iMin = -1, iMax = -1;
  series.forEach((o, i) => {
    if (iMin < 0 || o.temp_c! < series[iMin].temp_c!) iMin = i;
    if (iMax < 0 || o.temp_c! > series[iMax].temp_c!) iMax = i;
  });
  const showExtremes = iMin >= 0 && series[iMax].temp_c! - series[iMin].temp_c! >= 1;

  const allTimes = [...times, ...ftimes];
  const { toValue, step } = timeScrub(allTimes, from, to, 70 * 60000);
  const sc = useScrub({ toValue, step, cursor });
  const ai = sc.value !== null && allTimes.length ? nearest(allTimes, sc.value) : -1;
  const near = ai >= 0 && Math.abs(allTimes[ai] - sc.value!) < 70 * 60000;
  const act = near && ai < times.length ? series[ai] : null;
  const fAct = near && ai >= times.length ? fc[ai - times.length] : null;
  const ci = act && ctimes.length ? nearest(ctimes, timeOf(act)) : -1;
  const cAct = ci >= 0 && Math.abs(ctimes[ci] - timeOf(act!)) < 45 * 60000 ? cseries[ci] : null;
  const actHour = act ? Math.floor(timeOf(act) / HOUR) * HOUR : null;
  const actRain = actHour !== null ? rain.find((r) => r.t === actHour)?.mm ?? 0 : 0;

  // popisky času: každé 3 h (na úzkém displeji 6 h)
  const stepH = width < 360 ? 6 : 3;
  const hourTicks: number[] = [];
  for (let t = Math.ceil(from / HOUR) * HOUR; t <= to; t += HOUR) {
    if (hourOf(t) % stepH === 0) hourTicks.push(t);
  }
  const rainTop = height - RAIN_H - 4, rainBottom = height - 26;
  const barW = Math.max(2, (x(from + HOUR) - x(from)) * 0.55);

  return (
    <>
      <ChartHead title={title} read={act ? {
        when: when(timeOf(act), refT),
        main: temp(act.temp_c),
        subs: [cAct && `loni ${temp(cAct.temp_c)}`, actRain > 0.05 && <span className="rain">{num(actRain)} mm za hodinu</span>],
      } : fAct ? {
        when: when(fAct.t, refT),
        main: temp(fAct.temp, 0),
        subs: ["předpověď", fAct.precip >= 0.1 ? <span className="rain">{num(fAct.precip)} mm</span>
          : fAct.prob !== null && fAct.prob >= 20 ? `srážky ${fAct.prob} %` : "bez srážek"],
      } : null} />
      <div ref={ref} className="chart" role="img" aria-label={label}>
        {width > 0 && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} {...sc.bind} className="scrubbable">
            <defs>
              <TempGradient id={`g${id}`} min={lo} max={hi} y0={top} y1={bottom} />
            </defs>
            <Louvers ticks={ticks} y={y} width={width} />
            {area && <path d={area} fill={`url(#g${id})`} className="area" />}
            {cmp && <path d={cmp} className="compare-line fade-late" />}
            <path d={line} fill="none" stroke={`url(#g${id})`} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"
              pathLength={1} className="draw" />
            {fcLine && <path d={fcLine} fill="none" stroke={`url(#g${id})`} strokeWidth={2.5} strokeLinecap="round"
              className="forecast-line fade-late" />}
            {fcLine && lastPt && (
              <g className="now-mark fade-late">
                <line x1={lastPt.x} x2={lastPt.x} y1={top - 6} y2={rainBottom} />
                <text x={lastPt.x + 6} y={top - 2}>předpověď</text>
              </g>
            )}
            {showExtremes && !act && !fAct && (
              <g className="extremes fade-late">
                <text x={clampX(x(times[iMax]), width)} y={y(series[iMax].temp_c!) - 9} textAnchor="middle">{num(series[iMax].temp_c)}°</text>
                <text x={clampX(x(times[iMin]), width)} y={y(series[iMin].temp_c!) + 19} textAnchor="middle">{num(series[iMin].temp_c)}°</text>
              </g>
            )}
            {live && lastPt && !act && !fAct && (
              <circle cx={lastPt.x} cy={lastPt.y} r={4.5} fill="var(--paper)" stroke={`url(#g${id})`} strokeWidth={3} className="pop" />
            )}
            <line x1={PAD_L} x2={width - PAD_R} y1={rainBottom} y2={rainBottom} className="baseline" />
            {rain.map((r, i) => r.mm > 0.05 && (
              <rect key={r.t} className={`rain-bar grow${actHour !== null && actHour !== r.t ? " dim" : ""}`}
                style={{ animationDelay: `${200 + i * 15}ms` }}
                x={x(r.t + HOUR / 2) - barW / 2} width={barW}
                y={rainBottom - (r.mm / rainMax) * (rainBottom - rainTop)} height={(r.mm / rainMax) * (rainBottom - rainTop)} rx={1.5} />
            ))}
            {fRain.map((h, i) => (
              <rect key={`f${h.t}`} className={`rain-bar forecast grow${fAct && fAct.t !== h.t ? " dim" : ""}`}
                style={{ animationDelay: `${500 + i * 15}ms` }}
                x={x(h.t + HOUR / 2) - barW / 2} width={barW}
                y={rainBottom - (h.precip / rainMax) * (rainBottom - rainTop)} height={(h.precip / rainMax) * (rainBottom - rainTop)} rx={1.5} />
            ))}
            <text x={PAD_L - 8} y={rainTop + 6} textAnchor="end" className="axis-text">mm</text>
            {!hasRain && station().rain && (
              <text x={PAD_L + 4} y={rainBottom - 8} className="axis-text">bez srážek</text>
            )}
            {hourTicks.map((t) => (
              <text key={t} x={x(t)} y={height - 6} textAnchor="middle" className="axis-text">{hourOf(t)}</text>
            ))}
            {act && (
              <g className="cursor" pointerEvents="none">
                <line x1={x(timeOf(act))} x2={x(timeOf(act))} y1={top - 8} y2={rainBottom} />
                {cAct && <circle cx={x(timeOf(act))} cy={y(cAct.temp_c!)} r={3.5} className="cursor-compare" />}
                <circle cx={x(timeOf(act))} cy={y(act.temp_c!)} r={6} fill="var(--paper)" stroke={tempColor(act.temp_c)} strokeWidth={3} />
              </g>
            )}
            {fAct && (
              <g className="cursor" pointerEvents="none">
                <line x1={x(fAct.t)} x2={x(fAct.t)} y1={top - 8} y2={rainBottom} />
                <circle cx={x(fAct.t)} cy={y(fAct.temp)} r={6} fill="var(--paper)" stroke={tempColor(fAct.temp)} strokeWidth={3} strokeDasharray="3 2.5" />
              </g>
            )}
          </svg>
        )}
      </div>
    </>
  );
}

// ── Jednoduchá čára (vlhkost, tlak, vítr v pohledu Den) ──────────────────────
export function LineChart({
  obs, from, to, field, unit, height = 130, label, title, gust, compare, cursor, digits = 0,
}: {
  obs: Obs[]; from: number; to: number; field: keyof Obs; unit: string; height?: number; label: string; title: string;
  gust?: boolean; compare?: Obs[]; cursor?: Cursor; digits?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const val = (o: Obs) => o[field] as number | null;
  const series = obs.filter((o) => val(o) !== null);
  const times = series.map(timeOf);
  const cseries = (compare ?? []).filter((o) => val(o) !== null);
  const ctimes = cseries.map(timeOf);
  const gusts = gust ? obs.map((o) => o.wind_gust_kmh).filter((v): v is number => v !== null) : [];
  const all = [...series.map((o) => val(o)!), ...gusts, ...cseries.map((o) => val(o)!)];
  const { toValue, step } = timeScrub(times, from, to);
  const sc = useScrub({ toValue, step, cursor });
  if (!all.length) return <><ChartHead title={title} read={null} /><p className="muted chart-empty">Žádná data</p></>;

  const top = 10, bottom = height - 24;
  const { ticks, lo, hi } = ticksFor(Math.min(...all), Math.max(...all), field === "pressure_hpa" ? 6 : 4);
  const x = scaleLin(from, to, PAD_L, Math.max(PAD_L + 1, width - PAD_R));
  const y = scaleLin(lo, hi, bottom, top);
  const mk = (rows: Obs[]) => lineOf(runsOf(
    withGaps(rows, timeOf, 40 * 60000).map((o) => (o ? { x: x(timeOf(o)), y: y(val(o)!) } : null))));
  const hourTicks: number[] = [];
  for (let t = Math.ceil(from / HOUR) * HOUR; t <= to; t += HOUR) if (hourOf(t) % 6 === 0) hourTicks.push(t);
  const shown = ticks.length > 4 ? ticks.filter((_, i) => i % 2 === 0) : ticks;

  const ai = sc.value !== null && times.length ? nearest(times, sc.value) : -1;
  const act = ai >= 0 && Math.abs(times[ai] - sc.value!) < 45 * 60000 ? series[ai] : null;
  const ci = act && ctimes.length ? nearest(ctimes, timeOf(act)) : -1;
  const cAct = ci >= 0 && Math.abs(ctimes[ci] - timeOf(act!)) < 45 * 60000 ? cseries[ci] : null;
  const fmt = (v: number | null) => `${num(v, digits)}\u00a0${unit}`;

  return (
    <>
      <ChartHead title={title} read={act && {
        when: when(timeOf(act), to - 1),
        main: fmt(val(act)),
        subs: [gust && act.wind_gust_kmh !== null && `nárazy ${num(act.wind_gust_kmh, 0)}\u00a0km/h`, cAct && `loni ${fmt(val(cAct))}`],
      }} />
      <div ref={ref} className="chart" role="img" aria-label={label}>
        {width > 0 && (
          <svg width={width} height={height} {...sc.bind} className="scrubbable">
            <Louvers ticks={shown} y={y} width={width} unit="" />
            {cseries.length > 0 && <path d={mk(cseries)} className="compare-line fade-late" />}
            {gust && obs.map((o, i) => o.wind_gust_kmh !== null && i % 3 === 0 && (
              <circle key={o.obs_time} cx={x(timeOf(o))} cy={y(o.wind_gust_kmh)} r={1.6} className="gust-dot fade-late" />
            ))}
            <path d={mk(series)} className="ink-line draw" pathLength={1} />
            {hourTicks.map((t) => (
              <text key={t} x={x(t)} y={height - 6} textAnchor="middle" className="axis-text">{hourOf(t)}</text>
            ))}
            <text x={width - PAD_R} y={top - 1} textAnchor="end" className="axis-text">{unit}</text>
            {act && (
              <g className="cursor" pointerEvents="none">
                <line x1={x(timeOf(act))} x2={x(timeOf(act))} y1={top} y2={bottom} />
                {cAct && <circle cx={x(timeOf(act))} cy={y(val(cAct)!)} r={3} className="cursor-compare" />}
                <circle cx={x(timeOf(act))} cy={y(val(act)!)} r={5} className="cursor-ink" />
              </g>
            )}
          </svg>
        )}
      </div>
    </>
  );
}

/** Převod x → index sloupce (měsíc: den, rok: měsíc). */
function indexScrub(n: number, width: number, has: (i: number) => boolean) {
  const slot = (Math.max(PAD_L + 1, width - PAD_R) - PAD_L) / n;
  return {
    toValue: (x: number) => {
      const i = Math.floor((x - PAD_L) / slot);
      return Math.min(n - 1, Math.max(0, i));
    },
    step: (v: number | null, dir: 1 | -1) => {
      let i = v === null ? (dir > 0 ? -1 : n) : v;
      do { i += dir; } while (i >= 0 && i < n && !has(i));
      return i >= 0 && i < n ? i : v;
    },
  };
}

// ── Měsíční pásmo min–max + srážky ───────────────────────────────────────────
export function MonthBand({
  days, daily, compare, height = 280, label, title, onPick,
}: {
  days: string[];
  daily: Daily[];
  compare?: Daily[];
  height?: number;
  label: string;
  title: string;
  onPick?: (day: string) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = useId().replace(/:/g, "");
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const byDom = new Map((compare ?? []).map((d) => [Number(d.day.slice(8, 10)), d]));
  const vals = [...daily, ...(compare ?? [])].flatMap((d) => [d.temp_min, d.temp_max]).filter((v): v is number => v !== null);
  const RAIN_H = 50;
  const top = 12, bottom = height - RAIN_H - 30;
  const { ticks, lo, hi } = vals.length ? ticksFor(Math.min(...vals), Math.max(...vals), 8) : { ticks: [0, 5], lo: 0, hi: 5 };
  const n = days.length;
  const slot = (Math.max(PAD_L + 1, width - PAD_R) - PAD_L) / n;
  const cx = (i: number) => PAD_L + slot * (i + 0.5);
  const y = scaleLin(lo, hi, bottom, top);
  const { toValue, step } = indexScrub(n, width, (i) => byDay.has(days[i]));
  const sc = useScrub({ toValue, step, onActivate: (i) => { if (byDay.has(days[i])) onPick?.(days[i]); } });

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

  const cmpLine = (f: "temp_max" | "temp_min") => lineOf(runsOf(days.map((day, i) => {
    const d = byDom.get(Number(day.slice(8, 10)));
    return d?.[f] != null ? { x: cx(i), y: y(d[f]!) } : null;
  })));
  const cmpMax = compare?.length ? cmpLine("temp_max") : "";
  const cmpMin = compare?.length ? cmpLine("temp_min") : "";

  const rainMax = Math.max(5, ...daily.map((d) => d.precip_mm ?? 0));
  const rainBottom = height - 28, rainTop = height - RAIN_H - 8;
  const today = pragueDay();

  const ai = sc.value;
  const aDay = ai !== null ? days[ai] : null;
  const a = aDay ? byDay.get(aDay) : undefined;
  const ac = aDay ? byDom.get(Number(aDay.slice(8, 10))) : undefined;
  const read = aDay ? {
    when: `${weekday(aDay)} ${dayShort(aDay)}`,
    main: a?.temp_max != null ? `${num(a.temp_min)} až ${temp(a.temp_max)}` : a ? "teplota chybí" : "bez dat",
    muted: a?.temp_max == null,
    subs: [
      a && a.temp_max != null && a.precip_mm != null && <span className="rain">{(a.precip_mm ?? 0) >= 0.1 ? `${num(a.precip_mm)} mm` : "bez srážek"}</span>,
      compare && ac?.temp_max != null && `loni ${num(ac.temp_min)} až ${num(ac.temp_max)}`,
    ],
  } : null;

  return (
    <>
      <ChartHead title={title} read={read} action="Detail"
        onAction={a && onPick && sc.touchLike() ? () => onPick(aDay!) : null} />
      <div ref={ref} className="chart" role="img" aria-label={label}>
        {width > 0 && (
          <svg width={width} height={height} {...sc.bind} className={onPick ? "scrubbable pickable" : "scrubbable"}>
            <defs><TempGradient id={`m${id}`} min={lo} max={hi} y0={top} y1={bottom} /></defs>
            <Louvers ticks={ticks} y={y} width={width} />
            {ai !== null && <rect className="col-hl" x={cx(ai) - slot / 2} width={slot} y={top - 6} height={rainBottom - top + 6} rx={4} />}
            <g className="wipe"><path d={bandPath} fill={`url(#m${id})`} /></g>
            {cmpMax && <path d={cmpMax} className="compare-line fade-late" />}
            {cmpMin && <path d={cmpMin} className="compare-line fade-late" />}
            <line x1={PAD_L} x2={width - PAD_R} y1={rainBottom} y2={rainBottom} className="baseline" />
            {days.map((day, i) => {
              const mm = byDay.get(day)?.precip_mm ?? 0;
              if (mm < 0.1) return null;
              const h = (mm / rainMax) * (rainBottom - rainTop);
              return <rect key={day} className={`rain-bar grow${ai !== null && ai !== i ? " dim" : ""}`}
                style={{ animationDelay: `${250 + i * 18}ms` }}
                x={cx(i) - slot * 0.3} width={slot * 0.6} y={rainBottom - h} height={h} rx={1.5} />;
            })}
            <text x={PAD_L - 8} y={rainTop + 6} textAnchor="end" className="axis-text">mm</text>
            {days.map((day, i) => {
              const dom = Number(day.slice(8, 10));
              const show = dom === 1 || dom % 5 === 0;
              return show ? (
                <text key={day} x={cx(i)} y={height - 8} textAnchor="middle"
                  className={day === today || i === ai ? "axis-text today" : "axis-text"}>{dom}</text>
              ) : null;
            })}
            {ai !== null && a && a.temp_max != null && a.temp_min != null && (
              <g className="cursor" pointerEvents="none">
                <circle cx={cx(ai)} cy={y(a.temp_max)} r={5} fill="var(--paper)" stroke={tempColor(a.temp_max)} strokeWidth={3} />
                <circle cx={cx(ai)} cy={y(a.temp_min)} r={5} fill="var(--paper)" stroke={tempColor(a.temp_min)} strokeWidth={3} />
              </g>
            )}
          </svg>
        )}
      </div>
    </>
  );
}

export type MonthSummary = {
  month: number; avg: number | null; maxAvg: number | null; minAvg: number | null; precip: number; days: number; tempDays: number;
};

// ── Rok: měsíční průměry (tečka) s rozsahem průměrných min–max + úhrny ───────
export function YearChart({
  months, compare, height = 260, label, title, onPick,
}: {
  months: MonthSummary[];
  compare?: { month: number; avg: number | null }[];
  height?: number;
  label: string;
  title: string;
  onPick?: (m: number) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = useId().replace(/:/g, "");
  const vals = months.flatMap((m) => [m.minAvg, m.maxAvg]).concat((compare ?? []).map((c) => c.avg))
    .filter((v): v is number => v !== null);
  const RAIN_H = 50;
  const top = 12, bottom = height - RAIN_H - 30;
  const { ticks, lo, hi } = vals.length ? ticksFor(Math.min(...vals), Math.max(...vals), 10) : { ticks: [0, 5], lo: 0, hi: 5 };
  const slot = (Math.max(PAD_L + 1, width - PAD_R) - PAD_L) / 12;
  const cx = (m: number) => PAD_L + slot * (m - 0.5);
  const y = scaleLin(lo, hi, bottom, top);
  const rainMax = Math.max(20, ...months.map((m) => m.precip));
  const rainBottom = height - 28, rainTop = height - RAIN_H - 8;
  const SHORT = ["led", "úno", "bře", "dub", "kvě", "čvn", "čvc", "srp", "zář", "říj", "lis", "pro"];
  const cmp = compare ? lineOf(runsOf(compare.map((c) => (c.avg !== null ? { x: cx(c.month), y: y(c.avg) } : null)))) : "";
  const { toValue, step } = indexScrub(12, width, (i) => months[i].days > 0);
  const sc = useScrub({ toValue, step, onActivate: (i) => { if (months[i].days > 0) onPick?.(i + 1); } });

  const a = sc.value !== null ? months[sc.value] : null;
  const ac = a && compare ? compare.find((c) => c.month === a.month) : undefined;
  const read = a ? {
    when: MONTHS[a.month - 1],
    main: a.avg !== null ? `průměr ${temp(a.avg)}` : a.days ? "teplota chybí" : "bez dat",
    muted: a.avg === null,
    subs: [
      a.minAvg !== null && `obvykle ${num(a.minAvg)} až ${num(a.maxAvg)}`,
      a.days > 0 && a.avg !== null && <span className="rain">{num(a.precip, 0)} mm</span>,
      ac?.avg != null && `loni ${temp(ac.avg)}`,
    ],
  } : null;

  return (
    <>
      <ChartHead title={title} read={read} action="Detail"
        onAction={a && a.days > 0 && onPick && sc.touchLike() ? () => onPick(a.month) : null} />
      <div ref={ref} className="chart" role="img" aria-label={label}>
        {width > 0 && (
          <svg width={width} height={height} {...sc.bind} className={onPick ? "scrubbable pickable" : "scrubbable"}>
            <defs><TempGradient id={`y${id}`} min={lo} max={hi} y0={top} y1={bottom} /></defs>
            <Louvers ticks={ticks} y={y} width={width} />
            {a && <rect className="col-hl" x={cx(a.month) - slot / 2} width={slot} y={top - 6} height={rainBottom - top + 6} rx={6} />}
            {cmp && <path d={cmp} className="compare-line fade-late" />}
            {months.map((m) => m.minAvg !== null && m.maxAvg !== null && (
              <g key={m.month} className={a && a.month !== m.month ? "dim" : undefined}>
                <rect x={cx(m.month) - Math.min(9, slot * 0.28)} width={Math.min(18, slot * 0.56)}
                  y={y(m.maxAvg)} height={Math.max(2, y(m.minAvg) - y(m.maxAvg))} rx={4}
                  fill={`url(#y${id})`} className="grow-mid" style={{ animationDelay: `${m.month * 45}ms` }} />
                {m.avg !== null && <circle cx={cx(m.month)} cy={y(m.avg)} r={3} fill="var(--paper)" className="pop"
                  style={{ animationDelay: `${300 + m.month * 45}ms` }} />}
              </g>
            ))}
            <line x1={PAD_L} x2={width - PAD_R} y1={rainBottom} y2={rainBottom} className="baseline" />
            {months.map((m) => m.precip > 0 && m.avg !== null && (
              <rect key={`r${m.month}`} className={`rain-bar grow${a && a.month !== m.month ? " dim" : ""}`}
                style={{ animationDelay: `${200 + m.month * 45}ms` }}
                x={cx(m.month) - slot * 0.3} width={slot * 0.6}
                y={rainBottom - (m.precip / rainMax) * (rainBottom - rainTop)}
                height={(m.precip / rainMax) * (rainBottom - rainTop)} rx={1.5} />
            ))}
            <text x={PAD_L - 8} y={rainTop + 6} textAnchor="end" className="axis-text">mm</text>
            {months.map((m) => (
              <text key={`l${m.month}`} x={cx(m.month)} y={height - 8} textAnchor="middle"
                className={a?.month === m.month ? "axis-text today" : "axis-text"}>
                {width < 420 ? m.month : SHORT[m.month - 1]}
              </text>
            ))}
          </svg>
        )}
      </div>
    </>
  );
}
