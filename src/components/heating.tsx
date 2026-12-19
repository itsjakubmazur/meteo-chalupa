// Topná sezóna: topné dny a denostupně letos proti loňsku ke stejnému dni, po měsících.
import type { Daily } from "../lib/data";
import { HEAT_LIMIT, compareSeasons, heatingSeason, seasonOf } from "../lib/insights";
import { num } from "../lib/format";

const MON = ["zář", "říj", "lis", "pro", "led", "úno", "bře", "dub", "kvě"];

export function HeatingCard({ daily, today }: { daily: Daily[]; today: string }) {
  if (!daily.length) return null;
  const sy = seasonOf(today);
  const offset = Math.floor((Date.parse(today) - Date.parse(`${sy}-09-01`)) / 86400000);
  const cur = heatingSeason(daily, sy);
  const prevFull = heatingSeason(daily, sy - 1);
  if (!cur.measured) return null;
  const cmp = compareSeasons(daily, sy, offset);
  const hasPrev = prevFull.measured > 20;
  const diff = cmp.days >= 20 ? cmp.diff : null;
  // měsíc s výpadkem čidla: změřeno méně než 70 % dní, které už uběhly
  const monthDays = (m: number, y: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const elapsed = (m: number) => {
    const y = m >= 9 ? sy : sy + 1;
    const first = `${y}-${String(m).padStart(2, "0")}-01`;
    if (first > today) return 0;
    return today.slice(0, 7) === first.slice(0, 7) ? Number(today.slice(8)) : monthDays(m, y);
  };
  const gappy = cur.months.map((m) => elapsed(m.m) > 0 && m.measured < elapsed(m.m) * 0.7);
  const max = Math.max(...cur.months.map((m) => m.dd), ...(hasPrev ? prevFull.months.map((m) => m.dd) : [0]), 1);
  const curMonthIdx = [9, 10, 11, 12, 1, 2, 3, 4, 5].indexOf(Number(today.slice(5, 7)));

  return (
    <section className="block card heating" aria-label="Topná sezóna">
      <h2 className="card-title">Topná sezóna {cur.label}</h2>
      <div className="heat-figures">
        <div><span className="heat-big">{cur.heatingDays}</span><span className="muted"> topných dní</span></div>
        <div><span className="heat-mid">{num(cur.degreeDays, 0)}</span><span className="muted"> denostupňů</span></div>
      </div>
      {diff !== null && (
        <p className={diff > 0 ? "heat-cmp colder" : "heat-cmp warmer"}>
          {Math.abs(diff) < 0.03 ? "Zatím stejně jako loni k dnešku"
            : `Zatím o ${Math.round(Math.abs(diff) * 100)} % ${diff > 0 ? "víc topení" : "míň topení"} než loni k dnešku`}
        </p>
      )}
      <div className="heat-bars" role="img" aria-label="Denostupně po měsících, letos a loni">
        {cur.months.map((m, i) => {
          const p = prevFull.months[i];
          return (
            <div key={m.m} className={`hb${i === curMonthIdx ? " now" : ""}${gappy[i] ? " gappy" : ""}`}>
              <div className="hb-pair">
                {hasPrev && <span className="hb-prev" style={{ height: `${(p.dd / max) * 100}%`, animationDelay: `${i * 40}ms` }} />}
                <span className="hb-cur" style={{ height: `${(m.dd / max) * 100}%`, animationDelay: `${120 + i * 40}ms` }} />
              </div>
              <span className="hb-label">{MON[i]}{gappy[i] ? "*" : ""}</span>
            </div>
          );
        })}
      </div>
      <p className="heat-legend muted">
        <span className="lg cur" /> letos {hasPrev && <><span className="lg prev" /> loni</>}
      </p>
      {(gappy.some(Boolean) || (diff !== null && cmp.days < offset * 0.9)) && <p className="muted small">{gappy.some(Boolean) ? "* Čidlo část měsíce nevysílalo. " : ""}Srovnání s loňskem počítá jen dny změřené v obou letech</p>}
      <p className="muted small">Topný den má průměrnou teplotu pod {HEAT_LIMIT} °C. Denostupně ukazují, jak moc bylo zima: čím víc, tím víc dřeva</p>
    </section>
  );
}
