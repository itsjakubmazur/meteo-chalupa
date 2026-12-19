// Přístroje na stránce Teď: tlakoměr, větrná růžice, vlhkoměr a srážkoměr.
import { useEffect, useState } from "react";
import { num } from "../lib/format";

/** Po připojení se hodnota „rozjede“ z výchozí polohy (ručičky se natočí). */
function useMounted() {
  const [on, setOn] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(r); }, []);
  return on;
}

const polar = (cx: number, cy: number, r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};
const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
  const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
};

// ── Tlakoměr ─────────────────────────────────────────────────────────────────
const P_MIN = 960, P_MAX = 1050, SWEEP = 120;
const pAngle = (p: number) => -SWEEP + ((Math.min(P_MAX, Math.max(P_MIN, p)) - P_MIN) / (P_MAX - P_MIN)) * 2 * SWEEP;
const WORDS: [number, string][] = [[970, "bouřka"], [990, "déšť"], [1007, "proměnlivo"], [1025, "pěkně"], [1043, "sucho"]];

export function Barometer({ p, p3h }: { p: number | null; p3h: number | null }) {
  const on = useMounted();
  const trend = p !== null && p3h !== null ? p - p3h : null;
  const word = p === null ? "" : WORDS.reduce((a, w) => (Math.abs(w[0] - p) < Math.abs(a[0] - p) ? w : a))[1];
  const ticks = [];
  for (let v = P_MIN; v <= P_MAX; v += 5) ticks.push(v);
  return (
    <div className="gauge card">
      <h3 className="card-title">Tlak</h3>
      <svg viewBox="0 0 120 92" className="gauge-svg" aria-hidden>
        <path d={arc(60, 62, 50, -SWEEP, SWEEP)} className="g-track" />
        {ticks.map((v) => {
          const [x0, y0] = polar(60, 62, v % 10 === 0 ? 43 : 46, pAngle(v)), [x1, y1] = polar(60, 62, 50, pAngle(v));
          return <line key={v} x1={x0} y1={y0} x2={x1} y2={y1} className={v % 10 === 0 ? "g-tick major" : "g-tick"} />;
        })}
        {p3h !== null && (
          <line x1={60} y1={62} x2={60} y2={22} className="g-needle ghost" style={{ transform: `rotate(${pAngle(p3h)}deg)` }} />
        )}
        {p !== null && (
          <line x1={60} y1={62} x2={60} y2={18} className="g-needle" style={{ transform: `rotate(${on ? pAngle(p) : -SWEEP}deg)` }} />
        )}
        <circle cx={60} cy={62} r={4} className="g-hub" />
      </svg>
      <p className="g-value">{p === null ? "–" : num(p, 0)}<span className="g-unit"> hPa</span></p>
      <p className="g-sub">
        {word}
        {trend !== null && (Math.abs(trend) <= 0.5 ? ", drží se" : <>, <span className="nowrap">{trend > 0 ? "stoupá ↗" : "klesá ↘"}</span></>)}
      </p>
    </div>
  );
}

// ── Vítr ─────────────────────────────────────────────────────────────────────
const FROM = ["od severu", "od severovýchodu", "od východu", "od jihovýchodu", "od jihu", "od jihozápadu", "od západu", "od severozápadu"];

export function WindRose({ speed, gust, dir }: { speed: number | null; gust: number | null; dir: number | null }) {
  const on = useMounted();
  const calm = speed === null || speed < 1;
  const to = dir === null ? 0 : (dir + 180) % 360; // šipka ukazuje, kam vítr fouká
  return (
    <div className="gauge card">
      <h3 className="card-title">Vítr</h3>
      <svg viewBox="0 0 120 92" className="gauge-svg" aria-hidden>
        <circle cx={60} cy={48} r={40} className="g-track" />
        {Array.from({ length: 36 }, (_, i) => {
          const [x0, y0] = polar(60, 48, i % 9 === 0 ? 33 : 37, i * 10), [x1, y1] = polar(60, 48, 40, i * 10);
          return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} className={i % 9 === 0 ? "g-tick major" : "g-tick"} />;
        })}
        {[["S", 0], ["V", 90], ["J", 180], ["Z", 270]].map(([l, a]) => {
          const [x, y] = polar(60, 48, 25, a as number);
          return <text key={l} x={x} y={y + 4} textAnchor="middle" className="g-cardinal">{l}</text>;
        })}
        {!calm && dir !== null && (
          <g className="g-wind" style={{ transform: `rotate(${on ? to : to - 90}deg)` }}>
            <path d="M 60 12 L 66 26 L 61.5 24 L 61.5 80 L 58.5 80 L 58.5 24 L 54 26 Z" className="g-arrow" />
            <circle cx={60} cy={82} r={3} className="g-arrow-tail" />
          </g>
        )}
      </svg>
      <p className={calm ? "g-value small" : "g-value"}>{calm ? "bezvětří" : <>{num(speed, 0)}<span className="g-unit"> km/h</span></>}</p>
      <p className="g-sub">
        {!calm && dir !== null ? FROM[Math.round(dir / 45) % 8] : ""}
        {gust !== null && gust >= 1 && (calm || speed === null || gust >= speed + 3) ? `${!calm && dir !== null ? ", " : ""}nárazy ${num(gust, 0)}` : ""}
      </p>
    </div>
  );
}

