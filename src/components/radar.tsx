// Srážkový radar: snímky ČHMÚ za poslední 2 hodiny přes světlou mapu,
// smyčka se zastaví na posledním snímku. Načítá se, až je karta vidět.
import { useEffect, useRef, useState } from "react";
import { station } from "../lib/station";
import { clock } from "../lib/format";

type Frame = { time: number; url: string };

// Sloučený radar ČHMÚ (CZRAD, radary Brdy a Skalky): PNG po 5 minutách, rozlišení 1 km,
// projekce stejná jako webové mapy (EPSG:3857). Varianta „masked“ ukazuje plnou barvou jen
// srážky, které opravdu dopadají na zem. Volná data ČHMÚ (opendata.chmi.cz).
const CHMI = "https://opendata.chmi.cz/meteorology/weather/radar/composite/maxz/png_masked/";
const IMG = { west: 11.267, east: 20.77, north: 52.167, south: 48.047 }; // celý obrázek
const STEP = 10 * 60000, FRAMES = 13; // 2 hodiny po 10 minutách
const Z = 8, SRC = 520; // podkladová mapa: zoom 8, na šířku ~520 bodů mapy (~200 km)
const pad = (n: number) => String(n).padStart(2, "0");
const chmiUrl = (t: number) => {
  const d = new Date(t);
  return `${CHMI}pacz2gmaps3.z_max3d.${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}.${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}.0.png`;
};
const probe = (url: string) => new Promise<boolean>((res) => {
  const im = new Image();
  im.onload = () => res(true); im.onerror = () => res(false);
  im.src = url;
});
/** Nejnovější snímek: ČHMÚ ho vystaví pár minut po termínu, adresář se z prohlížeče číst nedá. */
async function latestFrames(): Promise<Frame[]> {
  const base = Math.floor(Date.now() / 300000) * 300000;
  for (let k = 0; k < 6; k++) {
    const t = base - k * 300000;
    if (await probe(chmiUrl(t))) {
      return Array.from({ length: FRAMES }, (_, j) => {
        const tt = t - (FRAMES - 1 - j) * STEP;
        return { time: tt, url: chmiUrl(tt) };
      });
    }
  }
  throw new Error("radar nedostupný");
}

/** Světové pixely Web Mercatoru pro daný zoom. */
function world(lat: number, lon: number, z: number) {
  const n = 256 * 2 ** z, r = (lat * Math.PI) / 180;
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n };
}

function useInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setSeen(true); }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

export function Radar() {
  const [ref, seen] = useInView<HTMLElement>();
  const [missing, setMissing] = useState<Set<number>>(new Set());
  const loaded = useRef(false);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [err, setErr] = useState(false);
  const [w, setW] = useState(340);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!seen) return;
    let stop = false;
    const load = () =>
      latestFrames()
        .then((f) => {
          if (stop) return;
          // poprvé se smyčka jednou přehraje až k poslednímu snímku, při obnovení skočí rovnou na něj
          const first = !loaded.current; loaded.current = true;
          setFrames(f); setMissing(new Set()); setErr(false);
          if (first) { setI(0); setPlaying(true); } else { setI(f.length - 1); setPlaying(false); }
        })
        .catch(() => !stop && setErr(true));
    load();
    const id = setInterval(load, 5 * 60000);
    return () => { stop = true; clearInterval(id); };
  }, [seen]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [seen]);

  useEffect(() => {
    if (!playing || frames.length < 2) return;
    const id = setTimeout(() => {
      setI((v) => {
        if (v >= frames.length - 1) { setPlaying(false); return v; }
        return v + 1;
      });
    }, i === 0 ? 900 : 450);
    return () => clearTimeout(id);
  }, [playing, i, frames.length]);

  // chalupa je kousek od východního okraje radaru, proto ji posuneme vpravo od středu
  const home = world(station().lat, station().lon, Z);
  const cx = home.x - SRC * (station().slug === "chalupa" ? 0.14 : 0), cy = home.y;
  const x0 = Math.floor((cx - SRC / 2) / 256), y0 = Math.floor((cy - SRC / 2) / 256);
  const x1 = Math.floor((cx + SRC / 2) / 256), y1 = Math.floor((cy + SRC / 2) / 256);
  const s = w / SRC;
  const tiles: [number, number][] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles.push([x, y]);
  const nw = world(IMG.north, IMG.west, Z), se = world(IMG.south, IMG.east, Z);
  const homeLeft = (home.x - cx) * s + w / 2, homeTop = (home.y - cy) * s + w / 2;
  const f = frames[i];
  const lastT = frames.at(-1)?.time ?? 0;
  const label = f ? (f.time === lastT ? `poslední snímek ${clock(f.time)}` : clock(f.time)) : "";

  return (
    <section ref={ref} className="block card radar" aria-label="Srážkový radar">
      <h2 className="card-title">Srážkový radar</h2>
      <div ref={box} className="radar-map">
        {seen && (
          <div className="radar-inner" style={{ transform: `translate(${w / 2}px, ${w / 2}px) scale(${s}) translate(${-(cx - x0 * 256)}px, ${-(cy - y0 * 256)}px)` }}>
            {tiles.map(([x, y]) => (
              <img key={`b${x}-${y}`} className="radar-tile base" alt="" draggable={false}
                src={`https://tile.openstreetmap.org/${Z}/${x}/${y}.png`}
                style={{ left: (x - x0) * 256, top: (y - y0) * 256 }} />
            ))}
            {frames.map((fr, fi) => (
              <img key={fr.time} className="radar-img" alt="" draggable={false} src={fr.url}
                onError={() => setMissing((m) => new Set(m).add(fr.time))}
                style={{ left: nw.x - x0 * 256, top: nw.y - y0 * 256, width: se.x - nw.x, height: se.y - nw.y, opacity: fi === i && !missing.has(fr.time) ? 0.9 : 0 }} />
            ))}
          </div>
        )}
        <span className="radar-home" aria-hidden style={{ left: homeLeft, top: homeTop }} />
        {err && <p className="radar-err">Radar ČHMÚ se teď nepodařilo načíst</p>}
        {f && missing.has(f.time) && <p className="radar-err">Tenhle snímek ČHMÚ nemá</p>}
      </div>
      <div className="radar-ctrl">
        <button type="button" className="radar-play" aria-label={playing ? "Zastavit" : "Přehrát"}
          onClick={() => { if (!playing && i >= frames.length - 1) setI(0); setPlaying(!playing); }} disabled={frames.length < 2}>
          {playing
            ? <svg viewBox="0 0 24 24" width="18" height="18"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
            : <svg viewBox="0 0 24 24" width="18" height="18"><path d="M7 4.5v15l12-7.5z" /></svg>}
        </button>
        <input type="range" min={0} max={Math.max(0, frames.length - 1)} value={i} aria-label="Čas snímku"
          onChange={(e) => { setPlaying(false); setI(Number(e.target.value)); }} />
        <span className="radar-time">{label}</span>
      </div>
      <p className="muted small">Tečka je {station().name === "Chalupa" ? "chalupa" : station().name}. Modrá a zelená slabý déšť nebo sníh, žlutá a červená silný, bouřka. Světlejší barvy jsou srážky, které nedopadnou na zem. Data ČHMÚ, mapa © OpenStreetMap</p>
    </section>
  );
}
