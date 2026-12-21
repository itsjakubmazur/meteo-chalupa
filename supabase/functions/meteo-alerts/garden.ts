// Zahradní kalendář pro chalupu (Těšínsko, ~300 m n. m.) a jeho vyhodnocení
// podle 16denní předpovědi: teplota půdy, noční minima, mrazy.
// Termíny jsou obvyklé pro podhůří; podmínky rozhodují, jestli je teď vhodná chvíle.
// KOPIE src/lib/garden.ts pro Edge Function (Deno nevidí do src). Po změně v appce zkopírovat znovu.
export type HourFc = { t: number; temp: number; precip: number; soil: number | null };
export type DayFc = { day: string; tmin: number; tmax: number; precip: number; snow: number; et0: number };
function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export type Crop = {
  name: string;
  action: string;          // „výsev ven“, „výsadba ven“, „předpěstovat doma“…
  from: string; to: string; // MM-DD
  minSoil?: number;        // půda v 6 cm, denní průměr aspoň
  maxSoil?: number;        // pro podzimní sázení: půda už vychladlá
  minNight?: number;       // noční minima aspoň … po `nights` dní
  nights?: number;
  noFrostBelow?: number;   // v příštích `frostDays` dnech nesmí klesnout pod
  frostDays?: number;
  frostSoon?: boolean;     // tip jen když se blíží mráz (sklizeň)
  note?: string;
};

export const CROPS: Crop[] = [
  { name: "Paprika a celer", action: "předpěstovat doma", from: "02-10", to: "03-20", note: "na parapet, do tepla" },
  { name: "Rajčata", action: "předpěstovat doma", from: "03-01", to: "04-05" },
  { name: "Okurky a cukety", action: "předpěstovat doma", from: "04-15", to: "05-10" },
  { name: "Ředkvičky", action: "výsev ven", from: "03-20", to: "09-10", minSoil: 5, noFrostBelow: -3, frostDays: 5 },
  { name: "Hrách", action: "výsev ven", from: "03-25", to: "05-10", minSoil: 5, noFrostBelow: -4, frostDays: 5 },
  { name: "Mrkev a petržel", action: "výsev ven", from: "03-25", to: "05-31", minSoil: 6, noFrostBelow: -3, frostDays: 5 },
  { name: "Cibule sazečka", action: "výsadba ven", from: "03-25", to: "04-30", minSoil: 5, noFrostBelow: -4, frostDays: 5 },
  { name: "Salát", action: "výsadba ven", from: "04-05", to: "08-15", minSoil: 7, noFrostBelow: -2, frostDays: 7 },
  { name: "Kapusta a kedlubny", action: "výsadba ven", from: "04-15", to: "07-15", minSoil: 8, noFrostBelow: -2, frostDays: 7 },
  { name: "Brambory", action: "výsadba ven", from: "04-15", to: "05-25", minSoil: 8, noFrostBelow: 0, frostDays: 7 },
  { name: "Fazole", action: "výsev ven", from: "05-12", to: "06-25", minSoil: 12, noFrostBelow: 1, frostDays: 14 },
  { name: "Okurky", action: "výsev ven", from: "05-15", to: "06-15", minSoil: 14, minNight: 10, nights: 7, noFrostBelow: 3, frostDays: 14 },
  { name: "Rajčata", action: "výsadba ven", from: "05-15", to: "06-10", minNight: 8, nights: 10, noFrostBelow: 3, frostDays: 14, note: "až po zmrzlých mužích" },
  { name: "Papriky", action: "výsadba ven", from: "05-20", to: "06-10", minNight: 10, nights: 10, noFrostBelow: 4, frostDays: 14 },
  { name: "Cukety a dýně", action: "výsadba ven", from: "05-15", to: "06-15", minNight: 8, nights: 7, noFrostBelow: 3, frostDays: 14 },
  { name: "Rajčata a papriky", action: "sklidit před mrazem", from: "08-20", to: "10-31", frostSoon: true },
  { name: "Česnek", action: "sázet ven", from: "09-25", to: "11-10", maxSoil: 15, noFrostBelow: -6, frostDays: 7, note: "stroužky špičkou nahoru, 5 cm hluboko" },
  { name: "Tulipány a narcisy", action: "sázet cibule", from: "09-15", to: "11-15", maxSoil: 13, noFrostBelow: -6, frostDays: 7 },
  { name: "Ovocné stromy", action: "zimní řez", from: "02-01", to: "03-31", noFrostBelow: -5, frostDays: 3, note: "za suchého dne, když nemrzne pod −5 °C" },
];

