-- Přepočet tlaku na hladinu moře (QNH, standardní atmosféra).
-- Sencor posílá staniční tlak. Porovnání s QNH LKMT (Ostrava-Mošnov) 17.–19. 12. 2026,
-- 52 dvojic, rozdíl stabilně ~28 hPa, odpovídá výšce čidla ~238 m (WU uvádí 520 m, to nesedí).
-- Surová hodnota zůstává v meteo.raw_responses, přepočet jde kdykoli zopakovat.

alter table meteo.stations add column if not exists pressure_reduction_m real;
update meteo.stations set pressure_reduction_m = 238 where id = 'IVENDR18';

create or replace function meteo.to_msl(p real, h real) returns real
language sql immutable as $$
  select case when p is null or h is null then p
              else round((p * power(1 - 0.0065 * h / 288.15, -5.255))::numeric, 2)::real end
$$;

-- Jen BEFORE INSERT: při upsertu (ON CONFLICT DO UPDATE) už EXCLUDED obsahuje přepočtenou
-- hodnotu, takže se nepřepočítá dvakrát. Pozdější UPDATE (QC) tlak nemění.
create or replace function meteo.obs_pressure_msl() returns trigger
language plpgsql as $$
begin
  if new.pressure_hpa is not null then
    new.pressure_hpa := meteo.to_msl(new.pressure_hpa,
      (select pressure_reduction_m from meteo.stations where id = new.station_id));
  end if;
  return new;
end $$;

drop trigger if exists obs_pressure_msl on meteo.observations;
create trigger obs_pressure_msl before insert on meteo.observations
  for each row execute function meteo.obs_pressure_msl();
