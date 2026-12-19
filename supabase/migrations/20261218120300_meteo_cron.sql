-- Plánovač: pg_cron volá Edge Function přes pg_net. Funkce se sama hlídá
-- (rozestupy, rozpočty, noční okno backfillu), cron jen „klepe“.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function meteo.call_collect(p_task text)
returns bigint
language sql
security definer
set search_path = meteo, pg_temp
as $$
  select net.http_post(
    url     := 'https://bienwlgijrwvqvojpwil.supabase.co/functions/v1/meteo-collect',
    body    := jsonb_build_object('task', p_task),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 120000
  );
$$;
revoke all on function meteo.call_collect(text) from public, anon, authenticated;

select cron.schedule('meteo-current',  '*/10 * * * *', $$select meteo.call_collect('current')$$);
select cron.schedule('meteo-rapid',    '7 * * * *',    $$select meteo.call_collect('rapid')$$);
select cron.schedule('meteo-backfill', '2-59/5 * * * *', $$select meteo.call_collect('backfill')$$);
-- 3:00 Europe/Prague = 1:00 UTC v létě, 2:00 UTC v zimě; meteo.nightly() si hodinu ohlídá sama.
select cron.schedule('meteo-nightly',  '0 1,2 * * *',  $$select meteo.nightly()$$);
