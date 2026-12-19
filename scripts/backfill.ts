// Ruční spuštění importu historie.
//
// Import samotný běží v Edge Function `meteo-collect` (task "backfill"), takže klíč WU
// zůstává jen v Supabase secrets a lokálně nepotřebuješ service role klíč. Cron ho
// navíc pouští sám každou noc mezi 1:00 a 6:59 UTC, dokud není hotovo; tenhle skript
// slouží k ručnímu otestování nebo urychlení.
//
//   node scripts/backfill.ts --max-calls 5      # test
//   node scripts/backfill.ts                    # naostro (výchozí 700 volání)
//
// Pokračuje vždy od backfill_state.last_done_date. Při 401/429 skončí a vypíše, kde stojí.
// Denní strop backfillu (meteo.settings.backfill_daily_budget) platí i tady.

const FN = "https://bienwlgijrwvqvojpwil.supabase.co/functions/v1/meteo-collect";
const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : def;
};
let remaining = Number(arg("--max-calls", "700"));

async function call(body: object) {
  const res = await fetch(FN, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${res.status}: ${JSON.stringify(json)}`);
  return json.result;
}

console.log("Stav před:", await call({ task: "status" }));
while (remaining > 0) {
  const max = Math.min(15, remaining);
  const r = await call({ task: "backfill", max, force: true });
  const days = r.done?.length ?? 0;
  if (days) {
    console.log(`  ${r.done[0].day} … ${r.done.at(-1).day}: ${days} dní, ${r.done.reduce((a: number, d: any) => a + d.rows, 0)} záznamů`);
  }
  remaining -= Math.max(days, 1);
  if (r.stopped) { console.log("Zastaveno:", r.stopped); break; }
  if (r.skipped) { console.log("Přeskočeno:", r.skipped); break; }
  if (r.finished) { console.log("Hotovo, historie je kompletní."); break; }
}
console.log("Stav po:", await call({ task: "status" }));
