// Krátkodobá předpověď z Open-Meteo (zdarma, bez klíče) pro polohu stanice.
// Teplota se na prvních hodinách „navazuje“ na stanici: rozdíl mezi měřením
// a předpovědí pro teď se během ~6 h vytrácí, aby křivka neskočila.

import { station } from "./station";

export type HourFc = {
  t: number;            // začátek hodiny (ms)
  temp: number;
  precip: number;       // mm za hodinu
  prob: number | null;  // % pravděpodobnost srážek
  code: number;         // WMO kód počasí
  gust: number | null;  // km/h
  isDay: boolean;
  cloud: number | null; // % pokrytí oblohy
  snow: number;         // cm sněhu za hodinu
  soil: number | null;  // °C půda v 6 cm
  et0: number;          // mm výpar za hodinu
};

export type DayFc = {
  day: string;          // YYYY-MM-DD
  code: number;
  tmin: number;
  tmax: number;
  precip: number;
  prob: number | null;
  snow: number;         // cm
  et0: number;          // mm výpar za den
};

export type Forecast = { hours: HourFc[]; days: DayFc[]; fetchedAt: number };

export async function fetchForecast(): Promise<Forecast> {
  const q = new URLSearchParams({
    latitude: String(station().lat), longitude: String(station().lon),
    hourly: "temperature_2m,precipitation,precipitation_probability,weather_code,wind_gusts_10m,is_day,cloud_cover,snowfall,soil_temperature_6cm,et0_fao_evapotranspiration",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,snowfall_sum,et0_fao_evapotranspiration",
    timezone: "Europe/Prague", timeformat: "unixtime", forecast_days: "16", past_hours: "2",
    wind_speed_unit: "kmh",
  });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!r.ok) throw new Error(`Předpověď se nepodařilo načíst (${r.status})`);
  const j = await r.json();
  const h = j.hourly, d = j.daily;
  const hours: HourFc[] = h.time.map((t: number, i: number) => ({
    t: t * 1000,
    temp: h.temperature_2m[i],
    precip: h.precipitation[i] ?? 0,
    prob: h.precipitation_probability?.[i] ?? null,
    code: h.weather_code[i],
    gust: h.wind_gusts_10m?.[i] ?? null,
    isDay: h.is_day?.[i] === 1,
    cloud: h.cloud_cover?.[i] ?? null,
    snow: h.snowfall?.[i] ?? 0,
    soil: h.soil_temperature_6cm?.[i] ?? null,
    et0: h.et0_fao_evapotranspiration?.[i] ?? 0,
  }));
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit" });
  const days: DayFc[] = d.time.map((t: number, i: number) => ({
    day: fmt.format(new Date(t * 1000)),
    code: d.weather_code[i],
    tmin: d.temperature_2m_min[i],
    tmax: d.temperature_2m_max[i],
    precip: d.precipitation_sum[i] ?? 0,
    prob: d.precipitation_probability_max?.[i] ?? null,
    snow: d.snowfall_sum?.[i] ?? 0,
    et0: d.et0_fao_evapotranspiration?.[i] ?? 0,
  }));
  return { hours, days, fetchedAt: Date.now() };
}

/** Předpověď navázaná na poslední měření stanice (rozdíl odezní s časovou konstantou 6 h). */
export function anchored(hours: HourFc[], measured: { t: number; temp: number } | null): HourFc[] {
  if (!measured || !hours.length) return hours;
  const at = (t: number) => {
    // lineární interpolace předpovědi v čase t
    for (let i = 0; i < hours.length - 1; i++) {
      if (hours[i].t <= t && hours[i + 1].t >= t) {
        const f = (t - hours[i].t) / (hours[i + 1].t - hours[i].t);
        return hours[i].temp + (hours[i + 1].temp - hours[i].temp) * f;
      }
    }
    return null;
  };
  const fNow = at(measured.t);
  if (fNow === null) return hours;
  const off = measured.temp - fNow;
  return hours.map((x) => {
    const dh = (x.t - measured.t) / 3600000;
    return dh < 0 ? x : { ...x, temp: x.temp + off * Math.exp(-dh / 6) };
  });
}

/** WMO kód → česky + druh ikony. */
export function describe(code: number, isDay = true): { text: string; icon: IconKind } {
  const c = code;
  if (c === 0) return { text: "jasno", icon: isDay ? "sun" : "moon" };
  if (c === 1) return { text: "skoro jasno", icon: isDay ? "sun" : "moon" };
  if (c === 2) return { text: "polojasno", icon: isDay ? "cloud-sun" : "cloud-moon" };
  if (c === 3) return { text: "zataženo", icon: "cloud" };
  if (c === 45 || c === 48) return { text: "mlha", icon: "fog" };
  if (c >= 51 && c <= 55) return { text: "mrholení", icon: "drizzle" };
  if (c === 56 || c === 57) return { text: "mrznoucí mrholení", icon: "drizzle" };
  if (c === 61) return { text: "slabý déšť", icon: "rain" };
  if (c === 63) return { text: "déšť", icon: "rain" };
  if (c === 65) return { text: "silný déšť", icon: "rain" };
  if (c === 66 || c === 67) return { text: "mrznoucí déšť", icon: "rain" };
  if (c >= 71 && c <= 77) return { text: c === 75 ? "husté sněžení" : "sněžení", icon: "snow" };
  if (c >= 80 && c <= 82) return { text: c === 82 ? "prudké přeháňky" : "přeháňky", icon: "rain" };
  if (c === 85 || c === 86) return { text: "sněhové přeháňky", icon: "snow" };
  if (c >= 95) return { text: "bouřky", icon: "storm" };
  return { text: "", icon: "cloud" };
}

export type IconKind = "sun" | "moon" | "cloud-sun" | "cloud-moon" | "cloud" | "fog" | "drizzle" | "rain" | "snow" | "storm";
