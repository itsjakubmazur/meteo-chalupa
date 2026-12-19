-- Den je „kompletní“, jen když má teplotu aspoň za 80 % hodin. Konzole umí posílat jen tlak,
-- když venkovní čidlo nevysílá (6. 10. – 6. 11. 2026), a takové dny nesmí vypadat jako změřené.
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
      count(distinct date_trunc('hour', obs_time)) filter (where temp_c is not null) as hours_covered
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

create or replace view meteo.climate_day_counts with (security_invoker = true) as
  select extract(year from day)::int  as year,
         extract(month from day)::int as month,
         count(*) filter (where temp_max >= 25)  as summer_days,
         count(*) filter (where temp_max >= 30)  as tropical_days,
         count(*) filter (where temp_min >= 20)  as tropical_nights,
         count(*) filter (where temp_min < 0)    as frost_days,
         count(*) filter (where temp_max < 0)    as ice_days,
         count(*) filter (where precip_mm >= 1)  as precip_days,
         count(*) filter (where temp_avg is not null) as days_measured
    from meteo.daily_summary
   group by 1, 2;

select meteo.refresh_daily_summary('IVENDR18', '2025-05-23', (now() at time zone 'Europe/Prague')::date);
