-- Čerstvější data: aktuální měření každých 10 min, přehled all/1day (WU ho vydává asi 15 min
-- pozadu) každých 30 min. Celkem 144 + 48 = 192 volání WU denně (dřív 96).
select cron.alter_job((select jobid from cron.job where jobname = 'meteo-rapid'), schedule := '1,31 * * * *');
select cron.schedule('meteo-current', '6-59/10 * * * *', $$select meteo.call_collect('current')$$);
update meteo.settings set value = '210' where key = 'collect_daily_budget';
