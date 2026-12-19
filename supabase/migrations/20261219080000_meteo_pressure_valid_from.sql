-- Tlak před dokončením nastavení konzole (24. 5. 2025 11:54 SELČ) je posunutý o ~29 hPa
-- (skok 1045 → 1016 během 5 min). Před tímto okamžikem se tlak neukládá, ostatní veličiny ano.
alter table meteo.stations add column if not exists pressure_valid_from timestamptz;
update meteo.stations set pressure_valid_from = '2025-05-24 09:54:55+00' where id = 'IVENDR18';

create or replace function meteo.obs_pressure_msl() returns trigger
language plpgsql as $$
declare s meteo.stations;
begin
  if new.pressure_hpa is not null then
    select * into s from meteo.stations where id = new.station_id;
    if s.pressure_valid_from is not null and new.obs_time < s.pressure_valid_from then
      new.pressure_hpa := null;
    else
      new.pressure_hpa := meteo.to_msl(new.pressure_hpa, s.pressure_reduction_m);
    end if;
  end if;
  return new;
end $$;

update meteo.observations set pressure_hpa = null
  where station_id = 'IVENDR18' and obs_time < '2025-05-24 09:54:55+00';
select meteo.refresh_daily_summary('IVENDR18', '2025-05-23', '2025-05-24');
