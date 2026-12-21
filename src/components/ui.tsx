import { type ReactNode, useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { CalendarDays, Gauge, Sprout, Trophy } from "./icons";
import type { Daily } from "../lib/data";
import { addDays, dayLong, num, temp } from "../lib/format";
import { useScrub } from "./scrub";
import { tempColor } from "../lib/tempScale";
import { STATIONS, setStation, station, useStation } from "../lib/station";

// ── Teplotní proužky: každý den = proužek barvy průměrné teploty ─────────────
// Prstem nebo myší jde po proužcích jezdit, pod nimi se ukáže den a teplota.
export function Stripes({
  from, to, daily, onPick, height = 28, highlight, label, legend,
}: {
  from: string;
  to: string;
  daily: Daily[];
  onPick?: (day: string) => void;
  height?: number;
  /** zvýrazněný rozsah dní (např. vybraný měsíc) */
  highlight?: [string, string];
  label: string;
  /** popisky pod proužky vlevo a vpravo, když se nic neukazuje */
  legend?: [string, string];
}) {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const n = days.length;
  const sc = useScrub({
    toValue: (x, w) => Math.min(n - 1, Math.max(0, Math.floor((x / w) * n))),
    step: (v, dir) => Math.min(n - 1, Math.max(0, (v ?? (dir > 0 ? -1 : n)) + dir)),
    onActivate: (i) => { if (byDay.has(days[i])) onPick?.(days[i]); },
  });
  const ai = sc.value;
  const aDay = ai !== null ? days[ai] : null;
  const a = aDay ? byDay.get(aDay) : undefined;
  const step = Math.min(14, 700 / n);

  return (
    <div className="stripes-wrap">
      <div {...sc.bind} className={`${n > 62 ? "stripes dense" : "stripes"}${onPick ? " pickable" : ""}`}
        style={{ ...sc.bind.style, height }}
        role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={ai ?? undefined}
        aria-valuetext={aDay ? stripeText(aDay, a) : undefined}>
        {days.map((day, i) => {
          const d = byDay.get(day);
          const inHl = highlight && day >= highlight[0] && day <= highlight[1];
          const cls = `stripe${d?.temp_avg != null ? "" : " empty"}${inHl ? " hl" : ""}${i === ai ? " on" : ""}`;
          return (
            <span key={day} className={cls}
              style={{ background: d?.temp_avg != null ? tempColor(d.temp_avg) : undefined, animationDelay: `${Math.round(i * step)}ms` }} />
          );
        })}
      </div>
      {(legend || aDay) && (
        <div className="stripe-legend" aria-live="polite">
          {aDay ? (
            <>
              <span className="stripe-read"><span className="r-when">{dayLong(aDay)}</span> {stripeValue(a)}</span>
              {onPick && a && sc.touchLike() && (
                <button type="button" className="readout-action" onClick={() => onPick(aDay)}>Detail</button>
              )}
            </>
          ) : (
            <><span>{legend![0]}</span><span>{legend![1]}</span></>
          )}
        </div>
      )}
    </div>
  );
}

function stripeValue(d: Daily | undefined) {
  if (!d) return <span className="muted">bez dat</span>;
  if (d.temp_avg == null) return <span className="muted">teplota chybí</span>;
  return <span className="r-main">{temp(d.temp_avg)}</span>;
}
function stripeText(day: string, d: Daily | undefined) {
  return `${dayLong(day)}: ${d?.temp_avg != null ? `průměr ${num(d.temp_avg)} °C` : "bez dat"}`;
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

// ── Spodní lišta: plovoucí skleněná bublina, aktivní záložka má vlastní kapku ─
/** Sbalení lišty: při posunu dolů se schová do bubliny vlevo, při posunu nahoru se vrátí. */
function useCollapsed(path: string): [boolean, (v: boolean) => void] {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { setCollapsed(false); }, [path]);
  useEffect(() => {
    let lastY = window.scrollY, acc = 0, raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (window.innerWidth >= 900) return setCollapsed(false);
        // pružný odraz na konci (a začátku) stránky na iPhonu: scrollY přejede za okraj
        // a vrací se zpět, což by vypadalo jako pohyb nahoru. Pohyb v té zóně ignorujeme.
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const raw = window.scrollY;
        if (raw < 0 || raw > max - 2) { lastY = Math.min(Math.max(raw, 0), max); acc = 0; return; }
        const y = raw, d = y - lastY; lastY = y;
        // malé záškuby prstem neřešíme: rozhoduje součet pohybu jedním směrem
        acc = Math.sign(d) === Math.sign(acc) ? acc + d : d;
        if (y < 60 || acc < -48) setCollapsed(false);
        else if (acc > 24) setCollapsed(true);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); };
  }, []);
  return [collapsed, setCollapsed];
}

