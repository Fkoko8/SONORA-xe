/**
 * Matches SONORA CATALOG albums to their real Last.fm records.
 *
 * Fills in what only Last.fm and MusicBrainz know — cover art, MusicBrainz id,
 * release year and track count — and deliberately leaves `genre` and
 * `category` alone, because those are the catalogue's own classification.
 *
 *   node scripts/match-lastfm.mjs
 *   node scripts/match-lastfm.mjs --limit 20
 *   node scripts/match-lastfm.mjs --all      # refetch even matched albums
 *
 * The catalog is global and shared, so this backfills it for everyone at once
 * and needs no username. User data (rating, status, review) lives in
 * `library_albums`, which this script never writes.
 */
import { createDecipheriv, scryptSync } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { neon } from '@neondatabase/serverless'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

function loadEnv() {
  const file = join(root, '.env')
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    process.env[key] ??= value
  }
}

loadEnv()

const ENDPOINT = 'https://ws.audioscrobbler.com/2.0/'
const MB_ROOT = 'https://musicbrainz.org/ws/2'
const MB_AGENT = 'SONORA/1.0 (https://github.com/Fkoko8/SONORA-xe)'

const LASTFM_DELAY_MS = 350
const MB_DELAY_MS = 1050
const RETRIES = 3
/** How often matched rows are written out, so an interrupted run keeps its work. */
const CHECKPOINT = 8

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const value = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? undefined : args[index + 1]
}

const limitArg = Number(value('--limit'))
const LIMIT = Number.isFinite(limitArg) && limitArg > 0 ? Math.floor(limitArg) : 25
const REFETCH = flag('--all') || flag('--refetch')

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Add it in Settings → Environment first.')
  process.exit(1)
}

const db = neon(url)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/* ------------------------------------------------------------------ */
/* Credentials and target                                              */
/* ------------------------------------------------------------------ */

/** Same derivation as lib/crypto.ts, so the stored secret can be read here. */
function decryptSecret(payload, purpose) {
  const secret = process.env.SESSION_SECRET
  if (!secret) return null

  const [version, ivPart, tagPart, dataPart] = payload.split(':')
  if (version !== 'v1' || !ivPart || !tagPart || !dataPart) return null

  const decipher = createDecipheriv(
    'aes-256-gcm',
    scryptSync(secret, `sonora:${purpose}`, 32),
    Buffer.from(ivPart, 'base64url'),
  )
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'))
  return Buffer.concat([
    decipher.update(Buffer.from(dataPart, 'base64url')),
    decipher.final(),
  ]).toString('utf8')
}

async function resolveCredentials() {
  if (process.env.LASTFM_API_KEY && process.env.LASTFM_API_SECRET) {
    return { apiKey: process.env.LASTFM_API_KEY, apiSecret: process.env.LASTFM_API_SECRET }
  }

  const [row] = await db.query(
    `select api_key, api_secret_encrypted from public.app_settings where id = 'lastfm'`,
  )
  if (!row?.api_key || !row.api_secret_encrypted) {
    console.error('Brak kluczy API Last.fm ani w środowisku, ani w bazie.')
    process.exit(1)
  }

  const apiSecret = decryptSecret(row.api_secret_encrypted, 'lastfm-app-credentials')
  if (!apiSecret) {
    console.error('Nie udało się odszyfrować sekretu — SESSION_SECRET różni się od zapisanego.')
    process.exit(1)
  }

  return { apiKey: row.api_key, apiSecret }
}

async function resolveUsername() {
  const explicit = value('--username')
  if (explicit) return explicit.trim()

  const [row] = await db.query(
    `select lastfm_username from public.lastfm_links order by linked_at desc limit 1`,
  )
  if (row?.lastfm_username) return String(row.lastfm_username)

  console.error('Nie znam loginu Last.fm. Podaj go jawnie: --username <login>')
  process.exit(1)
}

/* ------------------------------------------------------------------ */
/* Lookups                                                             */
/* ------------------------------------------------------------------ */

const IMAGE_SIZES = ['mega', 'extralarge', 'large', 'medium', 'small']

