# Meteo Chalupa – zadání pro Claude Code

Webová appka (PWA) pro mámu, která ukazuje data z meteostanice na chalupě: aktuální stav, historii, rekordy a porovnání s loňským rokem. Data se stahují z Weather Underground do vlastní databáze. Appka sama WU nikdy nevolá.

## Kontext

- **Stanice:** `IVENDR18` na Weather Underground (Sencor SWS 9898, chalupa u Českého Těšína).
- **Začátek dat:** přibližně květen 2025. Přesné datum zjisti v kroku 0.
- **Uživatelka:** máma, používá to hlavně na mobilu jako ikonu na ploše (PWA). Všechno je česky, velké písmo a jednoduché ovládání.
- **Limit WU API klíče:** 1 500 volání za den a 30 za minutu. Klíč sdílí i další appky (appka na počasí, myPWS, domácí stanice), takže tahle appka má spotřebovat co nejméně volání.
- **Stack:** Vite + React + TypeScript jako statická appka na GitHub Pages, Supabase (Postgres, pg_cron, Edge Functions), grafy přes Recharts nebo ECharts. Žádný vlastní server, veškerá logika běží v Supabase.
- **Mac uživatele:** příkazy pro terminál musí fungovat v zsh (cesty a glob vzory s `*` dávej do uvozovek).

## Zásady

1. **WU volá jen sběrač** (Supabase Edge Function) a jednorázový import historie. Frontend čte jen ze Supabase přes `supabase-js` s anon klíčem.
2. **API klíč WU** je jen v secrets (Supabase secrets, lokálně `.env.local` pro backfill). Nikdy ho nedávej do frontendu ani do repa. Do frontendu (a do GitHub Actions secrets pro build) patří jen `VITE_SUPABASE_URL` a `VITE_SUPABASE_ANON_KEY`.
3. **Časové pásmo:** ukládej v UTC, ale dny, měsíce a roky počítej v `Europe/Prague`.
4. **Surová data se neztrácí:** každá odpověď z WU se uloží jako JSON do `raw_responses` dřív, než se naparsuje.
5. **Jednotky:** vždy `units=m` (metrické) a `numericPrecision=decimal`.

## Krok 0 – ověření API (udělej jako první, zabere to pár minut)

Krátký skript `scripts/probe.ts`, který zavolá jednotlivé endpointy a vypíše strukturu odpovědi a počet záznamů:

- `GET https://api.weather.com/v2/pws/observations/current?stationId=IVENDR18&format=json&units=m&numericPrecision=decimal&apiKey=…`
- `GET …/v2/pws/observations/all/1day?stationId=IVENDR18&format=json&units=m&numericPrecision=decimal&apiKey=…`
- `GET …/v2/pws/history/all?stationId=IVENDR18&format=json&units=m&numericPrecision=decimal&date=YYYYMMDD&apiKey=…`, vyzkoušej 3 data: včera, před půl rokem a 1. 5. 2025.
- `GET …/v2/pws/history/daily?stationId=IVENDR18&format=json&units=m&numericPrecision=decimal&date=YYYYMMDD&apiKey=…`

Zjisti a zapiš do `docs/api-notes.md`:

- Jaké je rozlišení `history/all` u starých dat (5 minut, nebo hodina)?
- Které veličiny stanice posílá (teplota, vlhkost, tlak, vítr, náraz, směr, srážky, UV, solární radiace)?
- Jak se chová `precipTotal`: kumuluje se za den a o půlnoci se nuluje?
- Od jakého data existují data? Binárním hledáním podle data, maximálně asi 10 volání.

Až budeš mít výsledky, ukaž mi je a teprve pak pokračuj.

## Krok 1 – databáze (Supabase)

```sql
stations (id text pk, name text, lat, lon, elevation, tz text default 'Europe/Prague', first_obs_date date)

raw_responses (id bigserial, station_id, endpoint text, request_date date null, fetched_at timestamptz, payload jsonb)

observations (
  station_id text, obs_time timestamptz,       -- PK (station_id, obs_time)
  temp_c, temp_high_c, temp_low_c, humidity, dewpoint_c,
  pressure_hpa, wind_speed_kmh, wind_gust_kmh, wind_dir_deg,
  precip_rate_mm, precip_total_mm,             -- precip_total = denní kumulace z WU
  uv, solar_wm2,
  source text,                                 -- 'history' | 'rapid' | 'current'
  qc_flag text null                            -- null = OK, jinak důvod vyřazení
)

daily_summary (
  station_id, day date,                        -- PK, den podle Europe/Prague
  temp_min, temp_max, temp_avg, humidity_avg, pressure_avg,
  wind_avg, gust_max, precip_mm, obs_count, complete bool
)

backfill_state (station_id pk, last_done_date date, updated_at)
```

