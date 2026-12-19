-- Skok teploty: vyřadit jen samotnou špičku, ne i následující (správný) záznam.
-- Špička = liší se o > 8 °C od předchozího záznamu do 10 min a zároveň od následujícího
-- (nebo následující ještě neexistuje).
create or replace function meteo.apply_qc(p_station text, p_from timestamptz, p_to timestamptz)
returns int
language sql
set search_path = meteo, pg_temp
as $$
  with win as (
    select station_id, obs_time, temp_c, humidity, pressure_hpa,
           lag(temp_c)   over w as prev_temp,
           lag(obs_time) over w as prev_time,
           lead(temp_c)  over w as next_temp,
           lead(obs_time) over w as next_time
    from observations
    where station_id = p_station
      and obs_time between p_from - interval '15 minutes' and p_to + interval '15 minutes'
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
             and abs(temp_c - prev_temp) > 8
             and (next_temp is null or next_time - obs_time > interval '10 minutes'
                  or abs(temp_c - next_temp) > 8) then 'temp_jump'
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
