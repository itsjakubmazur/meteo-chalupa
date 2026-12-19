// Syntetická data jen pro režim ?demo (screenshoty, vývoj bez databáze).
// Deterministická: stejný den dá vždy stejné hodnoty.

import type { Api, ClimateRow, Daily, Obs, RecordKind, RecordRow } from "./data";
import { addDays, dayStart, pragueDay } from "./format";

const FIRST = "2025-05-14";
const STEP = 5 * 60000;

function hash(n: number) {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
function smooth(t: number, period: number, seed: number) {
  const i = Math.floor(t / period), f = t / period - i;
  const a = hash(i + seed), b = hash(i + 1 + seed);
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}

const DAY = 86400000;
function tempAt(t: number) {
  const doy = (t / DAY) % 365.25;
  const seasonal = 7.5 - 10.5 * Math.cos((2 * Math.PI * (doy - 18)) / 365.25);
  const weather = (smooth(t, 3.2 * DAY, 1) - 0.5) * 12 + (smooth(t, 0.7 * DAY, 7) - 0.5) * 3;
  const hourUtc = (t % DAY) / 3600000;
  const amp = 3 + 3 * smooth(t, DAY, 3);
  const diurnal = -amp * Math.cos((2 * Math.PI * (hourUtc - 2.5)) / 24);
  return seasonal + weather + diurnal;
}
function rainRate(t: number) {
  const w = smooth(t, 0.4 * DAY, 11);
  return w > 0.78 ? (w - 0.78) * 14 : 0;
}

function obsAt(t: number, dayStartT: number): Obs {
  const temp = tempAt(t);
  let total = 0;
  for (let x = dayStartT + STEP; x <= t; x += STEP) total += rainRate(x) / 12;
  const wind = 4 + 14 * smooth(t, 0.5 * DAY, 21);
  return {
    obs_time: new Date(t).toISOString(),
    temp_c: round(temp),
    temp_high_c: round(temp + 0.2),
    temp_low_c: round(temp - 0.2),
    humidity: Math.round(Math.min(99, 70 + 25 * smooth(t, 0.8 * DAY, 5))),
    dewpoint_c: round(temp - 3),
    heat_index_c: round(temp),
    wind_chill_c: round(temp < 10 ? temp - wind / 6 : temp),
    pressure_hpa: round(1013 + (smooth(t, 2.5 * DAY, 9) - 0.5) * 34),
    wind_speed_kmh: round(wind),
    wind_gust_kmh: round(wind * 1.9),
    wind_dir_deg: Math.round(360 * smooth(t, DAY, 13)),
    precip_rate_mm: round(rainRate(t)),
    precip_total_mm: round(total),
    uv: Math.max(0, Math.round(Math.sin((((t % DAY) / 3600000 - 5) / 14) * Math.PI) * 3)),
    solar_wm2: null,
  };
}
const round = (v: number) => Math.round(v * 10) / 10;

function obsRange(from: number, to: number): Obs[] {
  const out: Obs[] = [];
  const first = dayStart(FIRST);
  const now = Date.now();
  for (let t = Math.ceil(from / STEP) * STEP; t < Math.min(to, now); t += STEP) {
    if (t < first) continue;
    out.push(obsAt(t, dayStart(pragueDay(t))));
  }
  return out;
}

const dailyCache = new Map<string, Daily>();
function dailyFor(day: string): Daily {
  const hit = dailyCache.get(day);
  if (hit) return hit;
  const s = dayStart(day), e = dayStart(addDays(day, 1));
  // hodinové vzorky stačí na souhrn
  let min = Infinity, max = -Infinity, sum = 0, n = 0, minAt = s, maxAt = s, rain = 0, gust = 0, pmin = 9e9, pmax = 0;
  for (let t = s; t < e; t += 30 * 60000) {
    const v = tempAt(t);
    if (v < min) { min = v; minAt = t; }
    if (v > max) { max = v; maxAt = t; }
    sum += v; n++;
    rain += rainRate(t) / 2;
    const o = obsAt(t, s);
    gust = Math.max(gust, o.wind_gust_kmh ?? 0);
    pmin = Math.min(pmin, o.pressure_hpa ?? pmin);
    pmax = Math.max(pmax, o.pressure_hpa ?? pmax);
  }
  const d: Daily = {
    day, temp_min: round(min), temp_min_at: new Date(minAt).toISOString(),
    temp_max: round(max), temp_max_at: new Date(maxAt).toISOString(), temp_avg: round(sum / n),
    humidity_avg: 82, pressure_avg: round((pmin + pmax) / 2), pressure_min: pmin, pressure_max: pmax,
    wind_avg: 8, gust_max: gust, precip_mm: round(rain), complete: true,
  };
  dailyCache.set(day, d);
  return d;
}

function allDaily(): Daily[] {
  const out: Daily[] = [];
  const today = pragueDay();
  for (let d = FIRST; d <= today; d = addDays(d, 1)) out.push(dailyFor(d));
  return out;
}

const FIELD: Record<RecordKind, [keyof Daily, 1 | -1]> = {
  temp_max: ["temp_max", 1], temp_min: ["temp_min", -1], precip_day: ["precip_mm", 1],
  gust_max: ["gust_max", 1], pressure_max: ["pressure_max", 1], pressure_min: ["pressure_min", -1],
};

function best(rows: Daily[], kind: RecordKind): RecordRow {
  const [f, dir] = FIELD[kind];
  const r = rows.reduce((a, b) => ((b[f] as number) * dir > (a[f] as number) * dir ? b : a));
  return { kind, value: r[f] as number, day: r.day };
}

const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 60));

export const demoApi: Api = {
  station: () => wait({ id: "IVENDR18", name: "Chalupa", first_obs_date: FIRST }),
  obs: (a, b) => wait(obsRange(Date.parse(a), Date.parse(b))),
  latest: () => wait(obsRange(Date.now() - 15 * 60000, Date.now()).at(-1) ?? null),
  daily: (a, b) => wait(allDaily().filter((d) => d.day >= a && d.day <= b)),
  recordsAll: () => wait((Object.keys(FIELD) as RecordKind[]).map((k) => best(allDaily(), k))),
  recordsByMonth: () => {
    const rows = allDaily();
    const out: RecordRow[] = [];
    for (let m = 1; m <= 12; m++) {
      const rm = rows.filter((d) => Number(d.day.slice(5, 7)) === m);
      if (!rm.length) continue;
      for (const k of Object.keys(FIELD) as RecordKind[]) out.push({ ...best(rm, k), month: m });
    }
    return wait(out);
  },
  climate: () => {
    const map = new Map<string, ClimateRow>();
    for (const d of allDaily()) {
      const year = Number(d.day.slice(0, 4)), month = Number(d.day.slice(5, 7));
      const k = `${year}-${month}`;
      const r = map.get(k) ?? { year, month, summer_days: 0, tropical_days: 0, tropical_nights: 0, frost_days: 0, ice_days: 0, precip_days: 0, days_measured: 0 };
      const mx = d.temp_max!, mn = d.temp_min!;
      r.summer_days += +(mx >= 25); r.tropical_days += +(mx >= 30); r.tropical_nights += +(mn >= 20);
      r.frost_days += +(mn < 0); r.ice_days += +(mx < 0); r.precip_days += +((d.precip_mm ?? 0) >= 1);
      r.days_measured++;
      map.set(k, r);
    }
    return wait([...map.values()]);
  },
};
