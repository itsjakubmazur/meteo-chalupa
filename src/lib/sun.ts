// Poloha slunce, východ a západ, fáze měsíce. Postup podle SunCalc (V. Agafonkin, BSD),
// zkrácený na to, co appka potřebuje. Čas v ms, úhly ve stupních.
import { station } from "./station";

const RAD = Math.PI / 180;
const DAY_MS = 86400000;
const J1970 = 2440588, J2000 = 2451545;
const E = RAD * 23.4397;

const toDays = (t: number) => t / DAY_MS - 0.5 + J1970 - J2000;
const fromJulian = (j: number) => (j + 0.5 - J1970) * DAY_MS;
const solarMeanAnomaly = (d: number) => RAD * (357.5291 + 0.98560028 * d);
const eclipticLongitude = (M: number) =>
  M + RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + RAD * 102.9372 + Math.PI;
const declination = (l: number, b: number) => Math.asin(Math.sin(b) * Math.cos(E) + Math.cos(b) * Math.sin(E) * Math.sin(l));
const rightAscension = (l: number, b: number) => Math.atan2(Math.sin(l) * Math.cos(E) - Math.tan(b) * Math.sin(E), Math.cos(l));
const siderealTime = (d: number, lw: number) => RAD * (280.16 + 360.9856235 * d) - lw;

/** Výška slunce nad obzorem (°) v čase t. */
export function sunAltitude(t: number, lat = station().lat, lon = station().lon): number {
  const lw = RAD * -lon, phi = RAD * lat, d = toDays(t);
  const M = solarMeanAnomaly(d), L = eclipticLongitude(M);
  const dec = declination(L, 0), ra = rightAscension(L, 0);
  const H = siderealTime(d, lw) - ra;
  return Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)) / RAD;
}

/** Východ, poledne a západ slunce pro den obsahující čas t. */
export function sunTimes(t: number, lat = station().lat, lon = station().lon): { rise: number; noon: number; set: number; noonAlt: number } {
  const lw = RAD * -lon, phi = RAD * lat;
  const d = toDays(t);
  const n = Math.round(d - 0.0009 - lw / (2 * Math.PI));
  const ds = 0.0009 + lw / (2 * Math.PI) + n;
  const M = solarMeanAnomaly(ds), L = eclipticLongitude(M), dec = declination(L, 0);
  const Jnoon = J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const h0 = -0.833 * RAD;
  const w = Math.acos((Math.sin(h0) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)));
  const a = 0.0009 + (w + lw) / (2 * Math.PI) + n;
  const Jset = J2000 + a + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const Jrise = Jnoon - (Jset - Jnoon);
  const noon = fromJulian(Jnoon);
  return { rise: fromJulian(Jrise), noon, set: fromJulian(Jset), noonAlt: sunAltitude(noon, lat, lon) };
}

/** Fáze měsíce: 0 nov, 0,25 první čtvrť, 0,5 úplněk, 0,75 poslední čtvrť; fraction = osvětlená část. */
export function moonPhase(t: number): { phase: number; fraction: number; name: string } {
  const d = toDays(t);
  const M = solarMeanAnomaly(d), L = eclipticLongitude(M);
  const sDec = declination(L, 0), sRa = rightAscension(L, 0);
  const Lm = RAD * (218.316 + 13.176396 * d), Mm = RAD * (134.963 + 13.064993 * d), F = RAD * (93.272 + 13.22935 * d);
  const l = Lm + RAD * 6.289 * Math.sin(Mm), b = RAD * 5.128 * Math.sin(F), dist = 385001 - 20905 * Math.cos(Mm);
  const mDec = declination(l, b), mRa = rightAscension(l, b);
  const sdist = 149598000;
  const phi = Math.acos(Math.sin(sDec) * Math.sin(mDec) + Math.cos(sDec) * Math.cos(mDec) * Math.cos(sRa - mRa));
  const inc = Math.atan2(sdist * Math.sin(phi), dist - sdist * Math.cos(phi));
  const angle = Math.atan2(Math.cos(sDec) * Math.sin(sRa - mRa),
    Math.sin(sDec) * Math.cos(mDec) - Math.cos(sDec) * Math.sin(mDec) * Math.cos(sRa - mRa));
  const fraction = (1 + Math.cos(inc)) / 2;
  const phase = 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI;
  const p = phase;
  const name = p < 0.03 || p > 0.97 ? "nov"
    : p < 0.22 ? "dorůstající srpek"
    : p < 0.28 ? "první čtvrť"
    : p < 0.47 ? "dorůstající měsíc"
    : p < 0.53 ? "úplněk"
    : p < 0.72 ? "ubývající měsíc"
    : p < 0.78 ? "poslední čtvrť"
    : "ubývající srpek";
  return { phase, fraction, name };
}

/** Dny do příštího úplňku (přibližně, z fáze). */
export function daysToFull(phase: number): number {
  const d = (0.5 - phase + 1) % 1;
  return Math.round(d * 29.53);
}
