// Stanice v appce. Vybraná stanice se pamatuje v telefonu; odkaz s ?stanice=brno ji přepne.
// Přepnutí znovu vykreslí celou appku, takže zbytek kódu si stanici jen přečte přes station().

import { useSyncExternalStore } from "react";

export type StationInfo = {
  id: string;
  slug: string;
  name: string;
  /** „na chalupě“, „v Brně“ */
  loc: string;
  /** „pro Vendryni“ */
  forPlace: string;
  lat: number;
  lon: number;
  /** co stanice měří navíc k teplotě, vlhkosti a tlaku */
  wind: boolean;
  rain: boolean;
  /** záložka Zahrada (kalendář je pro chalupu) */
  garden: boolean;
};

export const STATIONS: StationInfo[] = [
  { id: "IVENDR18", slug: "chalupa", name: "Chalupa", loc: "na chalupě", forPlace: "pro Vendryni",
    lat: 49.6814, lon: 18.7346, wind: true, rain: true, garden: true },
  { id: "IBRNO445", slug: "brno", name: "Brno", loc: "v Brně", forPlace: "pro Brno",
    lat: 49.2020, lon: 16.6020, wind: false, rain: false, garden: false },
];

const KEY = "meteo:station";
const listeners = new Set<() => void>();

function initial(): StationInfo {
  try {
    const q = new URLSearchParams(location.search).get("stanice");
    const fromUrl = STATIONS.find((s) => s.slug === q);
    if (fromUrl) {
      localStorage.setItem(KEY, fromUrl.slug);
      return fromUrl;
    }
    return STATIONS.find((s) => s.slug === localStorage.getItem(KEY)) ?? STATIONS[0];
  } catch {
    return STATIONS[0];
  }
}

let current = initial();

export const station = () => current;

export function setStation(slug: string) {
  const next = STATIONS.find((s) => s.slug === slug);
  if (!next || next.id === current.id) return;
  current = next;
  try { localStorage.setItem(KEY, slug); } catch { /* soukromý režim */ }
  listeners.forEach((f) => f());
}

export function useStation(): StationInfo {
  return useSyncExternalStore(
    (f) => { listeners.add(f); return () => listeners.delete(f); },
    () => current,
  );
}
