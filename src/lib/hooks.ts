import { useEffect, useRef, useState } from "react";
import { station } from "./station";

// ── Načítání s pamětí: nejdřív poslední uložená data, pak čerstvá ze sítě ────
type QueryState<T> = {
  data: T | undefined;
  error: string | null;
  /** čas, kdy byla data stažena (ms) */
  fetchedAt: number | null;
  /** true = zobrazujeme uložená data, protože síť selhala */
  stale: boolean;
  loading: boolean;
};

// mezipaměť zvlášť pro každou stanici (chalupa si nechává původní klíče)
const BASE = "meteo:v1:";
const prefix = () => (station().id === "IVENDR18" ? BASE : `${BASE}${station().id}:`);
const listeners = new Set<() => void>();
export const refreshAll = () => listeners.forEach((f) => f());

export function useQuery<T>(key: string, fn: () => Promise<T>, deps: unknown[] = []): QueryState<T> {
  const [state, setState] = useState<QueryState<T>>(() => {
    const cached = read<T>(key);
    return { data: cached?.data, fetchedAt: cached?.at ?? null, error: null, stale: false, loading: true };
  });
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let alive = true;
    const cached = read<T>(key);
    setState({ data: cached?.data, fetchedAt: cached?.at ?? null, error: null, stale: false, loading: true });
    const run = () => {
      fnRef.current().then(
        (data) => {
          if (!alive) return;
          const at = Date.now();
          write(key, data, at);
          setState({ data, fetchedAt: at, error: null, stale: false, loading: false });
        },
        (e: Error) => {
          if (!alive) return;
          setState((s) => ({ ...s, error: e.message, stale: s.data !== undefined, loading: false }));
        },
      );
    };
    run();
    listeners.add(run);
    return () => { alive = false; listeners.delete(run); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ...deps]);

  return state;
}

/** Stáhne data dopředu do mezipaměti (předchozí den/měsíc), aby listování bylo okamžité. */
export function prefetch<T>(key: string, fn: () => Promise<T>) {
  if (read(key)) return;
  fn().then((data) => write(key, data, Date.now()), () => {});
}

function read<T>(key: string): { data: T; at: number } | null {
  try {
    const raw = localStorage.getItem(prefix() + key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function write(key: string, data: unknown, at: number) {
  try {
    localStorage.setItem(prefix() + key, JSON.stringify({ data, at }));
  } catch {
    // plné úložiště: smaž staré položky a zkus to znovu
    Object.keys(localStorage).filter((k) => k.startsWith(BASE)).forEach((k) => localStorage.removeItem(k));
  }
}

// ── Obnova dat: každých 5 min a při návratu do appky ───────────────────────
export function useAutoRefresh() {
  useEffect(() => {
    const id = setInterval(refreshAll, 5 * 60000);
    const onVis = () => document.visibilityState === "visible" && refreshAll();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", refreshAll);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", refreshAll);
    };
  }, []);
}

export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

// ── Plynulá změna čísla ─────────────────────────────────────────────────────
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (t: number) => {
  // aproximace cubic-bezier(.2,.7,.2,1)
  return 1 - Math.pow(1 - t, 3);
};

export function useTween(target: number | null | undefined, ms = 600): number | null {
  const [value, setValue] = useState<number | null>(target ?? null);
  const from = useRef<number | null>(target ?? null);
  useEffect(() => {
    if (target === null || target === undefined) { setValue(null); from.current = null; return; }
    const start = from.current;
    if (start === null || reduced()) { setValue(target); from.current = target; return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const f = Math.min(1, (t - t0) / ms);
      const v = start + (target - start) * ease(f);
      setValue(v);
      from.current = v;
      if (f < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

// ── Šířka prvku pro ostré SVG grafy ─────────────────────────────────────────
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
