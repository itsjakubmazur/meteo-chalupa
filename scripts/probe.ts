// Krok 0: ověření WU API pro stanici.
// Spuštění (Node 22.6+ umí TS nativně):  node --env-file=.env.local scripts/probe.ts
// Volitelně:  --skip-search  (vynechá binární hledání prvního dne)
//
// Spotřeba: 6 volání + max. 10 při hledání prvního dne. Mezi voláními 3 s.
// Surové odpovědi se ukládají do probe-output/ (v .gitignore).

import { mkdirSync, writeFileSync } from "node:fs";

const KEY = process.env.WU_API_KEY;
const STATION = process.env.WU_STATION_ID ?? "IVENDR18";
if (!KEY) {
  console.error("Chybí WU_API_KEY v .env.local");
  process.exit(1);
}

const BASE = "https://api.weather.com/v2/pws";
const COMMON = { stationId: STATION, format: "json", units: "m", numericPrecision: "decimal" };
const OUT = "probe-output";
mkdirSync(OUT, { recursive: true });

let calls = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Obs = Record<string, any> & { metric?: Record<string, any> };

async function wu(path: string, params: Record<string, string> = {}, label = path) {
  if (calls > 0) await sleep(3000);
  calls++;
  const qs = new URLSearchParams({ ...COMMON, ...params, apiKey: KEY! });
  const res = await fetch(`${BASE}/${path}?${qs}`);
  const text = await res.text();
  const safe = label.replace(/[^\w.-]+/g, "_");
  writeFileSync(`${OUT}/${safe}.txt`, `HTTP ${res.status}\n${text}`);
  if (res.status === 401 || res.status === 429) {
    console.error(`\n!! HTTP ${res.status} u ${label}, končím (volání: ${calls})`);
    process.exit(2);
  }
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, json, bytes: text.length };
}

const ymd = (d: Date) =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function describe(label: string, r: { status: number; json: any; bytes: number }) {
  console.log(`\n=== ${label}  HTTP ${r.status}, ${r.bytes} B`);
  const obs: Obs[] = r.json?.observations ?? [];
  console.log(`záznamů: ${obs.length}`);
  if (!obs.length) return obs;

  const first = obs[0];
  const top = Object.keys(first).filter((k) => k !== "metric");
  console.log(`klíče: ${top.join(", ")}`);
  if (first.metric) console.log(`metric: ${Object.keys(first.metric).join(", ")}`);

  // Které veličiny jsou vyplněné (aspoň jednou ne-null)
  const filled = new Set<string>();
  const empty = new Set<string>();
  for (const o of obs) {
    for (const [k, v] of Object.entries({ ...o, ...(o.metric ?? {}) })) {
      if (k === "metric") continue;
      (v === null || v === undefined ? empty : filled).add(k);
    }
  }
  const neverFilled = [...empty].filter((k) => !filled.has(k));
  console.log(`vždy null: ${neverFilled.join(", ") || "—"}`);

  // Rozlišení: mediánový rozestup časů
  const times = obs.map((o) => Date.parse(o.obsTimeUtc)).filter(Number.isFinite).sort((a, b) => a - b);
  if (times.length > 1) {
    const gaps = times.slice(1).map((t, i) => (t - times[i]) / 60000).sort((a, b) => a - b);
    console.log(
      `rozestup min: median ${gaps[Math.floor(gaps.length / 2)]}, min ${gaps[0]}, max ${gaps.at(-1)}; ` +
        `od ${obs[0].obsTimeLocal} do ${obs.at(-1)!.obsTimeLocal}`,
    );
  }

  // precipTotal: průběh přes den (posledních pár hodnot a případný reset)
  const pt = obs.map((o) => ({ t: o.obsTimeLocal, v: o.metric?.precipTotal }));
  const resets = pt.filter((p, i) => i > 0 && p.v != null && pt[i - 1].v != null && p.v < pt[i - 1].v);
  if (pt.some((p) => p.v != null)) {
    console.log(
      `precipTotal: první ${pt[0].v} (${pt[0].t}), poslední ${pt.at(-1)!.v}, max ${Math.max(
        ...pt.map((p) => p.v ?? 0),
      )}, poklesů ${resets.length}${resets.length ? ` (${resets.slice(0, 3).map((r) => r.t).join(", ")})` : ""}`,
    );
  }
  console.log(`ukázka: ${JSON.stringify(first).slice(0, 700)}`);
  return obs;
}

const today = new Date();
const yesterday = addDays(today, -1);
const halfYear = addDays(today, -182);

describe("observations/current", await wu("observations/current", {}, "current"));
describe("observations/all/1day", await wu("observations/all/1day", {}, "all_1day"));
for (const d of [yesterday, halfYear, new Date(2025, 4, 1)]) {
  describe(`history/all ${ymd(d)}`, await wu("history/all", { date: ymd(d) }, `history_all_${ymd(d)}`));
}
describe(`history/daily ${ymd(yesterday)}`, await wu("history/daily", { date: ymd(yesterday) }, `history_daily_${ymd(yesterday)}`));

// Binární hledání prvního dne s daty (history/daily je nejmenší odpověď).
if (!process.argv.includes("--skip-search")) {
  const hasData = async (d: Date) => {
    const r = await wu("history/daily", { date: ymd(d) }, `search_${ymd(d)}`);
    const n = r.json?.observations?.length ?? 0;
    console.log(`  ${ymd(d)}: HTTP ${r.status}, záznamů ${n}`);
    return n > 0;
  };
  console.log("\n=== Hledání prvního dne s daty (2025-01-01 … 2025-08-31)");
  let lo = new Date(2025, 0, 1); // předpoklad: bez dat
  let hi = new Date(2025, 7, 31); // předpoklad: s daty
  let budget = 10;
  while (budget-- > 0) {
    const span = Math.round((hi.getTime() - lo.getTime()) / 86400000);
    if (span <= 1) break;
    const mid = addDays(lo, Math.floor(span / 2));
    if (await hasData(mid)) hi = mid;
    else lo = mid;
  }
  const span = Math.round((hi.getTime() - lo.getTime()) / 86400000);
  console.log(`první den s daty: ${ymd(hi)}${span > 1 ? ` (přesnost ±${span} dní, došel rozpočet)` : ""}`);
}

console.log(`\nCelkem volání WU: ${calls}. Surové odpovědi: ${OUT}/`);
