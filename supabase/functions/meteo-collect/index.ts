// Edge Function `meteo-collect`: jediné místo (kromě scripts/probe.ts), které volá WU.
//
// POST {"task": "current"}   ručně (cron je od 2026-12-19 vypnutý) → observations/current
// POST {"task": "rapid"}     každých 15 min (pg_cron)  → observations/all/1day
//                            (1 volání vrátí celých 24 h po 5 min včetně nejnovějšího měření)
// POST {"task": "backfill"}  každých 5 min v noci       → history/all, den po dni
// POST {"task": "status"}    bez volání WU, přehled stavu
//
// Funkce je veřejná (verify_jwt = false), proto se sama hlídá: minimální rozestup
// mezi voláními stejného typu a denní rozpočty v meteo.settings. Opakované
// spuštění zvenku tedy neprovolá limit klíče.
//
// Secrets: WU_API_KEY (nastavit v Supabase → Edge Functions → Secrets).
// SUPABASE_DB_URL dodává Supabase automaticky.

import postgres from "npm:postgres@3.4.5";
import { OBS_COLUMNS, type ObsRow, parseAggregated, parseCurrent } from "./wu.ts";

const STATION = "IVENDR18";
const WU_BASE = "https://api.weather.com/v2/pws";
const SPACING_MS = 3000;          // ≤ 20 volání za minutu (limit klíče je 30)
const BACKFILL_PER_RUN = 15;      // ~45 s na jedno spuštění
const RUN_DEADLINE_MS = 110_000;  // rezerva pod limitem Edge Functions

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type WuResult = { status: number; json: any | null };

async function wu(
  path: string,
  params: Record<string, string>,
  endpoint: string,
  requestDate: string | null,
): Promise<WuResult> {
  const key = Deno.env.get("WU_API_KEY");
  if (!key) throw new HttpError(500, "WU_API_KEY není nastaven v secrets");
  const qs = new URLSearchParams({
    stationId: STATION, format: "json", units: "m", numericPrecision: "decimal", ...params, apiKey: key,
  });
  const res = await fetch(`${WU_BASE}/${path}?${qs}`);
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* není JSON */ }
  // Surová odpověď se ukládá vždy a dřív, než se cokoli parsuje.
  const payload = json ?? (text ? { text: text.slice(0, 2000) } : null);
  await sql`
    insert into meteo.raw_responses (station_id, endpoint, request_date, http_status, payload)
    values (${STATION}, ${endpoint}, ${requestDate}, ${res.status}, ${payload ? sql.json(payload) : null})`;
  return { status: res.status, json };
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function upsert(rows: ObsRow[]) {
  if (!rows.length) return 0;
  const cols = [...OBS_COLUMNS];
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    await sql`
      insert into meteo.observations ${sql(chunk, cols)}
      on conflict (station_id, obs_time) do update set
        temp_c = excluded.temp_c, temp_high_c = excluded.temp_high_c, temp_low_c = excluded.temp_low_c,
        humidity = excluded.humidity, dewpoint_c = excluded.dewpoint_c,
        heat_index_c = excluded.heat_index_c, wind_chill_c = excluded.wind_chill_c,
        pressure_hpa = excluded.pressure_hpa, wind_speed_kmh = excluded.wind_speed_kmh,
        wind_gust_kmh = excluded.wind_gust_kmh, wind_dir_deg = excluded.wind_dir_deg,
        precip_rate_mm = excluded.precip_rate_mm, precip_total_mm = excluded.precip_total_mm,
        uv = excluded.uv, solar_wm2 = excluded.solar_wm2, source = excluded.source`;
  }
  return rows.length;
}

