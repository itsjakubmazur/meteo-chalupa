// Živá obloha za horní částí stránky Teď: barva podle výšky slunce a oblačnosti,
// slunce na své dráze, mraky, déšť nebo sníh. Vždy světlá, text na ní zůstává tmavý.
import type { CSSProperties } from "react";
import { sunAltitude, sunTimes } from "../lib/sun";
import { fetchForecast } from "../lib/forecast";
import { useNow, useQuery } from "../lib/hooks";

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, f: number): Rgb => a.map((x, i) => Math.round(x + (b[i] - x) * f)) as Rgb;
const css = (c: Rgb) => `rgb(${c[0]} ${c[1]} ${c[2]})`;

// [výška slunce, horní barva, spodní barva]; noc je tlumeně šedomodrá, ne tmavá
const STOPS: [number, string, string][] = [
  [-18, "#C7D0E0", "#E6EAF1"],
  [-6, "#CBC6DE", "#EEDFE0"],
  [0, "#B9C3E2", "#F8DCC6"],
  [6, "#A6C6EA", "#FBE6CC"],
  [15, "#93C2EE", "#DDEBF8"],
  [40, "#86BCEE", "#D6E8F8"],
];
const OVERCAST: [Rgb, Rgb] = [hex("#BCC6D1"), hex("#E4E9EE")];

function skyColors(alt: number, cloud: number): [Rgb, Rgb] {
  let i = STOPS.findIndex((s) => s[0] > alt);
  if (i <= 0) i = i === 0 ? 1 : STOPS.length - 1;
  const [a0, t0, b0] = STOPS[i - 1], [a1, t1, b1] = STOPS[i];
  const f = Math.min(1, Math.max(0, (alt - a0) / (a1 - a0)));
  const top = mix(hex(t0), hex(t1), f), bottom = mix(hex(b0), hex(b1), f);
  const c = Math.min(1, Math.max(0, (cloud - 25) / 70)) * 0.7;
  return [mix(top, OVERCAST[0], c), mix(bottom, OVERCAST[1], c)];
}

export type SkyWeather = { cloud: number | null; rain: boolean; snow: boolean; fog: boolean; storm: boolean };

export function Sky({ now, weather }: { now: number; weather: SkyWeather }) {
  const alt = sunAltitude(now);
  const cloud = weather.cloud ?? 30;
  const [top, bottom] = skyColors(alt, weather.fog ? 100 : cloud);
  const st = sunTimes(now);
  const dayFrac = (now - st.rise) / (st.set - st.rise);
  const sunUp = alt > -2 && dayFrac > -0.05 && dayFrac < 1.05;
  // slunce putuje zleva doprava, výš tím víc, čím výš opravdu je
  const sx = 12 + Math.min(1, Math.max(0, dayFrac)) * 76;
  const sy = 62 - Math.max(0, Math.min(1, alt / Math.max(15, st.noonAlt))) * 46;
  const sunOpacity = Math.max(0, 1 - cloud / 110) * Math.min(1, (alt + 2) / 6);
  const clouds = weather.fog ? 0 : Math.round(Math.min(100, cloud) / 20);

  const style = { ["--sky-top" as string]: css(top), ["--sky-bottom" as string]: css(bottom) } as CSSProperties;
  return (
    <div className="sky" style={style} aria-hidden>
      {sunUp && sunOpacity > 0.05 && (
        <div className="sky-sun" style={{ left: `${sx}%`, top: `${sy}%`, opacity: sunOpacity }} />
      )}
      {Array.from({ length: clouds }, (_, i) => (
        <div key={i} className={`sky-cloud c${i}`} style={{ opacity: 0.35 + Math.min(0.5, cloud / 200) }} />
      ))}
      {weather.fog && <div className="sky-fog" />}
      {weather.rain && !weather.snow && <div className="sky-rain" />}
      {weather.snow && <div className="sky-snow" />}
      {weather.storm && <div className="sky-flash" />}
    </div>
  );
}

/** Obloha za celou aplikací: pevně za obsahem, skleněné karty přes ni plavou. */
export function AppSky() {
  const now = useNow(60000);
  const fcSlot = Math.floor(now / 1800000);
  const fcQ = useQuery(`fc2:${fcSlot}`, fetchForecast, [fcSlot]);
  const h = fcQ.data?.hours.find((x) => x.t <= now && x.t + 3600000 > now) ?? null;
  const code = h?.code ?? -1;
  const weather: SkyWeather = {
    cloud: h?.cloud ?? null,
    rain: h !== null && h.precip >= 0.2 && ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95),
    snow: h !== null && (h.snow > 0 || (code >= 71 && code <= 77) || code === 85 || code === 86),
    fog: code === 45 || code === 48,
    storm: code >= 95,
  };
  return <Sky now={now} weather={weather} />;
}
