// Srážkový radar: snímky RainViewer za poslední ~2 hodiny přes světlou mapu,
// smyčka se zastaví na posledním snímku. Načítá se, až je karta vidět.
import { useEffect, useRef, useState } from "react";
import { LAT, LON } from "../lib/forecast";
import { clock } from "../lib/format";

type Frame = { time: number; path: string };
const Z = 7, SRC = 360; // kolik zdrojových pixelů je vidět na šířku (~440 km)

function tileXY(lat: number, lon: number, z: number) {
  const n = 2 ** z, r = (lat * Math.PI) / 180;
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
  const [host, setHost] = useState("");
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
      fetch("https://api.rainviewer.com/public/weather-maps.json")
        .then((r) => r.json())
        .then((d) => {
          if (stop) return;
          const f: Frame[] = [...(d.radar?.past ?? []), ...(d.radar?.nowcast ?? [])].slice(-12);
          setHost(d.host); setFrames(f); setI(f.length - 1); setErr(false);
        })
        .catch(() => !stop && setErr(true));
    load();
    const id = setInterval(load, 10 * 60000);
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

  const c = tileXY(LAT, LON, Z);
  const x0 = Math.floor(c.x) - 1, y0 = Math.floor(c.y) - 1;
  const s = w / SRC;
  const ox = (c.x - x0) * 256, oy = (c.y - y0) * 256;
  const tiles: [number, number][] = [];
  for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) tiles.push([x0 + dx, y0 + dy]);
  const f = frames[i];
  const lastT = frames.at(-1)?.time ?? 0;
  const label = f ? (f.time === lastT ? `poslední snímek ${clock(f.time * 1000)}` : clock(f.time * 1000)) : "";

  return (
    <section ref={ref} className="block card radar" aria-label="Srážkový radar">
      <h2 className="card-title">Srážkový radar</h2>
      <div ref={box} className="radar-map">
        {seen && (
          <div className="radar-inner" style={{ transform: `translate(${w / 2}px, ${w / 2}px) scale(${s}) translate(${-ox}px, ${-oy}px)` }}>
            {tiles.map(([x, y]) => (
              <img key={`b${x}${y}`} className="radar-tile base" alt="" draggable={false}
                src={`https://tile.openstreetmap.org/${Z}/${x}/${y}.png`}
                style={{ left: (x - x0) * 256, top: (y - y0) * 256 }} />
            ))}
            {host && frames.map((fr, fi) => tiles.map(([x, y]) => (
              <img key={`${fr.time}-${x}-${y}`} className="radar-tile rain" alt="" draggable={false}
                src={`${host}${fr.path}/256/${Z}/${x}/${y}/2/1_1.png`}
                style={{ left: (x - x0) * 256, top: (y - y0) * 256, opacity: fi === i ? 0.85 : 0 }} />
            )))}
          </div>
        )}
        <span className="radar-home" aria-hidden />
        {err && <p className="radar-err">Radar se nepodařilo načíst</p>}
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
      <p className="muted small">Tečka je chalupa. Modrá slabý déšť, žlutá a červená silný, bouřka. Data RainViewer, mapa © OpenStreetMap</p>
    </section>
  );
}