// ── Vlhkost ──────────────────────────────────────────────────────────────────
export function Hygrometer({ rh, dew }: { rh: number | null; dew: number | null }) {
  const on = useMounted();
  const v = rh ?? 0;
  const word = rh === null ? "" : rh < 35 ? "sucho" : rh < 65 ? "příjemně" : rh < 88 ? "vlhko" : "velmi vlhko";
  const C = 2 * Math.PI * 36;
  return (
    <div className="gauge card">
      <h3 className="card-title">Vlhkost</h3>
      <svg viewBox="0 0 120 92" className="gauge-svg" aria-hidden>
        <circle cx={60} cy={48} r={36} className="g-ring-track" />
        <circle cx={60} cy={48} r={36} className="g-ring" transform="rotate(-90 60 48)"
          style={{ strokeDasharray: `${on ? (v / 100) * C : 0} ${C}` }} />
        <text x={60} y={50} textAnchor="middle" className="g-center">{rh === null ? "–" : `${num(rh, 0)}`}</text>
        <text x={60} y={66} textAnchor="middle" className="g-center-unit">%</text>
      </svg>
      <p className="g-value small">{word}</p>
      <p className="g-sub">{dew !== null ? `rosný bod ${num(dew)} °C` : ""}</p>
    </div>
  );
}

// ── Srážkoměr ────────────────────────────────────────────────────────────────
export function RainGauge({ today, week, rate }: { today: number; week: number | null; rate: number | null }) {
  const on = useMounted();
  const scale = Math.max(12, Math.ceil(today / 12) * 12);
  const f = Math.min(1, today / scale);
  const raining = rate !== null && rate > 0;
  return (
    <div className="gauge card">
      <h3 className="card-title">Srážky dnes</h3>
      <svg viewBox="0 0 120 92" className="gauge-svg" aria-hidden>
        <defs>
          <clipPath id="tube"><rect x={44} y={6} width={32} height={78} rx={8} /></clipPath>
        </defs>
        <rect x={44} y={6} width={32} height={78} rx={8} className="g-tube" />
        <g clipPath="url(#tube)">
          <rect x={44} y={84 - (on ? f * 78 : 0)} width={32} height={78} className="g-water" />
          {raining && <rect x={44} y={84 - f * 78 - 3} width={32} height={6} className="g-wave" />}
        </g>
        {[0.25, 0.5, 0.75].map((k) => (
          <g key={k}>
            <line x1={76} x2={84} y1={84 - k * 78} y2={84 - k * 78} className="g-tick major" />
            <text x={88} y={84 - k * 78 + 4} className="g-end">{num(scale * k, 0)}</text>
          </g>
        ))}
        {raining && Array.from({ length: 3 }, (_, i) => (
          <line key={i} x1={50 + i * 10} x2={49 + i * 10} y1={0} y2={6} className="g-drop" style={{ animationDelay: `${i * 0.25}s` }} />
        ))}
      </svg>
      <p className={today >= 0.1 ? "g-value" : "g-value small"}>{today >= 0.1 ? <>{num(today)}<span className="g-unit"> mm</span></> : "bez srážek"}</p>
      <p className="g-sub">{raining ? `právě prší ${num(rate)} mm/h` : week !== null ? `za 7 dní ${num(week, week >= 10 ? 0 : 1)} mm` : ""}</p>
    </div>
  );
}
