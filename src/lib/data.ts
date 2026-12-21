// Čtení dat: jen ze Supabase (pohledy public.meteo_*) přes anon klíč.
// Režim ?demo (nebo chybějící konfigurace) vrací syntetická data pro screenshoty.

import { createClient } from "@supabase/supabase-js";
import { demoApi } from "./demo";
import { station } from "./station";

const sid = () => station().id;

export type Obs = {
  obs_time: string;
  temp_c: number | null;
  temp_high_c: number | null;
  temp_low_c: number | null;
  humidity: number | null;
  dewpoint_c: number | null;
  heat_index_c: number | null;
  wind_chill_c: number | null;
  pressure_hpa: number | null;
  wind_speed_kmh: number | null;
  wind_gust_kmh: number | null;
  wind_dir_deg: number | null;
  precip_rate_mm: number | null;
  precip_total_mm: number | null;
  uv: number | null;
  solar_wm2: number | null;
};

export type Daily = {
  day: string;
  temp_min: number | null;
  temp_min_at: string | null;
  temp_max: number | null;
  temp_max_at: string | null;
  temp_avg: number | null;
  humidity_avg: number | null;
  pressure_avg: number | null;
  pressure_min: number | null;
  pressure_max: number | null;
  wind_avg: number | null;
  gust_max: number | null;
  precip_mm: number | null;
  complete: boolean;
};

export type RecordKind = "temp_max" | "temp_min" | "precip_day" | "gust_max" | "pressure_max" | "pressure_min";
export type RecordRow = { kind: RecordKind; value: number; day: string; month?: number };

export type ClimateRow = {
  year: number;
  month: number;
  summer_days: number;
  tropical_days: number;
  tropical_nights: number;
  frost_days: number;
  ice_days: number;
  precip_days: number;
  days_measured: number;
};

export type Station = { id: string; name: string; first_obs_date: string | null };

export interface Api {
  station(): Promise<Station>;
  obs(fromIso: string, toIso: string): Promise<Obs[]>;
  latest(): Promise<Obs | null>;
  daily(fromDay: string, toDay: string): Promise<Daily[]>;
  recordsAll(): Promise<RecordRow[]>;
  recordsByMonth(): Promise<RecordRow[]>;
  climate(): Promise<ClimateRow[]>;
}

const OBS_COLS =
  "obs_time,temp_c,temp_high_c,temp_low_c,humidity,dewpoint_c,heat_index_c,wind_chill_c,pressure_hpa," +
  "wind_speed_kmh,wind_gust_kmh,wind_dir_deg,precip_rate_mm,precip_total_mm,uv,solar_wm2";
const DAILY_COLS =
  "day,temp_min,temp_min_at,temp_max,temp_max_at,temp_avg,humidity_avg,pressure_avg,pressure_min," +
  "pressure_max,wind_avg,gust_max,precip_mm,complete";

function supabaseApi(url: string, key: string): Api {
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const ok = <T>(r: { data: T | null; error: { message: string } | null }): T => {
    if (r.error) throw new Error(r.error.message);
    return r.data as T;
  };
  return {
    async station() {
      return ok(await sb.from("meteo_station").select("id,name,first_obs_date").eq("id", sid()).single());
    },
    async obs(fromIso, toIso) {
      // PostgREST vrací nejvýš 1000 řádků, delší rozsahy se stránkují.
      const out: Obs[] = [];
      for (let page = 0; page < 10; page++) {
        const rows = ok(
          await sb.from("meteo_observations").select(OBS_COLS).eq("station_id", sid())
            .gte("obs_time", fromIso).lt("obs_time", toIso).order("obs_time")
            .range(page * 1000, page * 1000 + 999),
        ) as unknown as Obs[];
        out.push(...rows);
        if (rows.length < 1000) break;
      }
      return out;
    },
    async latest() {
      const rows = ok(
        await sb.from("meteo_observations").select(OBS_COLS).eq("station_id", sid())
          .order("obs_time", { ascending: false }).limit(1),
      ) as unknown as Obs[];
      return rows[0] ?? null;
    },
    async daily(fromDay, toDay) {
      const out: Daily[] = [];
      for (let page = 0; page < 20; page++) {
        const rows = ok(
          await sb.from("meteo_daily").select(DAILY_COLS).eq("station_id", sid())
            .gte("day", fromDay).lte("day", toDay).order("day").range(page * 1000, page * 1000 + 999),
        ) as unknown as Daily[];
        out.push(...rows);
        if (rows.length < 1000) break;
      }
      return out;
    },
    async recordsAll() {
      return ok(await sb.from("meteo_records_alltime").select("kind,value,day").eq("station_id", sid())) as RecordRow[];
    },
    async recordsByMonth() {
      return ok(await sb.from("meteo_records_by_month").select("kind,month,value,day").eq("station_id", sid())) as RecordRow[];
    },
    async climate() {
      return ok(await sb.from("meteo_climate_day_counts").select("*").eq("station_id", sid()).order("year").order("month")) as ClimateRow[];
    },
  };
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const isDemo = new URLSearchParams(location.search).has("demo");

// Bez konfigurace nikdy neukazujeme vymyšlená data, jen chybu.
const missing: Api = new Proxy({} as Api, {
  get: () => () => Promise.reject(new Error("Appka nemá nastavené připojení k datům")),
});

export const api: Api = isDemo ? demoApi : url && key ? supabaseApi(url, key) : missing;
