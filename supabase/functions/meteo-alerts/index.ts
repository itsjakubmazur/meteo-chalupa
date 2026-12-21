// Edge Function `meteo-alerts`: hlídá mráz, silný déšť, sníh a náledí, vítr a venkovní čidlo
// a posílá push. Pravidelně: ranní přehled (7 h), tip na zahradu (19 h, jen když je co dělat),
// nový rekord stanice (8 h), shrnutí týdne (neděle 18 h) a měsíce (1. den v 9 h).
// WU nevolá. Data: vlastní DB (měření) + Open-Meteo (předpověď, zdarma, bez klíče).
//
// Pro každou aktivní stanici zvlášť; odběr si v meteo.push_subscriptions.stations vybírá stanice.
//
// POST {"task": "check"}                    každých 30 min (pg_cron)
// POST {"task": "test", "endpoint": "..."}  zkušební upozornění na jeden odběr
// POST {"task": "preview-weekly"}           text týdenního shrnutí, nic neposílá
// POST {"task": "preview"}                  texty všech druhů bez ohledu na čas, nic neposílá
//
// VAPID klíče se vygenerují při prvním běhu a uloží do meteo.settings
// (schéma meteo není přes API vidět; veřejný klíč vydává RPC meteo_push_public_key).
// Každé upozornění jde jen jednou: meteo.alert_log (kind, key).

import postgres from "npm:postgres@3.4.5";
import webpush from "npm:web-push@3.6.7";
import { type DayFc as GDay, type HourFc as GHour, evaluateCrops, gardenTips } from "./garden.ts";

// Stanice z meteo.stations; chalupa je výchozí (její upozornění mají klíče a nadpisy jako dřív).
const HOME = "IVENDR18";
type St = { id: string; name: string; slug: string; lat: number; lon: number; loc: string; garden: boolean };
const LOC: Record<string, string> = { IVENDR18: "na chalupě", IBRNO445: "v Brně" };
async function stationList(): Promise<St[]> {
  const rows = await sql`select id, name, slug, lat, lon from meteo.stations where active and lat is not null order by sort, id`;
  return rows.map((r) => ({
    id: r.id, name: r.name, slug: r.slug ?? r.id, lat: Number(r.lat), lon: Number(r.lon),
    loc: LOC[r.id] ?? `u stanice ${r.name}`, garden: r.id === HOME,
  }));
}
const APP_URL = "https://itsjakubmazur.github.io/meteo-chalupa/";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });

type Kind = "frost" | "rain" | "sensor" | "weekly" | "morning" | "garden" | "monthly" | "record" | "snow" | "wind";
// markers: další klíče do alert_log, aby se např. tatáž plodina nehlásila každý večer znovu
type Alert = { kind: Kind; key: string; title: string; body: string; markers?: { kind: string; key: string }[] };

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

type Hour = GHour & { code: number; gust: number | null; snow: number };
type FcDay = GDay & { code: number; gust: number | null };
async function forecast(st: St): Promise<{ hours: Hour[]; days: FcDay[] }> {
  const q = new URLSearchParams({
    latitude: String(st.lat), longitude: String(st.lon),
    hourly: "temperature_2m,precipitation,weather_code,wind_gusts_10m,snowfall,soil_temperature_6cm",
    daily: "weather_code,temperature_2m_min,temperature_2m_max,precipitation_sum,snowfall_sum,et0_fao_evapotranspiration,wind_gusts_10m_max",
    timezone: "Europe/Prague", timeformat: "unixtime", forecast_days: "16", wind_speed_unit: "kmh",
  });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json();
  const h = j.hourly, d = j.daily;
  return {
    hours: h.time.map((t: number, i: number) => ({
      t: t * 1000, temp: h.temperature_2m[i], precip: h.precipitation[i] ?? 0, code: h.weather_code[i] ?? 0,
      gust: h.wind_gusts_10m?.[i] ?? null, snow: h.snowfall?.[i] ?? 0, soil: h.soil_temperature_6cm?.[i] ?? null,
    })),
    days: d.time.map((t: number, i: number) => ({
      day: pragueDay(t * 1000 + 6 * 3600000), code: d.weather_code[i] ?? 0,
      tmin: d.temperature_2m_min[i], tmax: d.temperature_2m_max[i], precip: d.precipitation_sum[i] ?? 0,
      snow: d.snowfall_sum?.[i] ?? 0, et0: d.et0_fao_evapotranspiration?.[i] ?? 0, gust: d.wind_gusts_10m_max?.[i] ?? null,
    })),
  };
}