- Insert do `observations` dělej jako upsert podle `(station_id, obs_time)`, aby se duplicity z překrývajících se stahování zahodily.
- `daily_summary` počítá SQL funkce `refresh_daily_summary(station, from_day, to_day)`. Srážky za den ber jako `max(precip_total_mm)` v rámci lokálního dne. `complete` je true, když má den aspoň 80 % očekávaných záznamů.
- **Kontrola kvality** (`qc_flag`): skok teploty o víc než 8 °C za 10 minut, teplota mimo −40 až +45 °C, vlhkost mimo 1–100 %, tlak mimo 940–1060 hPa. Takové záznamy se uloží, ale vynechají se z rekordů a souhrnů.
- **RLS:** anon smí jen číst `observations`, `daily_summary` a views. Zápis jde jen přes service role.

**Views pro rekordy:**

- `records_alltime`: nejvyšší maximum, nejnižší minimum, nejvyšší denní srážky, nejsilnější náraz větru, nejvyšší a nejnižší tlak. U každého hodnota a datum.
- `records_by_month`: totéž pro každý kalendářní měsíc.
- `climate_day_counts` (rok, měsíc): počty dní podle české klimatologie:
  - letní den: max ≥ 25 °C
  - tropický den: max ≥ 30 °C
  - tropická noc: min ≥ 20 °C
  - mrazový den: min < 0 °C
  - ledový den: max < 0 °C
  - den se srážkami: ≥ 1 mm

## Krok 2 – import historie (`scripts/backfill.ts`, spouští se lokálně z Macu)

- Projde dny od `first_obs_date` do včerejška a pro každý den zavolá `history/all`. Uloží raw odpověď, naparsuje ji do `observations` a zapíše `backfill_state`.
- Mezi voláními čeká 3 s, takže nikdy nepřekročí 30 volání za minutu.
- Parametr `--max-calls` (výchozí 700). Při chybě 429 nebo 401 skript skončí a vypíše, kde se zastavil.
- Po přerušení pokračuje od `last_done_date`.
- Na konci zavolá `refresh_daily_summary` pro celý importovaný rozsah.
- Od května 2025 je to asi 600 dní, takže se to vejde do jednoho až dvou běhů.

## Krok 3 – průběžný sběr (Supabase Edge Function `collect` + pg_cron)

- **Každých 10 minut:** `observations/current`, upsert se `source='current'`. To je 144 volání denně.
- **Každou hodinu:** `observations/all/1day`, který doplní díry v 5minutových datech. To je 24 volání denně.
- **Každou noc ve 3:00 (Praha):** `refresh_daily_summary` za poslední 3 dny.
- Celkem asi 170 volání denně. Spouštěj přes pg_cron + pg_net (frontend je statický, takže žádný jiný cron nepotřebujeme).
- Když stanice neposlala data déle než 30 minut, frontend to zobrazí jako „Stanice je offline od …“.

## Krok 4 – frontend (PWA)

Celá appka je česky, mobile-first a má velké písmo i velká tlačítka. Má tři záložky ve spodní liště.

### Teď

- Velká aktuální teplota, pocitová teplota a čas poslední aktualizace.
- Dnešní minimum a maximum s časem, kdy nastalo.
- Dlaždice: vlhkost, tlak se šipkou trendu za 3 h, vítr a náraz se směrem, srážky dnes, UV (pokud jsou data).
- Graf teploty za posledních 24 h a pod ním srážky.

### Historie

- Přepínač **Den / Měsíc / Rok**, listování šipkami ← →.
- **Den:** průběh teploty, vlhkosti, tlaku, větru a srážek.
- **Měsíc:** graf denních min a max (pásmo) a sloupce srážek. Pod grafem souhrn: nejtepleji, nejchladněji, srážky celkem, počty letních a mrazových dní.
- **Rok:** měsíční průměry a úhrny srážek.
- **Porovnání s loňskem:** přepínač „ukázat loňský rok“ přes stejný graf. Když loňská data neexistují, ukaž vysvětlení „stanice tehdy ještě neměřila“, ne prázdný graf.

### Rekordy

- Karty s rekordy za celou dobu měření, každá s datem, na které jde kliknout a otevřít den v Historii.
- Rekordy podle měsíců (výběr měsíce).
- Počty klimatologických dní podle roků.

### PWA

