// Karta Slunce a měsíc: dráha slunce s polohou teď, délka dne, fáze měsíce.
import { clock } from "../lib/format";
import { daysToFull, moonPhase, sunTimes } from "../lib/sun";

const dur = (ms: number) => {
  const m = Math.round(ms / 60000);
  return `${Math.floor(m / 60)} h ${m % 60} min`;
};

function MoonGlyph({ phase, size = 44 }: { phase: number; size?: number }) {
  const r = size / 2 - 2;
  const k = Math.abs(Math.cos(2 * Math.PI * phase)) * r;
  const waxing = phase < 0.5;
  const crescent = phase < 0.25 || phase > 0.75;
  const outer = waxing ? 1 : 0;
  const inner = waxing ? (crescent ? 0 : 1) : (crescent ? 1 : 0);
  const d = `M 0 ${-r} A ${r} ${r} 0 0 ${outer} 0 ${r} A ${k} ${r} 0 0 ${inner} 0 ${-r} Z`;
  return (
    <svg width={size} height={size} viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} className="moon" aria-hidden>
      <circle r={r} className="moon-dark" />
      {phase > 0.03 && phase < 0.97 && <path d={d} className="moon-lit" />}
      {phase >= 0.47 && phase <= 0.53 && <circle r={r} className="moon-lit" />}
    </svg>
  );
}

export function SunMoon({ now }: { now: number }) {
  const st = sunTimes(now);
  const prev = sunTimes(now - 86400000);
  const len = st.set - st.rise, diff = Math.round((len - (prev.set - prev.rise)) / 60000);
  const frac = Math.min(1, Math.max(0, (now - st.rise) / len));
  const up = now >= st.rise && now <= st.set;
  const m = moonPhase(now);
  const W = 280, H = 62, x = 20 + frac * (W - 40);
  // stejná kvadratická křivka jako dráha: y(t) = base - 2t(1-t)(base - ctrl)
  const base = H - 10, ctrl = 16 - base;
  const y = base - 2 * frac * (1 - frac) * (base - ctrl);
  const dayTrend = diff === 0 ? "stejně dlouhý jako včera" : `o ${Math.abs(diff)} min ${diff > 0 ? "delší" : "kratší"} než včera`;
  const toFull = daysToFull(m.phase);

  return (
    <section className="block card sunmoon" aria-label="Slunce a měsíc">
      <h3 className="card-title">Slunce a měsíc</h3>
      <div className="sun-arc">
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" aria-hidden>
          <path d={`M 20 ${base} Q ${W / 2} ${ctrl} ${W - 20} ${base}`} className="arc-track" />
          <path d={`M 20 ${base} Q ${W / 2} ${ctrl} ${W - 20} ${base}`} className="arc-done" pathLength={1}
            style={{ strokeDasharray: `${up ? frac : now > st.set ? 1 : 0} 1` }} />
          <line x1={8} x2={W - 8} y1={base} y2={base} className="arc-horizon" />
          {up && <circle cx={x} cy={y} r={8} className="arc-sun" />}
        </svg>
        <div className="sun-times">
          <span><span className="muted">Východ</span> {clock(st.rise)}</span>
          <span className="right"><span className="muted">Západ</span> {clock(st.set)}</span>
        </div>
      </div>
      <p className="sun-len">Den má {dur(len)}, {dayTrend}</p>
      <div className="moon-row">
        <MoonGlyph phase={m.phase} />
        <div>
          <p className="moon-name">{m.name[0].toUpperCase() + m.name.slice(1)}</p>
          <p className="muted">
            {m.phase >= 0.47 && m.phase <= 0.53 ? "svítí celý" : `osvětlený z ${Math.round(m.fraction * 100)} %`}
            {toFull > 0 && toFull < 29 && !(m.phase >= 0.47 && m.phase <= 0.53) ? `, úplněk za ${toFull} ${toFull === 1 ? "den" : toFull < 5 ? "dny" : "dní"}` : ""}
          </p>
        </div>
      </div>
    </section>
  );
}
