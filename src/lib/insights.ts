// Odvozené „příběhy“ z denních souhrnů: okamžiky pro časovou osu rekordů,
// topná sezóna a mrazy pro zahradu. Vše jen z měření stanice.
import type { Daily, RecordRow } from "./data";
import { addDays } from "./format";

export type Moment = {
  day: string;
  kind: "hot" | "cold" | "rain" | "wind" | "pressure" | "frost" | "spring" | "summer" | "dry";
  title: string;
  value: string;
  note?: string;
};

const n1 = (v: number, d = 1) => v.toFixed(d).replace(".", ",").replace("-", "−");
const valid = (d: Daily) => d.temp_min !== null && d.temp_max !== null;

/** Poslední jarní a první podzimní mráz v roce (min < 0 °C). */
export function frostDates(daily: Daily[], year: number) {
  const ys = daily.filter((d) => d.day.startsWith(`${year}-`) && valid(d));
  const spring = ys.filter((d) => d.day < `${year}-07-01` && d.temp_min! < 0).at(-1) ?? null;
  const autumn = ys.find((d) => d.day >= `${year}-07-01` && d.temp_min! < 0) ?? null;
  const coversSpring = ys.some((d) => d.day < `${year}-03-01`);
  return { spring: coversSpring ? spring : null, autumn, coversSpring };
}

export function moments(daily: Daily[], records: RecordRow[]): Moment[] {
  const out: Moment[] = [];
  const rec = (k: RecordRow["kind"]) => records.find((r) => r.kind === k);
  const r = {
    tmax: rec("temp_max"), tmin: rec("temp_min"), rain: rec("precip_day"), gust: rec("gust_max"),
    pmax: rec("pressure_max"), pmin: rec("pressure_min"),
  };
  if (r.tmax) out.push({ day: r.tmax.day, kind: "hot", title: "Nejteplejší den", value: `${n1(r.tmax.value)} °C`, note: "rekord stanice" });
  if (r.tmin) out.push({ day: r.tmin.day, kind: "cold", title: "Nejstudenější noc", value: `${n1(r.tmin.value)} °C`, note: "rekord stanice" });
  if (r.rain) out.push({ day: r.rain.day, kind: "rain", title: "Nejvíc vody za den", value: `${n1(r.rain.value)} mm`, note: r.rain.value > 60 ? "přívalový déšť" : undefined });
  if (r.gust) out.push({ day: r.gust.day, kind: "wind", title: "Nejsilnější náraz větru", value: `${n1(r.gust.value, 0)} km/h` });
  if (r.pmin) out.push({ day: r.pmin.day, kind: "pressure", title: "Nejnižší tlak", value: `${n1(r.pmin.value, 0)} hPa`, note: "hluboká tlaková níže" });

  const years = [...new Set(daily.map((d) => Number(d.day.slice(0, 4))))];
  for (const y of years) {
    const f = frostDates(daily, y);
    if (f.autumn) out.push({ day: f.autumn.day, kind: "frost", title: "První podzimní mráz", value: `${n1(f.autumn.temp_min!)} °C` });
    if (f.spring) out.push({ day: f.spring.day, kind: "spring", title: "Poslední jarní mráz", value: `${n1(f.spring.temp_min!)} °C`, note: "pak už nemrzlo" });
    const firstSummer = daily.find((d) => d.day.startsWith(`${y}-`) && (d.temp_max ?? -99) >= 25);
    if (firstSummer && daily.some((d) => d.day.startsWith(`${y}-0`) && d.day < firstSummer.day && d.day.slice(5) < "05-01")) {
      out.push({ day: firstSummer.day, kind: "summer", title: "První letní den", value: `${n1(firstSummer.temp_max!)} °C` });
    }
  }

  // nejdelší období bez srážek (souvislé změřené dny s < 0,5 mm)
  let best: { from: string; to: string; len: number } | null = null;
  let run: { from: string; to: string; len: number } | null = null;
  for (const d of daily) {
    const dry = d.precip_mm !== null && valid(d) && d.precip_mm < 0.5;
    if (dry && run && addDays(run.to, 1) === d.day) { run.to = d.day; run.len++; }
    else run = dry ? { from: d.day, to: d.day, len: 1 } : null;
    if (run && (!best || run.len > best.len)) best = { ...run };
  }
  if (best && best.len >= 7) {
    out.push({ day: best.to, kind: "dry", title: "Nejdelší sucho", value: `${best.len} dní`, note: `bez deště od ${Number(best.from.slice(8))}. ${Number(best.from.slice(5, 7))}.` });
  }
  return out.sort((a, b) => (a.day < b.day ? 1 : -1));
}

// ── Topná sezóna ─────────────────────────────────────────────────────────────
// Topný den: průměrná teplota pod 13 °C. Denostupně: součet (19 − průměr) za topné dny.
export const HEAT_LIMIT = 13, HEAT_INSIDE = 19;

export type Season = {
  label: string;          // "2025/26"
  start: string;          // 1. 9.
  months: { m: number; dd: number; days: number; measured: number }[]; // září … květen
  heatingDays: number;
  degreeDays: number;
  measured: number;
};

export function seasonOf(day: string): number {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7));
  return m >= 9 ? y : y - 1;
}

/** untilOffset: počítat jen prvních N dní sezóny (srovnání „k dnešku“). */
export function heatingSeason(daily: Daily[], startYear: number, untilOffset?: number): Season {
  const start = `${startYear}-09-01`, end = `${startYear + 1}-05-31`;
  const order = [9, 10, 11, 12, 1, 2, 3, 4, 5];
  const months = order.map((m) => ({ m, dd: 0, days: 0, measured: 0 }));
  let heatingDays = 0, degreeDays = 0, measured = 0;
  for (const d of daily) {
    if (d.day < start || d.day > end || d.temp_avg === null) continue;
    if (untilOffset !== undefined && (Date.parse(d.day) - Date.parse(start)) / 86400000 > untilOffset) continue;
    measured++;
    const mo = months.find((x) => x.m === Number(d.day.slice(5, 7)))!;
    mo.measured++;
    if (d.temp_avg < HEAT_LIMIT) {
      heatingDays++;
      const dd = HEAT_INSIDE - d.temp_avg;
      degreeDays += dd;
      mo.dd += dd; mo.days++;
    }
  }
  return { label: `${startYear}/${String((startYear + 1) % 100).padStart(2, "0")}`, start, months, heatingDays, degreeDays, measured };
}

/** Srovnání dvou sezón jen na dnech, které jsou změřené v obou (stejný den od 1. 9.). */
export function compareSeasons(daily: Daily[], curYear: number, untilOffset: number) {
  const prevStart = Date.parse(`${curYear - 1}-09-01`), curStart = Date.parse(`${curYear}-09-01`);
  const prev = new Map<number, number>();
  for (const d of daily) {
    if (d.temp_avg === null) continue;
    const off = Math.round((Date.parse(d.day) - prevStart) / 86400000);
    if (off >= 0 && off <= untilOffset) prev.set(off, d.temp_avg);
  }
  let cur = 0, old = 0, days = 0;
  for (const d of daily) {
    if (d.temp_avg === null) continue;
    const off = Math.round((Date.parse(d.day) - curStart) / 86400000);
    if (off < 0 || off > untilOffset || !prev.has(off)) continue;
    days++;
    cur += d.temp_avg < HEAT_LIMIT ? HEAT_INSIDE - d.temp_avg : 0;
    const p = prev.get(off)!;
    old += p < HEAT_LIMIT ? HEAT_INSIDE - p : 0;
  }
  return { days, cur, old, diff: old > 0 ? (cur - old) / old : null };
}
