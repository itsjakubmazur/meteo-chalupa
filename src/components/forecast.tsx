// Předpověď: hodinový pás na 24 h a další dny s rozsahem teplot.
import type { DayFc, HourFc } from "../lib/forecast";
import { describe } from "../lib/forecast";
import { addDays, clock, hourOf, num, pragueDay } from "../lib/format";
import { tempColor } from "../lib/tempScale";
import { WeatherIcon } from "./icons";

const WEEKDAYS = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"];

export function HourStrip({ hours, now }: { hours: HourFc[]; now: number }) {
  const start = Math.floor(now / 3600000) * 3600000;
  const list = hours.filter((h) => h.t >= start).slice(0, 25);
  if (!list.length) return null;
  const anyRain = list.some((h) => h.precip >= 0.1 || (h.prob ?? 0) >= 30);
  return (
    <div className={anyRain ? "hour-strip" : "hour-strip dry"} role="list" aria-label="Předpověď po hodinách">
      {list.map((h, i) => {
        const d = describe(h.code, h.isDay);
        const midnight = i > 0 && hourOf(h.t) === 0;
        return (
          <div key={h.t} role="listitem" className={midnight ? "hour new-day" : "hour"} style={{ animationDelay: `${i * 25}ms` }}
            aria-label={`${i === 0 ? "teď" : clock(h.t)}: ${num(h.temp, 0)} °C, ${d.text}`}>
            <span className="h-time">{i === 0 ? "teď" : midnight ? "zítra" : hourOf(h.t)}</span>
            <WeatherIcon kind={d.icon} />
            <span className="h-temp">{num(h.temp, 0)}°</span>
            <span className="h-rain">
              {h.precip >= 0.1 ? `${num(h.precip)}` : h.prob !== null && h.prob >= 30 ? `${h.prob} %` : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function DayList({ days, today, nowTemp }: { days: DayFc[]; today: string; nowTemp: number | null }) {
  const list = days.filter((d) => d.day >= today).slice(0, 7);
  if (!list.length) return null;
  const lo = Math.min(...list.map((d) => d.tmin)), hi = Math.max(...list.map((d) => d.tmax));
  const pos = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  const label = (day: string) => {
    if (day === today) return "Dnes";
    if (day === addDays(today, 1)) return "Zítra";
    const [y, m, dd] = day.split("-").map(Number);
    const w = WEEKDAYS[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()];
    return w[0].toUpperCase() + w.slice(1);
  };
  return (
    <ul className="day-list" aria-label="Předpověď na další dny">
      {list.map((d, i) => {
        const desc = describe(d.code);
        return (
          <li key={d.day} className="day-row" style={{ animationDelay: `${i * 60}ms` }}>
            <span className="d-name">{label(d.day)}
              {(d.precip >= 0.5 || (d.prob !== null && d.prob >= 30)) && (
                <span className="d-rain">{d.precip >= 0.5 ? `${num(d.precip, d.precip < 10 ? 1 : 0)} mm` : `${d.prob} %`}</span>
              )}
            </span>
            <span className="d-icon" title={desc.text}><WeatherIcon kind={desc.icon} /></span>
            <span className="d-min">{num(d.tmin, 0)}°</span>
            <span className="d-bar" aria-hidden>
              <span className="d-fill" style={{
                left: `${pos(d.tmin)}%`, width: `${Math.max(4, pos(d.tmax) - pos(d.tmin))}%`,
                background: `linear-gradient(90deg, ${tempColor(d.tmin)}, ${tempColor(d.tmax)})`,
                animationDelay: `${150 + i * 60}ms`,
              }} />
              {d.day === today && nowTemp !== null && nowTemp >= lo && nowTemp <= hi && (
                <span className="d-now" style={{ left: `${pos(nowTemp)}%` }} />
              )}
            </span>
            <span className="d-max">{num(d.tmax, 0)}°</span>
            <span className="sr-only">{desc.text}, {num(d.tmin, 0)} až {num(d.tmax, 0)} °C</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Krátké shrnutí pro hlavičku: „Dnes večer slabý déšť“, „Příštích 12 h bez srážek“… */
export function summary(hours: HourFc[], now: number): string | null {
  const next = hours.filter((h) => h.t >= now - 1800000 && h.t <= now + 12 * 3600000);
  if (!next.length) return null;
  const wet = next.find((h) => h.precip >= 0.2 || (h.prob ?? 0) >= 60);
  const minT = Math.min(...next.map((h) => h.temp));
  const parts: string[] = [];
  if (wet) {
    const d = describe(wet.code, wet.isDay);
    const inH = Math.max(0, Math.round((wet.t - now) / 3600000));
    parts.push(inH <= 0 ? `teď ${d.text || "srážky"}` : `kolem ${clock(wet.t)} ${d.text || "srážky"}`);
  } else parts.push("příštích 12 hodin bez srážek");
  if (minT < 0 && next[0].temp >= 0) {
    const f = next.find((h) => h.temp < 0)!;
    parts.push(`${pragueDay(f.t) === pragueDay(now) ? "" : "v noci "}mráz od ${clock(f.t)}`);
  }
  const s = parts.join(", ");
  return s[0].toUpperCase() + s.slice(1);
}