/** Read methods need no api_sig, only the api_key. */
async function getAlbumInfo(apiKey, artist, album) {
  const params = new URLSearchParams({
    method: 'album.getInfo',
    api_key: apiKey,
    artist,
    album,
    autocorrect: '1',
    format: 'json',
  })

  const response = await fetch(`${ENDPOINT}?${params}`, { cache: 'no-store' })
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`)
    error.retryable = response.status === 429 || response.status === 503
    throw error
  }

  const payload = await response.json()
  if (payload.error) {
    const error = new Error(String(payload.message ?? payload.error))
    error.code = payload.error
    // 6 = album not found: retrying cannot help.
    error.retryable = payload.error === 11 || payload.error === 16
    throw error
  }

  const record = payload.album
  const images = Array.isArray(record.image) ? record.image : []
  const coverUrl =
    IMAGE_SIZES.map((size) => images.find((image) => image.size === size && image['#text']))
      .find(Boolean)?.['#text'] ?? null

  return {
    // album.getInfo has no release date at all, so the year comes from
    // MusicBrainz below.
    mbid: record.mbid || null,
    coverUrl,
    trackCount: record.tracks?.track?.length ?? 0,
    matchedAs: `${record.artist} — ${record.name}`,
  }
}

/**
 * Last.fm hands out a *release* id and no release date, so one lookup resolves
 * both the year and the release-group id the library actually stores.
 */
async function resolveRelease(releaseMbid) {
  const response = await fetch(
    `${MB_ROOT}/release/${releaseMbid}?inc=release-groups&fmt=json`,
    { headers: { 'user-agent': MB_AGENT, accept: 'application/json' }, cache: 'no-store' },
  )
  if (!response.ok) return null

  const data = await response.json()
  if (!data?.id) return null

  const group = data['release-group']
  const date = group?.['first-release-date'] ?? data.date ?? null

  return {
    releaseGroupMbid: group?.id ?? data.id,
    year: date ? Number(String(date).slice(0, 4)) || null : null,
  }
}

/** "Tiny Music…" and "Tiny Music..." have to compare as the same album. */
function normalizeTitle(value) {
  return String(value)
    .toLowerCase()
    .replace(/\u2026/g, '...')
    .replace(/[''`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** Fallback for albums MusicBrainz has not linked to a Last.fm release. */
async function searchReleaseGroup(artist, title) {
  const query = encodeURIComponent(`releasegroup:"${title.trim()}" AND artist:"${artist.trim()}"`)
  const response = await fetch(`${MB_ROOT}/release-group?query=${query}&fmt=json&limit=5`, {
    headers: { 'user-agent': MB_AGENT, accept: 'application/json' },
    cache: 'no-store',
  })
  if (!response.ok) return null

  const data = await response.json()
  const normalized = normalizeTitle(title)

  for (const group of data['release-groups'] ?? []) {
    const candidate = normalizeTitle(group.title ?? '')
    if (candidate !== normalized && !candidate.includes(normalized)) continue

    const date = group['first-release-date'] ?? null
    return {
      releaseGroupMbid: group.id,
      year: date ? Number(String(date).slice(0, 4)) || null : null,
    }
  }

  return null
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

// Optional `--username` narrows the run to the catalog albums one user actually
// owns; without it the whole shared catalog is processed.
const onlyForUser = value('--username')
const credentials = await resolveCredentials()
const where = REFETCH ? '' : 'and (a.cover_url is null or a.mbid is null or a.year is null)'

const albumRows = onlyForUser
  ? await db.query(
      `select distinct a.id, a.artist, a.title
       from public.albums a
       join public.library_albums l on l.album_id = a.id
       where l.username = $1 ${where}
       order by a.created_at asc, lower(a.artist) asc
       limit $2`,
      [onlyForUser.trim(), LIMIT],
    )
  : await db.query(
      `select a.id, a.artist, a.title
       from public.albums a
       where true ${where.replaceAll('a.', 'a.')}
       order by a.created_at asc, lower(a.artist) asc
       limit $1`,
      [LIMIT],
    )

const albums = albumRows.map((row) => ({
  id: String(row.id),
  artist: String(row.artist),
  title: String(row.title),
}))

console.log(
  `Dopasowuję ${albums.length} ${REFETCH ? 'wszystkich albumów' : 'albumów bez danych'} w katalogu${onlyForUser ? ` dla @${onlyForUser.trim()}` : ''}\n`,
)

const missing = []
let failed = 0
let matched = 0
let batch = []
const started = Date.now()

/**
 * Written every few albums rather than at the end: a run against a rate-limited
 * API gets interrupted, and without checkpoints the work would be lost.
 */
async function flush() {
  if (batch.length === 0) return

  // genre and category are absent on purpose: the catalogue owns them.
  await db.query(
    `update public.albums a set
       mbid = coalesce(s.mbid, a.mbid),
       cover_url = coalesce(s.cover_url, a.cover_url),
       year = coalesce(s.year, a.year),
       track_count = case when s.track_count > 0 then s.track_count else a.track_count end
     from jsonb_to_recordset($1::jsonb) as s(
       id uuid, mbid text, cover_url text, year int, track_count int
     )
     where a.id = s.id`,
    [JSON.stringify(batch)],
  )

  matched += batch.length
  batch = []
}

for (const [index, album] of albums.entries()) {
  let info = null
  let error = null

  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    try {
      info = await getAlbumInfo(credentials.apiKey, album.artist, album.title)
      break
    } catch (cause) {
      error = cause
      if (!cause.retryable || cause.code === 6) break
      await sleep(900 * (attempt + 1))
    }
  }

  let year = null
  let releaseGroupMbid = info?.mbid ?? null
  if (info?.mbid) {
    const release = await resolveRelease(info.mbid).catch(() => null)
    year = release?.year ?? null
    if (release?.releaseGroupMbid) releaseGroupMbid = release.releaseGroupMbid
    await sleep(MB_DELAY_MS)
  }

  // Albums with no id, or no date on their MusicBrainz record, get one more
  // attempt through a search before they are left alone.
  if (info && (releaseGroupMbid === null || year === null)) {
    const found = await searchReleaseGroup(album.artist, album.title).catch(() => null)
    if (found) {
      if (releaseGroupMbid === null) releaseGroupMbid = found.releaseGroupMbid
      if (year === null) year = found.year
    }
    await sleep(MB_DELAY_MS)
  }

  if (info) {
    batch.push({
      id: album.id,
      mbid: releaseGroupMbid,
      cover_url: info.coverUrl,
      year,
      track_count: info.trackCount,
    })

    if (info.matchedAs !== `${album.artist} — ${album.title}`) {
      console.log(`  ~ ${album.artist} — ${album.title}  →  ${info.matchedAs}`)
    }
  } else if (error?.code === 6) {
    missing.push(`${album.artist} — ${album.title}`)
  } else {
    failed += 1
    console.log(`  ! ${album.artist} — ${album.title}: ${error?.message ?? 'błąd'}`)
  }

  const done = index + 1
  if (done % CHECKPOINT === 0) {
    await flush()
    console.log(`  ${done}/${albums.length} zapisanych  (${Math.round((Date.now() - started) / 1000)}s)`)
  }

  await sleep(LASTFM_DELAY_MS)
}

await flush()

const [summary] = onlyForUser
  ? await db.query(
      `select count(distinct a.id)::int as albums,
              count(a.cover_url)::int as covers,
              count(a.mbid)::int as mbids,
              count(a.year)::int as years,
              count(a.track_count)::int as tracks,
              count(distinct a.category)::int as categories,
              count(distinct a.genre)::int as genres
       from public.albums a
       join public.library_albums l on l.album_id = a.id
       where l.username = $1`,
      [onlyForUser.trim()],
    )
  : await db.query(
      `select count(*)::int as albums,
              count(cover_url)::int as covers,
              count(mbid)::int as mbids,
              count(year)::int as years,
              count(track_count)::int as tracks,
              count(distinct category)::int as categories,
              count(distinct genre)::int as genres
       from public.albums`,
      [],
    )

console.log(`\nGotowe w ${Math.round((Date.now() - started) / 1000)}s. Katalog SONORA:`)
console.log(`  albumy     ${summary.albums}`)
console.log(`  okładki    ${summary.covers}/${summary.albums}`)
console.log(`  MBID-y     ${summary.mbids}/${summary.albums}`)
console.log(`  lata       ${summary.years}/${summary.albums}`)
console.log(`  tracklista ${summary.tracks}/${summary.albums}`)
console.log(`  kategorie  ${summary.categories}   gatunki ${summary.genres}  (bez zmian)`)

if (missing.length > 0) {
  console.log(`\nNie znaleziono w Last.fm (${missing.length}):`)
  for (const entry of missing) console.log(`  - ${entry}`)
}
if (failed > 0) console.log(`\nBłędy sieciowe: ${failed}`)
