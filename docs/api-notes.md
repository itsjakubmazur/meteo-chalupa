# WU API – výsledky probe (19. 12. 2026, 2:15)

Stanice IVENDR18, Vendryně, 49,6814 N, 18,7346 E, 520 m n. m. Probe stál 14 volání.

## Rozlišení `history/all`

- **5 minut i u starých dat.** 18. 12. 2026 i 20. 6. 2026 má 288 záznamů, rozestup 5 min (časy končí na :x4:55).
- `observations/all/1day` má stejný formát i rozestup a vrací data od lokální půlnoci, ne za posledních 24 h.
  Ve 2:15 vrátil 27 záznamů. Hodinové doplnění tedy stačí jen pro dnešek.
- `history/daily` vrací 1 souhrnný záznam za den. Hodí se na hledání prvního dne.

## Veličiny

| Posílá | Neposílá (vždy null) |
|---|---|
| teplota, vlhkost, rosný bod, tlak, vítr, nárazy, směr větru, srážky (rate + total), heat index, wind chill | UV, solární radiace |

UV ani solární radiaci stanice nemá. Řádek UV se v appce neukazuje, protože se zobrazí, jen když přijde aspoň jedna hodnota větší než 0.

## Tlak

`pressure` = 977,0 hPa (19. 12. 2:15). Na 520 m n. m. to vypadá na **staniční (absolutní) tlak**, ne na tlak přepočtený na hladinu moře, na který jsou lidi zvyklí (≈ 1 000–1 040). Rekordy a šipka trendu fungují i tak, jen čísla budou o ~60 hPa nižší, než ukazuje předpověď.
Rozsah kontroly kvality 940–1060 hPa staniční tlak pokrývá.
**K rozhodnutí:** buď přepočítávat na hladinu moře (vzorec podle nadmořské výšky a teploty), nebo nastavit relativní tlak přímo v konzoli Sencoru.

## `precipTotal`

Ve všech stažených dnech nepršelo (všude 0), takže chování **zatím není ověřené**. Podle dokumentace WU je to denní kumulace, která se o lokální půlnoci nuluje, a s tím počítá souhrn i graf srážek po hodinách. Ověřit to půjde po backfillu na prvním deštivém dni.

## První den s daty

**23. 5. 2025.** Binární hledání: 22. 5. bez dat, 23. 5. má data, 1. 5. 2025 vrací prázdnou odpověď (HTTP 200, `{"observations":[]}`).
Nastaveno do `meteo.stations.first_obs_date`, backfill ho tedy nehledá znovu.
Od 23. 5. 2025 do 18. 12. 2026 je to 575 dní, tedy 575 volání `history/all`. Při stropu 400 za noc to vyjde na 2 noci.

## Ostatní

- Prázdný den vrací HTTP 200 s prázdným polem, ne 204. Backfill zvládá obojí.
- Přiškrcený klíč vrací **HTTP 401 „API key is throttled“**, ne 429. Backfill i sběr ho berou jako přiškrcení a zastaví se.
- Denní limit se obnovuje kolem 00:00–01:00 UTC.
