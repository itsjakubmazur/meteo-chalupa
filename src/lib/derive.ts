import type { Daily, Obs } from "./data";
import { pragueDay } from "./format";

const t = (o: Obs) => Date.parse(o.obs_time);

/** Srážky po hodinách z denní kumulace precip_total (nuluje se o lokální půlnoci). */
export function hourlyPrecip(obs: Obs[]): { t: number; mm: number }[] {
  const byHour = new Map<number, { max: number; day: string }>();
  for (const o of obs) {
    if (o.precip_total_mm === null) continue;
    const h = Math.floor(t(o) / 3600000) * 3600000;
    const cur = byHour.get(h);
    if (!cur || o.precip_total_mm > cur.max) byHour.set(h, { max: o.precip_total_mm, day: pragueDay(t(o)) });
  }
  const hours = [...byHour.keys()].sort((a, b) => a - b);
  return hours.map((h, i) => {
    const cur = byHour.get(h)!;
    const prev = i > 0 && hours[i - 1] === h - 3600000 ? byHour.get(hours[i - 1])! : null;
    const base = prev && prev.day === cur.day ? prev.max : 0;
    return { t: h, mm: Math.max(0, cur.max - base) };
  });
}

export function feelsLike(o: Obs): number | null {
  if (o.temp_c === null) return null;
  if (o.temp_c <= 10 && o.wind_chill_c !== null) return o.wind_chill_c;
  if (o.temp_c >= 27 && o.heat_index_c !== null) return o.heat_index_c;
  return o.temp_c;
}

/** Hodnota přibližně `minutes` před posledním záznamem (± 20 min). */
export function valueAgo(obs: Obs[], minutes: number, field: keyof Obs): number | null {
  if (!obs.length) return null;
  const target = t(obs[obs.length - 1]) - minutes * 60000;
  let best: Obs | null = null;
  for (const o of obs) {
    if (o[field] === null) continue;
    if (!best || Math.abs(t(o) - target) < Math.abs(t(best) - target)) best = o;
  }
  if (!best || Math.abs(t(best) - target) > 20 * 60000) return null;
  return best[field] as number;
}

export function todayExtremes(obs: Obs[]) {
  const today = pragueDay();
  let min: { v: number; at: string } | null = null;
  let max: { v: number; at: string } | null = null;
  for (const o of obs) {
    if (pragueDay(t(o)) !== today) continue;
    const lo = o.temp_low_c ?? o.temp_c, hi = o.temp_high_c ?? o.temp_c;
    if (lo !== null && (!min || lo < min.v)) min = { v: lo, at: o.obs_time };
    if (hi !== null && (!max || hi > max.v)) max = { v: hi, at: o.obs_time };
  }
  return { min, max };
}

export function todayPrecip(obs: Obs[]): number | null {
  const today = pragueDay();
  let m: number | null = null;
  for (const o of obs) {
    if (o.precip_total_mm !== null && pragueDay(t(o)) === today) m = Math.max(m ?? 0, o.precip_total_mm);
  }
  return m;
}

export type MonthAgg = {
  month: number;
  avg: number | null;
  maxAvg: number | null;
  minAvg: number | null;
  precip: number;
  days: number;
  /** dny s teplotou (venkovní čidlo vysílalo) */
  tempDays: number;
};

export function monthly(daily: Daily[]): MonthAgg[] {
  const out: MonthAgg[] = [];
  for (let m = 1; m <= 12; m++) {
    const rows = daily.filter((d) => Number(d.day.slice(5, 7)) === m);
    const mean = (f: (d: Daily) => number | null) => {
      const v = rows.map(f).filter((x): x is number => x !== null);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const tempDays = rows.filter((d) => d.temp_avg !== null).length;
    // Měsíc, kde čidlo víc než půlku dní nevysílalo, by dal zavádějící průměr.
    const ok = tempDays > 0 && tempDays >= rows.length / 2;
    out.push({
      month: m,
      avg: ok ? mean((d) => d.temp_avg) : null,
      maxAvg: ok ? mean((d) => d.temp_max) : null,
      minAvg: ok ? mean((d) => d.temp_min) : null,
      precip: rows.reduce((a, d) => a + (d.precip_mm ?? 0), 0),
      days: rows.length,
      tempDays,
    });
  }
  return out;
}

export function mean(xs: (number | null)[]): number | null {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Text porovnání „o 1,3 °C tepleji než …“ */
export function compareTemp(diff: number | null, than: string, fmt: (n: number) => string): string | null {
  if (diff === null) return null;
  if (Math.abs(diff) < 0.05) return `stejně teplo jako ${than}`;
  return `o ${fmt(Math.abs(diff))} ${diff > 0 ? "tepleji" : "chladněji"} než ${than}`;
}

/** Kolik dní řady nemá teplotu (venkovní čidlo nevysílalo). */
export function missingTempDays(rows: Daily[]): number {
  return rows.filter((d) => d.temp_avg === null).length;
}
