-- Víc stanic: k chalupě (IVENDR18) přibývá Brno (IBRNO445, měří jen teplotu, vlhkost a tlak).
-- Rekordy a klimatologie se počítají zvlášť pro každou stanici, odběr upozornění si
-- vybírá stanice.

alter table meteo.stations add column if not exists slug text unique;
alter table meteo.stations add column if not exists sort int not null default 100;
alter table meteo.stations add column if not exists active boolean not null default true;
update meteo.stations set slug = 'chalupa', sort = 1 where id = 'IVENDR18';

-- Tlak: porovnání s QNH LKTB (Brno-Tuřany) 19.–21. 12. 2026, 171 dvojic, medián rozdílu 29,8 hPa
-- → výška čidla ~253 m.
insert into meteo.stations (id, name, slug, sort, lat, lon, pressure_reduction_m)
values ('IBRNO445', 'Brno', 'brno', 2, 49.20201, 16.60196, 253)
on conflict (id) do nothing;

-- ── Rekordy a klimatologie po stanicích ────────────────────────────────────
drop view if exists public.meteo_records_alltime;
drop view if exists public.meteo_records_by_month;
drop view if exists public.meteo_climate_day_counts;
drop view if exists meteo.records_alltime;
drop view if exists meteo.records_by_month;
drop view if exists meteo.climate_day_counts;

create view meteo.records_alltime with (security_invoker = true) as
  select * from (
    (select distinct on (station_id) station_id, 'temp_max'::text as kind, temp_max as value, day
       from meteo.daily_summary where temp_max is not null order by station_id, temp_max desc, day)
    union all
    (select distinct on (station_id) station_id, 'temp_min', temp_min, day
       from meteo.daily_summary where temp_min is not null order by station_id, temp_min asc, day)
    union all
    (select distinct on (station_id) station_id, 'precip_day', precip_mm, day
       from meteo.daily_summary where precip_mm is not null order by station_id, precip_mm desc, day)
    union all
    (select distinct on (station_id) station_id, 'gust_max', gust_max, day
       from meteo.daily_summary where gust_max is not null order by station_id, gust_max desc, day)
    union all
    (select distinct on (station_id) station_id, 'pressure_max', pressure_max, day
       from meteo.daily_summary where pressure_max is not null order by station_id, pressure_max desc, day)
    union all
    (select distinct on (station_id) station_id, 'pressure_min', pressure_min, day
       from meteo.daily_summary where pressure_min is not null order by station_id, pressure_min asc, day)
  ) r (station_id, kind, value, day);

create view meteo.records_by_month with (security_invoker = true) as
  select * from (
    (select distinct on (station_id, m) station_id, 'temp_max'::text as kind, extract(month from day)::int as m, temp_max as value, day
       from meteo.daily_summary where temp_max is not null order by station_id, m, temp_max desc, day)
    union all
    (select distinct on (station_id, m) station_id, 'temp_min', extract(month from day)::int as m, temp_min, day
       from meteo.daily_summary where temp_min is not null order by station_id, m, temp_min asc, day)
    union all
    (select distinct on (station_id, m) station_id, 'precip_day', extract(month from day)::int as m, precip_mm, day
       from meteo.daily_summary where precip_mm is not null order by station_id, m, precip_mm desc, day)
    union all
    (select distinct on (station_id, m) station_id, 'gust_max', extract(month from day)::int as m, gust_max, day
       from meteo.daily_summary where gust_max is not null order by station_id, m, gust_max desc, day)
    union all
    (select distinct on (station_id, m) station_id, 'pressure_max', extract(month from day)::int as m, pressure_max, day
       from meteo.daily_summary where pressure_max is not null order by station_id, m, pressure_max desc, day)
    union all
    (select distinct on (station_id, m) station_id, 'pressure_min', extract(month from day)::int as m, pressure_min, day
       from meteo.daily_summary where pressure_min is not null order by station_id, m, pressure_min asc, day)
  ) r (station_id, kind, month, value, day);

create view meteo.climate_day_counts with (security_invoker = true) as
  select station_id,
         extract(year from day)::int  as year,
         extract(month from day)::int as month,
         count(*) filter (where temp_max >= 25)  as summer_days,
         count(*) filter (where temp_max >= 30)  as tropical_days,
         count(*) filter (where temp_min >= 20)  as tropical_nights,
         count(*) filter (where temp_min < 0)    as frost_days,
         count(*) filter (where temp_max < 0)    as ice_days,
         count(*) filter (where precip_mm >= 1)  as precip_days,
         count(*) filter (where temp_avg is not null) as days_measured
    from meteo.daily_summary
   group by 1, 2, 3;

create view public.meteo_records_alltime with (security_invoker = true) as select * from meteo.records_alltime;
create view public.meteo_records_by_month with (security_invoker = true) as select * from meteo.records_by_month;
create view public.meteo_climate_day_counts with (security_invoker = true) as select * from meteo.climate_day_counts;

grant select on meteo.records_alltime, meteo.records_by_month, meteo.climate_day_counts to anon, authenticated;
grant select on public.meteo_records_alltime, public.meteo_records_by_month, public.meteo_climate_day_counts
  to anon, authenticated;

create or replace view public.meteo_station with (security_invoker = true) as
  select id, name, lat, lon, elevation_m, tz, first_obs_date, slug, sort
    from meteo.stations where active;

-- ── Upozornění: odběr si vybírá stanice (dosavadní odběry zůstávají u chalupy) ──
alter table meteo.push_subscriptions add column if not exists stations text[] not null default array['IVENDR18'];

create or replace function public.meteo_push_stations(p_endpoint text)
returns text[] language sql stable security definer set search_path = '' as $$
  select stations from meteo.push_subscriptions where endpoint = p_endpoint;
$$;

create or replace function public.meteo_push_set_stations(p_endpoint text, p_stations text[])
returns void language sql security definer set search_path = '' as $$
  update meteo.push_subscriptions
     set stations = array(select s from unnest(p_stations) s
                           where s in (select id from meteo.stations where active))
   where endpoint = p_endpoint;
$$;

revoke all on function public.meteo_push_stations(text) from public;
revoke all on function public.meteo_push_set_stations(text, text[]) from public;
grant execute on function public.meteo_push_stations(text) to anon, authenticated;
grant execute on function public.meteo_push_set_stations(text, text[]) to anon, authenticated;
