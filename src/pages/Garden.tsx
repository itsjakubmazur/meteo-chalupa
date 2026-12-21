// Zahrada: co teď sázet a dělat podle předpovědi, voda, půda a mrazy.
import { Check, Droplet, Snowflake, Sprout, SunIcon } from "../components/icons";
import { api } from "../lib/data";
import { fetchForecast } from "../lib/forecast";
import { addDays, dayLong, num, pragueDay } from "../lib/format";
import { type CropStatus, type Tip, evaluateCrops, gardenTips, rainSum, soilByDay } from "../lib/garden";
import { useNow, useQuery } from "../lib/hooks";
import { frostDates } from "../lib/insights";
import { Navigate, useNavigate } from "react-router-dom";
import { station } from "../lib/station";

const TIP_ICON = { frost: Snowflake, snow: Snowflake, water: Droplet, sun: SunIcon, ok: Check };
const dl = (d: string) => `${Number(d.slice(8))}. ${Number(d.slice(5, 7))}.`;
/** Kdy přijde na řadu: do měsíce ve dnech, dál podle měsíce („začátkem února“). */
function when(today: string, inDays: number) {
  if (inDays <= 31) return `za ${inDays} ${plural(inDays, "den", "dny", "dní")}`;
  const d = new Date(Date.parse(today) + inDays * 86400000);
  const day = d.getUTCDate(), m = d.getUTCMonth();
  const part = day <= 10 ? "začátkem" : day <= 20 ? "v polovině" : "koncem";
  const GEN = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];
  return part === "v polovině" ? `v polovině ${GEN[m]}` : `${part} ${GEN[m]}`;
}
const plural = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

export default function Garden() {
  // zahradní kalendář je pro chalupu; u jiné stanice záložka není
  if (!station().garden) return <Navigate to="/" replace />;
  return <GardenPage />;
}

