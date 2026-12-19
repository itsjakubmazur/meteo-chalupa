-- Méně volání WU: jen all/1day každých 15 min (96/den) místo current po 10 min + rapid po hodině (168/den).
select cron.unschedule('meteo-current');
select cron.unschedule('meteo-rapid');
select cron.schedule('meteo-rapid', '1-59/15 * * * *', $$select meteo.call_collect('rapid')$$);
