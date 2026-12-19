# Meteo Chalupa – design plán

## Kdo, co a proč

- **Pro koho:** máma. Appku otevírá na telefonu z ikony na ploše, nejčastěji ráno a večer. Chce v ní během pár vteřin zjistit, „jak je na chalupě“.
- **Hlavní úkol:** říct, co je venku teď, a dát to do souvislosti: dnešní minimum a maximum, posledních 24 hodin a jak to bylo loni.
- **Svět:** meteorologická budka s bílými lamelami u chalupy, staniční zápisník pozorovatele, světlo nad Beskydami. Z budky si appka bere rytmus vodorovných linek a ze zápisníku zarovnané sloupce čísel. Nic z toho se nekreslí jako obrázek.

## Tokeny

### Barvy

| Název | Světlý | Tmavý | Role |
|---|---|---|---|
| `sky` | `#F4F6F8` | `#0F141A` | pozadí, studená šedá oblohy |
| `paper` | `#FFFFFF` | `#161C23` | povrch (graf, seznam) |
| `paper-2` | `#EEF1F4` | `#1D242C` | vnořený povrch, aktivní segment |
| `rule` | `rgba(22,30,40,.08)` | `rgba(230,238,246,.09)` | linky |
| `ink` | `#18202A` | `#E8EDF2` | text primární |
| `ink-2` | `#4A5563` | `#A9B3BF` | text sekundární |
| `ink-3` | `#7B8594` | `#7C8794` | text tlumený, osy |
| `accent` | `#1F5A85` | `#7FB2DA` | jen výběr, aktivní záložka, primární akce |
| `rain` | `#3C86A8` | `#5AA6C8` | srážky |
| `frost` | `#5E7690` | `#8EA4BC` | sémantika mráz (tlumená) |
| `offline` | `#8A6D3B` | `#C9A86A` | stanice offline (tlumená okrová, žádná výstražná červená) |

**Teplotní škála (jen v datech):** −15 `#3B5B9A`, 0 `#6A9CCB`, 10 `#7DB39A`, 20 `#E2B54E`, 28 `#DC6B2F`, 35 `#A8322B`. Mezi body se interpoluje v OKLCH (vlastní implementace v `src/lib/tempScale.ts`). V tmavém režimu zůstává škála stejná, protože je to význam dat, ne barva vzhledu.

### Typ

- **Geologica** (variabilní, self-hosted přes `@fontsource-variable/geologica`) pro celé UI. Má užší, technický charakter, který sedí na přístroj, a přitom je čitelná. Česká diakritika je kompletní a `font-variant-numeric: tabular-nums` funguje na všech číslech v datech.
- Váhy 400 a 500, 600 jen u čísla dne v kalendářním výběru.
- Stupnice (mobil, `rem` od 17 px, protože máma potřebuje větší základ):

| Token | Velikost | Použití |
|---|---|---|
| `t-hero` | 104 px / 0.9, váha 400, tracking −0.04em | aktuální teplota |
| `t-xl` | 28 px / 1.15, 500 | nadpis obrazovky, hodnota rekordu |
| `t-lg` | 21 px / 1.3, 500 | nadpis sekce |
| `t-md` | 17 px / 1.45, 400 | text, seznam hodnot |
| `t-sm` | 15 px / 1.4, 400 | osy grafu, popisky |

Hierarchii dělá velikost a barva (`ink` / `ink-2` / `ink-3`). Nic není verzálkami.

### Spacing a tvary

- Mřížka 4 px: `4, 8, 12, 16, 20, 24, 32, 40, 56`.
- Okraj obrazovky 20 px, mezi bloky 32 px.
- Radius: ovládací prvky 10, karty a graf 16, vnořené prvky 16 − padding (při paddingu 4 → 12, při 6 → 10).
- Pilulka je jen přepínač Den / Měsíc / Rok, protože jde opravdu o segmentovaný ovladač. Tlačítka a dlaždice mají radius 10.
- Žádné stíny. Hloubku dělá rozdíl `sky` → `paper` → `paper-2` a linky.

### Pohyb

- Jedna křivka `cubic-bezier(.2,.7,.2,1)` s délkou 180 ms (fade) nebo 600 ms (tween čísel).
- Při změně dat čísla plynule přejdou na novou hodnotu (tween), při přepnutí záložky obsah krátce prolne. Nic jiného se nehýbe, žádné smyčky, pulsy ani vjíždění karet.
- Při `prefers-reduced-motion: reduce` se všechno přepne okamžitě.

## Obrazovky (mobil 390 px)

### Teď

```
┌──────────────────────────────┐
│ Chalupa        Aktualizováno │ t-lg / t-sm ink-3
│                před 4 min    │
│                              │
│ −2,4 °C                      │ t-hero, vlevo; „°C“ v t-xl ink-2
│ pocitově −6,1 · o 0,8 °C víc │ t-md ink-2
│ než před hodinou             │
│ dnes −5,8 (6:10) až 1,2 °C   │
│ (13:40)                      │
│                              │
│ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮ │ proužky 30 dní, 28 px vysoké, ťuknutí = den
│ 19. 11.               dnes   │ t-sm ink-3
│ ┌──────────────────────────┐ │
│ │ 4°  ╭─╮                  │ │ paper, radius 16; křivka obarvená škálou,
│ │ 0° ╭╯ ╰──╮      ╭──      │ │ jemné pásmo pod ní (stejná škála, 12 % alfa),
│ │−4°       ╰──────╯        │ │ vodorovné linky po 2 nebo 5 °C jako lamely budky
│ │ ▁ ▁▃▁            srážky  │ │ sloupce srážek po hodinách, barva rain
│ │ 15  18  21  0  3  6  9 12│ │
│ └──────────────────────────┘ │
│                              │
│ Vlhkost              91 %    │ zápisník: popisek vlevo ink-2,
│ Tlak            1 021 hPa ↗  │ číslo vpravo ink, tabular-nums,
│ Vítr       8 km/h SZ         │ linka mezi řádky
│            nárazy 19 km/h    │
│ Srážky dnes        0,4 mm    │
│ UV                 1         │ (jen když stanice UV posílá)
├──────────────────────────────┤
│  Teď     Historie   Rekordy  │ 64 px, ikona lucide 18 px + text, aktivní = accent
└──────────────────────────────┘
```

