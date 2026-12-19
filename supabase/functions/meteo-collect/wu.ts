// Převod odpovědí WU na řádky meteo.observations.
// history/all a observations/all/1day mají stejný formát (agregace za interval),
// observations/current má okamžité hodnoty.

export type ObsRow = {
  station_id: string;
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
  source: "history" | "rapid" | "current";
};

export const OBS_COLUMNS = [
  "station_id", "obs_time", "temp_c", "temp_high_c", "temp_low_c", "humidity", "dewpoint_c",
  "heat_index_c", "wind_chill_c", "pressure_hpa", "wind_speed_kmh", "wind_gust_kmh",
  "wind_dir_deg", "precip_rate_mm", "precip_total_mm", "uv", "solar_wm2", "source",
] as const;

const n = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

const avg2 = (a: unknown, b: unknown): number | null => {
  const x = n(a), y = n(b);
  if (x === null) return y;
  if (y === null) return x;
  return (x + y) / 2;
};

// deno-lint-ignore no-explicit-any
type WuObs = Record<string, any>;

export function parseAggregated(obs: WuObs[], stationId: string, source: "history" | "rapid"): ObsRow[] {
  return obs
    .filter((o) => typeof o.obsTimeUtc === "string")
    .map((o) => {
      const m = o.metric ?? {};
      return {
        station_id: stationId,
        obs_time: o.obsTimeUtc,
        temp_c: n(m.tempAvg),
        temp_high_c: n(m.tempHigh),
        temp_low_c: n(m.tempLow),
        humidity: n(o.humidityAvg),
        dewpoint_c: n(m.dewptAvg),
        heat_index_c: n(m.heatindexAvg),
        wind_chill_c: n(m.windchillAvg),
        pressure_hpa: avg2(m.pressureMax, m.pressureMin),
        wind_speed_kmh: n(m.windspeedAvg),
        wind_gust_kmh: n(m.windgustHigh),
        wind_dir_deg: n(o.winddirAvg),
        precip_rate_mm: n(m.precipRate),
        precip_total_mm: n(m.precipTotal),
        uv: n(o.uvHigh),
        solar_wm2: n(o.solarRadiationHigh),
        source,
      };
    });
}

export function parseCurrent(obs: WuObs[], stationId: string): ObsRow[] {
  return obs
    .filter((o) => typeof o.obsTimeUtc === "string")
    .map((o) => {
      const m = o.metric ?? {};
      return {
        station_id: stationId,
        obs_time: o.obsTimeUtc,
        temp_c: n(m.temp),
        temp_high_c: null,
        temp_low_c: null,
        humidity: n(o.humidity),
        dewpoint_c: n(m.dewpt),
        heat_index_c: n(m.heatIndex),
        wind_chill_c: n(m.windChill),
        pressure_hpa: n(m.pressure),
        wind_speed_kmh: n(m.windSpeed),
        wind_gust_kmh: n(m.windGust),
        wind_dir_deg: n(o.winddir),
        precip_rate_mm: n(m.precipRate),
        precip_total_mm: n(m.precipTotal),
        uv: n(o.uv),
        solar_wm2: n(o.solarRadiation),
        source: "current",
      };
    });
}
