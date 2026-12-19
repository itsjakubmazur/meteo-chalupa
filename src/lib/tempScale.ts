// Teplotní škála ze zadání, interpolovaná v OKLCH.

const STOPS: [number, string][] = [
  [-15, "#3B5B9A"],
  [0, "#6A9CCB"],
  [10, "#7DB39A"],
  [20, "#E2B54E"],
  [28, "#DC6B2F"],
  [35, "#A8322B"],
];

type Lch = [number, number, number];

const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLin = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function hexToOklch(hex: string): Lch {
  const r = toLin(parseInt(hex.slice(1, 3), 16) / 255);
  const g = toLin(parseInt(hex.slice(3, 5), 16) / 255);
  const b = toLin(parseInt(hex.slice(5, 7), 16) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180) / Math.PI];
}

function oklchToHex([L, C, H]: Lch): string {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return "#" + rgb
    .map((c) => Math.round(Math.min(1, Math.max(0, fromLin(c))) * 255).toString(16).padStart(2, "0"))
    .join("");
}

const LCH = STOPS.map(([t, hex]) => [t, hexToOklch(hex)] as const);
const cache = new Map<number, string>();

export function tempColor(t: number | null | undefined): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return "var(--paper-2)";
  const key = Math.round(t * 4) / 4;
  const hit = cache.get(key);
  if (hit) return hit;
  let out: string;
  if (key <= LCH[0][0]) out = STOPS[0][1];
  else if (key >= LCH[LCH.length - 1][0]) out = STOPS[STOPS.length - 1][1];
  else {
    const i = LCH.findIndex(([v]) => v > key);
    const [t0, c0] = LCH[i - 1];
    const [t1, c1] = LCH[i];
    const f = (key - t0) / (t1 - t0);
    let dh = c1[2] - c0[2];
    if (dh > 180) dh -= 360;
    if (dh < -180) dh += 360;
    out = oklchToHex([c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + dh * f]);
  }
  cache.set(key, out);
  return out;
}

/** Stopy svislého gradientu pro rozsah [min, max] (nahoře max). */
export function gradientStops(min: number, max: number, steps = 12): { offset: number; color: string }[] {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    out.push({ offset: f, color: tempColor(max - (max - min) * f) });
  }
  return out;
}
