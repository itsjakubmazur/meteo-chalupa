import { useNavigate } from "react-router-dom";
import { TempCurve } from "../components/charts";
import { AlertsCard } from "../components/alerts";
import { Barometer, Hygrometer, RainGauge, WindRose } from "../components/gauges";
import { Sky } from "../components/sky";
import { SunMoon } from "../components/sunmoon";
import { Radar } from "../components/radar";
import { DayList, summary } from "../components/forecast";
import { anchored, fetchForecast } from "../lib/forecast";
import { ChartSkeleton, Notice, Stripes } from "../components/ui";
import { api } from "../lib/data";
import { feelsLike, todayExtremes, todayPrecip, valueAgo } from "../lib/derive";
import { tempColor } from "../lib/tempScale";
import { addDays, ago, clock, dayLong, dayStart, num, pragueDay, temp } from "../lib/format";
import { useNow, useQuery, useTween } from "../lib/hooks";

/** „v 8:14“, „ve 3:09“: před dvojkou, trojkou, čtyřkou a 12–14 se říká „ve“ */
function at(t: string | number) {
  const c = clock(t);
  const h = Number(c.split(":")[0]);
  return `${[2, 3, 4, 12, 13, 14].includes(h) ? "ve" : "v"} ${c}`;
}

export default function Now() {
  const now = useNow(30000);
  const nav = useNavigate();
  // posledních 24 h; klíč se mění po 5 min, aby se okno posouvalo
  const slot = Math.floor(now / 300000) * 300000;
  const from = slot - 24 * 3600000;
  const obsQ = useQuery(`obs24:${slot}`, () => api.obs(new Date(from).toISOString(), new Date(slot + 300000).toISOString()), [slot]);
  const today = pragueDay(now);
  const stripeFrom = addDays(today, -29);
  const dailyQ = useQuery(`daily30:${today}`, () => api.daily(stripeFrom, today), [today]);
  // loni ve stejnou dobu (±20 min) a tentýž den v předchozích letech
  const lyDay = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const lyT = dayStart(lyDay) + (now - dayStart(today));
  const lyQ = useQuery(`lynow:${slot}`, () => api.obs(new Date(lyT - 1200000).toISOString(), new Date(lyT + 1200000).toISOString()), [slot]);
  const pastDaysQ = useQuery(`thisday:${today}`, async () => {
    const out = [];
    for (let y = Number(today.slice(0, 4)) - 1; y >= 2025; y--) {
      const d = `${y}${today.slice(4)}`;
      const r = await api.daily(d, d);
      if (r[0]) out.push(r[0]);
    }
    return out;
  }, [today]);

  // předpověď: obnovuje se po půlhodinách
  const fcSlot = Math.floor(now / 1800000);
  const fcQ = useQuery(`fc2:${fcSlot}`, fetchForecast, [fcSlot]);

  const obs = obsQ.data ?? [];
  const last = obs.at(-1) ?? null;
  // poslední měření s teplotou (venkovní čidlo může vypadnout, tlak chodí dál)
  const lastT = [...obs].reverse().find((o) => o.temp_c !== null) ?? null;
  const tNow = useTween(lastT?.temp_c ?? null);
  const hourAgo = valueAgo(obs, 60, "temp_c");
  const p3h = valueAgo(obs, 180, "pressure_hpa");
  const { min, max } = todayExtremes(obs);
  const rainToday = todayPrecip(obs);
  const feels = last ? feelsLike(last) : null;
  const ageMin = last ? (now - Date.parse(last.obs_time)) / 60000 : null;
  const offline = ageMin !== null && ageMin > 40;
  // stanice posílá, ale venkovní čidlo ne: typicky vybité baterie
  const sensorGap = !offline && last && (!lastT || now - Date.parse(lastT.obs_time) > 3 * 3600000);

  const fcHours = fcQ.data ? anchored(fcQ.data.hours, lastT ? { t: Date.parse(lastT.obs_time), temp: lastT.temp_c! } : null) : [];
  const fcText = fcHours.length ? summary(fcHours, now) : null;
  const curH = fcHours.find((h) => h.t <= now && h.t + 3600000 > now) ?? null;
  const code = curH?.code ?? -1;
  const rainingNow = !offline && (last?.precip_rate_mm ?? 0) > 0;
  const skyWeather = {
    cloud: curH?.cloud ?? null,
    rain: rainingNow || (curH !== null && curH.precip >= 0.2 && (code >= 51 && code <= 67 || code >= 80 && code <= 82 || code >= 95)),
    snow: curH !== null && (curH.snow > 0 || (code >= 71 && code <= 77) || code === 85 || code === 86),
    fog: code === 45 || code === 48,
    storm: code >= 95,
  };

  const diff = lastT?.temp_c != null && hourAgo != null ? lastT.temp_c - hourAgo : null;
  const diffText = diff === null ? null
    : Math.abs(diff) < 0.05 ? "za hodinu beze změny"
    : `za hodinu o ${num(Math.abs(diff))} °C ${diff > 0 ? "tepleji" : "chladněji"}`;

  const lyObs = (lyQ.data ?? []).filter((o) => o.temp_c !== null)
    .sort((a, b) => Math.abs(Date.parse(a.obs_time) - lyT) - Math.abs(Date.parse(b.obs_time) - lyT))[0] ?? null;
  const lyDiff = lyObs && lastT?.temp_c != null ? lastT.temp_c - lyObs.temp_c! : null;
  const lyText = lyObs ? `loni touto dobou ${temp(lyObs.temp_c)}${lyDiff === null ? "" : Math.abs(lyDiff) < 0.5 ? ", skoro stejně" : `, teď o ${num(Math.abs(lyDiff))} °C ${lyDiff > 0 ? "tepleji" : "chladněji"}`}` : null;

  const week = dailyQ.data
    ? dailyQ.data.filter((d) => d.day >= addDays(today, -6) && d.day < today).reduce((a, d) => a + (d.precip_mm ?? 0), 0) + (rainToday ?? 0)
    : null;

  const hasUv = obs.some((o) => o.uv !== null && o.uv > 0);

  return (
    <main className="screen now">
      <Sky now={now} weather={skyWeather} />
      <header className="now-head">
        <h1>Chalupa</h1>
        <p className="updated" aria-live="polite">
          {last ? (offline ? null : <>Aktualizováno<br />{ago(last.obs_time, now)}</>) : obsQ.loading ? "Načítám" : null}
        </p>
      </header>

      {offline && last && (
        <Notice tone="offline">
          Poslední data jsou z {Date.parse(last.obs_time) < dayStart(today) ? `${dayLong(pragueDay(Date.parse(last.obs_time)))} ${clock(last.obs_time)}` : clock(last.obs_time)}
        </Notice>
      )}
      {sensorGap && (
        <Notice tone="offline">
          Venkovní čidlo neposílá teplotu {lastT ? `od ${Date.parse(lastT.obs_time) < dayStart(today) ? `${dayLong(pragueDay(Date.parse(lastT.obs_time)))} ` : ""}${clock(lastT.obs_time)}` : "celý den"}.
          Nejspíš má vybité baterie, tlak stanice měří dál
        </Notice>
      )}
      {obsQ.stale && obsQ.fetchedAt && (
        <Notice>Offline – data z {clock(obsQ.fetchedAt)}</Notice>
      )}
      {obsQ.error && !obsQ.data && <Notice tone="offline">Data se nepodařilo načíst. {obsQ.error}</Notice>}

      {!last && !obsQ.loading && !obsQ.error && (
        <Notice>Stanice zatím neposlala žádná data. Jakmile přijde první měření, ukáže se tady</Notice>
      )}

      {(last || obsQ.loading) && <section className="hero" aria-label="Aktuální teplota">
        <p className="big-temp" style={tNow !== null ? { color: `color-mix(in oklab, ${tempColor(tNow)} 55%, var(--ink))` } : undefined}>
          {tNow === null ? <span className="ph" aria-label="Načítám" /> : num(tNow)}<span className="unit">°C</span>
        </p>
        {lastT && (
          <p className="hero-line">
            pocitově {temp(lastT === last ? feels : lastT.temp_c)}
            {diffText && <span className="trend"><span aria-hidden>{diff === null || Math.abs(diff) < 0.05 ? "→" : diff > 0 ? "↗" : "↘"}</span> {diffText}</span>}
          </p>
        )}
        {(min || max) && (
          <p className="hero-line">
            {min && <span className="nowrap">dnes nejméně {temp(min.v)} <span className="at">{at(min.at)}</span>{max ? "," : ""}</span>}{" "}
            {max && <span className="nowrap">{min ? "" : "dnes "}nejvíc {temp(max.v)} <span className="at">{at(max.at)}</span></span>}
          </p>
        )}
        {lyText && <p className="hero-line ly-line">{lyText}</p>}
        {fcText && <p className="hero-line fc-line">{fcText}</p>}
      </section>}

      {last && (
        <section className="gauges" aria-label="Přístroje">
          <Barometer p={last.pressure_hpa} p3h={p3h} />
          <WindRose speed={last.wind_speed_kmh} gust={last.wind_gust_kmh} dir={last.wind_dir_deg} />
          <Hygrometer rh={last.humidity} dew={last.dewpoint_c} />
          <RainGauge today={rainToday ?? 0} week={week} rate={offline ? null : last.precip_rate_mm} />
        </section>
      )}
      {hasUv && last && <p className="muted">UV index {num(last.uv, 0)}</p>}

      <section className="block chart-card" aria-label="Teplota a srážky za 24 hodin">
        {obs.length > 1 ? (
          <TempCurve obs={obs.filter((o) => Date.parse(o.obs_time) >= slot - 18 * 3600000)}
            from={slot - 18 * 3600000} to={slot + 12 * 3600000} live forecast={fcHours} refTime={now}
            title={fcHours.length ? "Teplota a předpověď na 12 hodin" : "Posledních 18 hodin"}
            label="Teplota za posledních 18 hodin a předpověď na 12 hodin, pod ní srážky po hodinách" />
        ) : (
          <ChartSkeleton text={obsQ.loading ? "Načítám" : "Za posledních 24 hodin nejsou žádná data"} />
        )}
      </section>

      {fcQ.data && (
        <section className="block chart-card forecast-card" aria-label="Předpověď">
          <div className="chart-head"><h3 className="chart-title">Předpověď</h3></div>
          <DayList days={fcQ.data.days} today={today} nowTemp={lastT?.temp_c ?? null} />
          <p className="fc-source">Model Open-Meteo pro Vendryni, upravený podle měření stanice</p>
        </section>
      )}
      {fcQ.error && !fcQ.data && <Notice>Předpověď se teď nepodařilo načíst</Notice>}

      <Radar />
      <SunMoon now={now} />

      {(pastDaysQ.data?.length ?? 0) > 0 && (
        <section className="block card thisday" aria-label="Tento den v minulých letech">
          <h3 className="card-title">{dayLong(today, false)} {pastDaysQ.data!.length === 1 ? "loni" : "v minulých letech"}</h3>
          {pastDaysQ.data!.map((d) => (
            <button key={d.day} type="button" className="thisday-row" onClick={() => nav(`/historie?v=den&d=${d.day}`)}>
              <span className="td-year">{d.day.slice(0, 4)}</span>
              <span className="td-range">
                {d.temp_max !== null ? <>
                  <span className="td-dot" style={{ background: tempColor(d.temp_min) }} />{num(d.temp_min)} až {temp(d.temp_max)}
                  <span className="td-dot" style={{ background: tempColor(d.temp_max) }} />
                </> : <span className="muted">teplota chybí</span>}
              </span>
              <span className="td-rain">{(d.precip_mm ?? 0) >= 0.1 ? `${num(d.precip_mm)} mm` : "sucho"}</span>
              <span className="td-go" aria-hidden>›</span>
            </button>
          ))}
        </section>
      )}

      <section className="block card stripes-card" aria-label="Posledních 30 dní">
        <h3 className="card-title">Posledních 30 dní</h3>
        <Stripes from={stripeFrom} to={today} daily={dailyQ.data ?? []} label="Průměrná teplota posledních 30 dní"
          legend={[dayLong(stripeFrom, false), "dnes"]} onPick={(d) => nav(`/historie?v=den&d=${d}`)} />
      </section>



      <AlertsCard />
    </main>
  );
}