export type CropStatus =
  | { kind: "now"; crop: Crop; endsIn: number }
  | { kind: "soon"; crop: Crop; day: string }
  | { kind: "wait"; crop: Crop; reason: string }
  | { kind: "upcoming"; crop: Crop; inDays: number };

const mdOf = (day: string) => day.slice(5);
const between = (md: string, a: string, b: string) => md >= a && md <= b;
const daysUntilMd = (today: string, md: string) => {
  const y = Number(today.slice(0, 4));
  let t = Date.parse(`${y}-${md}`);
  if (t < Date.parse(today)) t = Date.parse(`${y + 1}-${md}`);
  return Math.round((t - Date.parse(today)) / 86400000);
};

/** Průměrná teplota půdy za den z hodinové předpovědi. */
export function soilByDay(hours: HourFc[]): Map<string, number> {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit" });
  const acc = new Map<string, { s: number; n: number }>();
  for (const h of hours) {
    if (h.soil === null) continue;
    const d = fmt.format(new Date(h.t));
    const a = acc.get(d) ?? { s: 0, n: 0 };
    a.s += h.soil; a.n++;
    acc.set(d, a);
  }
  return new Map([...acc].map(([d, a]) => [d, a.s / a.n]));
}

const n0 = (v: number) => Math.round(v).toString().replace("-", "−");

/** Splní crop podmínky, když začneme v den index i předpovědi? Vrací důvod, proč ne. */
function check(c: Crop, days: DayFc[], soil: Map<string, number>, i: number): string | null {
  const d = days[i];
  if (!d) return "mimo předpověď";
  if (c.minSoil !== undefined) {
    const s = soil.get(d.day);
    if (s === undefined) return "mimo předpověď";
    if (s < c.minSoil) return `půda má ${n0(s)} °C, potřebuje aspoň ${c.minSoil}`;
  }
  if (c.maxSoil !== undefined) {
    const s = soil.get(d.day);
    if (s !== undefined && s > c.maxSoil) return `půda je ještě teplá (${n0(s)} °C)`;
  }
  if (c.minNight !== undefined) {
    const span = days.slice(i, i + (c.nights ?? 7));
    if (span.length < Math.min(5, c.nights ?? 7)) return "mimo předpověď";
    const low = Math.min(...span.map((x) => x.tmin));
    if (low < c.minNight) return `noci kolem ${n0(low)} °C, potřebuje aspoň ${c.minNight}`;
  }
  if (c.noFrostBelow !== undefined) {
    const span = days.slice(i, i + (c.frostDays ?? 7));
    const low = Math.min(...span.map((x) => x.tmin));
    if (low < c.noFrostBelow) return low < 0 ? `v příštích dnech mrzne až ${n0(low)} °C` : `noci ještě kolem ${n0(low)} °C`;
  }
  return null;
}

