// České formátování: desetinná čárka, skutečné minus, data česky, čas v Europe/Prague.

export const TZ = "Europe/Prague";
const MINUS = "\u2212";

export function num(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const s = new Intl.NumberFormat("cs-CZ", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v);
  return s.replace("-", MINUS).replace(/\u00a0/g, "\u202f");
}

export const temp = (v: number | null | undefined, digits = 1) => `${num(v, digits)}\u00a0°C`;

const MONTHS_GEN = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];
export const MONTHS = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];
const MONTHS_LOC = ["v lednu", "v únoru", "v březnu", "v dubnu", "v květnu", "v červnu", "v červenci", "v srpnu", "v září", "v říjnu", "v listopadu", "v prosinci"];
const WEEKDAYS = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"];

export const monthIn = (m: number) => MONTHS_LOC[m - 1];

/** "YYYY-MM-DD" → "16. prosince 2026" */
export function dayLong(day: string, withYear = true): string {
  const [y, m, d] = day.split("-").map(Number);
  return withYear ? `${d}. ${MONTHS_GEN[m - 1]} ${y}` : `${d}. ${MONTHS_GEN[m - 1]}`;
}

export function dayWithWeekday(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${d}. ${MONTHS_GEN[m - 1]} ${y}`;
}

/** "YYYY-MM-DD" → "3. 7." */
export function dayShort(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${d}.\u00a0${m}.`;
}

const timeFmt = new Intl.DateTimeFormat("cs-CZ", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
export const clock = (iso: string | number | Date) => timeFmt.format(new Date(iso));

const hourFmt = new Intl.DateTimeFormat("cs-CZ", { timeZone: TZ, hour: "numeric" });
export const hourOf = (t: number) => Number(hourFmt.format(new Date(t)));

export function ago(iso: string, now = Date.now()): string {
  const min = Math.round((now - Date.parse(iso)) / 60000);
  if (min < 1) return "právě teď";
  if (min < 60) return `před ${min}\u00a0min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `před ${h}\u00a0h`;
  return `${dayLong(pragueDay(Date.parse(iso)))} v ${clock(iso)}`;
}

const DIRS = ["S", "SV", "V", "JV", "J", "JZ", "Z", "SZ"];
export function windDir(deg: number | null | undefined): string {
  if (deg === null || deg === undefined) return "";
  return DIRS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

// ── Kalendář v Europe/Prague ─────────────────────────────────────────────────
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** okamžik → lokální den "YYYY-MM-DD" */
export const pragueDay = (t: number | Date = Date.now()) => dayFmt.format(new Date(t));

function offsetMinutes(t: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(t));
  const g = (k: string) => Number(parts.find((p) => p.type === k)!.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second"));
  return (asUtc - t) / 60000;
}

/** lokální půlnoc dne → UTC okamžik (ms) */
export function dayStart(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const t = guess - offsetMinutes(guess) * 60000;
  return guess - offsetMinutes(t) * 60000;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export const ymKey = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
