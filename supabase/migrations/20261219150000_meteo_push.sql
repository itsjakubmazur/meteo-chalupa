-- Push notifikace: odběry z prohlížečů, log odeslaných upozornění, RPC pro anon.
create table if not exists meteo.push_subscriptions (
  endpoint   text primary key,
  p256dh     text not null,
  auth       text not null,
  kinds      text[] not null default array['frost','rain','sensor'],
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fails      int not null default 0
);
alter table meteo.push_subscriptions enable row level security;

create table if not exists meteo.alert_log (
  kind     text not null,
  key      text not null,        -- např. den, pro který už upozornění odešlo
  sent_at  timestamptz not null default now(),
  title    text,
  body     text,
  primary key (kind, key)
);
alter table meteo.alert_log enable row level security;

-- Přihlášení / odhlášení: anon smí jen tyhle dvě funkce, tabulku nevidí.
create or replace function public.meteo_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_kinds text[] default null)
returns void language sql security definer set search_path = meteo, public as $$
  insert into meteo.push_subscriptions (endpoint, p256dh, auth, kinds)
  values (p_endpoint, p_p256dh, p_auth, coalesce(p_kinds, array['frost','rain','sensor']))
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth, kinds = excluded.kinds, fails = 0;
$$;

create or replace function public.meteo_push_unsubscribe(p_endpoint text)
returns void language sql security definer set search_path = meteo, public as $$
  delete from meteo.push_subscriptions where endpoint = p_endpoint;
$$;

-- Veřejný VAPID klíč (soukromý zůstává v meteo.settings, anon ho nevidí).
create or replace function public.meteo_push_public_key()
returns text language sql stable security definer set search_path = meteo, public as $$
  select value from meteo.settings where key = 'vapid_public';
$$;

revoke all on function public.meteo_push_subscribe(text, text, text, text[]) from public;
revoke all on function public.meteo_push_unsubscribe(text) from public;
revoke all on function public.meteo_push_public_key() from public;
grant execute on function public.meteo_push_subscribe(text, text, text, text[]) to anon, authenticated;
grant execute on function public.meteo_push_unsubscribe(text) to anon, authenticated;
grant execute on function public.meteo_push_public_key() to anon, authenticated;

-- Hlídání upozornění každých 30 min (funkce meteo-alerts nevolá WU, jen Open-Meteo a vlastní DB).
create or replace function meteo.call_alerts()
returns bigint language sql security definer set search_path = meteo, pg_temp as $$
  select net.http_post(
    url     := 'https://bienwlgijrwvqvojpwil.supabase.co/functions/v1/meteo-alerts',
    body    := jsonb_build_object('task', 'check'),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 60000
  );
$$;
revoke all on function meteo.call_alerts() from public, anon, authenticated;
select cron.schedule('meteo-alerts', '4,34 * * * *', $$select meteo.call_alerts()$$);
