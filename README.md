<div align="center">

# SONORA

### Muzyka zostawia ślady. Zrozum, dokąd prowadzą.

Osobiste archiwum do rozumienia swojego gustu, odkrywania albumów i zapisywania własnych opinii — z historią słuchania z Last.fm.

[![Next.js 16](https://img.shields.io/badge/Next.js-16.3.3-0B0A12?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19-0B0A12?logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-0B0A12?logo=typescript&logoColor=3178C6)](https://www.typescriptlang.org/)
[![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4-0B0A12?logo=tailwindcss&logoColor=38BDF8)](https://tailwindcss.com/)
[![Neon Postgres](https://img.shields.io/badge/Neon-PostgreSQL-0B0A12?logo=postgresql&logoColor=00E599)](https://neon.tech/)
[![Last.fm API](https://img.shields.io/badge/Last.fm-API-0B0A12?logo=lastdotfm&logoColor=D51007)](https://www.last.fm/api)

<br />

![SONORA — ekran główny z prawdziwymi okładkami ze wspólnego katalogu](docs/screenshots/home.png)

</div>

SONORA nie odtwarza muzyki. Porządkuje to, czego słuchasz, albumy, które odkrywasz, i ślady, które chcesz zachować.

<p align="center">
  <a href="#model-danych">Model danych</a> ·
  <a href="#mozliwosci">Możliwości</a> ·
  <a href="#import">Import Last.fm</a> ·
  <a href="#uruchomienie">Uruchomienie</a> ·
  <a href="#testy">Testy</a>
</p>

<a id="model-danych"></a>
## Trzy warstwy, których SONORA nie miesza

![Model danych SONORA: Last.fm, wspólny katalog i prywatna biblioteka](docs/sonora-data-model.svg)

| Warstwa | Co zawiera | Zasięg |
| --- | --- | --- |
| **Last.fm** | Scrobble’e i historię utworów | Dane słuchania użytkownika |
| **Katalog SONORA** | Wspólne rekordy albumów i ich metadane | Jeden katalog dla wszystkich |
| **Moja biblioteka** | Status, ocena, ulubione, recenzje, notatki i kolekcje | Prywatne dane użytkownika |

Scrobble wskazuje, że Last.fm zarejestrował utwór z albumu. **Nie dowodzi, że cały album został przesłuchany.** SONORA pokazuje tę różnicę w interfejsie.

<a id="mozliwosci"></a>
## Co możesz zrobić

### Rozumiej swój gust

- Przeglądaj aktywność, rankingi i statystyki oparte na danych Last.fm.
- Analizuj Music DNA: tagi i style, archetyp słuchacza oparty na zachowaniu, koncentrację wykonawców, dekady wydawnicze i ewolucję gustu.
- Porównuj ostatnie 30 i 90 dni oraz 12 miesięcy; analizuj pory dnia, weekendy, sesje, kalendarz aktywności i serie.
- Zobacz, jak historia słuchania łączy się z Twoimi ocenami.
- Wracaj do osi czasu z albumami, zmianami i własnymi opiniami.

### Odkrywaj kolejne albumy

- Szukaj we wspólnym katalogu SONORA.
- Przeglądaj rekomendacje, podobnych wykonawców i albumy według tagów Last.fm.
- Losuj albumy z katalogu — także te, których nie masz w swojej bibliotece.

### Buduj własne archiwum

- Dodawaj albumy z katalogu do prywatnej biblioteki.
- Oznaczaj status, oceniaj w skali 1–10 i zapisuj recenzje oraz notatki.
- Twórz kolekcje, porządkuj ulubione i przeglądaj kolejkę do odsłuchania.

<a id="import"></a>
## Import albumów ze scrobble’i

Podczas synchronizacji SONORA dopasowuje zapisane scrobble’e do katalogu. Gdy albumu tam nie ma, aplikacja pobiera dostępne metadane Last.fm i tworzy rekord w **wspólnym katalogu**, a następnie dodaje go do biblioteki słuchającego jako „Odsłuchane”.

- Synchronizacja na pulpicie importuje krótką partię, żeby nie przeciążać żądań Last.fm.
- Pozostałą historię można przetwarzać kolejnymi partiami w **Ustawienia → Albumy z historii Last.fm**.
- Import uzupełnia dostępne okładki, MBID, rok i liczbę utworów. Nie ustawia automatycznie kategorii ruletki ani gatunku.
- Jeśli Last.fm nie zna metadanych albumu, SONORA zachowuje nazwę i wykonawcę ze scrobble’a, a brakujące pola pozostawia puste.
- Każdy album jest współdzielony w katalogu, ale jego status, ocena i notatki pozostają prywatne.

### Automatyczna synchronizacja i statusy

- Podczas budowania wdrożenia **Production** Vercel uruchamia `scripts/migrate.mjs` (ten sam skrypt co `pnpm db:migrate`) przed `next build`. Migracje są śledzone i pomijane, jeśli zostały już zastosowane. Build Preview i lokalny build nie wykonują migracji.
- Vercel Cron w planie Hobby uruchamia synchronizację Last.fm raz dziennie o 03:00 UTC. Synchronizacja jest przyrostowa i pomija konto, którego ostatnia synchronizacja odbyła się mniej niż 55 minut wcześniej.
- Scrobble’e są źródłem informacji o odsłuchaniu. Status zarządzany automatycznie zmienia się na „Odsłuchane”, gdy w zsynchronizowanej historii SONORY pojawi się co najmniej jeden scrobble z albumu. Jeśli później nie ma już żadnego takiego wpisu, status wraca do „Do odsłuchania”.
- Status zmieniony ręcznie przez użytkownika (lub jawnie przywrócony z backupu) nie jest nadpisywany przez synchronizację. Oceny, recenzje, notatki i ulubione pozostają nietknięte.

### Konfiguracja wdrożenia Vercel

W ustawieniach projektu → **Environment Variables** dodaj w środowisku **Production** zmienną `CRON_SECRET` z losową wartością, np. wygenerowaną poleceniem `openssl rand -hex 32`. Zmienna `DATABASE_URL` również musi być dostępna dla Production. Vercel dołącza `CRON_SECRET` do żądania harmonogramu jako nagłówek Bearer. Endpoint synchronizacji jest chroniony tym sekretem.

## Stos technologiczny

- **Next.js 16** — App Router i Server Actions
- **React 19** i **TypeScript**
- **Tailwind CSS 4** oraz komponenty Base UI / shadcn
- **Neon PostgreSQL** z Row-Level Security
- **Last.fm API** — scrobble’e, rekomendacje i metadane
- **MusicBrainz** — identyfikatory i dane o wydaniach
- **Recharts** — wykresy statystyk
- **Lucide** — ikony

<a id="uruchomienie"></a>
## Uruchomienie lokalne

### Wymagania

- Node.js **20.9 lub nowszy** (Node 22+ zalecany do uruchamiania testów)
- pnpm **12.3.4** — wersja przypięta w `package.json`
- Baza PostgreSQL; projekt jest skonfigurowany dla **Neon**
- Konto Last.fm oraz klucze API do synchronizacji i metadanych

### Instalacja

```bash
corepack enable
corepack prepare pnpm@12.3.4 --activate
pnpm install
cp .env.example .env
```

Uzupełnij `.env`:

```dotenv
DATABASE_URL=postgresql://...
SESSION_SECRET=losowy-dlugi-sekret
LASTFM_API_KEY=...
LASTFM_API_SECRET=...
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

`DATABASE_URL` pobierz z Neon. `SESSION_SECRET` powinien być losowy i długi; chroni m.in. zapisane poświadczenia. Adres aplikacji jest opcjonalny w lokalnym środowisku. Klucze Last.fm można też skonfigurować w aplikacji, zamiast trzymać je w zmiennych środowiskowych.

Zastosuj schemat i uruchom aplikację:

```bash
pnpm db:migrate
pnpm dev
```

Starterowy katalog ruletki można wypełnić poleceniem:

```bash
pnpm roulette:seed
```

Następnie otwórz [http://localhost:3000](http://localhost:3000).

<a id="testy"></a>
## Testy i kontrole

```bash
pnpm typecheck
pnpm test:flow
pnpm test:functional
pnpm test:analytics
pnpm build
```

Przydatne polecenia administracyjne:

```bash
pnpm db:verify-rls
pnpm db:check-migration
pnpm match:lastfm
```

`pnpm test:flow` i `pnpm test:functional` korzystają z `DATABASE_URL` i wykonują operacje na testowych rekordach, które po teście są sprzątane.

## Mapa aplikacji

| Ścieżka | Widok |
| --- | --- |
| `/` | Publiczna strona startowa |
| `/dashboard` | Pulpit i interaktywna plansza aktywności |
| `/discover` | Odkrywanie, rekomendacje i katalog |
| `/catalog` | Wspólny katalog albumów |
| `/library` | Biblioteka: odsłuchane, kolejka i wszystkie albumy |
| `/played`, `/unplayed` | Widoki odsłuchanych i jeszcze nieodtworzonych pozycji |
| `/album/[id]` | Szczegóły albumu, Twoje dane i historia Last.fm |
| `/roulette` | Losowanie z katalogu SONORA |
| `/statistics`, `/rankings`, `/journey` | Analiza, rankingi i historia zmian |
| `/favorites`, `/collections` | Ulubione i własne kolekcje |
| `/profile`, `/settings` | Konto, połączenie Last.fm i preferencje |

### Operator permissions

Shared catalog seeding is restricted to the local SONORA account named by
`SONORA_OPERATOR_LOGIN`. Configure this variable on the server for the operator
account; leave it unset to disable catalog seeding. Global Last.fm API credentials
are claimed by the first successfully linked Last.fm identity and only that
identity may update or remove the stored credentials.

## Prywatność i granice danych

- Katalog jest wspólny; rekordy biblioteki i notatki są przypisane do użytkownika.
- RLS ogranicza odczyt i zapis danych osobistych do właściwego konta.
- Rola aplikacyjna ma tylko odczyt do katalogu; kontrolowany importer serwerowy zapisuje nowe rekordy z Last.fm.
- SONORA nie jest odtwarzaczem i nie udaje usługi streamingowej.

## Struktura projektu

```text
app/                 strony App Router, widoki i Server Actions
components/          wspólne komponenty UI i okładki
lib/                 integracje Last.fm/MusicBrainz, katalog, biblioteka i statystyki
db/schema.sql        schemat PostgreSQL, indeksy i polityki RLS
db/migrations/       migracje danych i schematu
scripts/             importery, migracje oraz testy przepływów
```
