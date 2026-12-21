-- Další druhy upozornění (ranní přehled, zahrada, měsíc, rekord, sníh a náledí, vítr),
-- zapnuté všem odběrům. Appka si druhy čte a mění přes RPC; endpoint odběru slouží jako klíč.
alter table meteo.push_subscriptions alter column kinds
  set default array['frost','rain','sensor','weekly','morning','garden','monthly','record','snow','wind'];
update meteo.push_subscriptions
   set kinds = (select array_agg(distinct k) from unnest(kinds || array['morning','garden','monthly','record','snow','wind']) k);

create or replace function public.meteo_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_kinds text[] default null)
returns void language sql security definer set search_path = '' as $$
  insert into meteo.push_subscriptions (endpoint, p256dh, auth, kinds)
  values (p_endpoint, p_p256dh, p_auth, coalesce(p_kinds, array['frost','rain','sensor','weekly','morning','garden','monthly','record','snow','wind']))
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth, kinds = coalesce(p_kinds, meteo.push_subscriptions.kinds), fails = 0;
$$;

create or replace function public.meteo_push_kinds(p_endpoint text)
returns text[] language sql stable security definer set search_path = '' as $$
  select kinds from meteo.push_subscriptions where endpoint = p_endpoint;
$$;

create or replace function public.meteo_push_set_kinds(p_endpoint text, p_kinds text[])
returns void language sql security definer set search_path = '' as $$
  update meteo.push_subscriptions
     set kinds = array(select k from unnest(p_kinds) k
                        where k in ('frost','rain','sensor','weekly','morning','garden','monthly','record','snow','wind'))
   where endpoint = p_endpoint;
$$;

revoke all on function public.meteo_push_kinds(text) from public;
revoke all on function public.meteo_push_set_kinds(text, text[]) from public;
grant execute on function public.meteo_push_kinds(text) to anon, authenticated;
grant execute on function public.meteo_push_set_kinds(text, text[]) to anon, authenticated;
