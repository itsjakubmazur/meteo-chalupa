import { ChevronLeft, ChevronRight } from "../components/icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { MonthCalendar } from "../components/calendar";
import { LineChart, MonthBand, TempCurve, YearChart } from "../components/charts";
import { station } from "../lib/station";
import { ChartSkeleton, Ledger, Notice, Row, Segmented, Stripes } from "../components/ui";
import { api, type Daily, type Obs } from "../lib/data";
import { compareTemp, mean, missingTempDays, monthly } from "../lib/derive";
import {
  MONTHS, addDays, clock, dayLong, dayShort, dayStart, dayWithWeekday, daysInMonth, monthIn, num, pragueDay, temp,
} from "../lib/format";
import { prefetch, useQuery } from "../lib/hooks";

type View = "den" | "mesic" | "rok";

export default function History() {
  const [params, setParams] = useSearchParams();
  const today = pragueDay();
  const view = (params.get("v") as View) || "mesic";
  const d = params.get("d") || today;
  const showCompare = params.get("c") === "1";
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v === null ? next.delete(k) : next.set(k, v);
    setParams(next, { replace: true });
  };

  const stationQ = useQuery("station", () => api.station());
  const first = stationQ.data?.first_obs_date ?? null;

  const [y, m] = d.split("-").map(Number);
  const dir = useRef<"next" | "prev" | "none">("none");
  const step = (d0: 1 | -1) => {
    dir.current = d0 > 0 ? "next" : "prev";
    const dir1 = d0;
    let nd: string;
    if (view === "den") nd = addDays(d, dir1);
    else if (view === "mesic") {
      const mm = m + dir1;
      const ny = mm < 1 ? y - 1 : mm > 12 ? y + 1 : y;
      const nm = ((mm + 11) % 12) + 1;
      nd = `${ny}-${String(nm).padStart(2, "0")}-01`;
    } else nd = `${y + dir1}-01-01`;
    set({ d: nd > today ? today : nd });
  };
  const canNext = view === "den" ? d < today : view === "mesic" ? d.slice(0, 7) < today.slice(0, 7) : y < Number(today.slice(0, 4));
  const canPrev = !first || (view === "den" ? d > first : view === "mesic" ? d.slice(0, 7) > first.slice(0, 7) : y > Number(first.slice(0, 4)));

  const toggle = (
    <label className="toggle">
      <input type="checkbox" checked={showCompare} onChange={(e) => set({ c: e.target.checked ? "1" : null })} />
      <span className="track" aria-hidden><span className="thumb" /></span>
      <span>{view === "den" ? "Ukázat stejný den loni" : view === "mesic" ? "Ukázat stejný měsíc loni" : "Ukázat loňský rok"}</span>
    </label>
  );
  const title = view === "den" ? dayWithWeekday(d) : view === "mesic" ? `${MONTHS[m - 1]} ${y}` : String(y);

  return (
    <main className="screen history">
      <header className="screen-head">
        <h1>Historie</h1>
        <p className="muted">{station().name}</p>
      </header>
      <Segmented<View> label="Období" value={view} onChange={(v) => { dir.current = "none"; set({ v }); }}
        options={[{ value: "den", label: "Den" }, { value: "mesic", label: "Měsíc" }, { value: "rok", label: "Rok" }]} />

      <div className="pager">
        <button type="button" className="icon-btn" onClick={() => step(-1)} disabled={!canPrev} aria-label="Předchozí">
          <ChevronLeft size={22} strokeWidth={1.5} />
        </button>
        <h2 className="pager-title">{title}</h2>
        <button type="button" className="icon-btn" onClick={() => step(1)} disabled={!canNext} aria-label="Další">
          <ChevronRight size={22} strokeWidth={1.5} />
        </button>
      </div>

      <div key={`${view}:${view === "rok" ? y : view === "mesic" ? d.slice(0, 7) : d}`} className={`swap ${dir.current}`}
        onAnimationEnd={() => { dir.current = "none"; }}>
        {view === "den" && <DayView day={d} first={first} compare={showCompare} toggle={toggle} />}
        {view === "mesic" && <MonthView y={y} m={m} first={first} compare={showCompare} toggle={toggle} onPick={(day) => { dir.current = "none"; set({ v: "den", d: day }); }} />}
        {view === "rok" && <YearView y={y} first={first} compare={showCompare} toggle={toggle} onPickDay={(day) => { dir.current = "none"; set({ v: "den", d: day }); }} onPick={(mm) => { dir.current = "none"; set({ v: "mesic", d: `${y}-${String(mm).padStart(2, "0")}-01` }); }} />}
      </div>

    </main>
  );
}