function GardenPage() {
  const now = useNow(60000);
  const nav = useNavigate();
  const today = pragueDay(now);
  const fcSlot = Math.floor(now / 1800000);
  const fcQ = useQuery(`fc2:${fcSlot}`, fetchForecast, [fcSlot]);
  const allQ = useQuery(`daily-all:${today}`, () => api.daily("2025-01-01", today), [today]);
  const daily = allQ.data ?? [];

  const rain7 = rainSum(daily, today, 7), rain30 = rainSum(daily, today, 30);
  const ly = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
  const lyRain30 = rainSum(daily, ly(today), 30);

  const crops = fcQ.data ? evaluateCrops(today, fcQ.data.days, fcQ.data.hours) : [];
  const tips: Tip[] = fcQ.data ? gardenTips(today, fcQ.data.days, rain7) : [];
  const soil = fcQ.data ? soilByDay(fcQ.data.hours) : new Map<string, number>();
  const soilNow = soil.get(today) ?? null, soilWeek = soil.get(addDays(today, 7)) ?? null;

  const years = [...new Set(daily.map((d) => Number(d.day.slice(0, 4))))].sort((a, b) => b - a);
  const active = crops.filter((c) => c.kind !== "upcoming");
  const upcoming = crops.filter((c) => c.kind === "upcoming") as Extract<CropStatus, { kind: "upcoming" }>[];

  return (
    <main className="screen garden">
      <header className="screen-head">
        <h1>Zahrada</h1>
        <p className="muted">Podle předpovědi na 16 dní a měření stanice</p>
      </header>

      {tips.length > 0 && (
        <section className="block tips" aria-label="Na co se chystat">
          {tips.map((t, i) => {
            const I = TIP_ICON[t.icon];
            return (
              <article key={i} className={`tip ${t.icon}`} style={{ animationDelay: `${i * 70}ms` }}>
                <span className="tip-icon" aria-hidden><I size={22} strokeWidth={1.7} /></span>
                <div><h3>{t.title}</h3><p>{t.text}</p></div>
              </article>
            );
          })}
        </section>
      )}

      <section className="block card crops">
        <h2 className="card-title">Co teď sázet a dělat</h2>
        {!fcQ.data && <p className="muted">{fcQ.loading ? "Načítám předpověď" : "Předpověď se nepodařilo načíst"}</p>}
        {fcQ.data && active.length === 0 && (
          <p className="crops-empty">Teď je na zahradě klid. Tohle přijde na řadu jako další</p>
        )}
        <ul className="crop-list">
          {active.map((c, i) => (
            <li key={c.crop.name + c.crop.action} className={`crop ${c.kind}`} style={{ animationDelay: `${i * 50}ms` }}>
              <span className="crop-dot" aria-hidden />
              <div className="crop-body">
                <p className="crop-name">{c.crop.name} <span className="crop-action">{c.crop.action}</span></p>
                <p className="crop-status">
                  {c.kind === "now" && <>Teď je vhodná doba{c.endsIn <= 10 ? `, ještě ${c.endsIn} ${plural(c.endsIn, "den", "dny", "dní")}` : ""}</>}
                  {c.kind === "soon" && <>Asi od {dl(c.day)}</>}
                  {c.kind === "wait" && <>Ještě počkat: {c.reason}</>}
                </p>
                {c.crop.note && <p className="crop-note">{c.crop.note}</p>}
              </div>
            </li>
          ))}
        </ul>
        {upcoming.length > 0 && active.length > 0 && <h3 className="upcoming-title">Brzy</h3>}
        {upcoming.length > 0 && (
          <ul className="crop-list upcoming">
            {upcoming.slice(0, active.length ? 4 : 3).map((c) => (
              <li key={c.crop.name + c.crop.action} className="crop upcoming">
                <span className="crop-dot" aria-hidden />
                <div className="crop-body">
                  <p className="crop-name">{c.crop.name} <span className="crop-action">{c.crop.action}</span></p>
                  <p className="crop-status">{when(today, c.inDays)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="garden-grid">
        <div className="card mini">
          <h3 className="card-title"><Droplet size={16} /> Voda</h3>
          <p className="mini-big">{rain7 === null ? "–" : `${num(rain7, rain7 >= 10 ? 0 : 1)} mm`}</p>
          <p className="muted">za 7 dní</p>
          {rain30 !== null && (
            <p className="mini-sub">Za 30 dní {num(rain30, 0)} mm{lyRain30 !== null ? `, loni ${num(lyRain30, 0)} mm` : ""}</p>
          )}
        </div>
        <div className="card mini">
          <h3 className="card-title"><Sprout size={16} /> Půda</h3>
          <p className="mini-big">{soilNow === null ? "–" : `${num(soilNow)} °C`}</p>
          <p className="muted">6 cm pod zemí</p>
          {soilWeek !== null && soilNow !== null && (
            <p className="mini-sub">{soilWeek > soilNow + 0.5 ? "Ohřívá se" : soilWeek < soilNow - 0.5 ? "Chladne" : "Drží se"}, za týden asi {num(soilWeek)} °C</p>
          )}
        </div>
      </section>

      {years.length > 0 && (
        <section className="block card frosts">
          <h2 className="card-title">Mrazy</h2>
          <p className="muted">Kdy teploměr na chalupě naposled a poprvé klesl pod 0 °C</p>
          {years.map((y) => {
            const f = frostDates(daily, y);
            const free = f.spring && f.autumn ? Math.round((Date.parse(f.autumn.day) - Date.parse(f.spring.day)) / 86400000) - 1 : null;
            if (!f.spring && !f.autumn) return null;
            return (
              <div key={y} className="frost-year">
                <span className="fy">{y}</span>
                <button type="button" className="frost-cell" disabled={!f.spring} onClick={() => f.spring && nav(`/historie?v=den&d=${f.spring.day}`)}>
                  <span className="muted">poslední jarní</span>
                  <span>{f.spring ? dayLong(f.spring.day, false) : f.coversSpring ? "–" : "neměřeno"}</span>
                </button>
                <button type="button" className="frost-cell" disabled={!f.autumn} onClick={() => f.autumn && nav(`/historie?v=den&d=${f.autumn.day}`)}>
                  <span className="muted">první podzimní</span>
                  <span>{f.autumn ? dayLong(f.autumn.day, false) : "zatím ne"}</span>
                </button>
                {free !== null && <span className="frost-free">{free} dní bez mrazu</span>}
              </div>
            );
          })}
        </section>
      )}
    </main>
  );
}