async function settings(): Promise<Record<string, string>> {
  const rows = await sql`select key, value from meteo.settings`;
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

async function callsTodayUtc(endpoints: string[]): Promise<number> {
  const [r] = await sql`
    select count(*)::int as n from meteo.raw_responses
     where station_id = ${STATION} and endpoint = any(${endpoints})
       and fetched_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`;
  return r.n;
}

async function minutesSinceLast(endpoint: string): Promise<number> {
  const [r] = await sql`
    select extract(epoch from now() - max(fetched_at)) / 60 as m
      from meteo.raw_responses where station_id = ${STATION} and endpoint = ${endpoint}`;
  return r.m === null ? Infinity : Number(r.m);
}

const throttled = (s: number) => s === 401 || s === 429;

// ── current ──────────────────────────────────────────────────────────────────
async function taskCurrent() {
  if ((await minutesSinceLast("current")) < 8) return { skipped: "příliš brzy" };
  const s = await settings();
  if ((await callsTodayUtc(["current", "rapid"])) >= Number(s.collect_daily_budget ?? 200)) {
    return { skipped: "denní rozpočet vyčerpán" };
  }
  const r = await wu("observations/current", {}, "current", null);
  if (r.status !== 200) return { wu_status: r.status };
  const obs = r.json?.observations ?? [];
  const n = await upsert(parseCurrent(obs, STATION));
  const o = obs[0];
  if (o) {
    await sql`
      update meteo.stations set
        lat = coalesce(lat, ${o.lat ?? null}), lon = coalesce(lon, ${o.lon ?? null}),
        elevation_m = coalesce(elevation_m, ${o.metric?.elev ?? null})
      where id = ${STATION}`;
    await sql`select meteo.apply_qc(${STATION}, now() - interval '2 hours', now())`;
  }
  return { inserted: n };
}

// ── rapid (all/1day: 5min data za posledních 24 h) ────────────────────────────
async function taskRapid() {
  if ((await minutesSinceLast("rapid")) < 12) return { skipped: "příliš brzy" };
  const s = await settings();
  if ((await callsTodayUtc(["current", "rapid"])) >= Number(s.collect_daily_budget ?? 200)) {
    return { skipped: "denní rozpočet vyčerpán" };
  }
  const r = await wu("observations/all/1day", {}, "rapid", null);
  if (r.status !== 200) return { wu_status: r.status };
  const n = await upsert(parseAggregated(r.json?.observations ?? [], STATION, "rapid"));
  await sql`select meteo.apply_qc(${STATION}, now() - interval '2 hours', now())`;
  await sql`
    select meteo.refresh_daily_summary(${STATION},
      ((now() at time zone 'Europe/Prague')::date - 1),
      ((now() at time zone 'Europe/Prague')::date))`;
  return { inserted: n };
}

// ── backfill ─────────────────────────────────────────────────────────────────
const ymd = (d: string) => d.replaceAll("-", "");

async function hasDataOn(day: string): Promise<boolean | "throttled"> {
  const r = await wu("history/daily", { date: ymd(day) }, "history_daily", day);
  if (throttled(r.status)) return "throttled";
  return (r.json?.observations?.length ?? 0) > 0;
}

// Binární hledání prvního dne s daty v rozmezí 2025-01-01 … 2025-08-31 (≤ 10 volání).
async function findFirstDay(): Promise<string | "throttled"> {
  let lo = "2025-01-01", hi = "2025-08-31";
  const days = async (a: string, b: string) => {
    const [r] = await sql`select (${b}::date - ${a}::date) as d`;
    return r.d as number;
  };
  for (let i = 0; i < 10 && (await days(lo, hi)) > 1; i++) {
    const [m] = await sql`select (${lo}::date + ((${hi}::date - ${lo}::date) / 2))::text as d`;
    await sleep(SPACING_MS);
    const has = await hasDataOn(m.d);
    if (has === "throttled") return "throttled";
    if (has) hi = m.d; else lo = m.d;
  }
  return hi;
}

async function taskBackfill(maxCalls: number, force: boolean) {
  const started = Date.now();
  const s = await settings();
  if (s.backfill_enabled !== "true") return { skipped: "backfill vypnutý" };
  const [h0, h1] = (s.backfill_utc_hours ?? "0-23").split("-").map(Number);
  const hour = new Date().getUTCHours();
  if (!force && (hour < h0 || hour > h1)) return { skipped: `mimo okno ${s.backfill_utc_hours} UTC` };

  const [lock] = await sql`select pg_try_advisory_lock(hashtext('meteo-backfill')) as ok`;
  if (!lock.ok) return { skipped: "už běží" };
  try {
    const used = await callsTodayUtc(["history", "history_daily"]);
    let budget = Math.min(maxCalls, BACKFILL_PER_RUN, Number(s.backfill_daily_budget ?? 400) - used);
    if (budget <= 0) return { skipped: "denní rozpočet backfillu vyčerpán", used };

    let [st] = await sql`select first_obs_date::text as first from meteo.stations where id = ${STATION}`;
    if (!st.first) {
      const first = await findFirstDay();
      if (first === "throttled") return { stopped: "WU klíč je přiškrcený (401/429)" };
      await sql`update meteo.stations set first_obs_date = ${first} where id = ${STATION}`;
      st = { first };
      budget = Math.max(0, budget - 10);
    }

    const [state] = await sql`select last_done_date::text as d from meteo.backfill_state where station_id = ${STATION}`;
    const [{ yesterday }] = await sql`select ((now() at time zone 'Europe/Prague')::date - 1)::text as yesterday`;
    let [{ next }] = await sql`
      select (coalesce(${state?.d ?? null}::date, ${st.first}::date - 1) + 1)::text as next`;

    const done: { day: string; rows: number }[] = [];
    while (budget > 0 && next <= yesterday && Date.now() - started < RUN_DEADLINE_MS) {
      if (done.length) await sleep(SPACING_MS);
      const r = await wu("history/all", { date: ymd(next) }, "history", next);
      budget--;
      if (throttled(r.status)) {
        return { stopped: `WU ${r.status}, klíč je přiškrcený`, last_done: state?.d ?? null, done };
      }
      if (r.status !== 200 && r.status !== 204) {
        return { stopped: `WU HTTP ${r.status} u ${next}`, done };
      }
      const rows = await upsert(parseAggregated(r.json?.observations ?? [], STATION, "history"));
      await sql`select meteo.refresh_daily_summary(${STATION}, ${next}::date, ${next}::date)`;
      await sql`
        insert into meteo.backfill_state (station_id, last_done_date, updated_at)
        values (${STATION}, ${next}, now())
        on conflict (station_id) do update set last_done_date = excluded.last_done_date, updated_at = now()`;
      done.push({ day: next, rows });
      [{ next }] = await sql`select (${next}::date + 1)::text as next`;
    }
    return { done, next, finished: next > yesterday };
  } finally {
    await sql`select pg_advisory_unlock(hashtext('meteo-backfill'))`;
  }
}

// ── status ───────────────────────────────────────────────────────────────────
async function taskStatus() {
  const [r] = await sql`
    select
      (select first_obs_date from meteo.stations where id = ${STATION}) as first_obs_date,
      (select last_done_date from meteo.backfill_state where station_id = ${STATION}) as backfill_last_done,
      (select count(*) from meteo.observations where station_id = ${STATION})::int as observations,
      (select max(obs_time) from meteo.observations where station_id = ${STATION}) as last_obs,
      (select count(*) from meteo.daily_summary where station_id = ${STATION})::int as days,
      (select json_object_agg(endpoint, n) from (
         select endpoint, count(*) as n from meteo.raw_responses
          where fetched_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
          group by endpoint) x) as wu_calls_today_utc,
      (select json_agg(json_build_object('at', fetched_at, 'endpoint', endpoint, 'status', http_status))
         from (select * from meteo.raw_responses where http_status <> 200 and http_status <> 204
               order by fetched_at desc limit 5) e) as last_errors`;
  return r;
}

Deno.serve(async (req) => {
  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const url = new URL(req.url);
    const task = body.task ?? url.searchParams.get("task") ?? "status";
    let result: unknown;
    switch (task) {
      case "current": result = await taskCurrent(); break;
      case "rapid": result = await taskRapid(); break;
      case "backfill":
        result = await taskBackfill(Number(body.max ?? BACKFILL_PER_RUN), body.force === true);
        break;
      case "status": result = await taskStatus(); break;
      default: throw new HttpError(400, `neznámý task ${task}`);
    }
    return Response.json({ task, result });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    console.error(e);
    return Response.json({ error: String((e as Error).message ?? e) }, { status });
  }
});