function NotMeasured({ first, periodEnd }: { first: string | null; periodEnd: string }) {
  if (first && periodEnd < first) {
    return <Notice>Loni v tuhle dobu stanice ještě neměřila. Data jsou od {dayLong(first)}</Notice>;
  }
  return <Notice>Za loňské období chybí data</Notice>;
}

// ── Den ──────────────────────────────────────────────────────────────────────
function DayView({ day, first, compare, toggle }: { day: string; first: string | null; compare: boolean; toggle: ReactNode }) {
  const from = dayStart(day), to = dayStart(addDays(day, 1));
  const obsQ = useQuery(`day:${day}`, () => api.obs(new Date(from).toISOString(), new Date(to).toISOString()), [day]);
  const lastYear = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
  const lyFrom = dayStart(lastYear), lyTo = dayStart(addDays(lastYear, 1));
  const lyQ = useQuery(`day:${lastYear}`, () => (compare ? api.obs(new Date(lyFrom).toISOString(), new Date(lyTo).toISOString()) : Promise.resolve([] as Obs[])), [lastYear, compare]);
  const dailyQ = useQuery(`dd:${lastYear}:${day}`, () => api.daily(lastYear, day), [day]);

  const obs = obsQ.data ?? [];
  const shift = from - lyFrom;
  const ly = compare ? (lyQ.data ?? []).map((o) => ({ ...o, obs_time: new Date(Date.parse(o.obs_time) + shift).toISOString() })) : undefined;
  const dd = dailyQ.data?.find((x) => x.day === day);
  const lyd = dailyQ.data?.find((x) => x.day === lastYear);
  const cmpText = compareTemp(dd?.temp_avg != null && lyd?.temp_avg != null ? dd.temp_avg - lyd.temp_avg : null,
    `loni ${dayLong(lastYear, false)}`, (n) => temp(n));

  const [cur, setCur] = useState<number | null>(null);
  const cursor = { value: cur, onValue: setCur };
  useEffect(() => {
    if (!obsQ.loading) {
      const prev = addDays(day, -1);
      prefetch(`day:${prev}`, () => api.obs(new Date(dayStart(prev)).toISOString(), new Date(from).toISOString()));
    }
  }, [obsQ.loading, day, from]);

  if (!obs.length) {
    return obsQ.loading
      ? <section className="block chart-card"><ChartSkeleton text="Načítám" /></section>
      : <p className="chart-empty muted">{first && day < first ? `Stanice měří od ${dayLong(first)}` : "Pro tento den nejsou data"}</p>;
  }
  // výběr času: přesune kurzor ve všech grafech na nejbližší měření
  const times = obs.map((o) => Date.parse(o.obs_time));
  const jump = (t: number) => {
    let best = times[0];
    for (const x of times) if (Math.abs(x - t) < Math.abs(best - t)) best = x;
    setCur(best);
  };
  const hhmm = cur !== null ? clock(cur).padStart(5, "0") : "";
  const onTime = (v: string) => {
    const [h, m] = v.split(":").map(Number);
    if (Number.isFinite(h) && Number.isFinite(m)) jump(from + (h * 60 + m) * 60000);
  };
  const picks: { label: string; t: number }[] = [
    dd?.temp_min_at ? { label: "nejchladněji", t: Date.parse(dd.temp_min_at) } : null,
    dd?.temp_max_at ? { label: "nejtepleji", t: Date.parse(dd.temp_max_at) } : null,
  ].filter(Boolean) as { label: string; t: number }[];

  return (
    <>
      {cmpText && <p className="lead-note">Průměrně {cmpText}</p>}
      <div className="time-pick">
        <label>
          <span>Ukázat hodnoty v</span>
          <input type="time" step={300} value={hhmm} onChange={(e) => onTime(e.target.value)} aria-label="Čas" />
        </label>
        {picks.map((p) => (
          <button key={p.label} type="button" className={cur !== null && Math.abs(cur - p.t) < 300000 ? "chip on" : "chip"}
            onClick={() => jump(p.t)}>{p.label}</button>
        ))}
        {cur !== null && <button type="button" className="chip ghost" onClick={() => setCur(null)} aria-label="Zrušit výběr času">zrušit</button>}
      </div>
      <section className="block chart-card">
        <TempCurve obs={obs} from={from} to={to} compare={ly} height={250} cursor={cursor} title={station().rain ? "Teplota a srážky" : "Teplota"}
          label={`Teplota ${dayLong(day)}`} />
        <div className="chart-foot">{toggle}</div>
      </section>
      {compare && ly && !ly.length && !lyQ.loading && <NotMeasured first={first} periodEnd={lastYear} />}
      <section className="block chart-card">
        <LineChart obs={obs} from={from} to={to} field="humidity" unit="%" title="Vlhkost" label="Vlhkost" compare={ly} cursor={cursor} />
        <LineChart obs={obs} from={from} to={to} field="pressure_hpa" unit="hPa" title="Tlak" label="Tlak" compare={ly} cursor={cursor} />
        {station().wind && <LineChart obs={obs} from={from} to={to} field="wind_speed_kmh" unit="km/h" title="Vítr a nárazy" label="Vítr, tečky jsou nárazy" gust cursor={cursor} />}
      </section>
      {dd && (
        <Ledger>
          <Row label="Nejtepleji" value={temp(dd.temp_max)} sub={dd.temp_max_at ? `v ${clock(dd.temp_max_at)}` : undefined} />
          <Row label="Nejchladněji" value={temp(dd.temp_min)} sub={dd.temp_min_at ? `v ${clock(dd.temp_min_at)}` : undefined} />
          <Row label="Průměr" value={temp(dd.temp_avg)} />
          {station().rain && <Row label="Srážky" value={`${num(dd.precip_mm ?? 0)} mm`} />}
          {station().wind && <Row label="Nejsilnější náraz" value={`${num(dd.gust_max, 0)} km/h`} />}
        </Ledger>
      )}
    </>
  );
}

