import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Ledger, Row, Stripes } from "../components/ui";
import { api, type ClimateRow, type RecordKind, type RecordRow } from "../lib/data";
import { MONTHS, dayLong, num, pragueDay } from "../lib/format";
import { useQuery } from "../lib/hooks";
import { HeatingCard } from "../components/heating";
import { moments } from "../lib/insights";

const LABELS: Record<RecordKind, string> = {
  temp_max: "Nejtepleji",
  temp_min: "Nejchladněji",
  precip_day: "Nejvíc srážek za den",
  gust_max: "Nejsilnější náraz větru",
  pressure_max: "Nejvyšší tlak",
  pressure_min: "Nejnižší tlak",
};
const ORDER: RecordKind[] = ["temp_max", "temp_min", "precip_day", "gust_max", "pressure_max", "pressure_min"];

function fmt(r: RecordRow) {
  switch (r.kind) {
    case "temp_max":
    case "temp_min": return `${num(r.value)} °C`;
    case "precip_day": return `${num(r.value)} mm`;
    case "gust_max": return `${num(r.value, 0)} km/h`;
    default: return `${num(r.value, 0)} hPa`;
  }
}

export default function Records() {
  const nav = useNavigate();
  const today = pragueDay();
  const [month, setMonth] = useState(Number(today.slice(5, 7)));
  const stationQ = useQuery("station", () => api.station());
  const allQ = useQuery("rec-all", () => api.recordsAll());
  const monQ = useQuery("rec-month", () => api.recordsByMonth());
  const climQ = useQuery("climate", () => api.climate());
  const first = stationQ.data?.first_obs_date ?? null;
  const dailyQ = useQuery(`daily-all:${today}`, () => api.daily(first ?? "2025-01-01", today), [first]);

  const openDay = (day: string) => nav(`/historie?v=den&d=${day}`);
  const list = (rows: RecordRow[]) =>
    ORDER.map((k) => rows.find((r) => r.kind === k)).filter((r): r is RecordRow => !!r);

  const years = groupYears(climQ.data ?? []);
  const monthRows = list((monQ.data ?? []).filter((r) => r.month === month));
  const availableMonths = [...new Set((monQ.data ?? []).map((r) => r.month!))].sort((a, b) => a - b);

  return (
    <main className="screen records">
      <header className="screen-head">
        <h1>Rekordy</h1>
        {first && <p className="muted">Od {dayLong(first)}</p>}
      </header>

      <HeatingCard daily={dailyQ.data ?? []} today={today} />

      <section className="block">
        <h2 className="section-title">Okamžiky stanice</h2>
        {allQ.data?.length && dailyQ.data ? (
          <ol className="timeline">
            {moments(dailyQ.data, allQ.data).map((mo, i) => (
              <li key={`${mo.kind}${mo.day}`} className={`tl-item ${mo.kind}`} style={{ animationDelay: `${i * 50}ms` }}>
                <button type="button" onClick={() => openDay(mo.day)}>
                  <span className="tl-dot" aria-hidden />
                  <span className="tl-date">{dayLong(mo.day)}</span>
                  <span className="tl-title">{mo.title}</span>
                  <span className="tl-value">{mo.value}</span>
                  {mo.note && <span className="tl-note">{mo.note}</span>}
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted">{allQ.loading || dailyQ.loading ? "Načítám" : "Rekordy se ukážou, až budou první celé dny"}</p>
        )}
      </section>

      <section className="block">
        <div className="section-row">
          <h2 className="section-title">Podle měsíců</h2>
          <label className="select">
            <span className="sr-only">Měsíc</span>
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTHS.map((name, i) => (
                <option key={name} value={i + 1} disabled={availableMonths.length > 0 && !availableMonths.includes(i + 1)}>{name}</option>
              ))}
            </select>
          </label>
        </div>
        {monthRows.length ? (
          <Ledger>
            {monthRows.map((r) => (
              <Row key={r.kind} label={LABELS[r.kind]} value={fmt(r)} sub={<span className="date-link">{dayLong(r.day)}</span>}
                onClick={() => openDay(r.day)} />
            ))}
          </Ledger>
        ) : (
          <p className="muted">Pro {MONTHS[month - 1]} zatím nejsou data</p>
        )}
      </section>

      <section className="block">
        <h2 className="section-title">Roky</h2>
        {years.map((yr) => (
          <article key={yr.year} className="year-block">
            <h3 className="year-title">{yr.year}</h3>
            <Stripes from={`${yr.year}-01-01`} to={`${yr.year}-12-31`} daily={dailyQ.data ?? []} height={32}
              legend={["leden", "prosinec"]} label={`Průměrné teploty roku ${yr.year}`} onPick={openDay} />
            <dl className="counts">
              <Count label="letní dny" n={yr.summer_days} hint="max ≥ 25 °C" />
              <Count label="tropické dny" n={yr.tropical_days} hint="max ≥ 30 °C" />
              <Count label="tropické noci" n={yr.tropical_nights} hint="min ≥ 20 °C" />
              <Count label="mrazové dny" n={yr.frost_days} hint="min < 0 °C" />
              <Count label="ledové dny" n={yr.ice_days} hint="max < 0 °C" />
              <Count label="dny se srážkami" n={yr.precip_days} hint="≥ 1 mm" />
            </dl>
            <p className="muted small">Změřeno {yr.days_measured} dní</p>
          </article>
        ))}
      </section>
    </main>
  );
}

function Count({ label, n, hint }: { label: string; n: number; hint: string }) {
  return (
    <div className="count">
      <dt>{label}<span className="hint">{hint}</span></dt>
      <dd>{n}</dd>
    </div>
  );
}

function groupYears(rows: ClimateRow[]) {
  const map = new Map<number, Omit<ClimateRow, "month">>();
  for (const r of rows) {
    const a = map.get(r.year) ?? { year: r.year, summer_days: 0, tropical_days: 0, tropical_nights: 0, frost_days: 0, ice_days: 0, precip_days: 0, days_measured: 0 };
    a.summer_days += r.summer_days; a.tropical_days += r.tropical_days; a.tropical_nights += r.tropical_nights;
    a.frost_days += r.frost_days; a.ice_days += r.ice_days; a.precip_days += r.precip_days; a.days_measured += r.days_measured;
    map.set(r.year, a);
  }
  return [...map.values()].sort((a, b) => b.year - a.year);
}