export function TabBar() {
  const loc = useLocation();
  const tabs = [
    { to: "/", label: "Teď", icon: Gauge },
    { to: "/historie", label: "Historie", icon: CalendarDays },
    ...(station().garden ? [{ to: "/zahrada", label: "Zahrada", icon: Sprout }] : []),
    { to: "/rekordy", label: "Rekordy", icon: Trophy },
  ];
  const idx = tabs.findIndex((t) => (t.to === "/" ? loc.pathname === "/" : loc.pathname.startsWith(t.to)));
  const [collapsed, setCollapsed] = useCollapsed(loc.pathname);
  const Active = tabs[Math.max(0, idx)].icon;
  return (
    <>
      <nav className={`tabbar${idx < 0 ? " none" : ""}${collapsed ? " collapsed" : ""}`} aria-label="Hlavní navigace"
        style={{ ["--i" as string]: Math.max(0, idx) }} aria-hidden={collapsed || undefined} inert={collapsed || undefined}>
        {tabs.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "tab active" : "tab")}
            onClick={() => { if (tabs[idx]?.to === to) window.scrollTo({ top: 0, behavior: "smooth" }); }}>
            <Icon size={20} strokeWidth={1.6} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <button type="button" className={collapsed ? "tab-mini on" : "tab-mini"} aria-label="Ukázat menu"
        tabIndex={collapsed ? 0 : -1} aria-hidden={!collapsed || undefined} onClick={() => setCollapsed(false)}>
        <Active size={22} strokeWidth={1.7} />
      </button>
    </>
  );
}

export function Segmented<T extends string>({
  value, options, onChange, label, className,
}: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; className?: string }) {
  return (
    <div className={className ? `segmented ${className}` : "segmented"} role="radiogroup" aria-label={label}
      style={{ ["--i" as string]: Math.max(0, options.findIndex((o) => o.value === value)), ["--n" as string]: options.length }}>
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

/** Místo grafu, dokud se načítá: stejná výška, aby obsah neposkakoval. */
export function ChartSkeleton({ text, height = 300 }: { text: string; height?: number }) {
  return <div className="chart-skeleton" style={{ minHeight: height }}><span className="muted">{text}</span></div>;
}

/** Šipka, kam vítr fouká (meteorologický směr je odkud, proto +180°). */
export function WindArrow({ deg }: { deg: number | null }) {
  if (deg === null) return null;
  return (
    <svg className="wind-arrow" width="16" height="16" viewBox="0 0 16 16" aria-hidden
      style={{ transform: `rotate(${deg + 180}deg)` }}>
      <path d="M8 2v12M3.5 6.5 8 2l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ── Přepínač stanic: nahoře na stránce Teď ─────────────────────────────────
export function StationSwitch() {
  const st = useStation();
  return (
    <Segmented className="station-switch" label="Stanice" value={st.slug}
      options={STATIONS.map((s) => ({ value: s.slug, label: s.name }))}
      onChange={(slug) => { setStation(slug); window.scrollTo(0, 0); }} />
  );
}