Graf je největší prvek obrazovky, má asi 260 px výšky. Seznam hodnot pod ním je tichý.

### Historie

```
│ Historie                     │
│ ( Den | Měsíc | Rok )        │ segmentovaný přepínač, pilulka
│ ‹   prosinec 2026    ›       │ velké šipky 48 px
│ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮ │ celý rok jako jeden pruh (jen v pohledu Rok a Měsíc,
│                              │  aktuální měsíc zvýrazněný rámečkem accent)
│ ┌ graf ────────────────────┐ │ Měsíc: pásmo min–max obarvené škálou (moment č. 2),
│ │                          │ │ pod ním sloupce srážek
│ └──────────────────────────┘ │
│ [ ] Ukázat loňský rok        │ přepínač; loňská data jako šedá linka ink-3
│                              │ přes stejný graf
│ Nejtepleji      12,1 °C  3.  │ souhrn jako zápisník
│ Nejchladněji    −8,4 °C 17.  │
│ Srážky celkem      34 mm     │
│ Letní dny 0 · mrazové dny 12 │
│ O 1,3 °C tepleji než loni    │ věta s porovnáním (když loni existuje)
│ v prosinci                   │
```

Den ukazuje čtyři úzké grafy pod sebou se společnou časovou osou: teplota, vlhkost, tlak a vítr se srážkami. Rok ukazuje měsíční průměry jako tečky s tenkým rozsahem min–max a k tomu úhrny srážek.

### Rekordy

```
│ Rekordy                      │
│ Od 1. května 2025            │
│ Nejtepleji     34,2 °C       │ zápisník, každý řádek je odkaz na den
│                3. 7. 2025  › │ (datum v accent, podtržené)
│ Nejchladněji  −14,8 °C       │
│ Nejvíc srážek  41,0 mm       │
│ Nejsilnější náraz 72 km/h    │
│ Nejvyšší tlak  1 041 hPa     │
│ Nejnižší tlak    982 hPa     │
│                              │
│ Podle měsíců  [ prosinec ▾ ] │
│ …stejný seznam pro měsíc     │
│                              │
│ Roky                         │
│ 2025 ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮ │ jeden pruh na rok (podpis)
│ letní 41 tropické 6 noci 0   │ tabulka počtů dní
│ mrazové 38 ledové 9          │
```

## Principy

1. **Číslo a křivka, nic dalšího.** Velkou barvu nese jen křivka teploty a měsíční pásmo. Všechno ostatní je šedé a inkoustové.
2. **Zápisník místo dlaždic.** Hodnoty jsou zarovnaný seznam s popisky vlevo a čísly vpravo, jako ve staničním deníku. Žádná mřížka karet s ikonami.
3. **Teplotní proužky jsou podpis.** Objevují se jen na třech místech (Teď, Historie, Rekordy) a vždycky znamenají „každý den = proužek barvy průměrné teploty“.
4. **Vždy s porovnáním.** Číslo bez kontextu mámě nic neřekne. Píše se proto „o 0,8 °C víc než před hodinou“ nebo „o 1,3 °C tepleji než loni v prosinci“.
5. **Velké cíle.** Všechno, na co se dá ťuknout, má aspoň 48 × 48 px. Text začíná na 17 px.
6. **Poctivě o datech.** Když stanice neměří, appka napíše „Stanice je offline od 14:20“. Když loňská data neexistují, napíše „Stanice tehdy ještě neměřila“. Žádná ikona počasí, protože appka nic nepředpovídá.

## Kontrola proti šabloně

Co jsem po prvním návrhu změnil:

- **Mřížka čtyř dlaždic (vlhkost, tlak, vítr, srážky) s ikonami → seznam ze zápisníku.** Dlaždice by seděly do jakékoli počasové appky. Zápisník vychází ze světa pozorovatele a dlouhé řádky se dají číst větším písmem.
- **Hero „velké číslo + malý popisek + gradient“ → číslo bez gradientu a hned pod ním proužky a křivka.** Charakter dávají proužky a teplotní škála na křivce, ne efekt na pozadí.
- **Šedá mřížka grafu po pravidelných krocích → vodorovné linky jako lamely budky.** Linky jsou po 2 °C, pokud je rozsah do 12 °C, jinak po 5 °C. Svislé linky nejsou žádné. Je to jediný odkaz na budku a zároveň funkční pomůcka.
- **Původně jsem zvažoval Inter kvůli čitelnosti → Geologica**, jak chce zadání. Má užší technické tvary čísel, které připomínají displej přístroje, a přitom není mono.
- **Barevné ikony ve spodní liště → ikony lucide v barvě textu**, aktivní záložka má `accent` a tučnější popisek se nepoužívá.

Test přejmenováním: s jiným názvem by appka pořád měla zápisník, proužky po dnech a lamelovou mřížku. To jsou ale prvky vlastní stanici s historií, ne obecné počasové appce s předpovědí. Bez předpovědi a bez ikon počasí by obecná počasová appka nedávala smysl, takže směr drží.