- Použij `vite-plugin-pwa`: manifest, ikony 192 a 512 px, `display: standalone`, theme color.
- Service worker: cache aplikace a posledních dat, aby appka naskočila i bez sítě s poznámkou „offline – data z …“.
- **Base path:** appka poběží na `https://itsjakubmazur.github.io/<repo>/`. Nastav `base` ve `vite.config.ts` a stejnou cestu použij ve `start_url` a `scope` manifestu i ve service workeru. Routing přes `HashRouter` (nebo fallback `404.html`), aby fungovalo obnovení stránky na podstránce.

### Nasazení (GitHub Pages)

- GitHub Actions workflow `.github/workflows/deploy.yml`: při pushi do `main` → `npm ci` → `npm run build` (s `VITE_SUPABASE_URL` a `VITE_SUPABASE_ANON_KEY` z repo secrets) → `actions/upload-pages-artifact` → `actions/deploy-pages`.
- V nastavení repa: Pages → Source: GitHub Actions.
- Krátký návod „Jak si dát ikonu na plochu“ (iPhone i Android) na stránce `/napoveda`.

## Design (povinný postup)

Cíl: moderní appka roku 2027 s vlastním charakterem, ne šablona. Nesmí vypadat jako vygenerovaná AI. Postupuj takhle:

