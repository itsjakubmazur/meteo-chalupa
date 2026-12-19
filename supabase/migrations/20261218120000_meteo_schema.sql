-- Meteo Chalupa: schéma `meteo` (sdílí Supabase projekt se snowcastem, proto vlastní schéma).
-- Ukládá se v UTC, dny/měsíce/roky se počítají v Europe/Prague.

create schema if not exists meteo;

create table meteo.stations (
  id              text primary key,
  name            text not null,
  lat             double precision,
  lon             double precision,
  elevation_m     double precision,
  tz              text not null default 'Europe/Prague',
  first_obs_date  date
);

insert into meteo.stations (id, name) values ('IVENDR18', 'Chalupa');

create table meteo.raw_responses (
  id            bigserial primary key,
  station_id    text not null references meteo.stations(id),
  endpoint      text not null,             -- 'current' | 'rapid' | 'history' | 'history_daily'
  request_date  date,
  fetched_at    timestamptz not null default now(),
  http_status   int,
  payload       jsonb
);
create index raw_responses_endpoint_fetched on meteo.raw_responses (station_id, endpoint, fetched_at desc);

create table meteo.observations (
  station_id       text not null references meteo.stations(id),
  obs_time         timestamptz not null,
  temp_c           real,
  temp_high_c      real,
  temp_low_c       real,
  humidity         real,
  dewpoint_c       real,
  heat_index_c     real,
  wind_chill_c     real,
  pressure_hpa     real,
  wind_speed_kmh   real,
  wind_gust_kmh    real,
  wind_dir_deg     real,
  precip_rate_mm   real,
  precip_total_mm  real,                   -- denní kumulace z WU
  uv               real,
  solar_wm2        real,
  source           text not null check (source in ('history', 'rapid', 'current')),
  qc_flag          text,                   -- null = OK, jinak důvod vyřazení
  primary key (station_id, obs_time)
);

create table meteo.daily_summary (
  station_id     text not null references meteo.stations(id),
  day            date not null,            -- den podle Europe/Prague
  temp_min       real,
  temp_min_at    timestamptz,
  temp_max       real,
  temp_max_at    timestamptz,
  temp_avg       real,
  humidity_avg   real,
  pressure_avg   real,
  pressure_min   real,
  pressure_max   real,
  wind_avg       real,
  gust_max       real,
  precip_mm      real,
  obs_count      int not null default 0,
  hours_covered  int not null default 0,
  complete       boolean not null default false,
  primary key (station_id, day)
);

create table meteo.backfill_state (
  station_id      text primary key references meteo.stations(id),
  last_done_date  date,
  updated_at      timestamptz not null default now()
);

-- Ladicí parametry sběru (bez nasazení nové funkce).
create table meteo.settings (
  key    text primary key,
  value  text not null
);
insert into meteo.settings values
  ('backfill_enabled', 'true'),
  ('backfill_daily_budget', '400'),       -- max volání backfillu za den (UTC)
  ('backfill_utc_hours', '1-6'),          -- backfill jen v noci, hned po obnově limitu
  ('collect_daily_budget', '200');        -- strop pro current + rapid za den

-- ── Kontrola kvality ──────────────────────────────────────────────────────────
-- Záznamy se uloží vždy, ale s qc_flag se vynechají ze souhrnů a rekordů.
create or replace function meteo.apply_qc(p_station text, p_from timestamptz, p_to timestamptz)
returns int
language sql
set search_path = meteo, pg_temp
as $$
  with win as (
    select station_id, obs_time, temp_c, humidity, pressure_hpa,
           lag(temp_c)   over w as prev_temp,
           lag(obs_time) over w as prev_time
    from observations
    where station_id = p_station
      and obs_time between p_from - interval '15 minutes' and p_to
    window w as (order by obs_time)
  ),
  flagged as (
    select obs_time,
      case
        when temp_c is not null and (temp_c < -40 or temp_c > 45) then 'temp_range'
        when humidity is not null and (humidity < 1 or humidity > 100) then 'humidity_range'
        when pressure_hpa is not null and (pressure_hpa < 940 or pressure_hpa > 1060) then 'pressure_range'
        when temp_c is not null and prev_temp is not null
             and obs_time - prev_time <= interval '10 minutes'
             and abs(temp_c - prev_temp) > 8 then 'temp_jump'
        else null
      end as flag
    from win
    where obs_time between p_from and p_to
  ),
  upd as (
    update observations o
       set qc_flag = f.flag
      from flagged f
     where o.station_id = p_station
       and o.obs_time = f.obs_time
       and o.qc_flag is distinct from f.flag
    returning 1
  )
  select count(*)::int from upd;
