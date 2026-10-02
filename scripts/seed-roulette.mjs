/**
 * Seeds the SONORA roulette catalogue.
 *
 * Every record lands in one draw category ("Rock"). `genre` stays a purely
 * descriptive tag — it is stored, displayed and browsable in the library, but
 * it never becomes a roulette pool of its own.
 *
 *   node scripts/seed-roulette.mjs --username <lastfm login>
 *   node scripts/seed-roulette.mjs --username <login> --covers
 *   node scripts/seed-roulette.mjs --username <login> --covers --limit 5
 *
 * Albums belong to a Last.fm identity (the `albums.username` column is what
 * Row Level Security filters on), so the target login has to be known:
 *   1. `--username <login>`
 *   2. the login recorded in `app_settings.updated_by` when someone has
 *      already signed in through /connect
 *
 * `--covers` additionally fills `cover_url` and `year` from Last.fm. Genre and
 * category are never overwritten by that lookup.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { neon } from '@neondatabase/serverless'

const here = dirname(fileURLToPath(import.meta.url))

// Single source of truth, shared with lib/rock-catalogue.ts.
const catalogue = JSON.parse(
  readFileSync(join(here, '..', 'db', 'rock-catalogue.json'), 'utf8'),
)
const CATEGORY = catalogue.category
const CATALOGUE = catalogue.albums.map(({ artist, title, genre }) => [artist, title, genre])

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const value = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? undefined : args[index + 1]
}

const WITH_COVERS = flag('--covers')
const limitRaw = Number(value('--limit'))
const LIMIT = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : null
const CATALOGUE_COUNT = LIMIT === null ? CATALOGUE.length : Math.min(LIMIT, CATALOGUE.length)

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Add it in Settings → Environment first.')
  process.exit(1)
}

const db = neon(url)

async function resolveUsername() {
  const explicit = value('--username')
  if (explicit) return explicit.trim()

  const rows = await db.query(
    `select updated_by from public.app_settings where id = 'lastfm' and updated_by is not null`,
  )
  const stored = rows[0]?.updated_by
  if (stored) return String(stored)

  console.error(
    'Nie znam loginu Last.fm, do którego należą albumy.\n' +
      '  Podaj go jawnie:  node scripts/seed-roulette.mjs --username <login>\n' +
      '  Albumy są prywatne (RLS), więc nie da się zasiać ich "dla wszystkich".',
  )
  process.exit(1)
}

/* ------------------------------------------------------------------ */
/* Last.fm cover art (optional)                                        */
/* ------------------------------------------------------------------ */

/** api_sig is an MD5 over the alphabetically sorted, concatenated params. */
function signParams(params, secret) {
  return createHash('md5')
    .update(
      Object.keys(params)
        .sort()
        .map((key) => `${key}${params[key]}`)
        .join(''),
    )
    .digest('hex')
}

async function resolveApiKey() {
  if (process.env.LASTFM_API_KEY) return process.env.LASTFM_API_KEY

  const rows = await db.query(`select api_key from public.app_settings where id = 'lastfm'`)
  return rows[0]?.api_key ? String(rows[0].api_key) : null
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function fetchCover(apiKey, artist, title) {
  const params = {
    method: 'album.getinfo',
    api_key: apiKey,
    artist,
    album: title,
    autocorrect: '1',
  }
  params.api_sig = signParams(params, process.env.LASTFM_API_SECRET ?? '')

  const query = new URLSearchParams(params).toString()
  const response = await fetch(`https://ws.audioscrobbler.com/2.0/?${query}&format=json`)

  // Last.fm answers 200 with an `error` member, so the HTTP status alone is
  // not enough to tell a slow-down (429/503) apart from a missing album.
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`)
    error.retryable = response.status === 429 || response.status === 503
    throw error
  }

  const payload = await response.json()
  if (payload.error) {
    const error = new Error(String(payload.message ?? payload.error))
    error.retryable = payload.error === 11 || payload.error === 16
    throw error
  }

  const album = payload.album
  const images = Array.isArray(album?.image) ? album.image : []
  const largest = [...images].sort((a, b) => Number(b.size) - Number(a.size))[0]
  return { coverUrl: largest?.['#text'] ?? null, year: album?.['@attr']?.releasedate ?? null }
}

async function withRetry(apiKey, artist, title) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await fetchCover(apiKey, artist, title)
    } catch (error) {
      if (!error.retryable || attempt === 2) return null
      await sleep(1200 * (attempt + 1))
    }
  }
  return null
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const username = await resolveUsername()
console.log(
  `Katalog „${CATEGORY}” → ${CATALOGUE_COUNT} z ${CATALOGUE.length} albumów dla @${username}\n`,
)

// Upsert on the same unique index the app relies on, so re-running is safe and
// a rating the user added by hand is never reset.
const upsert = `
  insert into public.albums (username, title, artist, category, genre, status, cover_url, year)
  values ($1, $2, $3, $4, $5, 'want_to_listen', $6::text, $7::int)
  on conflict (username, lower(artist), lower(title)) do update set
    category = excluded.category,
    genre = excluded.genre,
    -- A run without --covers passes NULLs, so it refreshes the description
    -- without wiping covers and years an earlier run fetched.
    cover_url = coalesce(excluded.cover_url, public.albums.cover_url),
    year = coalesce(excluded.year, public.albums.year),
    updated_at = now()
`

let enriched = 0
const batch = CATALOGUE.slice(0, CATALOGUE_COUNT)
for (const [index, [artist, title, genre]] of batch.entries()) {
  let coverUrl = null
  let year = null

  if (WITH_COVERS) {
    const apiKey = await resolveApiKey()
    if (!apiKey) {
      console.error('Brak LASTFM_API_KEY — pomijam okładki. Uruchom bez --covers.')
      break
    }
    const found = await withRetry(apiKey, artist, title)
    if (found?.coverUrl) {
      coverUrl = found.coverUrl
      year = found.year ? Number(String(found.year).slice(0, 4)) || null : null
      enriched += 1
    }
    // Stay well inside Last.fm's rate limit instead of tripping it.
    await sleep(350)
  }

  await db.query(upsert, [username, title, artist, CATEGORY, genre, coverUrl, year])

  if ((index + 1) % 20 === 0 || index === batch.length - 1) {
    console.log(`  ${index + 1}/${batch.length}`)
  }
}

// Year is only known once the lookup above ran, so it is applied in a second
// pass; without --covers the seeded rows simply have no year.
const [summary] = await db.query(
  `select count(*)::int as albums,
          count(distinct genre)::int as genres,
          count(distinct category)::int as categories,
          count(cover_url)::int as covers
   from public.albums where username = $1`,
  [username],
)

console.log(`\nGotowe. Baza @${username}:`)
console.log(`  albumy     ${summary.albums}`)
console.log(`  kategorie  ${summary.categories} (${CATEGORY})`)
console.log(`  gatunki    ${summary.genres} (opisowe, nie tworzą pul)`)
console.log(`  okładki    ${summary.covers}`)
if (WITH_COVERS) console.log(`  uzupełnionych w tym przebiegu: ${enriched}`)
