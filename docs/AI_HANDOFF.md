# SONORA — AI Engineering Handoff & Audit

> **Purpose:** single technical briefing for the next coding agent. Read this file before proposing or changing application code. It describes the product, architecture, data model, visual language, integrations, CI/CD, staging environment, known risks, and a prioritized engineering plan.
>
> **Audit snapshot:** 2026-11-26 14:33 UTC  
> **Repository:** `Fkoko8/SONORA-xe` (private)  
> **Audited branch / commit:** `main` / `c8192c8505515c77347f88fd505c1eebdc3b69ee`  
> **Latest verified GitHub Actions run:** #92, attempt 5, `success`  
> **Important:** this is a code-and-configuration audit, not a penetration test or a direct inspection of the production database/VPS filesystem. Statements marked *not verified* need confirmation before operational changes.

---

## 0. Instructions for the next AI agent

### Operating rules

1. **Start by verifying the live repository state.** This handoff describes `main` at the commit above. Fetch the latest tree, README, `docs/ROADMAP.md`, `package.json`, `.github/workflows/quality.yml`, `db/schema.sql`, and the relevant implementation before making a decision. Do not assume this document has stayed current.
2. The GitHub repository is private. Use an authorized GitHub connection or an authenticated clone. Do not ask the user to paste a PAT, SSH private key, Last.fm secret, Neon URL, `.env`, Tailscale OAuth secret, or other credential into chat.
3. **Work on a feature/fix branch and open a PR.** Do not push application changes directly to `main` unless the user explicitly asks. Keep PRs narrow, with tests and a clear summary.
4. **Staging is the verification environment.** A push to `main` currently builds an ARM64 image and deploys staging. A pull request runs quality checks but does not publish or deploy the staging image. Verify the staging health endpoint after a deployment.
5. **Do not modify Vercel Production as part of a staging task.** Keep the staging VPS and production Vercel deployment separate. Never change production environment variables, domain configuration, or production database without explicit user approval.
6. **Do not add automatic database migrations to the staging deployment.** The current GitHub Actions deployment does not run migrations. The repository's existing `scripts/vercel-build.mjs` does run migrations only during a Vercel Production build; preserve this existing behavior unless a separate migration plan is explicitly approved.
7. Do not run `pnpm db:migrate`, `pnpm db:check-migration`, `pnpm db:verify-rls`, destructive scripts, seed/import jobs, or data-repair scripts against an unknown database. Confirm which Neon branch `DATABASE_URL` points to, make/verify a backup, understand the migration, and obtain approval before production-impacting operations.
8. Never use the raw Neon owner connection (`sql()`) for ordinary user-owned data. Use the established identity-scoped helpers and preserve RLS.
9. Preserve the product's three-layer data model. A scrobble is evidence that a track was recorded by Last.fm, **not** proof that the entire album was completed.
10. Treat user ratings, reviews, notes, favourites, status choices, and manual ordering as private data. Synchronization and analytics must not overwrite them.
11. Use parameterized SQL. Do not interpolate user-supplied values into SQL fragments. Dynamic sort clauses must come from a closed allowlist.
12. Update tests and this handoff/roadmap when behavior or architecture materially changes. Record assumptions separately from verified facts.

### Before starting a task