$$;

-- ── Denní souhrny ────────────────────────────────────────────────────────────
-- Srážky = max(precip_total_mm) v lokálním dni (WU kumuluje a o půlnoci nuluje).
-- complete = aspoň 80 % hodin dne má data (funguje pro 5min i hodinové rozlišení).
create or replace function meteo.refresh_daily_summary(p_station text, p_from date, p_to date)
returns int
language plpgsql
set search_path = meteo, pg_temp
as $$
declare
  v_tz  text;
  v_n   int;
begin
  select tz into v_tz from stations where id = p_station;
  if v_tz is null then raise exception 'neznámá stanice %', p_station; end if;

  perform apply_qc(p_station,
                   (p_from::timestamp at time zone v_tz),
                   ((p_to + 1)::timestamp at time zone v_tz));

  with o as (
    select (obs_time at time zone v_tz)::date as day, *
    from observations
    where station_id = p_station
      and qc_flag is null
      and obs_time >= (p_from::timestamp at time zone v_tz)
      and obs_time <  ((p_to + 1)::timestamp at time zone v_tz)
  ),
  agg as (
    select day,
      min(coalesce(temp_low_c, temp_c))  as temp_min,
      max(coalesce(temp_high_c, temp_c)) as temp_max,
      avg(temp_c)                        as temp_avg,
      avg(humidity)                      as humidity_avg,
      avg(pressure_hpa)                  as pressure_avg,
      min(pressure_hpa)                  as pressure_min,
      max(pressure_hpa)                  as pressure_max,
      avg(wind_speed_kmh)                as wind_avg,
      max(wind_gust_kmh)                 as gust_max,
      max(precip_total_mm)               as precip_mm,
      count(*)                           as obs_count,
      count(distinct date_trunc('hour', obs_time)) as hours_covered
    from o group by day
  ),
  tmin as (
    select distinct on (day) day, obs_time as at
    from o where coalesce(temp_low_c, temp_c) is not null
    order by day, coalesce(temp_low_c, temp_c) asc, obs_time
  ),
  tmax as (
    select distinct on (day) day, obs_time as at
    from o where coalesce(temp_high_c, temp_c) is not null
    order by day, coalesce(temp_high_c, temp_c) desc, obs_time
  ),
  up as (
    insert into daily_summary as d (
      station_id, day, temp_min, temp_min_at, temp_max, temp_max_at, temp_avg,
      humidity_avg, pressure_avg, pressure_min, pressure_max, wind_avg, gust_max,
      precip_mm, obs_count, hours_covered, complete)
    select p_station, a.day, a.temp_min, tmin.at, a.temp_max, tmax.at, a.temp_avg,
           a.humidity_avg, a.pressure_avg, a.pressure_min, a.pressure_max, a.wind_avg,
           a.gust_max, a.precip_mm, a.obs_count, a.hours_covered,
           a.hours_covered >= 0.8 * extract(epoch from
             ((a.day + 1)::timestamp at time zone v_tz) - (a.day::timestamp at time zone v_tz)) / 3600
    from agg a
    left join tmin using (day)
    left join tmax using (day)
    on conflict (station_id, day) do update set
      temp_min = excluded.temp_min, temp_min_at = excluded.temp_min_at,
      temp_max = excluded.temp_max, temp_max_at = excluded.temp_max_at,
      temp_avg = excluded.temp_avg, humidity_avg = excluded.humidity_avg,
      pressure_avg = excluded.pressure_avg, pressure_min = excluded.pressure_min,
      pressure_max = excluded.pressure_max, wind_avg = excluded.wind_avg,
      gust_max = excluded.gust_max, precip_mm = excluded.precip_mm,
      obs_count = excluded.obs_count, hours_covered = excluded.hours_covered,
      complete = excluded.complete
    returning 1
  )
  select count(*) into v_n from up;

  -- Dny bez jediného platného záznamu ze souhrnu zmizí.
  delete from daily_summary d
   where d.station_id = p_station and d.day between p_from and p_to
     and not exists (
       select 1 from observations x
        where x.station_id = p_station and x.qc_flag is null
          and x.obs_time >= (d.day::timestamp at time zone v_tz)
          and x.obs_time <  ((d.day + 1)::timestamp at time zone v_tz));

  return v_n;
