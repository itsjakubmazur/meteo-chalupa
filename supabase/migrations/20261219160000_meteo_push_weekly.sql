-- Týdenní shrnutí jako další druh upozornění, zapnuté všem odběrům.
alter table meteo.push_subscriptions alter column kinds set default array['frost','rain','sensor','weekly'];
update meteo.push_subscriptions set kinds = kinds || array['weekly'] where not ('weekly' = any(kinds));

create or replace function public.meteo_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_kinds text[] default null)
returns void language sql security definer set search_path = '' as $$
  insert into meteo.push_subscriptions (endpoint, p256dh, auth, kinds)
  values (p_endpoint, p_p256dh, p_auth, coalesce(p_kinds, array['frost','rain','sensor','weekly']))
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth, kinds = excluded.kinds, fails = 0;
$$;
