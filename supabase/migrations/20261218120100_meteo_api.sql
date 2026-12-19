-- Čtecí API pro frontend. Schéma `meteo` není v PostgREST vystavené,
-- frontend proto čte jen tyhle pohledy v `public` (security_invoker = práva
-- volajícího, takže platí RLS na tabulkách v `meteo`).
-- Zápis jde jen přes Edge Function (přímé připojení k DB jako postgres).

alter table meteo.stations       enable row level security;
alter table meteo.raw_responses  enable row level security;
alter table meteo.observations   enable row level security;
alter table meteo.daily_summary  enable row level security;
alter table meteo.backfill_state enable row level security;
alter table meteo.settings       enable row level security;

create policy "anon čte stanice"     on meteo.stations      for select to anon, authenticated using (true);
create policy "anon čte pozorování"  on meteo.observations  for select to anon, authenticated using (true);
create policy "anon čte souhrny"     on meteo.daily_summary for select to anon, authenticated using (true);

grant usage on schema meteo to anon, authenticated;
grant select on meteo.stations, meteo.observations, meteo.daily_summary to anon, authenticated;
grant select on meteo.records_alltime, meteo.records_by_month, meteo.climate_day_counts to anon, authenticated;
revoke all on meteo.raw_responses, meteo.backfill_state, meteo.settings from anon, authenticated;

alter view meteo.records_alltime    set (security_invoker = true);
alter view meteo.records_by_month   set (security_invoker = true);
alter view meteo.climate_day_counts set (security_invoker = true);

create view public.meteo_station with (security_invoker = true) as
  select id, name, lat, lon, elevation_m, tz, first_obs_date from meteo.stations;

create view public.meteo_observations with (security_invoker = true) as
  select station_id, obs_time, temp_c, temp_high_c, temp_low_c, humidity, dewpoint_c,
         heat_index_c, wind_chill_c, pressure_hpa, wind_speed_kmh, wind_gust_kmh,
         wind_dir_deg, precip_rate_mm, precip_total_mm, uv, solar_wm2, source
    from meteo.observations
   where qc_flag is null;

create view public.meteo_daily with (security_invoker = true) as
  select * from meteo.daily_summary;

create view public.meteo_records_alltime with (security_invoker = true) as
  select * from meteo.records_alltime;

create view public.meteo_records_by_month with (security_invoker = true) as
  select * from meteo.records_by_month;

create view public.meteo_climate_day_counts with (security_invoker = true) as
  select * from meteo.climate_day_counts;

grant select on public.meteo_station, public.meteo_observations, public.meteo_daily,
  public.meteo_records_alltime, public.meteo_records_by_month, public.meteo_climate_day_counts
  to anon, authenticated;
