import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { CalendarDays, Gauge, Trophy } from "./icons";
import type { Daily } from "../lib/data";
import { addDays, dayLong } from "../lib/format";
import { tempColor } from "../lib/tempScale";

// ── Teplotní proužky: každý den = proužek barvy průměrné teploty ─────────────
export function Stripes({
  from, to, daily, onPick, height = 28, highlight, label,
}: {
  from: string;
  to: string;
  daily: Daily[];
  onPick?: (day: string) => void;
  height?: number;
  /** zvýrazněný rozsah dní (např. vybraný měsíc) */
  highlight?: [string, string];
  label: string;
}) {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return (
    <div className={days.length > 62 ? "stripes dense" : "stripes"} style={{ height }} role="group" aria-label={label}>
      {days.map((day) => {
        const d = byDay.get(day);
        const inHl = highlight && day >= highlight[0] && day <= highlight[1];
        const title = d?.temp_avg != null
          ? `${dayLong(day)}: průměr ${d.temp_avg.toFixed(1).replace(".", ",")} °C`
          : `${dayLong(day)}: bez dat`;
        const style = { background: d ? tempColor(d.temp_avg) : undefined };
        return onPick && d ? (
          <button key={day} type="button" className={`stripe${inHl ? " hl" : ""}`} style={style}
            onClick={() => onPick(day)} aria-label={title} title={title} />
        ) : (
          <span key={day} className={`stripe${d ? "" : " empty"}${inHl ? " hl" : ""}`} style={style} title={title} />
        );
      })}
    </div>
  );
}

// ── Zápisník: popisek vlevo, hodnota vpravo ─────────────────────────────────
export function Ledger({ children }: { children: ReactNode }) {
  return <dl className="ledger">{children}</dl>;
}

export function Row({ label, value, sub, onClick }: { label: ReactNode; value: ReactNode; sub?: ReactNode; onClick?: () => void }) {
  const inner = (
    <>
      <dt>{label}</dt>
      <dd>
        <span className="v">{value}</span>
        {sub && <span className="sub">{sub}</span>}
      </dd>
    </>
  );
  return onClick ? (
    <button type="button" className="row link-row" onClick={onClick}>{inner}</button>
  ) : (
    <div className="row">{inner}</div>
  );
}

// ── Spodní lišta ────────────────────────────────────────────────────────────
export function TabBar() {
  const tabs = [
    { to: "/", label: "Teď", icon: Gauge },
    { to: "/historie", label: "Historie", icon: CalendarDays },
    { to: "/rekordy", label: "Rekordy", icon: Trophy },
  ];
  return (
    <nav className="tabbar" aria-label="Hlavní navigace">
      {tabs.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "tab active" : "tab")}>
          <Icon size={18} strokeWidth={1.5} />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function Segmented<T extends string>({
  value, options, onChange, label,
}: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value}
          className={o.value === value ? "seg active" : "seg"} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Notice({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "offline" }) {
  return <p className={`notice ${tone}`}>{children}</p>;
}
