import { useNavigate } from "react-router-dom";
import { TempCurve } from "../components/charts";
import { AlertsCard } from "../components/alerts";
import { DayList, HourStrip, summary } from "../components/forecast";
import { anchored, fetchForecast } from "../lib/forecast";
import { ChartSkeleton, Ledger, Notice, Row, Stripes, WindArrow } from "../components/ui";
import { api } from "../lib/data";
import { feelsLike, todayExtremes, todayPrecip, valueAgo } from "../lib/derive";
import { addDays, ago, clock, dayLong, dayStart, num, pragueDay, temp, windDir } from "../lib/format";
import { useNow, useQuery, useTween } from "../lib/hooks";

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

  // předpověď: obnovuje se po půlhodinách
  const fcSlot = Math.floor(now / 1800000);
  const fcQ = useQuery(`fc:${fcSlot}`, fetchForecast, [fcSlot]);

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

  const diff = lastT?.temp_c != null && hourAgo != null ? lastT.temp_c - hourAgo : null;
  const diffText = diff === null ? null
    : Math.abs(diff) < 0.05 ? "za hodinu beze změny"
    : `za hodinu o ${num(Math.abs(diff))} °C ${diff > 0 ? "tepleji" : "chladněji"}`;

  const pTrend = last?.pressure_hpa != null && p3h != null ? last.pressure_hpa - p3h : null;
  const pArrow = pTrend === null ? "" : pTrend > 0.5 ? "↗" : pTrend < -0.5 ? "↘" : "→";
  const pTrendText = pTrend === null ? undefined
    : Math.abs(pTrend) <= 0.5 ? "za 3 h beze změny"
    : `za 3 h ${pTrend > 0 ? "stoupl" : "klesl"} o ${num(Math.abs(pTrend))} hPa`;

  const hasUv = obs.some((o) => o.uv !== null && o.uv > 0);

  return (
    <main className="screen now">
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
        <p className="big-temp">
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
            dnes {min ? <>{num(min.v)} <span className="at">({clock(min.at)})</span></> : "–"} až{" "}
            {max ? <>{temp(max.v)} <span className="at">({clock(max.at)})</span></> : "–"}
          </p>
        )}
        {fcText && <p className="hero-line fc-line">{fcText}</p>}
      </section>}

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
          <HourStrip hours={fcHours} now={now} />
          <DayList days={fcQ.data.days} today={today} nowTemp={lastT?.temp_c ?? null} />
          <p className="fc-source">Model Open-Meteo pro Vendryni, upravený podle měření stanice</p>
        </section>
      )}
      {fcQ.error && !fcQ.data && <Notice>Předpověď se teď nepodařilo načíst</Notice>}

      <section className="block" aria-label="Posledních 30 dní">
        <Stripes from={stripeFrom} to={today} daily={dailyQ.data ?? []} label="Průměrná teplota posledních 30 dní"
          legend={["před 30 dny", "dnes"]} onPick={(d) => nav(`/historie?v=den&d=${d}`)} />
      </section>


      {last && (
        <Ledger>
          <Row label="Vlhkost" value={`${num(last.humidity, 0)} %`} />
          <Row label="Tlak" value={<>{num(last.pressure_hpa, 0)} hPa <span className="arrow" aria-hidden>{pArrow}</span></>} sub={pTrendText} />
          <Row label="Vítr" value={<>{num(last.wind_speed_kmh, 0)} km/h {windDir(last.wind_dir_deg)} <WindArrow deg={last.wind_dir_deg} /></>}
            sub={last.wind_gust_kmh != null ? `nárazy ${num(last.wind_gust_kmh, 0)} km/h` : undefined} />
          <Row label="Srážky dnes" value={rainToday ? `${num(rainToday)} mm` : "bez srážek"}
            sub={last.precip_rate_mm && last.precip_rate_mm > 0 ? `právě prší ${num(last.precip_rate_mm)} mm/h` : undefined} />
          {hasUv && <Row label="UV index" value={num(last.uv, 0)} />}
        </Ledger>
      )}

      <AlertsCard />
    </main>
  );
}
