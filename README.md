# Naše počasí (dřív Meteo Chalupa)

Počasí ze dvou stanic: chalupa IVENDR18 (u Českého Těšína, pro mámu) a Brno IBRNO445
(jen teplota, vlhkost a tlak). Teď, historie, rekordy, upozornění.
Appka: https://itsjakubmazur.github.io/meteo-chalupa/ (adresa zůstává kvůli ikonám na plochách)

Stanice jsou v `meteo.stations` a v `src/lib/station.ts`. Nowcast (repo itsjakubmazur/nowcast)
bere data obou stanic odsud přes `public.meteo_observations`, sám WU nevolá.

## Jak to funguje

```
WU API ──► Edge Function meteo-collect ──► Postgres (schéma meteo) ──► pohledy public.meteo_* ──► PWA
             ▲ pg_cron + pg_net
```

- **Supabase projekt** `snowcast` (`bienwlgijrwvqvojpwil`), protože free tier dovoluje jen 2 projekty.
  Meteo má vlastní schéma `meteo`, se snowcastem se nemíchá.
- **WU volá jen** Edge Function `meteo-collect` (a lokální `scripts/probe.ts`). Frontend čte jen ze Supabase.
- **Cron** (`select * from cron.job where jobname like 'meteo-%'`):
  - `meteo-current` každých 10 min, `observations/current` (144 volání denně)
  - `meteo-rapid` každou hodinu v :07, `observations/all/1day` (24 denně)
  - `meteo-backfill` každých 5 min, ale stahuje jen v 1:00–6:59 UTC, dokud není historie kompletní,
    pak 1 volání denně za včerejšek. Strop 400 volání denně.
  - `meteo-nightly` ve 3:00 Praha: `refresh_daily_summary` za poslední 3 dny a úklid surových
    odpovědí rychlého sběru starších než 30 dní (historie se drží navždy)
- **Pojistky** proti vyčerpání sdíleného klíče jsou v tabulce `meteo.settings`: denní stropy, okno backfillu
  a jeho vypnutí (`update meteo.settings set value='false' where key='backfill_enabled'`).

## Co je potřeba nastavit ručně (jednou)

1. **WU klíč do Supabase:** Dashboard → projekt snowcast → Edge Functions → Secrets → `WU_API_KEY`.
   Bez toho sběr nic nestahuje (stav: `curl -X POST …/functions/v1/meteo-collect -d '{"task":"status"}'`).

## Lokálně

```bash
npm ci
npm run dev                      # http://localhost:5173/meteo-chalupa/?demo  (ukázková data)
npm run probe                    # ověření WU API, potřebuje WU_API_KEY v .env.local
node scripts/backfill.ts --max-calls 5   # ruční popostrčení importu historie
node scripts/screenshots.ts      # screenshoty do docs/screenshots (běžící dev server)
```

Do `.env.local` patří jen `WU_API_KEY` (pro probe) a volitelně `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`.

## Odchylky od zadání

- **Backfill běží v Edge Function**, `scripts/backfill.ts` ho jen spouští. WU klíč tak není potřeba nikde
  mimo Supabase a historie se dotáhne sama v noci.
- **Grafy jsou vlastní SVG**, ne Recharts. Kvůli čáře obarvené teplotní škálou podle hodnoty.
- **`complete`** v denním souhrnu = aspoň 80 % hodin dne má data (funguje pro 5min i hodinová data).
- **Kontrola skoku teploty** vyřadí jen samotnou špičku (rozdíl > 8 °C od předchozího i následujícího
  záznamu do 10 min), ne i správný záznam po ní.
- **Ikony** lucide jsou vložené přímo v `src/components/icons.tsx` (balík lucide-react zasekával build).
- **Tlak** se přepočítává na hladinu moře (trigger v DB, výška čidla 238 m nakalibrovaná podle letiště
  Ostrava-Mošnov, viz `docs/api-notes.md`).
- Projekt leží v `~/meteo-chalupa`, ne v Dokumentech: iCloud Drive zdržoval `node_modules` a build visel.
