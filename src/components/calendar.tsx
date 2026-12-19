// Měsíc jako kalendář: každý den obarvený průměrnou teplotou, kapka u deštivých dnů.
import type { Daily } from "../lib/data";
import { daysInMonth, num } from "../lib/format";
import { tempColor } from "../lib/tempScale";

const WD = ["Po", "Út", "St", "Čt", "Pá", "So", "Ne"];

export function MonthCalendar({ y, m, daily, today, onPick }: {
  y: number; m: number; daily: Daily[]; today: string; onPick: (d: string) => void;
}) {
  const n = daysInMonth(y, m);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // pondělí = 0
  const by = new Map(daily.map((d) => [d.day, d]));
  const cells: (string | null)[] = [...Array(lead).fill(null)];
  for (let i = 1; i <= n; i++) cells.push(`${y}-${String(m).padStart(2, "0")}-${String(i).padStart(2, "0")}`);
  return (
    <section className="block card calendar" aria-label="Kalendář měsíce">
      <div className="cal-grid" role="grid">
        {WD.map((w) => <span key={w} className="cal-wd">{w}</span>)}
        {cells.map((day, i) => {
          if (!day) return <span key={`e${i}`} />;
          const d = by.get(day);
          const future = day > today;
          const has = d && d.temp_max !== null;
          const rain = d?.precip_mm ?? 0;
          const bg = has ? `color-mix(in oklab, ${tempColor(d!.temp_avg ?? (d!.temp_min! + d!.temp_max!) / 2)} 38%, var(--paper))` : undefined;
          return (
            <button key={day} type="button" disabled={future || !d}
              className={`cal-day${day === today ? " today" : ""}${future ? " future" : ""}${!has && !future ? " missing" : ""}`}
              style={{ background: bg, animationDelay: `${Math.min(30, i) * 12}ms` }}
              onClick={() => onPick(day)}
              aria-label={has ? `${Number(day.slice(8))}.: ${num(d!.temp_min)} až ${num(d!.temp_max)} °C${rain >= 0.1 ? `, ${num(rain)} mm` : ""}` : `${Number(day.slice(8))}.`}>
              <span className="cal-n">{Number(day.slice(8))}</span>
              {has && <span className="cal-t">{num(d!.temp_max, 0)}°</span>}
              {rain >= 1 && <span className="cal-r" aria-hidden><span className="drop" />{num(rain, 0)}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