- Read this file, `README.md`, and `docs/ROADMAP.md`.
- Inspect the actual implementation; comments and roadmap checkboxes can be stale.
- State which data source is authoritative for the feature (Last.fm, shared catalog, or the current user's library).
- Identify RLS implications and whether the operation must execute as a user, account, instance, or controlled owner/importer.
- Define expected behavior for empty, partial, stale, and failed external data.
- Add deterministic tests for scoring, normalization, time zones, pagination, and edge cases where applicable.
- Check that the feature works without changing staging or production secrets.

---

## 1. What SONORA is

SONORA is a personal music archive and listening-intelligence application. It combines a user's Last.fm history, a shared album catalog, and that user's private music library. It is **not** a music player or streaming service.

### Product pillars

- **Understand:** listening activity, statistics, rankings, annual recaps, musical patterns, listening journey, and comparisons between listening and personal ratings.
- **Discover:** related artists, recommendations derived from the user's history, tag browsing, catalog browsing/search, and an album roulette.
- **Collect:** a private album library with listening status, ratings (1–10), favourites, manual rank, reviews, notes, and custom collections.

### Non-negotiable data semantics

SONORA has three separate layers:

| Layer | Source / meaning | Ownership |
|---|---|---|
| Last.fm listening data | Scrobbles and listening history | Per Last.fm username |
| SONORA catalog (`public.albums`) | Shared album facts: title, artist, year, MBID, cover, category, genre, release metadata | Shared catalog |
| My Library (`public.library_albums`) | Membership plus status, rating, favourite, rank, review, notes, play counts | Per Last.fm username |

A catalog album is a shared identity. Adding an album to My Library creates a membership row; it must not create a duplicate catalog album. Removing it from My Library must not delete the shared catalog row. A user's rating or review must never be written into the catalog.

### Status meanings

- `want_to_listen` — queue / backlog.
- `listening` — in progress.
- `listened` — treated as listened by the app's model; automatic reconciliation may set this after at least one matched scrobble unless the status was manually set.
- `abandoned` — intentionally abandoned.

`status_manually_set` records whether synchronization is allowed to reconcile a status. A manual decision is protected from automatic status changes. The UI/product language must avoid implying a single scrobble proves a full album listen.

---

## 2. How the application looks and feels

### Visual direction from source

- Dark-first interface; `color-scheme: dark` is set at the root.
- Background is a very dark purple/charcoal (`--background` around OKLCH `0.115 0.012 280`).
- Primary accent is vivid pink/magenta (`--primary` around OKLCH `0.72 0.21 350`); secondary accent is purple (`--secondary` around OKLCH `0.67 0.16 292`).
- Cards/panels use dark surfaces, subtle transparent borders, moderate rounding, and restrained gradients/glows.
- Typography uses Geist Sans and Geist Mono via `next/font`.
- Icons use `lucide-react`.
- Main language is Polish (`<html lang="pl">`). Some internal labels/headings still use English (for example “Listening Journey”).
- Album covers are central visual material, with `components/albums/album-cover.tsx` handling the shared cover component/fallback.

### Navigation

`components/app-nav.tsx` defines four groups:

- **Odkrywaj:** Discover, Catalog, Roulette.
- **Kolekcja:** My Library, Played, Unplayed, Favorites, Collections.
- **Rozumiej:** Statistics, Rankings, Journey.
- **Konto:** Profile, Settings.

Desktop uses a top navigation with grouped dropdowns. Mobile uses a floating bottom navigation with a reduced set of primary links and a “Więcej” menu. Authenticated navigation invokes a visit-triggered Last.fm sync action; this is throttled in application logic to once per 55 minutes per user (but see the concurrency/race note in the audit).

### Key screens

| Route | Purpose / visible content | Key implementation |
|---|---|---|
| `/` | Public landing page; product introduction, three pillars, selected Last.fm listening highlights/catalog artwork when available | `app/page.tsx` |
| `/login` | Local SONORA account registration/sign-in | `app/login/*`, `app/login/actions.ts` |
| `/connect` | Link a Last.fm account using API credentials and the Last.fm authorization callback | `app/connect/*`, `app/actions.ts`, `app/api/lastfm/callback/route.ts` |
| `/dashboard` | User identity, now playing / Last.fm panel, library snapshot, recent scrobbles and sync control | `app/dashboard/*`, `app/actions.ts` |
| `/discover` | Similar artists, recommendations, genre/tag exploration, shared catalog, search | `app/discover/page.tsx` |
| `/catalog` | Shared SONORA album catalog | `app/catalog/page.tsx` |
| `/library` | Private album collection with filters and bulk actions | `app/library/*`, `lib/albums.ts` |
| `/played`, `/unplayed` | Focused library/status views | `app/played/page.tsx`, `app/unplayed/page.tsx` |
| `/album/[id]` | Catalog album detail plus current user's membership/details and Last.fm listening context | `app/album/[id]/page.tsx` |
| `/library/[id]` | Legacy/alternate library detail route; inspect before removing or redirecting | `app/library/[id]/page.tsx` |
| `/roulette` | Random album picker from the shared catalog, with scopes and recent-draw exclusion | `app/roulette/*`, `lib/roulette.ts` |
| `/statistics` | Listening analytics, duration estimate, trends, discovery/diversity/pattern insights | `app/statistics/*`, `lib/statistics.ts`, `lib/analytics/*` |
| `/rankings` | Ratings, manual rank, artists, genres, favourites, plays, rating-vs-popularity | `app/rankings/page.tsx` |
| `/journey` | Timeline of album/library actions; explicitly not the raw listening history | `app/journey/page.tsx`, `lib/album-events.ts` |
| `/favorites`, `/collections` | Favourite albums and user-defined collections | `app/favorites/page.tsx`, `app/collections/*` |
| `/profile` | Account, Last.fm link, credentials panel, password and danger zone | `app/profile/*` |
| `/settings` | Preferences, roulette filters, catalog seeding, Last.fm matching/import, data transfer | `app/settings/*` |
| `/recap/[year]` | Annual listening recap | `app/recap/[year]/page.tsx` |

### Reference visuals

- Main screenshot: `docs/screenshots/home.png`.
- Data model diagram: `docs/sonora-data-model.svg`.
- Read both before proposing a visual redesign. The screenshot is a reference, not proof that every current screen still matches it.

---

## 3. Technology stack

Versions / ranges observed in `package.json`:

- Next.js `16.3.3` (App Router, Server Components, Server Actions, Route Handlers).
- React `^19`.
- TypeScript `5.7.3`.
- Tailwind CSS `^4.3.3`.
- Base UI / shadcn packages, `lucide-react`.
- Neon serverless Postgres `@neondatabase/serverless ^1.2.0`.
- Zod `^4.6.5`.
- Recharts `^3.10.1`.
- Vercel Analytics `1.6.1`.
- Package manager pinned as `pnpm@12.3.4`.
- Docker runtime base: Node 22 Bookworm Slim; image is built for `linux/arm64`.

README says Node 20.9+ is the minimum and recommends Node 22+. CI uses Node 22.

### Important configuration files

- `package.json` — scripts and dependencies.
- `pnpm-lock.yaml` — lockfile; install with `--frozen-lockfile`.
- `next.config.mjs` — standalone Next output; Next image optimization is disabled (`unoptimized: true`).
- `Dockerfile` — multi-stage build and non-root `nextjs` runtime user (UID 1001).
- `vercel.json` — daily Vercel Cron schedule.
- `.env.example` — variable names/placeholders only; never put real secrets in git.
- `.github/workflows/quality.yml` — PR checks, image publishing and staging deploy.

---


### Vercel vs VPS build output

`next.config.mjs` uses `output: 'standalone'` for the VPS Docker image, but leaves output at the Next.js default when `VERCEL=1`. Next 16.3's Vercel adapter fails after compilation if standalone is enabled (`.next/next-server.js.nft.json` is missing); this platform-conditional setting preserves the Docker `standalone` directory while allowing Vercel to package its own build output.

## 4. Runtime architecture

```mermaid
flowchart TD
  Browser[Browser / mobile web] --> Next[Next.js App Router]
  Next --> Actions[Server Actions / Route Handlers]
  Actions --> Auth[Local SONORA auth + Last.fm link]
  Actions --> DB[Neon PostgreSQL]
  Actions --> LastFM[Last.fm API]
  Actions --> MB[MusicBrainz API]
  Actions --> Deezer[Deezer artist search]
  DB --> RLS[sonora_app role + RLS]
  Cron[Vercel Cron: daily 03:00 UTC] --> CronRoute[/api/cron/lastfm-sync]
  CronRoute --> Actions
  Next --> Analytics[Vercel Analytics in production]
```

### Request/data access model

Most user-facing pages are server-rendered and dynamically fetched. Data access code belongs in `lib/`; route/page composition belongs in `app/`. Server Actions are used for most mutations and user-triggered sync operations. API Route Handlers cover callbacks, cron and health/export/sync endpoints.

### Database helper contract — critical

`lib/db.ts` is one of the most important files in the entire project.

- `sql()` exposes a raw Neon client using the database owner connection. Neon's owner role has `rolbypassrls`; direct queries through it bypass RLS. Do **not** use it for routine user data access.
- `asUser(username, queries)` switches to `sonora_app`, sets transaction-local `app.username`, then executes queries.
- `asAccount(accountId, username|null, queries)` sets `app.account_id` and optionally `app.username` in one transaction.
- `asInstance(queries)` uses reserved identity `__sonora_instance__` for instance-wide configuration.
- `asAnonymous(queries)` is only for the controlled SECURITY DEFINER registration/login functions.
- `asSessionTokenOne(tokenHash, queries)` resolves the one session row from its hashed cookie token.
- Helpers use transaction-local `set_config(..., true)` so identity does not leak across connections/transactions.

Do not casually replace these helpers with raw SQL or a new database client. Preserve identity context through every query.

---

## 5. Database model and privacy boundaries

Primary schema: `db/schema.sql`. Migrations: `db/migrations/`.

### Main tables

| Table | Role / ownership |
|---|---|
| `albums` | Global SONORA catalog; no `username` column; unique catalog identity by MBID and/or case-insensitive artist+title |
| `library_albums` | Per-user membership and personal fields (status, manual-status flag, rating, manual rank, favourite, review, notes, play count, last played) |
| `scrobbles` | Per-user local mirror of Last.fm scrobbles; unique key `(username, uts, artist, track)`; album link nullable |
| `sync_state` | Per-user incremental sync timestamps/cursor/completeness/error state |
| `sync_history` | Per-user sync attempt history |
| `lastfm_history_cache` | Per-user JSONB snapshot of Last.fm history; cache, not authoritative source |
| `lastfm_track_durations` | Per-user cache of track duration metadata obtained from Last.fm album info |
| `album_tracks` | Per-user tracklist and track-level play counts |
| `album_events` | Per-user event log of library actions/status/rating/favourite/review/notes/removal |
| `collections`, `collection_items` | Per-user custom named lists and ordered catalog album membership |
| `roulette_draws` | Per-user draw history and filter snapshot |
| `preferences` | Per-user library and roulette preferences |
| `artist_images` | Shared artist image cache; Deezer portrait preferred, Last.fm album-cover fallback |
| `accounts` | Local SONORA account identities and scrypt password hashes |
| `lastfm_links` | One Last.fm identity/session key per local account; encrypted session key |
| `local_sessions` | Hashed login tokens, account id and expiry |
| `app_settings` | Instance-wide Last.fm API key and encrypted shared secret |

### RLS invariants

- App role is `sonora_app`, `NOLOGIN`, `NOBYPASSRLS`.
- User-owned tables use RLS policies comparing their `username` with `current_setting('app.username', true)`.
- RLS is enabled and forced for user data tables.
- The catalog has a read policy requiring a non-empty user identity. The app role has `SELECT` only on `albums`; it is explicitly revoked `INSERT`, `UPDATE`, `DELETE`, and `TRUNCATE`.
- Artist image cache is also app-read-only.
- Account tables use `app.account_id` policies. Login/signup are special cases using controlled SECURITY DEFINER functions before an account identity exists.
- `app_settings` is deliberately instance-level and currently allows any non-empty `app.username` identity. This has security implications (see findings).

### Rules for future database work

- `albums` is **not** user-scoped. Never use `albums.username` in new code.
- Personal fields belong in `library_albums`.
- Never delete a shared catalog row when removing a user's library membership or deleting their account.
- Any new user-owned table must include ownership identity, RLS, forced RLS, grants, indexes, migration and an isolation test.
- Any new SECURITY DEFINER function needs a fixed safe `search_path`, narrow input validation, and a deliberate execute grant.
- Migrations run in sorted filename order and are tracked by filename in `schema_migrations`.
- The current migration runner sends migration statements one by one and only records the migration after every statement succeeds. A partially failed migration can therefore be retried in a partially-applied state; make migration scripts safely retryable and consider transaction semantics.

---

## 6. Integrations and data flows

### Last.fm

Core implementation: `lib/lastfm.ts`, `lib/accounts.ts`, `lib/app-settings.ts`, `lib/scrobbles.ts`, `lib/statistics.ts`, `lib/automatic-sync.ts`.

- Last.fm API calls are signed using the API key/shared secret and `api_sig` MD5 signing protocol.
- User authorization is an OAuth-style Last.fm web flow: local account signs in, application redirects to Last.fm, callback receives one-time `token`, app exchanges it for a session key, resolves Last.fm username, and saves encrypted session key against local SONORA account.
- The local SONORA login is distinct from the connected Last.fm identity.
- Last.fm session key is encrypted using AES-256-GCM with a key derived from `SESSION_SECRET` and a purpose-specific domain.
- Shared API credentials resolve from environment variables first (`LASTFM_API_KEY`, `LASTFM_API_SECRET`), then encrypted instance-level DB settings.
- Recent scrobble mirror sync is incremental and resumable. Page size is 200, up to 5 pages per sync request. Historical pagination uses a stored backward cursor. Inserts are idempotent. The mirror links scrobbles to catalog albums using artist+album matching and refreshes membership play counts/status.
- The full statistics history fetch currently has a cap of 20,000 fetched scrobbles (100 pages × 200); it returns a completeness signal and is cached in Postgres for 5 minutes. Do not present capped history as complete.
- Transient API failures may use a last successful cached statistics snapshot. Display freshness/completeness rather than silently implying live complete data.
- API request/retry/rate-limit behavior is implemented in `lib/lastfm.ts`; read it before adding new Last.fm loops.

### Synchronization triggers

1. Manual dashboard/settings sync (`syncNowAction`).
2. Visit-triggered sync in `components/app-nav.tsx` → `autoSyncOnVisitAction`, throttled at 55 minutes per user based on `sync_state`.
3. Vercel Cron: `vercel.json` schedules `GET /api/cron/lastfm-sync` at 03:00 UTC daily. Route requires `Authorization: Bearer $CRON_SECRET`.
4. Scheduled multi-account sync in `lib/automatic-sync.ts` processes linked accounts serially within a 50-second internal budget. It skips accounts synced less than 55 minutes ago, imports up to 3 albums after a sync, and advances track-duration metadata fill up to 20 records.

The sync process should not change user-entered ratings, reviews, notes, favourites, or manually selected statuses. Status reconciliation records `album_events` when automatic status changes.

### Discovery / recommendation logic (actual code, not only roadmap)

- `lib/discovery-engine.ts` reads local `scrobbles`, groups artist+track, calculates play count and most recent timestamp, then gives a seed weight:
  `log2(playcount + 1) * (0.55 + 0.45 * exp(-ageDays / 180))`.
- This guarantees a 55% floor for older favorites so long-term taste is not erased by recency.
- `app/discover/page.tsx` takes up to 80 local seeds, uses the top 12 and calls Last.fm `track.getSimilar` for each seed to produce related artists. It then uses Last.fm `artist.getTopAlbums` to obtain candidate albums, filters scrobbled albums, resolves candidates against the shared catalog, excludes items already in My Library, and ranks by associated artist score.
- **Therefore the current feature is hybrid, not a fully independent SONORA recommendation engine.** Local listening history determines weighted seeds, while Last.fm still supplies related tracks/artists and album candidates. `docs/ROADMAP.md` describes the intended native engine; do not claim all scoring/candidate generation is already native.
- `lib/analytics/builders/discovery.ts` is a different feature: discovery/return analytics for artists, with a 30-day return window. Do not confuse this with `/discover` recommendations.

### MusicBrainz / Cover Art Archive

`lib/musicbrainz.ts` uses MusicBrainz Web Service 2 and Cover Art Archive.
- User-Agent identifies SONORA project.
- MusicBrainz search returns release-group MBIDs, artist IDs, year/type and cover URL.
- Last.fm may return a concrete release MBID; code can resolve it to release-group identity/year.
- MusicBrainz asks for a low request rate (~1 request/sec); implementation retries 503 with backoff. Respect provider limits when adding bulk jobs.

### Artist images

`lib/artist-image.ts` uses Deezer's public artist search for actual artist portraits; if it cannot find a credible exact artist match, it falls back to a real album cover from Last.fm. Results and misses are cached in shared `artist_images`; hits expire after about 30 days and misses after 7 days. A page call fetches at most 3 stale artists and uses a concurrency limit of 3.

### Listening time

`lib/listening-time-sync.ts` fills `lastfm_track_durations` from Last.fm album track metadata in bounded batches. `lib/statistics.ts` sums track-duration metadata against the fetched scrobble history and reports coverage. Treat this as a metadata-derived **estimate**, not exact foreground playback time: coverage may be partial and a scrobble itself does not guarantee the entire track was listened to.

---

## 7. Local development and test commands

### Setup

```bash
corepack enable
corepack prepare pnpm@12.3.4 --activate
pnpm install --frozen-lockfile
cp .env.example .env
```

Set up `.env` locally with the required variables described below. Do not commit `.env`.

Apply database schema only against a known development/test Neon branch or local PostgreSQL database:

```bash
pnpm db:migrate
pnpm dev
```

Local app: `http://localhost:3000`.

### Environment variable names (values must remain secret)

| Variable | Purpose | Required / notes |
|---|---|---|
| `DATABASE_URL` | Neon Postgres connection string | Required for persistent app data and sessions; ensure correct Neon branch |
| `SESSION_SECRET` | Encryption key derivation for stored Last.fm secrets/session keys and auth handoff | Required in production; changing it can make encrypted secrets unreadable |
| `LASTFM_API_KEY` | Shared Last.fm API key | Optional if keys are saved in app settings; environment takes precedence |
| `LASTFM_API_SECRET` | Shared Last.fm API secret | Optional if stored encrypted in DB; never expose |
| `NEXT_PUBLIC_APP_URL` | Public origin used for callback URL construction | Optional; if absent server uses forwarded host/protocol |
| `CRON_SECRET` | Bearer authorization for Vercel Cron route | Configure in Vercel Production |

Other environment/configuration values may be introduced later; inspect `.env.example` and code before documenting new ones.

### Project scripts

| Command | Purpose |
|---|---|
| `pnpm dev` | Next.js development server |
| `pnpm build` | `scripts/vercel-build.mjs` then Next production build |
| `pnpm start` | Start built Next app |
| `pnpm typecheck` | `tsc -b --noEmit` |
| `pnpm test:flow` | Flow/integration-style test; uses `DATABASE_URL` |
| `pnpm test:functional` | Functional test; uses `DATABASE_URL` |
| `pnpm test:analytics` | Listening analytics checks |
| `pnpm test:analytics:all` | Analytics core, discovery analytics, diversity, anomaly/pattern, recap, listening analytics |
| `pnpm test:discovery-engine` | Local seed-weight scoring check |
| `pnpm test:scrobble-sync` | Scrobble pagination/cursor tests |
| `pnpm db:migrate` | Apply SQL migrations + idempotent schema |
| `pnpm db:verify-rls` | RLS isolation test; database writes/cleanup occur |
| `pnpm db:check-migration` | Catalog migration integrity + RLS checks; database writes/cleanup occur |
| `pnpm roulette:seed` | Seed catalogue from bundled album list |
| `pnpm match:lastfm` | Admin/helper matching script; inspect before use |
| `pnpm artists:backfill` | Artist artwork backfill |
| `pnpm listening:backfill` | Track duration metadata backfill |

### Current CI test coverage

`.github/workflows/quality.yml` runs on pull requests and pushes to `main`:

- `pnpm typecheck`
- `pnpm test:analytics:all`
- `pnpm test:discovery-engine`
- `pnpm test:scrobble-sync`

Image build + staging deploy run only on `push` to `main` after the test job. The current workflow does **not** run `pnpm test:flow`, `pnpm test:functional`, `pnpm db:verify-rls`, or the database migration checks. These commands may require an explicit safe test database and should not simply be added to CI with production secrets.

---

## 8. Deployment, staging, and access

### Environments are separate

| Environment | Host / platform | Role |
|---|---|---|
| Local | `localhost:3000` | Development |
| Staging | `https://sonoradev.fkoko.online` | Private validation on VPS through Cloudflare Tunnel |
| Production | Vercel project/domain | User-facing production; must not be changed during staging work |

The staging site and Production Vercel deployment are separate deployment targets. A staging change should be validated at staging before a deliberate production release.

### Staging VPS topology (operational context)

The following details are from the established deployment setup and user-confirmed commands in this conversation. They are not all tracked in the repository; verify live state before making infrastructure changes.

- VPS hostname: `nexus-vnic`.
- OS/architecture: Ubuntu 24.04.5 LTS, ARM64/AArch64.
- Tailscale IPv4: `100.88.22.82`.
- SSH user/port: `ubuntu`, TCP 22.
- App directory: `/mnt/data/sonora/app`.
- Docker Compose project/container: `sonora`.
- GHCR image: `ghcr.io/fkoko8/sonora-xe:latest`.
- Compose service name: `sonora`.
- Port mapping: `127.0.0.1:3003:3000` (container listens on `0.0.0.0:3000`).
- Cloudflare Tunnel routes `sonoradev.fkoko.online` to local origin port 3003.
- `.env` is present on the VPS and is not in the repo. Do not request its raw contents. If a value must be checked, use a safe redacted check (for example, report only a sanitized DB host/branch, never username/password/query credentials).

Current compose configuration (reconstructed from the deployed setup; inspect the VPS before changing it):

```yaml
name: sonora
services:
  sonora:
    image: ghcr.io/fkoko8/sonora-xe:latest
    container_name: sonora
    restart: unless-stopped
    env_file:
      - .env
    ports:
      - "127.0.0.1:3003:3000"
    environment:
      NODE_ENV: production
      PORT: 3000
      HOSTNAME: 0.0.0.0
```

### SSH transport: the working arrangement

**Use ordinary OpenSSH over the Tailscale network. Do not re-enable Tailscale SSH for this deployment without a deliberate migration.**

- GitHub Actions runner joins tailnet using `tailscale/github-action@v4` and OIDC.
- Runner uses the tag `tag:ci`.
- Tailscale network policy allows `tag:ci` to reach `100.88.22.82` on TCP 22.
- On `nexus-vnic`, the Tailscale SSH service is disabled (`sudo tailscale set --ssh=false`).
- The Ubuntu OpenSSH daemon (`ssh.service`) is enabled and running; GitHub Actions authenticates with the ordinary SSH private key stored as GitHub Environment secret `VPS_SSH_KEY`.
- SSH host verification is strict and uses `VPS_KNOWN_HOSTS`.
- Successful SSH to `ubuntu@100.88.22.82` and the `SSH_OK`/`nexus-vnic` response were confirmed in this conversation.
- Prior `tailscale status` output included a DNS/resolvconf warning (`Failed to resolve interface "tailscale": No such device`) even though the device and SSH were working. This was not blocking; investigate only if DNS/routing behavior becomes abnormal.

Do not paste or store the private key in this document. The path `~/.ssh/sonora_deploy` was not present on the user's local Termux device during one test; that local warning did not prevent an SSH connection because another available identity/agent was used. GitHub Actions uses its own key secret, not that Termux path.

### GitHub Actions Environment secrets

The deploy job uses GitHub Environment **`staging`**. Expected secrets by name:

- `TS_OAUTH_CLIENT_ID`
- `TS_AUDIENCE`
- `VPS_HOST` (currently `100.88.22.82`)
- `VPS_USER` (currently `ubuntu`)
- `VPS_SSH_KEY` (ordinary OpenSSH private key; secret value must not be read into chat)
- `VPS_KNOWN_HOSTS` (verified host key entry)
- `VPS_SSH_PORT` (optional; workflow defaults to `22`)

Tailscale GitHub OIDC Trust Credential subject currently requires the GitHub-generated immutable owner/repository identifiers:

```text
repo:Fkoko8@147731702/SONORA-xe@1402080011:environment:staging
```

Issuer: GitHub; issuer URL: `https://token.actions.githubusercontent.com`; the credential needs auth-key write scope and tag `tag:ci` according to the working setup. Do not rotate or change this unless the OIDC step fails and the failure is diagnosed from fresh job logs.

The current tailnet policy retains a broad member grant from the original policy and a specific `tag:ci` → `100.88.22.82:tcp:22` grant. Do not replace the policy wholesale or remove user connectivity without approval. `tag:server` / Tailscale SSH rules were explored during troubleshooting; they are not part of the current working SSH transport because Tailscale SSH has been disabled on the VPS.

### GHCR

- Package is private: `ghcr.io/fkoko8/sonora-xe`.
- GitHub Actions publishes using `GITHUB_TOKEN` with `packages: write`.
- VPS must retain a Docker registry login/token with `read:packages` permission to pull the private image. This is stored on VPS Docker client config, not in repo. Never print or copy it into logs/chat.
- If image pulls fail, check package visibility/access and `docker login` state on VPS; do not make the GHCR package public merely to make deployment pass.

### Current workflow behavior

`/.github/workflows/quality.yml`:

1. `typecheck-and-analytics`: Node 22, pnpm 12.3.4, frozen install, typecheck and analytics/discovery/scrobble pagination tests.
2. `build-and-publish`: only push to `main`; uses QEMU + Buildx, publishes `linux/arm64` image tags `latest` and `sha-<commit>`.
3. `deploy-staging`: only push to `main`, requires previous two jobs, environment `staging`, concurrency group `sonora-staging-deploy`, `cancel-in-progress: false`.
4. Join Tailscale via OIDC, configure OpenSSH private key + known_hosts, connect to VPS and run remote Docker Compose.
5. `docker compose config --quiet`; capture previous local `latest` image id; pull service `sonora`; `docker compose up -d --no-deps sonora`; poll `http://127.0.0.1:3003/api/health` up to 30 times (5 seconds each).
6. On health timeout, attempt to tag the prior image ID back to `latest` and recreate SONORA; workflow exits nonzero.

Current deployment uses the mutable `latest` tag in Compose even though the workflow also publishes immutable SHA tags. The rollback does not do a second health verification after restoring the old image. Treat rollback as a best-effort mechanism, not a proven robust release rollback.

### Verified staging status at the audit snapshot

- GitHub Actions run #92 / attempt 5: **success**.
- `typecheck-and-analytics`: success.
- `build-and-publish`: success.
- `Deploy to sonoradev.fkoko.online`: success.
- Deployment steps `Connect to Tailscale`, `Configure SSH`, `Deploy and verify health`: success.
- User independently requested `https://sonoradev.fkoko.online/api/health` and received:

```json
{"status":"ok","service":"sonora","timestamp":"2026-11-26T14:29:10.311Z"}
```

The health endpoint is a **liveness-only** check: `app/api/health/route.ts` returns a static JSON response and does not query Postgres, verify the Last.fm link/API, or compare schema migration versions. HTTP 200 therefore proves the Next app responds, not that every dependency/feature is healthy.

Run link: https://github.com/Fkoko8/SONORA-xe/actions/runs/45834103452  
Staging: https://sonoradev.fkoko.online  
Health: https://sonoradev.fkoko.online/api/health

### Non-interference rule for the VPS

There are other services on `nexus-vnic` (observed previously: n8n, PostgreSQL for n8n, Prometheus, Grafana, node-exporter, Forgejo and its DB/runner, Portainer, AdGuard Home, Vaultwarden, Uptime Kuma, AI dashboard). Never run broad `docker compose down`, `docker system prune`, global container restarts, global network cleanup, or edit unrelated stacks. Target only the SONORA compose service/container. An unrelated `forgejo-runner` restart loop was previously observed; do not attempt to fix it as part of SONORA work.

---

## 9. Audit findings and risks

Severity reflects code inspection and operational risk, not a formal CVSS score. Confirm current `main` before acting.

### P0 — fix before relying on account deletion

**Account deletion action references a removed catalog column and attempts to delete shared catalog data.**

- Location: `app/profile/actions.ts`, `deleteAccountAction()`.
- The deletion transaction includes `delete from public.albums where username = $1`.
- The catalog split in `db/migrations/002-catalog-split.sql` removed `username` and user-owned fields from `public.albums`; current `db/schema.sql` defines it as global catalog with no username.
- `db/schema.sql` also revokes DELETE on `public.albums` from `sonora_app`.
- Result: deletion of an account with a linked Last.fm username will fail at that statement and the surrounding transaction rolls back. Even conceptually, deleting a user's account must not delete global album records.
- The cleanup list also omits `lastfm_history_cache`, which is user-specific cached listening data.
- Correct fix: remove the catalog DELETE; delete only rows actually owned by that account/Last.fm username; include `lastfm_history_cache` cleanup; ensure cascades and both linked/unlinked cases are handled; add an end-to-end deletion test that proves other users' catalog and memberships remain untouched.

### P1 — instance-wide Last.fm API credential controls

**A normal signed-in account can change/delete global Last.fm API credentials.**

- Locations: `app/profile/actions.ts` (`saveCredentialsAction`, `clearCredentialsAction`), `lib/app-settings.ts`, `db/schema.sql` (`app_settings_authenticated` policy).
- `saveCredentialsAction` and `clearCredentialsAction` only call `requireAccount()`.
- They write via `saveCredentials()` / `clearCredentials()` to the single instance row (`id = 'lastfm'`) using `asInstance()`.
- Current RLS policy on `app_settings` permits any non-empty `app.username`; the API credentials are not per-account.
- `app/login/actions.ts` exposes a registration action; no admin/owner role check was observed.
- Impact: if more than one user can register/use the app, any account can overwrite or remove shared Last.fm API credentials, affecting other users and potentially breaking all Last.fm operations.
- Decide product policy: (a) per-account API credentials, or (b) instance owner/admin-only credential editing with a real authorization check in both Server Actions and the database layer. Merely hiding the UI is insufficient.
- Test unauthorized save/delete attempts and ensure the currently configured API credentials cannot be changed by a normal account.

### P1 — shared catalog seeding is not operator-restricted

- Location: `app/settings/actions.ts`, `seedCatalogueAction()`.
- It calls `requireAccount()`, then runs the shared catalog seeding routine. The function's own comment describes this as an operator action, but the guard is any authenticated account.
- The same broader design exists for Last.fm scrobbled-album import: server-side importer uses the owner connection to write global catalog records.
- Decide whether this is intentionally open contribution or should be restricted. If intended to be open, add input/rate limits, metadata validation, deduplication/merge rules, provenance, and abuse monitoring. If operator-only, enforce authorization server-side.

### P1/P2 — authentication abuse and session lifecycle

- Locations: `app/login/actions.ts`, `lib/accounts.ts`, `app/profile/actions.ts`.
- Registration and login code has no visible rate limiter, progressive delay, account lockout, or registration-disable/operator control. This matters if the host is publicly reachable.
- Password change updates `accounts.password_hash` but does not revoke other active rows in `local_sessions`. Existing sessions remain valid until expiry or individually deleted. Consider revoking all other sessions after a password change, with an explicit current-session policy.
- Current password hash uses Node `scrypt` with N=16384, r=8, p=1, random salt; session cookie is httpOnly, SameSite=Lax, secure in production; the DB stores SHA-256 hashes of random session tokens and a 30-day sliding session expiry.
- These are positive controls, but do not replace rate limiting or lifecycle controls.

### P2 — statistics timezone inconsistency

- Main analytics builders and `lib/listening-analytics.ts` use `Europe/Warsaw` for calendar buckets.
- Some ad hoc aggregation paths in `lib/statistics.ts` derive dates with `toISOString()` (UTC), and `lib/scrobbles.ts` contains SQL aggregations that explicitly use UTC or depend on DB date/session timezone.
- Near midnight, a scrobble may land on different dates/months in different sections. Align all UI-facing calendar aggregates to one shared timezone utility; test winter/summer time transitions and midnight boundaries for Europe/Warsaw.

### P2 — history and listening-time completeness must be explicit

- Statistics history fetch is capped at 20,000 entries and exposes `complete`/coverage metadata. A long-history account can therefore have a partial statistics window.
- Duration sum covers only scrobbles for which Last.fm duration metadata exists; it is an estimate and coverage is reported separately.
- Ensure all relevant statistics views (not only Annual Recap) visibly indicate incomplete history and partial duration coverage. Avoid labels suggesting exact lifetime time listened when the underlying history/duration coverage is partial.

### P2 — Discover is still externally candidate-driven

- Current `/discover` uses local weighted seeds, but Last.fm supplies similar-track/artist and top-album candidate data.
- `docs/ROADMAP.md` calls for a native, deterministic SONORA profile and scoring engine. Current `lib/discovery-engine.ts` mostly builds/weights seeds; the page composes Last.fm similar-track/top-album data, matches catalog candidates and excludes already scrobbled/library albums.
- Complete native candidate scoring, explanations (“why this album?”), time windows, diversity, repetition penalties and coverage-aware fallback before calling Discovery Engine 2.0 complete.
- Roadmap `Known-listener filtering` is still unchecked although some exclusion logic already exists in `/discover`; update checkboxes only after testing intended meaning (scrobbled vs library-owned vs partially listened must remain distinct).

### P2 — sync can be invoked concurrently

- `autoSyncOnVisitAction()` checks the last sync time before it starts work. Two simultaneous browser navigations/tabs can both see an old timestamp and start Last.fm requests/imports.
- Inserts are idempotent, which protects the scrobble mirror, but concurrent requests can duplicate external API traffic and race on catalog import/status reconciliation.
- Consider an atomic database claim/lease per account with expiry or another single-flight mechanism. Keep idempotency even after adding a lock.

### P2 — deploy uses mutable image tag and health is shallow

- Compose uses `:latest`; GH Actions also publishes `sha-<commit>`, but the deployment currently pulls `latest`.
- The health endpoint confirms only that the Next route can respond; it does not prove DB readiness, Last.fm connectivity, or schema compatibility.
- Rollback is best-effort and does not verify the restored container's health.
- Consider deploying an immutable `sha-${GITHUB_SHA}` image, recording deployed image digest/commit in a safe endpoint or deployment log, adding a separate dependency readiness check, and verifying rollback health. Preserve the currently working flow while changing this incrementally.

### P2 — test coverage is not fully wired into CI

- `test:flow` and `test:functional` exist and are described in README as database-backed.
- Current CI does not run them or the RLS/database migration checks.
- Add safe CI coverage only with a dedicated disposable/test database and explicit secrets/cleanup. Do not point test jobs at staging/production.

### P3 — migrations and file organization

- `scripts/migrate.mjs` runs migration statements sequentially and records a migration only after all statements succeed. If a multi-statement migration fails halfway, a retry must tolerate statements already applied. Validate idempotency or improve transactional handling before complex future migrations.
- There are repeated numeric migration prefixes (`004-*`, `005-*`). The runner tracks full filenames and sorts lexicographically, but use unique monotonically increasing identifiers for future migrations to reduce operator confusion.
- `package.json` still has generic package name `my-project`; low-priority cleanup.
- Deployment Compose configuration is currently maintained on the VPS rather than in the repo tree. This creates configuration drift. Consider tracking a sanitized compose file/infra documentation in a controlled location; never commit `.env`.

---

## 10. Recommended backlog (ordered)

### Phase A — correctness and security (do first)

1. Fix `deleteAccountAction()` as described in P0. Add a regression test for linked account deletion and ensure the shared catalog survives.
2. Establish a supported ownership/admin model for instance-wide Last.fm credentials; enforce it server-side and at the DB boundary.
3. Restrict or explicitly harden shared catalog seeding/import operations. Define provenance and contribution limits.
4. Add login/registration rate limiting and a registration policy suitable for public hosting.
5. Decide whether password change must revoke other sessions; implement/test session invalidation if required.

### Phase B — trust in data and synchronization

6. Unify all calendar bucketing to `Europe/Warsaw` (or explicitly chosen user timezone) through one date utility. Add DST/midnight tests.
7. Surface Last.fm history completeness and listening-duration coverage consistently across statistics, rankings, recap and exports.
8. Add atomic per-account sync lease/lock so visit/manual/cron triggers do not run duplicate work concurrently.
9. Add tests for account deletion, credentials authorization, RLS data isolation, duplicate import and manual-status preservation.

### Phase C — discovery product maturity

10. Document an explicit taste-profile schema: short/medium/long windows, artist/track/album normalization, confidence and history-coverage signals.
11. Build deterministic recommendation scoring from SONORA-owned signals; keep Last.fm/MusicBrainz as candidate/metadata providers rather than sole scoring engine.
12. Add candidate explanation records for each recommendation (supporting seeds, overlap, recency, diversity, novelty, known-listener exclusion reason).
13. Separate “already scrobbled”, “in My Library”, “heard at least one track”, and “album completed” semantics. Never conflate them.
14. Implement Forgotten Gems, Taste Evolution and Exploration Mode only after test fixtures and evaluation criteria exist.

### Phase D — operations / maintainability

15. Deploy immutable SHA-tagged images; record the exact image/commit deployed to staging.
16. Add readiness/diagnostic checks separate from the current liveness endpoint; do not leak secrets or raw dependency errors.
17. Verify rollback health and keep a known-good prior immutable image.
18. Improve CI with a dedicated disposable Postgres/Neon test environment for functional + RLS checks.
19. Add sanitized compose/deployment configuration to version control or a controlled infra repo; preserve other VPS containers.
20. Update README and this handoff after each architecture change; keep `docs/ROADMAP.md` truthful about implemented vs planned features.

---

## 11. Suggested file map for implementation work

### UI and routes

- `app/*/page.tsx` — App Router screens.
- `app/actions.ts` — top-level Last.fm auth/sync and dashboard Server Actions.
- `app/*/actions.ts` — route-specific mutations.
- `components/app-nav.tsx` — navigation and visit sync trigger.
- `components/albums/album-cover.tsx` — shared image/fallback UI.
- `app/globals.css` — design tokens/theme.

### Core services

- `lib/auth.ts` — `requireAccount`, `requireSession` and auth guards.
- `lib/accounts.ts` — local accounts, sessions, Last.fm account links.
- `lib/passwords.ts` — password hashing/verification.
- `lib/crypto.ts` — AES-GCM secret encryption.
- `lib/session.ts` — legacy/pending Last.fm session/credentials cookie helpers; distinguish from local account cookie in `lib/accounts.ts`.
- `lib/db.ts` — Neon + identity/RLS helper contract.
- `lib/lastfm.ts` — Last.fm HTTP/signing/types/retry.
- `lib/scrobbles.ts` — mirror, incremental backfill, linking and sync history.
- `lib/automatic-sync.ts` — scheduled multi-account sync.
- `lib/album-match.ts` — import/match scrobbled album identities into catalog/membership.
- `lib/catalog.ts` — shared catalog read APIs.
- `lib/albums.ts` — private library membership and personal fields.
- `lib/collections.ts` — private custom collections.
- `lib/roulette.ts`, `lib/preferences.ts` — draw logic and filters/preferences.
- `lib/album-events.ts` — timeline events.
- `lib/statistics.ts`, `lib/listening-analytics.ts`, `lib/analytics/**` — metrics/builders.
- `lib/discovery-engine.ts` — local seed weights for discovery.
- `lib/artist-image.ts` — Deezer/Last.fm artist artwork resolution and cache.
- `lib/musicbrainz.ts` — MusicBrainz/CAA metadata.
- `lib/listening-time-sync.ts` — duration metadata backfill.

### Data, scripts and docs

- `db/schema.sql` — authoritative current schema/RLS/grants.
- `db/migrations/*.sql` — tracked schema/data migrations.
- `db/rock-catalogue.json`, `lib/rock-catalogue.ts` — bundled catalogue data/seed support.
- `scripts/migrate.mjs` — migration runner.
- `scripts/verify-rls.mjs`, `scripts/check-migration.mjs` — DB safety checks (they write test rows and require correct DB target).
- `scripts/test-*.mjs` — pure/unit-ish and DB-backed tests; inspect each before running.
- `docs/ROADMAP.md` — intended product work.
- `docs/screenshots/home.png`, `docs/sonora-data-model.svg` — visual/data model references.

---

## 12. What is known, and what remains unverified

### Verified from repository code

- Project structure and key implementation files on `main` at the audited commit.
- Product's three-layer data model and RLS conventions.
- Current GitHub Actions workflow logic, image tags, architecture target, OIDC+SSH flow, and health polling.
- Current code-level audit findings listed above.
- Package scripts, `.env.example`, README routes, roadmap and visual design tokens.

### Verified operationally in the 2026-11-26 conversation

- Staging host, VPS hostname/IP/user/port, app path, Docker service/container/image/port mapping and Cloudflare Tunnel origin.
- Tailscale GitHub Actions OIDC now succeeds; ordinary OpenSSH (not Tailscale SSH) is the working transport.
- SSH daemon active; user confirmed a successful SSH command that printed `SSH_OK` and `nexus-vnic`.
- Workflow run #92 attempt 5 succeeded; user-provided health JSON returned `status: ok`.

### Not verified — do not invent

- Exact current contents of the VPS `.env` (and never request it raw).
- Which Neon branch/database the staging `.env` points at; confirm safely before DB work.
- Whether staging and Vercel Production intentionally share or isolate the same Neon branch; this is a major operational decision.
- Live contents of VPS Compose file, Cloudflare Tunnel config, Docker registry login credentials, Tailscale ACL after final changes, and actual deployed image digest.
- Vercel Production project ID/domain/environment variable state and current live production version.
- Current public access policy/registration intent (single-user personal app vs multi-user service).
- Browser-level visual audit of every screen. Use the screenshot/repo and actual staging browser session for visual checks.
- Load/performance under multiple users and a formal security penetration test.

Before the first production-like database operation, verify environment separation and take a backup. The database target must never be inferred from a domain name or from a local `.env` filename.

---

## 13. How the next AI should connect

### GitHub repository

Repository (private): `https://github.com/Fkoko8/SONORA-xe`

SSH clone (requires the agent environment to have authorized GitHub SSH access):

```bash
git clone git@github.com:Fkoko8/SONORA-xe.git
cd SONORA-xe
git switch main
git pull --ff-only
```

HTTPS clone (requires authenticated Git credential manager / authorized GitHub connection):

```bash
git clone https://github.com/Fkoko8/SONORA-xe.git
cd SONORA-xe
```

The next agent must use its own authorized GitHub connection. Do not request a credential to paste into a prompt. Verify it can read the private repository before proposing file changes.

### Staging URLs

- App: `https://sonoradev.fkoko.online`
- Liveness: `https://sonoradev.fkoko.online/api/health`
- GitHub Actions: `https://github.com/Fkoko8/SONORA-xe/actions`
- Current successful run: `https://github.com/Fkoko8/SONORA-xe/actions/runs/45834103452`

### Safe staging verification checklist

1. Verify a PR checks green before merge.
2. After a `main` push, inspect the newest GitHub Actions run and all three jobs.
3. Confirm deployment logs show image pull, compose restart and health success.
4. Request `/api/health`; expect JSON with `status: "ok"`, `service: "sonora"`.
5. Manually verify the affected page/flow in browser using a staging account.
6. Check container logs only for the `sonora` service if diagnosis is needed. Never print the `.env` or registry auth file.
7. If database behavior is involved, separately verify the correct staging database/schema and RLS behavior. A green `/api/health` alone is insufficient.
8. Do not use `docker compose down` for the whole host or restart unrelated stacks.

---

## 14. First recommended task for the next AI

Start with a **focused correctness/security PR**, not a broad rewrite:

1. Fix account deletion's invalid `albums.username` DELETE and include the missing per-user history cache cleanup.
2. Decide and enforce instance-level credential ownership before allowing multiple accounts to use the deployment.
3. Add regression tests that prove account deletion does not touch shared catalog rows or other users' library rows.
4. Run the existing typecheck and current CI test suite; do not run DB-mutating scripts against an unverified database.
5. Open a PR, wait for checks, merge only with user approval, then verify staging.

Only after those are fixed should the next larger feature cycle focus on timezone correctness and the fully native discovery engine.

---

*End of handoff. This document intentionally contains no secret values, private keys, database URLs, API keys, cookies, tokens, or raw `.env` content.*

## 15. Follow-up implementation update (2026-11-26)

The security follow-up removes the invalid shared-catalog deletion, adds cleanup
for library memberships and Last.fm history cache, scopes shared API credential
mutation to the recorded Last.fm owner through RLS, and restricts catalog seed
operations to `SONORA_OPERATOR_LOGIN`. Password changes invalidate other
sessions. Login failures and registrations receive process-local attempt limits.
These limits are for the single-process VPS runtime; multi-replica deployments
need a shared atomic store.
