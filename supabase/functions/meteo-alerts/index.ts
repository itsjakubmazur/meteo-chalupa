// Edge Function `meteo-alerts`: hlídá mráz, silný déšť a venkovní čidlo a posílá push.
// WU nevolá. Data: vlastní DB (měření) + Open-Meteo (předpověď, zdarma, bez klíče).
//
// POST {"task": "check"}                    každých 30 min (pg_cron)
// POST {"task": "test", "endpoint": "..."}  zkušební upozornění na jeden odběr
//
// VAPID klíče se vygenerují při prvním běhu a uloží do meteo.settings
// (schéma meteo není přes API vidět; veřejný klíč vydává RPC meteo_push_public_key).
// Každé upozornění jde jen jednou: meteo.alert_log (kind, key).

import postgres from "npm:postgres@3.4.5";
import webpush from "npm:web-push@3.6.7";

const STATION = "IVENDR18";
const LAT = 49.6814, LON = 18.7346;
const APP_URL = "https://itsjakubmazur.github.io/meteo-chalupa/";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });

type Alert = { kind: "frost" | "rain" | "sensor"; key: string; title: string; body: string };

const fmtTime = (t: number) =>
  new Intl.DateTimeFormat("cs-CZ", { timeZone: "Europe/Prague", hour: "numeric", minute: "2-digit" }).format(new Date(t));
const pragueDay = (t: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const pragueHour = (t: number) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Prague", hour: "2-digit", hourCycle: "h23" }).format(new Date(t)));
const num = (v: number, d = 1) => v.toFixed(d).replace(".", ",").replace("-", "−");

async function vapid() {
  const rows = await sql`select key, value from meteo.settings where key in ('vapid_public', 'vapid_private')`;
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  if (m.vapid_public && m.vapid_private) return { publicKey: m.vapid_public, privateKey: m.vapid_private };
  const k = webpush.generateVAPIDKeys();
  await sql`insert into meteo.settings (key, value) values ('vapid_public', ${k.publicKey}), ('vapid_private', ${k.privateKey})
            on conflict (key) do nothing`;
  return k;
}

type Hour = { t: number; temp: number; precip: number };
async function forecast(): Promise<Hour[]> {
  const q = new URLSearchParams({
    latitude: String(LAT), longitude: String(LON), hourly: "temperature_2m,precipitation",
    timezone: "UTC", timeformat: "unixtime", forecast_days: "3",
  });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json();
  return j.hourly.time.map((t: number, i: number) => ({ t: t * 1000, temp: j.hourly.temperature_2m[i], precip: j.hourly.precipitation[i] ?? 0 }));
}

async function evaluate(): Promise<Alert[]> {
  const now = Date.now();
  const out: Alert[] = [];
  const [last] = await sql`select max(obs_time) as t from meteo.observations where station_id = ${STATION}`;
  const [lastT] = await sql`
    select obs_time as t, temp_c from meteo.observations
     where station_id = ${STATION} and temp_c is not null order by obs_time desc limit 1`;
  const lastAny = last?.t ? new Date(last.t).getTime() : 0;
  const lastTemp = lastT?.t ? new Date(lastT.t).getTime() : 0;

  // ── čidlo: stanice posílá (tlak), ale teplota chybí přes 3 h
  if (now - lastAny < 40 * 60000 && now - lastTemp > 3 * 3600000) {
    out.push({
      kind: "sensor", key: lastTemp ? new Date(lastTemp).toISOString() : "none",
      title: "Venkovní čidlo neposílá teplotu",
      body: `Poslední teplota je z ${lastTemp ? `${pragueDay(lastTemp) === pragueDay(now) ? "" : "včerejška "}${fmtTime(lastTemp)}` : "dřívějška"}. Nejspíš potřebuje nové baterie`,
    });
  }

  const hours = await forecast();
  // navázání předpovědi na poslední měření (rozdíl odezní za ~6 h), stejně jako v appce
  const fresh = lastT && now - lastTemp < 2 * 3600000;
  let off = 0;
  if (fresh) {
    const i = hours.findIndex((h) => h.t >= lastTemp);
    if (i > 0) off = Number(lastT.temp_c) - hours[i - 1].temp;
  }
  const adj = (h: Hour) => h.temp + (fresh ? off * Math.exp(-(h.t - lastTemp) / (6 * 3600000)) : 0);

  // ── mráz: večer (15–21 h) hlídáme noc do 10:00 dalšího dne
  const hr = pragueHour(now);
  if (hr >= 15 && hr <= 21) {
    const night = hours.filter((h) => h.t > now && h.t < now + 20 * 3600000 && (pragueHour(h.t) >= 18 || pragueHour(h.t) <= 10));
    if (night.length) {
      const min = night.reduce((a, b) => (adj(b) < adj(a) ? b : a));
      const minT = adj(min);
      const [{ m48 }] = await sql`
        select min(temp_c) as m48 from meteo.observations
         where station_id = ${STATION} and obs_time > now() - interval '48 hours'`;
      const firstFrost = minT < 0 && (m48 === null || Number(m48) >= 0);
      const hard = minT <= -10;
      if (firstFrost || hard) {
        out.push({
          kind: "frost", key: pragueDay(now),
          title: hard ? "V noci silný mráz" : "V noci mrzne",
          body: `Kolem ${fmtTime(min.t)} až ${num(minT, 0)} °C`,
        });
      }
    }
  }

  // ── silný déšť v příštích 12 h
  const next = hours.filter((h) => h.t > now && h.t <= now + 12 * 3600000);
  const sum = next.reduce((a, h) => a + h.precip, 0);
  const peak = next.reduce<Hour | null>((a, h) => (!a || h.precip > a.precip ? h : a), null);
  if (peak && (peak.precip >= 5 || sum >= 15)) {
    const half = pragueHour(peak.t) < 12 ? "am" : "pm";
    out.push({
      kind: "rain", key: `${pragueDay(peak.t)}-${half}`,
      title: "Bude silně pršet",
      body: `Nejvíc kolem ${fmtTime(peak.t)}, za 12 hodin asi ${num(sum, 0)} mm`,
    });
  }
  return out;
}

async function send(subs: { endpoint: string; p256dh: string; auth: string }[], a: Omit<Alert, "key">) {
  const k = await vapid();
  webpush.setVapidDetails(APP_URL, k.publicKey, k.privateKey);
  let ok = 0, gone = 0;
  const payload = JSON.stringify({ title: a.title, body: a.body, url: APP_URL, tag: a.kind });
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, urgency: "high" });
      ok++;
      await sql`update meteo.push_subscriptions set last_ok_at = now(), fails = 0 where endpoint = ${s.endpoint}`;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        gone++;
        await sql`delete from meteo.push_subscriptions where endpoint = ${s.endpoint}`;
      } else {
        await sql`update meteo.push_subscriptions set fails = fails + 1 where endpoint = ${s.endpoint}`;
        console.error("push", code, (e as Error).message);
      }
    }
  }
  return { ok, gone };
}