end;
$$;

-- Noční údržba (spouští pg_cron v 1:00 i 2:00 UTC, běží jen ve 3:00 pražského času).
create or replace function meteo.nightly()
returns void
language plpgsql
set search_path = meteo, pg_temp
as $$
declare
  s record;
  v_today date := (now() at time zone 'Europe/Prague')::date;
begin
  if extract(hour from now() at time zone 'Europe/Prague') <> 3 then
    return;
  end if;
  for s in select id from stations loop
    perform refresh_daily_summary(s.id, v_today - 3, v_today);
  end loop;
  -- Surové odpovědi rychlého sběru (current, rapid) držíme 30 dní; historie navždy.
  delete from raw_responses
   where endpoint in ('current', 'rapid') and fetched_at < now() - interval '30 days';
end;
$$;

-- ── Rekordy a klimatologie (z daily_summary, tedy bez vyřazených záznamů) ────
create or replace view meteo.records_alltime as
  (select 'temp_max'::text as kind, temp_max as value, day from meteo.daily_summary
    where temp_max is not null order by temp_max desc, day limit 1)
  union all
  (select 'temp_min', temp_min, day from meteo.daily_summary
    where temp_min is not null order by temp_min asc, day limit 1)
  union all
  (select 'precip_day', precip_mm, day from meteo.daily_summary
    where precip_mm is not null order by precip_mm desc, day limit 1)
  union all
  (select 'gust_max', gust_max, day from meteo.daily_summary
    where gust_max is not null order by gust_max desc, day limit 1)
  union all
  (select 'pressure_max', pressure_max, day from meteo.daily_summary
    where pressure_max is not null order by pressure_max desc, day limit 1)
  union all
  (select 'pressure_min', pressure_min, day from meteo.daily_summary
    where pressure_min is not null order by pressure_min asc, day limit 1);

create or replace view meteo.records_by_month as
  select * from (
    (select distinct on (m) 'temp_max'::text as kind, extract(month from day)::int as m, temp_max as value, day
       from meteo.daily_summary where temp_max is not null order by m, temp_max desc, day)
    union all
    (select distinct on (m) 'temp_min', extract(month from day)::int as m, temp_min, day
       from meteo.daily_summary where temp_min is not null order by m, temp_min asc, day)
    union all
    (select distinct on (m) 'precip_day', extract(month from day)::int as m, precip_mm, day
       from meteo.daily_summary where precip_mm is not null order by m, precip_mm desc, day)
    union all
    (select distinct on (m) 'gust_max', extract(month from day)::int as m, gust_max, day
       from meteo.daily_summary where gust_max is not null order by m, gust_max desc, day)
    union all
    (select distinct on (m) 'pressure_max', extract(month from day)::int as m, pressure_max, day
       from meteo.daily_summary where pressure_max is not null order by m, pressure_max desc, day)
    union all
    (select distinct on (m) 'pressure_min', extract(month from day)::int as m, pressure_min, day
       from meteo.daily_summary where pressure_min is not null order by m, pressure_min asc, day)
  ) r (kind, month, value, day);

create or replace view meteo.climate_day_counts as
  select extract(year from day)::int  as year,
         extract(month from day)::int as month,
         count(*) filter (where temp_max >= 25)  as summer_days,
         count(*) filter (where temp_max >= 30)  as tropical_days,
         count(*) filter (where temp_min >= 20)  as tropical_nights,
         count(*) filter (where temp_min < 0)    as frost_days,
         count(*) filter (where temp_max < 0)    as ice_days,
         count(*) filter (where precip_mm >= 1)  as precip_days,
         count(*)                                as days_measured
    from meteo.daily_summary
   group by 1, 2;