const WD4 = ["v neděli", "v pondělí", "v úterý", "ve středu", "ve čtvrtek", "v pátek", "v sobotu"];
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
function isoWeek(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const y = d.getUTCFullYear();
  return `${y}-W${String(Math.ceil(((d.getTime() - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7)).padStart(2, "0")}`;
}

/** Neděle 18–19 h: jak byl týden a co čeká ten příští. */
async function weekly(st: St, now: number, days: FcDay[], force = false): Promise<Alert | null> {
  const today = pragueDay(now);
  if (!force && (weekday(today) !== 0 || pragueHour(now) !== 18)) return null;
  const rows = await sql`
    select day::text as day, temp_min, temp_max, precip_mm from meteo.daily_summary
     where station_id = ${st.id} and day > (${today}::date - 7) and day <= ${today}::date and temp_max is not null
     order by day`;
  if (rows.length < 4) return null;
  const lo = rows.reduce((a, r) => (Number(r.temp_min) < Number(a.temp_min) ? r : a));
  const hi = rows.reduce((a, r) => (Number(r.temp_max) > Number(a.temp_max) ? r : a));
  const rain = rows.reduce((a, r) => a + Number(r.precip_mm ?? 0), 0);
  const gauge = rows.some((r) => r.precip_mm !== null);
  const parts = [
    `Týden od ${num(Number(lo.temp_min), 0)} do ${num(Number(hi.temp_max), 0)} °C, nejtepleji ${WD4[weekday(hi.day)]}`,
  ];
  if (gauge) parts[0] += rain >= 1 ? `. Napršelo ${num(rain, 0)} mm` : ". Skoro nepršelo";
  const next = days.filter((d) => d.day > today).slice(0, 7);
  if (next.length >= 5) {
    const nMin = Math.min(...next.map((d) => d.tmin)), nMax = Math.max(...next.map((d) => d.tmax));
    const wet = next.filter((d) => d.precip >= 1).map((d) => WD4[weekday(d.day)]);
    let fc = `Příští týden ${num(nMin, 0)} až ${num(nMax, 0)} °C`;
    fc += wet.length === 0 ? ", spíš sucho" : wet.length >= 5 ? ", často prší" : `, déšť hlavně ${wet.slice(0, 2).join(" a ")}`;
    const frost = next.filter((d) => d.tmin < 0).length;
    if (frost && Number(lo.temp_min) >= 0) fc += ", vrátí se mrazy";
    parts.push(fc);
  }
  return { kind: "weekly", key: isoWeek(today), title: `Jaký byl týden ${st.loc}`, body: parts.join(". ").replace(/\. (\S)/g, (_m, c) => `. ${c.toUpperCase()}`) };
}

const MONTHS = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];
const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
const dl = (d: string) => `${Number(d.slice(8))}. ${Number(d.slice(5, 7))}.`;
const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const isSnowCode = (c: number) => (c >= 71 && c <= 77) || c === 85 || c === 86;
const isFreezing = (c: number) => c === 56 || c === 57 || c === 66 || c === 67;
const precipWord = (h: Hour) => isFreezing(h.code) ? "mrznoucí déšť" : h.snow > 0 || isSnowCode(h.code) ? (h.temp > 0.5 ? "déšť se sněhem" : "sníh") : h.code >= 95 ? "bouřka" : "déšť";

