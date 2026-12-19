// Posouvání prstem / myší po grafu: hodnota pod prstem se ukáže v hlavičce grafu.
// Dotyk: svislý pohyb dál posouvá stránkou (touch-action: pan-y), vodorovný
// tah ukazuje hodnoty. Klepnutí výběr podrží, druhé klepnutí na stejné místo ho zruší.
// Myš: najetí ukazuje hodnoty, kliknutí otevře detail (onActivate).
// Klávesnice: šipky posouvají, Enter otevře detail, Esc zruší.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

export type Cursor = { value: number | null; onValue: (v: number | null) => void };

export function useScrub({
  toValue, step, onActivate, cursor,
}: {
  /** x v pixelech od levého okraje prvku → hodnota (index nebo čas), null = mimo data */
  toValue: (x: number, width: number) => number | null;
  /** další / předchozí hodnota pro šipky */
  step?: (v: number | null, dir: 1 | -1) => number | null;
  onActivate?: (v: number) => void;
  /** sdílený kurzor (synchronizace více grafů) */
  cursor?: Cursor;
}) {
  const [own, setOwn] = useState<number | null>(null);
  const value = cursor ? cursor.value : own;
  const set = cursor ? cursor.onValue : setOwn;
  const valueRef = useRef(value);
  valueRef.current = value;
  const kind = useRef<string>("mouse");
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const pos = (e: { clientX: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect();
    return toValue(e.clientX - r.left, r.width);
  };

  const bind = {
    tabIndex: 0,
    style: { touchAction: "pan-y" } as const,
    onPointerDown(e: PointerEvent<Element>) {
      kind.current = e.pointerType;
      e.preventDefault(); // klepnutí nemá dávat fokus (rámeček), klávesnice ho dál dostane
      if (e.pointerType === "mouse") return;
      const v = pos(e);
      clearTimeout(timer.current);
      // krátké zpoždění: když prst hned začne posouvat stránkou, výběr se neukáže
      timer.current = window.setTimeout(() => set(v !== null && v === valueRef.current ? null : v), 90);
    },
    onPointerMove(e: PointerEvent<Element>) {
      if (e.pointerType !== "mouse" && e.buttons === 0) return;
      kind.current = e.pointerType;
      clearTimeout(timer.current);
      set(pos(e));
    },
    onPointerCancel() { clearTimeout(timer.current); },
    onPointerLeave(e: PointerEvent<Element>) { if (e.pointerType === "mouse") set(null); },
    onClick(e: React.MouseEvent<Element>) {
      if (kind.current !== "mouse" || !onActivate) return;
      const v = pos(e);
      if (v !== null) onActivate(v);
    },
    onKeyDown(e: KeyboardEvent<Element>) {
      kind.current = "keyboard";
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && step) {
        e.preventDefault();
        set(step(valueRef.current, e.key === "ArrowRight" ? 1 : -1));
      } else if (e.key === "Enter" && valueRef.current !== null && onActivate) {
        onActivate(valueRef.current);
      } else if (e.key === "Escape") set(null);
    },
    onBlur() { if (kind.current === "keyboard") set(null); },
  };

  /** dotykem vybraná hodnota → v hlavičce je tlačítko Detail, myší stačí kliknout */
  const touchLike = () => kind.current !== "mouse";
  return { value, set, bind, touchLike };
}

export type Read = { when: string; main: ReactNode; muted?: boolean; subs?: ReactNode[] } | null;

/** Hlavička grafu: název, při posouvání místo něj hodnoty pod prstem.
 *  Má pevnou výšku, aby graf při klepnutí neposkočil. */
export function ChartHead({
  title, read, action, onAction,
}: {
  title: string;
  read: Read;
  action?: string;
  onAction?: (() => void) | null;
}) {
  const subs = (read?.subs ?? []).filter(Boolean);
  return (
    <div className="chart-head" aria-live="polite">
      {read ? (
        <div className="readout">
          <div className="readout-values">
            <div className="r-top">
              <span className="r-when">{read.when}</span>
              <span className={read.muted ? "r-main muted" : "r-main"}>{read.main}</span>
            </div>
            {subs.length > 0 && <div className="r-subs">{subs.map((x, i) => <span key={i}>{x}</span>)}</div>}
          </div>
          {action && onAction && (
            <button type="button" className="readout-action" onClick={onAction}>{action}</button>
          )}
        </div>
      ) : (
        <h3 className="chart-title">{title}</h3>
      )}
    </div>
  );
}

/** Nejbližší prvek seřazeného pole časů (ms). */
export function nearest(times: number[], t: number): number {
  let lo = 0, hi = times.length - 1;
  if (hi < 0) return -1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < t) lo = mid; else hi = mid;
  }
  return Math.abs(times[lo] - t) <= Math.abs(times[hi] - t) ? lo : hi;
}