// ── Měsíc ────────────────────────────────────────────────────────────────────
function MonthView({ y, m, first, compare, toggle, onPick }: { y: number; m: number; first: string | null; compare: boolean; toggle: ReactNode; onPick: (d: string) => void }) {
  const mm = String(m).padStart(2, "0");
  const yearQ = useQuery(`year:${y}`, () => api.daily(`${y}-01-01`, `${y}-12-31`), [y]);
  const lyQ = useQuery(`month:${y - 1}-${mm}`, () => api.daily(`${y - 1}-${mm}-01`, `${y - 1}-${mm}-${daysInMonth(y - 1, m)}`), [y, m]);
  const from = `${y}-${mm}-01`, to = `${y}-${mm}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const month = (yearQ.data ?? []).filter((d) => d.day >= from && d.day <= to);
  const ly = lyQ.data ?? [];

  useEffect(() => {
    if (!yearQ.loading && m === 1) prefetch(`year:${y - 1}`, () => api.daily(`${y - 1}-01-01`, `${y - 1}-12-31`));
  }, [yearQ.loading, y, m]);

  const hottest = pick(month, (d) => d.temp_max, 1);
  const coldest = pick(month, (d) => d.temp_min, -1);
  const rain = month.reduce((a, d) => a + (d.precip_mm ?? 0), 0);
  const summer = month.filter((d) => (d.temp_max ?? -99) >= 25).length;
  const frost = month.filter((d) => (d.temp_min ?? 99) < 0).length;
  const gap = missingTempDays(month);
  // srovnání jen ze dnů, které čidlo změřilo v obou letech (jinak výpadky srovnání zkreslí)
  const lyBy = new Map(ly.map((d) => [d.day.slice(8), d.temp_avg]));
  const pairs = month.filter((d) => d.temp_avg !== null && lyBy.get(d.day.slice(8)) != null);
  const measured = month.filter((d) => d.temp_avg !== null).length;
  const diff = pairs.length >= 7
    ? (mean(pairs.map((d) => d.temp_avg)) ?? 0) - (mean(pairs.map((d) => lyBy.get(d.day.slice(8)) ?? null)) ?? 0)
    : null;
  const partial = diff !== null && pairs.length < measured;
  const winter = m <= 4 || m >= 10, summerSeason = m >= 5 && m <= 9;
  const cmpText = compareTemp(diff, `loni ${monthIn(m)}`, (n) => temp(n));

  return (
    <>
      {month.length > 0 && cmpText && (
        <div className="lead-note">
          <p>Průměrně {cmpText}</p>
          {partial && <p className="lead-sub">Porovnáno {pairs.length} dní, které čidlo změřilo v obou letech</p>}
        </div>
      )}
      {month.length > 0 && <MonthCalendar y={y} m={m} daily={month} today={pragueDay()} onPick={onPick} />}
      {month.length ? (
        <section className="block chart-card side-chart">
          <MonthBand days={days} daily={month} compare={compare ? ly : undefined} onPick={onPick}
            title={station().rain ? "Nejnižší a nejvyšší teplota dne, srážky" : "Nejnižší a nejvyšší teplota dne"}
            label={`Denní minima a maxima, ${MONTHS[m - 1]} ${y}`} />
          <div className="chart-foot">{toggle}</div>
        </section>
      ) : (
        yearQ.loading
          ? <section className="block chart-card"><ChartSkeleton text="Načítám" /></section>
          : <p className="chart-empty muted">{first && to < first ? `Stanice měří od ${dayLong(first)}` : "Pro tento měsíc nejsou data"}</p>
      )}
      {compare && !ly.length && !lyQ.loading && <NotMeasured first={first} periodEnd={`${y - 1}-${mm}-28`} />}
      {month.length > 0 && (
        <Ledger>
          {hottest && <Row label="Nejtepleji" value={temp(hottest.temp_max)} sub={dayShort(hottest.day)} onClick={() => onPick(hottest.day)} />}
          {coldest && <Row label="Nejchladněji" value={temp(coldest.temp_min)} sub={dayShort(coldest.day)} onClick={() => onPick(coldest.day)} />}
          {station().rain && <Row label="Srážky celkem" value={`${num(rain)} mm`} />}
          {(summer > 0 || summerSeason) && <Row label="Letní dny" value={String(summer)} sub="maximum aspoň 25 °C" />}
          {(frost > 0 || winter) && <Row label="Mrazové dny" value={String(frost)} sub="minimum pod 0 °C" />}
        </Ledger>
      )}
      {gap > 0 && (
        <p className="compare-note muted">Venkovní čidlo nevysílalo {gap === 1 ? "1 den" : gap < 5 ? `${gap} dny` : `${gap} dní`}, {station().rain ? "teplota a srážky" : "teplota"} za ně chybí</p>
      )}
    </>
  );
}

function pick(rows: Daily[], f: (d: Daily) => number | null, dir: 1 | -1): Daily | null {
  let best: Daily | null = null;
  for (const r of rows) {
    const v = f(r);
    if (v === null) continue;
    if (!best || v * dir > (f(best) as number) * dir) best = r;
  }
  return best;
}

// ── Rok ──────────────────────────────────────────────────────────────────────
function YearView({ y, first, compare, toggle, onPick, onPickDay }: { y: number; first: string | null; compare: boolean; toggle: ReactNode; onPick: (m: number) => void; onPickDay: (d: string) => void }) {
  const yearQ = useQuery(`year:${y}`, () => api.daily(`${y}-01-01`, `${y}-12-31`), [y]);
  const lyQ = useQuery(`year:${y - 1}`, () => (compare ? api.daily(`${y - 1}-01-01`, `${y - 1}-12-31`) : Promise.resolve([] as Daily[])), [y, compare]);
  const rows = yearQ.data ?? [];
  const months = monthly(rows);
  const lyRows = lyQ.data ?? [];
  const lyMonths = monthly(lyRows).filter((x) => x.days > 0);
  useEffect(() => {
    if (!yearQ.loading) prefetch(`year:${y - 1}`, () => api.daily(`${y - 1}-01-01`, `${y - 1}-12-31`));
  }, [yearQ.loading, y]);
  const hottest = pick(rows, (d) => d.temp_max, 1);
  const coldest = pick(rows, (d) => d.temp_min, -1);
  const rain = rows.reduce((a, d) => a + (d.precip_mm ?? 0), 0);

  return (
    <>
      <section className="block card stripes-card">
        <h3 className="card-title">Každý den roku podle teploty</h3>
        <Stripes from={`${y}-01-01`} to={`${y}-12-31`} daily={rows} height={36} legend={["leden", "prosinec"]}
          label={`Průměrné teploty roku ${y}`} onPick={onPickDay} />
      </section>
      {rows.length ? (
        <section className="block chart-card side-chart">
          <YearChart months={months} compare={compare ? lyMonths : undefined} onPick={onPick}
            title={station().rain ? "Průměrné teploty a srážky po měsících" : "Průměrné teploty po měsících"}
            label={`Měsíční průměry a úhrny srážek, rok ${y}`} />
          <div className="chart-foot">{toggle}</div>
        </section>
      ) : (
        yearQ.loading
          ? <section className="block chart-card"><ChartSkeleton text="Načítám" /></section>
          : <p className="chart-empty muted">Pro tento rok nejsou data</p>
      )}
      {compare && !lyRows.length && !lyQ.loading && <NotMeasured first={first} periodEnd={`${y - 1}-12-31`} />}
      {rows.length > 0 && (
        <Ledger>
          {hottest && <Row label="Nejtepleji" value={temp(hottest.temp_max)} sub={dayLong(hottest.day)} />}
          {coldest && <Row label="Nejchladněji" value={temp(coldest.temp_min)} sub={dayLong(coldest.day)} />}
          {station().rain && <Row label="Srážky celkem" value={`${num(rain, 0)} mm`} />}
          <Row label="Dní s měřením" value={String(rows.length - missingTempDays(rows))} sub={first && first.startsWith(String(y)) ? `od ${dayLong(first)}` : undefined} />
        </Ledger>
      )}
    </>
  );
}