async function check() {
  await vapid();
  const alerts = await evaluate();
  const sent = [];
  for (const a of alerts) {
    // zapsat dřív, než se pošle: souběžný běh nepošle totéž dvakrát
    const ins = await sql`insert into meteo.alert_log (kind, key, title, body) values (${a.kind}, ${a.key}, ${a.title}, ${a.body})
                          on conflict do nothing returning kind`;
    if (!ins.length) continue;
    const subs = await sql`select endpoint, p256dh, auth from meteo.push_subscriptions where ${a.kind} = any(kinds) and fails < 10`;
    sent.push({ ...a, ...(await send(subs as never, a)) });
  }
  return { evaluated: alerts.map((a) => `${a.kind}:${a.key}`), sent };
}

async function test(endpoint: string) {
  const subs = await sql`select endpoint, p256dh, auth from meteo.push_subscriptions where endpoint = ${endpoint}`;
  if (!subs.length) return { error: "odběr nenalezen" };
  const [recent] = await sql`select count(*)::int as n from meteo.alert_log where kind = 'test' and sent_at > now() - interval '1 minute'`;
  if (recent.n > 5) return { error: "příliš mnoho zkoušek" };
  await sql`insert into meteo.alert_log (kind, key, title) values ('test', ${crypto.randomUUID()}, 'zkouška')`;
  return await send(subs as never, { kind: "sensor", title: "Upozornění fungují", body: "Takhle přijde zpráva, když bude v noci mrznout nebo silně pršet" });
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const task = body.task ?? "check";
    const result = task === "test" && typeof body.endpoint === "string" ? await test(body.endpoint)
      : task === "check" ? await check()
      : { error: `neznámý task ${task}` };
    return Response.json({ task, result }, { headers: CORS });
  } catch (e) {
    console.error(e);
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500, headers: CORS });
  }
});
