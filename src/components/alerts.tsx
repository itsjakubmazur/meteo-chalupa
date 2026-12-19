// Karta „Upozornění do telefonu“: zapnutí push zpráv o mrazu, silném dešti a čidle.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { type PushState, pushState, sendTest, subscribe, unsubscribe } from "../lib/push";
import { Bell } from "./icons";

export function AlertsCard() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tested, setTested] = useState(false);
  useEffect(() => { pushState().then(setState).catch(() => setState("unsupported")); }, []);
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
          <button type="button" className="btn primary" disabled={busy} onClick={() => run(subscribe)}>
            {busy ? "Zapínám" : "Zapnout"}
          </button>
        )}
      </div>
      {err && <p className="alerts-hint">{err}</p>}
      <details className="alerts-more">
        <summary>{state === "on" ? "Co hlásí a nastavení" : "Co upozornění hlásí"}</summary>
        <p>Když bude v noci poprvé mrznout, silně pršet nebo čidlu dojdou baterie. A v neděli večer krátké shrnutí týdne</p>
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