export function evaluateCrops(today: string, days: DayFc[], hours: HourFc[]): CropStatus[] {
  const soil = soilByDay(hours);
  const fut = days.filter((d) => d.day >= today);
  const md = mdOf(today);
  const out: CropStatus[] = [];
  for (const c of CROPS) {
    if (between(md, c.from, c.to)) {
      const endsIn = daysUntilMd(today, c.to);
      if (c.frostSoon) {
        const cold = fut.slice(0, 5).find((d) => d.tmin < 2);
        if (cold) out.push({ kind: "now", crop: { ...c, note: `v noci na ${Number(cold.day.slice(8))}. ${Number(cold.day.slice(5, 7))}. až ${n0(cold.tmin)} °C` }, endsIn });
        continue;
      }
      const why = check(c, fut, soil, 0);
      if (!why) { out.push({ kind: "now", crop: c, endsIn }); continue; }
      let found: string | null = null;
      for (let i = 1; i < fut.length - 2; i++) {
        if (mdOf(fut[i].day) > c.to) break;
        if (!check(c, fut, soil, i)) { found = fut[i].day; break; }
      }
      out.push(found ? { kind: "soon", crop: c, day: found } : { kind: "wait", crop: c, reason: why });
    } else {
      const inDays = daysUntilMd(today, c.from);
      if (inDays <= 150 && !c.frostSoon) out.push({ kind: "upcoming", crop: c, inDays });
    }
  }
  const rank = { now: 0, soon: 1, wait: 2, upcoming: 3 } as const;
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || (a.kind === "upcoming" && b.kind === "upcoming" ? a.inDays - b.inDays : 0));
}

export type Tip = { icon: "frost" | "snow" | "water" | "sun" | "ok"; title: string; text: string };

/** Úkoly na nejbližší dny podle předpovědi a srážek ze stanice. */
export function gardenTips(today: string, days: DayFc[], rain7: number | null): Tip[] {
  const fut = days.filter((d) => d.day >= today);
  const m = Number(today.slice(5, 7));
  const tips: Tip[] = [];
  const dl = (d: string) => `${Number(d.slice(8))}. ${Number(d.slice(5, 7))}.`;
  const growing = m >= 4 && m <= 10;

  const frost = fut.slice(0, 4).find((d) => d.tmin < 0);
  if (frost && growing) {
    tips.push({ icon: "frost", title: "Zakryj citlivé rostliny", text: `V noci na ${dl(frost.day)} má mrznout až ${n0(frost.tmin)} °C. Netkaná textilie nebo kbelík přes sazenice stačí` });
  }
  const hard = fut.slice(0, 7).find((d) => d.tmin <= -10);
  if (hard && !growing) {
    tips.push({ icon: "frost", title: "Silný mráz", text: `Kolem ${dl(hard.day)} až ${n0(hard.tmin)} °C. Růže, jahody a mladé stromky přikryj chvojím, vypusť vodu z hadic a sudu` });
  }
  const snow = fut.slice(0, 4).find((d) => d.snow >= 5);
  if (snow) {
    tips.push({ icon: "snow", title: "Bude sněžit", text: `${dl(snow.day)} asi ${n0(snow.snow)} cm. Mokrý sníh z keřů a jehličnanů setřes, ať se nelámou` });
  }
  if (growing) {
    const et = fut.slice(0, 5).reduce((a, d) => a + d.et0, 0);
    const rainNext = fut.slice(0, 5).reduce((a, d) => a + d.precip, 0);
    const supply = (rain7 ?? 0) * 0.5 + rainNext;
    if (et - supply > 8) {
      tips.push({ icon: "water", title: "Zalévat", text: `Za týden napršelo ${n0(rain7 ?? 0)} mm a dalších 5 dní skoro nic. Rostliny vypaří asi ${n0(et)} mm, zalévej ráno nebo večer` });
    } else if (rainNext >= 10) {
      tips.push({ icon: "ok", title: "Zalévat netřeba", text: `Do 5 dní má napršet asi ${n0(rainNext)} mm` });
    }
    const hot = fut.slice(0, 5).find((d) => d.tmax >= 30);
    if (hot) tips.push({ icon: "sun", title: "Vedro", text: `${dl(hot.day)} až ${n0(hot.tmax)} °C. Saláty přistiň, zalévej brzy ráno` });
  }
  return tips;
}

/** Součet srážek ze stanice za posledních n dní (bez dneška). */
export function rainSum(daily: { day: string; precip_mm: number | null }[], today: string, n: number): number | null {
  const from = addDays(today, -n);
  const rows = daily.filter((d) => d.day >= from && d.day < today);
  if (rows.length < n * 0.7) return null;
  return rows.reduce((a, d) => a + (d.precip_mm ?? 0), 0);
}
