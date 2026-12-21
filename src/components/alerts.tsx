// Karta „Upozornění do telefonu“: zapnutí push zpráv a vypínače jednotlivých druhů.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { KINDS, type PushState, getKinds, getStations, pushState, sendTest, setKinds, setStations, subscribe, unsubscribe } from "../lib/push";
import { STATIONS, station } from "../lib/station";
import { Bell } from "./icons";

export function AlertsCard() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tested, setTested] = useState(false);
  const [kinds, setKindsState] = useState<string[] | null>(null);
  const [stations, setStationsState] = useState<string[] | null>(null);
  useEffect(() => { pushState().then(setState).catch(() => setState("unsupported")); }, []);
  useEffect(() => {
    if (state !== "on") return;
    getKinds().then(setKindsState).catch(() => setKindsState(null));
    getStations().then(setStationsState).catch(() => setStationsState(null));
  }, [state]);
  if (state === null || state === "unsupported") return null;

  const run = async (fn: () => Promise<PushState>) => {
    setBusy(true); setErr(null);
    try { setState(await fn()); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const status = state === "on" ? "Zapnutá"
    : state === "denied" ? "Zakázaná v nastavení prohlížeče"
    : state === "needs-install" ? "Na iPhonu jen z ikony na ploše"
    : "Vypnutá";

  return (
    <section className="block alerts-card" aria-label="Upozornění do telefonu">
      <div className="alerts-row">
        <div className={state === "on" ? "alerts-icon on" : "alerts-icon"} aria-hidden><Bell size={20} strokeWidth={1.6} /></div>
        <div className="alerts-text">
          <h3>Upozornění do telefonu</h3>
          <p className={state === "denied" ? "alerts-state warn" : "alerts-state"}>{status}</p>
        </div>
        {state === "off" && (
          <button type="button" className="btn primary" disabled={busy} onClick={() => run(async () => {
            const s = await subscribe();
            if (s === "on" && station().id !== STATIONS[0].id) await setStations([station().id]);
            return s;
          })}>
            {busy ? "Zapínám" : "Zapnout"}
          </button>
        )}
      </div>
      {err && <p className="alerts-hint">{err}</p>}
      <details className="alerts-more">
        <summary>{state === "on" ? "Co hlásí a nastavení" : "Co upozornění hlásí"}</summary>
        {state !== "on" && <p>Ranní přehled počasí, varování před mrazem, silným deštěm, sněhem, náledím a větrem, tipy na zahradu, nové rekordy a shrnutí týdne a měsíce. Každé se dá vypnout zvlášť</p>}
        {state === "on" && stations && (
          <>
            <p className="alerts-sub">Ze stanic</p>
            <ul className="alerts-kinds">
              {STATIONS.map((st) => (
                <li key={st.id}>
                  <label className="toggle">
                    <span className="alerts-kind-text"><span>{st.name}</span></span>
                    <input type="checkbox" checked={stations.includes(st.id)}
                      onChange={async (e) => {
                        const prev = stations;
                        const next = e.target.checked ? [...stations, st.id] : stations.filter((x) => x !== st.id);
                        setStationsState(next); setErr(null);
                        try { await setStations(next); } catch (x) { setStationsState(prev); setErr((x as Error).message); }
                      }} />
                    <span className="track" aria-hidden><span className="thumb" /></span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="alerts-sub">Co hlásit</p>
          </>
        )}
        {state === "on" && kinds && (
          <ul className="alerts-kinds">
            {KINDS.map((k) => (
              <li key={k.id}>
                <label className="toggle">
                  <span className="alerts-kind-text"><span>{k.label}</span><small>{k.hint}</small></span>
                  <input type="checkbox" checked={kinds.includes(k.id)}
                    onChange={async (e) => {
                      const prev = kinds;
                      const next = e.target.checked ? [...kinds, k.id] : kinds.filter((x) => x !== k.id);
                      setKindsState(next); setErr(null);
                      try { await setKinds(next); } catch (x) { setKindsState(prev); setErr((x as Error).message); }
                    }} />
                  <span className="track" aria-hidden><span className="thumb" /></span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {state === "needs-install" && <p><Link to="/napoveda">Jak si dát ikonu na plochu</Link></p>}
        {state === "denied" && <p>Povolit se dají v nastavení prohlížeče u téhle stránky</p>}
        {state === "on" && (
          <div className="alerts-actions">
            <button type="button" className="btn" disabled={busy || tested}
              onClick={async () => { setTested(true); await sendTest(); }}>
              {tested ? "Zkouška odeslána" : "Poslat zkoušku"}
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => run(unsubscribe)}>Vypnout</button>
          </div>
        )}
      </details>
    </section>
  );
}