/** Ranní přehled v 7 h: teplota teď a přes den, kdy a co bude padat, večerní mráz. */
function morning(st: St, now: number, hours: Hour[], tempNow: number | null, adj: (h: Hour) => number, force = false): Alert | null {
  const today = pragueDay(now);
  if (!force && pragueHour(now) !== 7) return null;
  const day = hours.filter((h) => pragueDay(h.t) === today && pragueHour(h.t) >= 7 && pragueHour(h.t) <= 21);
  if (day.length < 6) return null;
  const hi = Math.max(...day.map(adj)), lo = Math.min(...day.map(adj));
  const parts: string[] = [];
  parts.push(tempNow !== null ? `Teď ${num(tempNow, 0)} °C, přes den až ${num(hi, 0)} °C` : `Přes den ${num(lo, 0)} až ${num(hi, 0)} °C`);
  const wet = day.filter((h) => h.precip >= 0.3);
  if (wet.length) {
    const first = wet[0], sum = wet.reduce((a, h) => a + h.precip, 0), snow = wet.reduce((a, h) => a + h.snow, 0);
    const from = pragueHour(first.t) <= 8 ? "ráno" : pragueHour(first.t) < 12 ? `dopoledne od ${pragueHour(first.t)} h` : pragueHour(first.t) < 17 ? `odpoledne od ${pragueHour(first.t)} h` : `večer od ${pragueHour(first.t)} h`;
    parts.push(`${cap(from)} ${precipWord(first)}${snow >= 1 ? `, asi ${num(snow, 0)} cm` : sum >= 2 ? `, asi ${num(sum, 0)} mm` : ""}`);
  } else parts.push("Bez srážek");
  const night = hours.filter((h) => h.t > now && pragueDay(h.t) === today && pragueHour(h.t) >= 20);
  const gust = Math.max(0, ...day.map((h) => h.gust ?? 0));
  if (gust >= 50) parts.push(`Vítr v nárazech až ${num(gust, 0)} km/h`);
  if (night.length && Math.min(...night.map(adj)) < 0 && lo >= 0) parts.push("Večer začne mrznout");
  return { kind: "morning", key: today, title: `Dnes ${st.loc}`, body: parts.join(". ") };
}

/** Večer v 19 h tip na zahradu: nově vhodná doba pro plodinu, nebo mráz na sazenice. Jinak mlčí. */
async function garden(st: St, now: number, hours: Hour[], days: FcDay[], force = false): Promise<Alert | null> {
  const today = pragueDay(now);
  if (!st.garden || (!force && pragueHour(now) !== 19)) return null;
  const [{ r7 }] = await sql`select sum(precip_mm) as r7 from meteo.daily_summary where station_id = ${st.id} and day >= ${addDays(today, -7)}::date and day < ${today}::date`;
  const year = today.slice(0, 4);
  const crops = evaluateCrops(today, days, hours).filter((c) => c.kind === "now");
  const keys = crops.map((c) => `${year}:${c.crop.name}:${c.crop.action}`);
  const known = keys.length ? await sql`select key from meteo.alert_log where kind = 'garden-crop' and key in ${sql(keys)}` : [];
  const fresh = crops.filter((_, i) => force || !known.some((k) => k.key === keys[i]));
  const recentTips = await sql`select key from meteo.alert_log where kind = 'garden-tip' and sent_at > now() - interval '3 days'`;
  const tips = gardenTips(today, days, r7 === null ? null : Number(r7))
    .filter((t) => t.icon === "frost" || t.icon === "water" || t.icon === "sun")
    .filter((t) => force || !recentTips.some((k) => String(k.key).startsWith(`${t.icon}:`)));
  if (!fresh.length && !tips.length) return null;
  const lines: string[] = [];
  for (const c of fresh.slice(0, 3)) lines.push(`${c.crop.name}: teď je vhodná doba ${c.crop.action}${c.crop.note ? `, ${c.crop.note}` : ""}`);
  for (const t of tips.slice(0, 2)) lines.push(`${t.title}. ${t.text}`);
  return {
    kind: "garden", key: `${today}:${fresh.map((c) => c.crop.name).join(",")}:${tips.map((t) => t.icon).join(",")}`,
    title: fresh.length ? "Na zahradu" : tips[0].title,
    body: fresh.length ? lines.join(". ") : tips[0].text,
    markers: [
      ...fresh.map((c) => ({ kind: "garden-crop", key: `${year}:${c.crop.name}:${c.crop.action}` })),
      ...tips.slice(0, 2).map((t) => ({ kind: "garden-tip", key: `${t.icon}:${today}` })),
    ],
  };
}

