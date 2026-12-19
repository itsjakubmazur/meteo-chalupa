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

  return (
    <section className="block alerts-card" aria-label="Upozornění do telefonu">
      <div className={state === "on" ? "alerts-icon on" : "alerts-icon"} aria-hidden><Bell size={22} strokeWidth={1.6} /></div>
      <div className="alerts-text">
        <h3>{state === "on" ? "Upozornění jsou zapnutá" : "Upozornění do telefonu"}</h3>
        <p>Když bude v noci poprvé mrznout, silně pršet nebo čidlu dojdou baterie. A v neděli večer krátké shrnutí týdne</p>
        {state === "needs-install" && (
          <p className="alerts-hint">Na iPhonu fungují jen z ikony na ploše. <Link to="/napoveda">Jak ji přidat</Link></p>
        )}
        {state === "denied" && (
          <p className="alerts-hint">Upozornění jsou v telefonu pro tuhle stránku zakázaná. Povolit se dají v nastavení prohlížeče</p>
        )}
        {err && <p className="alerts-hint">{err}</p>}
        <div className="alerts-actions">
          {state === "off" && (
            <button type="button" className="btn primary" disabled={busy} onClick={() => run(subscribe)}>
              {busy ? "Zapínám" : "Zapnout"}
            </button>
          )}
          {state === "on" && (
            <>
              <button type="button" className="btn" disabled={busy || tested}
                onClick={async () => { setTested(true); await sendTest(); }}>
                {tested ? "Zkouška odeslána" : "Poslat zkoušku"}
              </button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => run(unsubscribe)}>Vypnout</button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