1. **Před psaním UI kódu** použij skill `frontend-design` a podle něj sepiš design plán do `docs/design.md`: tokeny (barvy, typ, spacing, radius), drátěné modely obrazovek a principy. Plán porovnej se zadáním níže. Co by sedělo na jakoukoli jinou počasovou appku, přepracuj a napiš proč.
2. **Postav UI** podle plánu.
3. **Udělej screenshoty** přes Playwright ve viewportu 390 × 844 (mobil) a 1280 × 800, každou záložku zvlášť.
4. **Ověř UI skillem unslop** (https://github.com/heydamir/unslop). Instalace: `claude plugin install unslop --marketplace heydamir/unslop`, pak `/reload-plugins`. Spusť `/unslop` na každou obrazovku, nejdřív jen audit a směr. Ukaž mi je, a až je potvrdím, oprav nalezené chyby. Na konci projdi checklist skillu a výsledné screenshoty mi ukaž.

### Směr (výchozí návrh, skill ho může zpřesnit)

- **Produkt:** mámin přehled počasí z chalupy: co je venku teď, jak to bylo dřív a co byl rekord.
- **Charakter:** klidná, přesná, domácká.
- **Svět:** meteorologická budka s bílými lamelami u chalupy, staniční zápisník pozorovatele, denní světlo nad Beskydami. Ten svět určuje tón neutrálů (studená šedá oblohy, žádný krém) a „moment“ appky. Do pozadí ho nekresli.
- **Momenty (jediné místo s bohatou barvou):**
  1. Křivka teploty za 24 h na obrazovce Teď. Čára je obarvená teplotní škálou podle hodnoty, pod ní jemné pásmo a pod tím úzké sloupce srážek. Graf je hlavní a největší prvek obrazovky.
  2. Měsíční pásmo min–max v Historii.
- **Podpis appky:** teplotní proužky ve stylu „warming stripes“. Každý den je úzký svislý proužek obarvený průměrnou teplotou dne. Objevují se na třech místech:
  - Teď: posledních 30 dní pod hlavičkou, ťuknutím se otevře den.
  - Historie: celý rok jako jeden pruh.
  - Rekordy: jeden pruh na každý rok.

  Nikde jinde je nepoužívej.

### Tokeny (výchozí, skill je může doladit)

**Neutrály (světlý režim, chladná šedá):**

| Role | Hodnota |
|---|---|
| Pozadí | `#F4F6F8` |
| Povrch | `#FFFFFF` |
| Linka | `rgba(22,30,40,0.08)` |
| Text primární | `#18202A` |
| Text sekundární | `#4A5563` |
| Text tlumený | `#7B8594` |

**Akcent (jediný v ovládání):** inkoustová modř `#1F5A85`. Používá se jen pro výběr, aktivní záložku a primární akci.

**Teplotní škála (jen v datech):**

| Teplota | Barva |
|---|---|
| −15 °C | `#3B5B9A` |
| 0 °C | `#6A9CCB` |
| 10 °C | `#7DB39A` |
| 20 °C | `#E2B54E` |
| 28 °C | `#DC6B2F` |
| 35 °C | `#A8322B` |

Mezi body interpoluj v OKLCH.

**Srážky:** `#3C86A8`. Sémantické barvy (offline, mráz) jsou tlumené.

**Tmavý režim:** podle systému (`prefers-color-scheme`). Hloubku dělají stupně povrchů a jemné linky, ne stíny.

**Typ:**

- Jedna rodina pro celé UI. Návrh: **Geologica** (variabilní). Alternativy jsou IBM Plex Sans nebo Golos Text. Ne Inter, ne systémový default.
- Ověř diakritiku `ěščřžýáíéůúň` a tabulková čísla (`tabular-nums`).
- Velká aktuální teplota je typografický prvek sám o sobě: velikost asi 96–120 px, řez 400–500, ne tučně.
- Váhy jen 400, 500 a výjimečně 600. Hierarchii dělá velikost a barva, ne tloušťka písma.

**Spacing a radius:**

- Spacing jen na mřížce 4 px.
- Radius: ovládací prvky 10, karty 16, vnořené prvky = vnější radius − padding.
- Ne všechno je pilulka.

**Pohyb:**

- Jedna easing křivka.
- Změna čísla přejde plynule (tween), přepnutí záložky je krátký fade.
- Žádné smyčky, pulsy ani vjíždění karet. Respektuj `prefers-reduced-motion`.

### Obrazovka Teď (mobil)

```
┌──────────────────────────────┐
│ Chalupa        Aktualizováno │
│                před 4 min    │
│                              │
│  −2,4 °C                     │  ← velká teplota, vlevo zarovnaná
│  pocitově −6,1  ·  ↑ 0,8 °C  │     změna oproti hodině předtím
│  dnes −5,8 až 1,2 °C         │
│                              │
│ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮ │  ← teplotní proužky 30 dní
│                              │
│  ╭─╮    křivka 24 h          │  ← hlavní graf, plná šířka
│ ╭╯ ╰──╮      ╭──             │
│       ╰──────╯               │
│ ▁ ▁▃▁        srážky          │
│                              │
│ Vlhkost  91 %   Tlak 1021 ↗  │  ← tichý seznam hodnot,
│ Vítr     8 km/h SZ, nárazy 19│     ne mřížka stejných karet
│ Srážky   0,4 mm dnes         │
├──────────────────────────────┤
│   Teď     Historie   Rekordy │  ← spodní lišta, velké cíle
└──────────────────────────────┘
```

Text zarovnávej doleva. Ostatní hodnoty piš jako zarovnaný seznam (popisek vlevo, číslo vpravo, tabulková čísla), ne jako mřížku dlaždic s ikonami.

### Texty

- **Česky a lidsky:** „Aktualizováno před 4 min“, „Nejtepleji tento měsíc“, „Stanice je offline od 14:20“.
- **Bez vykřičníků, bez pozdravů, bez teček** v nadpisech, popiscích a tlačítkách.
- **Formát čísel:** desetinná čárka (`−2,4 °C`) a skutečné minus `−`, ne spojovník. Data česky („16. prosince 2026“).
- **Změny vždy s porovnáním:** „o 3,1 °C tepleji než loni v prosinci“.

### Zakázané (AI tells)

- Krémové pozadí s terakotovým akcentem.
- Gradienty na plochách, glow, barevné stíny, sklo, blob/orb dekorace.
- Emoji jako ikony a ikony v barvách. Ikony jen lucide, 18 px, tah 1.5, v barvě textu.
- VERSALKOVÉ popisky s prostrkáním, eyebrow nad každým nadpisem, `→` za každým odkazem, číslování 01/02/03.
- Mřížka stejných karet se stejným stínem.
- Sparklines a mini grafy v každé kartě.
- Duhové sloupce v jedné řadě dat.
- Animace `pulse`/`ping` na věcech, které nejsou živé.
- Ikona počasí (sluníčko/mráček) jako hlavní dekorace. Stanice předpověď nedělá, takže appka nemá předstírat, že ji má.

**Kontrola na šablonu:** kdybys v appce přepsal název na jinou počasovou appku a pořád by seděla, směr není dost silný.

## Pořadí práce

1. Krok 0 (probe) → ukázat výsledky → potvrzení.
2. Schéma DB a migrace.
3. Backfill: nejdřív `--max-calls 5` na test, pak naostro.
4. Edge Function a cron.
5. Design plán (`frontend-design` → `docs/design.md`) → potvrzení.
6. Frontend: Teď → Historie → Rekordy → PWA.
7. Screenshoty → audit `/unslop` → potvrzení směru → opravy → finální screenshoty.
8. Nasazení na GitHub Pages přes Actions a test instalace PWA na mobilu.

## Do budoucna (zatím nedělat)

- Druhá stanice (domácí Ecowitt GW1100 přes Customized upload přímo do vlastního endpointu, bez WU).
- Vlastní API, ze kterého budou číst ostatní appky (appka na počasí, firmware ESPD-35) místo WU.
- Upozornění (mráz, silný vítr).
