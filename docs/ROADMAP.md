# SONORA — roadmap rozwoju

> Żywy plan rozwoju osobistej aplikacji SONORA. Aktualizujemy statusy po każdym zakończonym etapie, aby decyzje i pomysły nie ginęły między iteracjami.

## Kierunek produktu

SONORA ma być osobistym archiwum muzycznym: łączyć historię słuchania z Last.fm, wspólny katalog albumów oraz prywatną bibliotekę i własne oceny/notatki. Rozwój powinien wzmacniać odkrywanie muzyki i rozumienie własnego gustu, bez zamieniania aplikacji w odtwarzacz.

### Zasady
- Historia scrobble’i jest źródłem sygnałów o słuchaniu, ale pojedynczy scrobble nie oznacza przesłuchania całego albumu.
- Rekomendacje powinny docelowo korzystać z danych już zebranych przez SONORA, a nie wykonywać niepotrzebnych, powtarzalnych zapytań do Last.fm.
- Last.fm i inne serwisy zewnętrzne mogą dostarczać kandydatów oraz metadane; logika profilu gustu i rankingu ma należeć do SONORA.
- Dane biblioteki (statusy, oceny, recenzje, notatki, ulubione) pozostają prywatne i nie mogą być nadpisywane przez analitykę ani synchronizację.
- Każda funkcja powinna mieć jasny cel, testy i widoczny stan braku/niekompletności danych.

## Roadmapa

Statusy: **Planned** — zaplanowane · **In progress** — realizowane · **Done** — ukończone · **Blocked** — zablokowane.

### 1. Discovery Engine 2.0 — In progress

Cel: zbudować własny, deterministyczny silnik odkrywania albumów oparty o pełną historię scrobble’i i katalog SONORA.

Zakres:
- [x] **Taste Profile** — profil gustu agregujący sygnały z wielu okien czasowych (ostatnie 30/90 dni oraz cała dostępna historia), z normalizacją nazw wykonawców i utworów.
- [x] **Recommendation scoring** — ranking kandydatów według podobieństwa do profilu, świeżości sygnału, różnorodności i kar za powtarzalność.
- [ ] **Known-listener filtering** — wykluczenie albumów już słuchanych oraz albumów obecnych w bibliotece; nie mylić scrobble’a z ukończeniem albumu.
- [ ] **Discovery Radar** — rekomendacje z krótkim wyjaśnieniem „dlaczego ten album”.
- [ ] **Forgotten Gems** — powrót do wykonawców/albumów, których użytkownik słuchał dawniej, ale ostatnio rzadko.
- [ ] **Taste Evolution** — porównanie bieżącego profilu z dłuższą historią.
- [ ] **Exploration Mode** — kontrolowana ekspozycja na nowe gatunki i odleglejsze rekomendacje.

Kryteria ukończenia:
- [ ] Rekomendacje są wyliczane z danych SONORA i nie zależą od bieżącego rankingu Last.fm jako jedynego źródła prawdy.
- [x] Wynik jest stabilny dla tych samych danych i parametrów.
- [ ] Każdy wynik ma uzasadnienie oraz sygnał/pochodzenie kandydata.
- [ ] Braki w historii nie są przedstawiane jako brak zainteresowania.
- [x] Testy pokrywają wagi czasowe profilu gustu i przypadki podstawowe scoringu.

### 2. Smart Library — Planned

Cel: biblioteka ma pomagać zarządzać kolekcją i podpowiadać, co warto przesłuchać lub uzupełnić.
- [ ] Smart Collections tworzone na podstawie reguł (np. gatunek, ocena, status, okres).
- [ ] Listening Backlog i priorytety kolejki.
- [ ] Forgotten Albums — albumy z biblioteki, do których użytkownik dawno nie wracał.
- [ ] Collection Gaps — wykonawcy/gatunki obecne w historii, ale słabo reprezentowane w kolekcji.
- [ ] Similar Albums i rekomendacje uzupełniające kolekcję.
- [ ] Collection Health — kompletność metadanych, okładek i identyfikatorów.