/** 1. den v měsíci v 9 h: jaký byl minulý měsíc, proti loňsku ze dnů změřených v obou letech. */
async function monthly(st: St, now: number, force = false): Promise<Alert | null> {
  const today = pragueDay(now);
  if (!force && (today.slice(8) !== "01" || pragueHour(now) !== 9)) return null;
  const first = `${addDays(`${today.slice(0, 8)}01`, -1).slice(0, 8)}01`;
  const m = Number(first.slice(5, 7)) - 1;
  const rows = await sql`
    select d.day::text as day, d.temp_min, d.temp_max, d.temp_avg, d.precip_mm, l.temp_avg as ly_avg
      from meteo.daily_summary d
      left join meteo.daily_summary l on l.station_id = d.station_id and l.day = d.day - interval '1 year'
     where d.station_id = ${st.id} and d.day >= ${first}::date and d.day < ${`${today.slice(0, 8)}01`}::date and d.temp_max is not null
     order by d.day`;
  if (rows.length < 15) return null;
  const lo = rows.reduce((a, r) => (Number(r.temp_min) < Number(a.temp_min) ? r : a));
  const hi = rows.reduce((a, r) => (Number(r.temp_max) > Number(a.temp_max) ? r : a));
  const rain = rows.reduce((a, r) => a + Number(r.precip_mm ?? 0), 0);
  const pairs = rows.filter((r) => r.temp_avg !== null && r.ly_avg !== null);
  const parts: string[] = [];
  if (pairs.length >= 10) {
    const diff = pairs.reduce((a, r) => a + Number(r.temp_avg) - Number(r.ly_avg), 0) / pairs.length;
    parts.push(Math.abs(diff) < 0.3 ? `${cap(MONTHS[m])} byl teplotně stejný jako loni` : `${cap(MONTHS[m])} byl o ${num(Math.abs(diff))} °C ${diff > 0 ? "teplejší" : "chladnější"} než loni`);
  } else parts.push(`${cap(MONTHS[m])} ${st.loc}`);
  if (rows.some((r) => r.precip_mm !== null)) parts.push(`Napršelo ${num(rain, 0)} mm`);
  parts.push(`Nejtepleji ${dl(hi.day)} ${num(Number(hi.temp_max))} °C, nejchladněji ${dl(lo.day)} ${num(Number(lo.temp_min))} °C`);
  return { kind: "monthly", key: first.slice(0, 7), title: `Jaký byl ${MONTHS[m]}`, body: parts.join(". ") };
}

/** V 8 h: překonal včerejšek rekord stanice? */
async function record(st: St, now: number, force = false): Promise<Alert | null> {
  const today = pragueDay(now);
  if (!force && pragueHour(now) !== 8) return null;
  const y = addDays(today, -1);
  const [d] = await sql`select temp_max, temp_min, precip_mm, gust_max from meteo.daily_summary where station_id = ${st.id} and day = ${y}::date`;
  const [p] = await sql`
    select max(temp_max) as tmax, min(temp_min) as tmin, max(precip_mm) as rain, max(gust_max) as gust, count(*)::int as n
      from meteo.daily_summary where station_id = ${st.id} and day < ${y}::date`;
  if (!d || !p || p.n < 180) return null;
  const hits: string[] = [];
  if (d.temp_max !== null && p.tmax !== null && Number(d.temp_max) > Number(p.tmax)) hits.push(`nejvyšší teplota ${num(Number(d.temp_max))} °C (dosud ${num(Number(p.tmax))})`);
  if (d.temp_min !== null && p.tmin !== null && Number(d.temp_min) < Number(p.tmin)) hits.push(`největší mráz ${num(Number(d.temp_min))} °C (dosud ${num(Number(p.tmin))})`);
  if (d.precip_mm !== null && p.rain !== null && Number(d.precip_mm) > Number(p.rain)) hits.push(`nejvíc vody za den ${num(Number(d.precip_mm), 0)} mm (dosud ${num(Number(p.rain), 0)})`);
  if (d.gust_max !== null && p.gust !== null && Number(d.gust_max) > Number(p.gust)) hits.push(`nejsilnější náraz větru ${num(Number(d.gust_max), 0)} km/h (dosud ${num(Number(p.gust), 0)})`);
  if (!hits.length && !force) return null;
  return { kind: "record", key: y, title: "Nový rekord stanice", body: hits.length ? `Včera ${hits.join(", ")}` : "(ukázka) Včera nejvyšší teplota 36,9 °C (dosud 36,8)" };
}

/** Sníh přes 5 cm nebo náledí v příštích 24 h. */
function snowIce(now: number, hours: Hour[], adj: (h: Hour) => number, force = false): Alert | null {
  const next = hours.filter((h) => h.t > now && h.t <= now + 24 * 3600000);
  const snow = next.reduce((a, h) => a + h.snow, 0);
  if (snow >= 5) {
    const first = next.find((h) => h.snow > 0.2)!;
    return { kind: "snow", key: `snow:${pragueDay(first.t)}`, title: "Bude sněžit", body: `${pragueDay(first.t) === pragueDay(now) ? "Od" : "Zítra od"} ${pragueHour(first.t)} h napadne asi ${num(snow, 0)} cm sněhu` };
  }
  // náledí: mrznoucí déšť, nebo déšť a do 6 h mráz
  const fz = next.find((h) => isFreezing(h.code) && h.precip > 0);
  let ice = fz ?? null;
  if (!ice) {
    for (let i = 0; i < next.length && !ice; i++) {
      const h = next[i];
      if (h.precip >= 0.3 && adj(h) > 0 && !(h.snow > 0)) {
        const after = next.slice(i + 1, i + 7);
        if (after.some((x) => adj(x) <= -1)) ice = h;
      }
    }
  }
  if (ice) {
    return { kind: "snow", key: `ice:${pragueDay(ice.t)}`, title: "Pozor na náledí", body: `${fz ? "Mrznoucí déšť" : "Po dešti přijde mráz"} kolem ${fmtTime(ice.t)}${pragueDay(ice.t) === pragueDay(now) ? "" : " zítra"}. Chodníky a cesta budou klouzat` };
  }
  return force ? { kind: "snow", key: "preview", title: "Bude sněžit", body: "(ukázka) Od 14 h napadne asi 8 cm sněhu" } : null;
}

/** Nárazy větru od 60 km/h v příštích 24 h. */
function wind(now: number, hours: Hour[], force = false): Alert | null {
  const next = hours.filter((h) => h.t > now && h.t <= now + 24 * 3600000 && h.gust !== null);
  const peak = next.reduce<Hour | null>((a, h) => (!a || (h.gust ?? 0) > (a.gust ?? 0) ? h : a), null);
  if (!peak || ((peak.gust ?? 0) < 60 && !force)) return null;
  return { kind: "wind", key: pragueDay(peak.t), title: "Silný vítr", body: `Kolem ${fmtTime(peak.t)}${pragueDay(peak.t) === pragueDay(now) ? "" : " zítra"} nárazy až ${num(peak.gust ?? 0, 0)} km/h. Ukliď lehké věci ze zahrady` };
}