### 3. Music Intelligence — Planned

Cel: pogłębić analizę relacji użytkownika z muzyką.
- [ ] Taste DNA — syntetyczny profil gustu.
- [ ] Artist Loyalty i Album Completion Rate (z wyraźnym rozróżnieniem scrobble’i od ukończenia albumu).
- [ ] Listening Streaks, Peak Listening Hours i Music Eras.
- [ ] Taste Shifts — wykrywanie istotnych zmian gustu.
- [ ] Listening Forecast — ostrożne prognozy oparte o historyczne wzorce.

### 4. Music Journey 2.0 — Planned

Cel: pokazać historię słuchania i zmian gustu w czasie.
- [ ] Interaktywna oś czasu.
- [ ] Odkrycia miesiąca i kamienie milowe.
- [ ] Zmiany ulubionych wykonawców i albumów.
- [ ] Porównywanie okresów.
- [ ] Automatyczne podsumowania miesięczne.

### 5. Social & Sharing — Planned

Cel: umożliwić udostępnianie wybranych, kontrolowanych przez użytkownika podsumowań.
- [ ] Personal Music Profile.
- [ ] Karty Top Albums, Taste DNA i Artist Loyalty.
- [ ] Monthly Recap i Annual Recap Story.
- [ ] Opcjonalny publiczny profil kolekcji.
- [ ] Porównywanie gustów — tylko po świadomym udostępnieniu danych.

### 6. Data Infrastructure & Reliability — Planned

Cel: poprawić jakość danych i zaufanie do statystyk/rekomendacji.
- [ ] Deduplikacja i normalizacja rekordów albumów/wykonawców.
- [ ] Dopasowanie MBID/MusicBrainz z kontrolą pewności.
- [ ] Wskaźnik pokrycia historii i widoczne ograniczenia danych.
- [ ] Diagnostyka błędów metadanych i okładek.
- [ ] Import/eksport danych i kontrola synchronizacji.
- [ ] Testy regresji dla importu, analityki i prywatności.

## Kolejność realizacji

1. Discovery Engine 2.0
2. Smart Library
3. Music Intelligence
4. Music Journey 2.0
5. Social & Sharing
6. Data Infrastructure & Reliability (prace przekrojowe prowadzone równolegle, gdy potrzebne)

## Architektura docelowa odkrywania

```text
Last.fm scrobbles ─┐
                   ├─> SONORA listening data ─> Taste Profile
Library signals ───┘                              │
                                                 v
External candidate sources ───────────────> Recommendation Engine
                                                 │
                                                 v
                                      Catalog matching + exclusions
                                                 │
                                                 v
                                       Discover UI + explanations
```

## Dziennik decyzji

- **2026-11-26:** Priorytetem jest własny Discovery Engine. Dane słuchania i biblioteka SONORA są podstawą profilu; Last.fm ma być źródłem uzupełniającym kandydatów/metadanych.
- **2026-11-26:** Nie traktujemy pojedynczego scrobble’a jako dowodu ukończenia albumu.
- **2026-11-26:** Wdrożono pierwszy profil gustu oparty o lokalne scrobble’e, ważenie aktualności i ranking podobnych wykonawców/albumów; pełny etap Discovery Engine pozostaje w toku.

### Correctness and security follow-up (2026-11-26)

- [x] Preserve shared catalog records when deleting an account and remove per-user library/history data.
- [x] Restrict mutation of shared Last.fm API credentials to the recorded owner using atomic owner-checked SQL writes.
- [x] Restrict shared catalog seed operations to the configured operator account.
- [x] Invalidate other local sessions after a password change.
- [x] Add process-local login and registration attempt throttling.
- [ ] Replace process-local authentication throttles with shared atomic storage before scaling beyond one process.