async function evaluate(st: St, force = false): Promise<Alert[]> {
  const now = Date.now();
  const out: Alert[] = [];
  const [last] = await sql`select max(obs_time) as t from meteo.observations where station_id = ${st.id}`;
  const [lastT] = await sql`
    select obs_time as t, temp_c from meteo.observations
     where station_id = ${st.id} and temp_c is not null order by obs_time desc limit 1`;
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

  const { hours, days } = await forecast(st);
  const wk = await weekly(st, now, days, force);
  if (wk) out.push(wk);
  // navázání předpovědi na poslední měření (rozdíl odezní za ~6 h), stejně jako v appce
  const fresh = lastT && now - lastTemp < 2 * 3600000;
  let off = 0;
  if (fresh) {
    const i = hours.findIndex((h) => h.t >= lastTemp);
    if (i > 0) off = Number(lastT.temp_c) - hours[i - 1].temp;
  }
  const adj = (h: Hour) => h.temp + (fresh ? off * Math.exp(-(h.t - lastTemp) / (6 * 3600000)) : 0);

  const extra = [
    morning(st, now, hours, fresh ? Number(lastT.temp_c) : null, adj, force),
    await garden(st, now, hours, days, force),
    await monthly(st, now, force),
    await record(st, now, force),
    snowIce(now, hours, adj, force),
    wind(now, hours, force),
  ];
  for (const a of extra) if (a) out.push(a);

  // ── mráz: večer (15–21 h) hlídáme noc do 10:00 dalšího dne
  const hr = pragueHour(now);
  if (hr >= 15 && hr <= 21) {
    const night = hours.filter((h) => h.t > now && h.t < now + 20 * 3600000 && (pragueHour(h.t) >= 18 || pragueHour(h.t) <= 10));
    if (night.length) {
      const min = night.reduce((a, b) => (adj(b) < adj(a) ? b : a));
      const minT = adj(min);
      const [{ m48 }] = await sql`
        select min(temp_c) as m48 from meteo.observations
         where station_id = ${st.id} and obs_time > now() - interval '48 hours'`;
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
  // jiná stanice než chalupa: vlastní klíče v logu a jméno stanice v nadpisu, kde chybí
  if (st.id !== HOME) {
    for (const a of out) {
      a.key = `${st.id}:${a.key}`;
      if (!["weekly", "morning", "monthly"].includes(a.kind)) a.title = `${st.name}: ${a.title[0].toLowerCase()}${a.title.slice(1)}`;
    }
  }
  return out;
}

const urlFor = (st: St) => (st.id === HOME ? APP_URL : `${APP_URL}?stanice=${st.slug}`);

async function send(subs: { endpoint: string; p256dh: string; auth: string }[], a: Omit<Alert, "key">, url = APP_URL) {
  const k = await vapid();
  webpush.setVapidDetails(APP_URL, k.publicKey, k.privateKey);
  let ok = 0, gone = 0;
  const payload = JSON.stringify({ title: a.title, body: a.body, url, tag: a.kind });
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
  const evaluated: string[] = [];
  const sent = [];
  for (const st of await stationList()) {
    const alerts = await evaluate(st);
    evaluated.push(...alerts.map((a) => `${a.kind}:${a.key}`));
    sent.push(...(await deliver(st, alerts)));
  }
  return { evaluated, sent };
}

async function deliver(st: St, alerts: Alert[]) {
  const sent = [];
  for (const a of alerts) {
    // zapsat dřív, než se pošle: souběžný běh nepošle totéž dvakrát
    const ins = await sql`insert into meteo.alert_log (kind, key, title, body) values (${a.kind}, ${a.key}, ${a.title}, ${a.body})
                          on conflict do nothing returning kind`;
    if (!ins.length) continue;
    for (const m of a.markers ?? []) {
      await sql`insert into meteo.alert_log (kind, key, title) values (${m.kind}, ${m.key}, ${a.title}) on conflict do nothing`;
    }
    const subs = await sql`select endpoint, p256dh, auth from meteo.push_subscriptions
                            where ${a.kind} = any(kinds) and ${st.id} = any(stations) and fails < 10`;
    sent.push({ ...a, ...(await send(subs as never, a, urlFor(st))) });
  }
  return sent;
}

async function test(endpoint: string) {
  const subs = await sql`select endpoint, p256dh, auth from meteo.push_subscriptions where endpoint = ${endpoint}`;
  if (!subs.length) return { error: "odběr nenalezen" };
  const [recent] = await sql`select count(*)::int as n from meteo.alert_log where kind = 'test' and sent_at > now() - interval '1 minute'`;
  if (recent.n > 5) return { error: "příliš mnoho zkoušek" };
  await sql`insert into meteo.alert_log (kind, key, title) values ('test', ${crypto.randomUUID()}, 'zkouška')`;
  return await send(subs as never, { kind: "sensor", title: "Upozornění fungují", body: "Takhle přijde zpráva, když bude v noci mrznout nebo silně pršet" });
}

async function previewAll(fn: (st: St) => Promise<(Alert | null)[]>) {
  const out: Record<string, unknown> = {};
  for (const st of await stationList()) {
    out[st.id] = (await fn(st)).filter((a): a is Alert => !!a).map((a) => ({ kind: a.kind, key: a.key, title: a.title, body: a.body }));
  }
  return out;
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
      : task === "preview-weekly" ? await previewAll(async (st) => [await weekly(st, Date.now(), (await forecast(st)).days, true)])
      : task === "preview" ? await previewAll((st) => evaluate(st, true))
      : { error: `neznámý task ${task}` };
    return Response.json({ task, result }, { headers: CORS });
  } catch (e) {
    console.error(e);
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500, headers: CORS });
  }
});
