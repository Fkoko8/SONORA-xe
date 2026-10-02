/**
 * Matches library albums to their real Last.fm records.
 *
 * Fills in what only Last.fm and MusicBrainz know — cover art, MusicBrainz id,
 * release year and track count — and deliberately leaves `genre` and
 * `category` alone, because those are the catalogue's own classification.
 *
 *   node scripts/match-lastfm.mjs
 *   node scripts/match-lastfm.mjs --username <lastfm login> --limit 20
 *   node scripts/match-lastfm.mjs --all      # refetch even matched albums
 *
 * The username is the linked Last.fm login, which is also what keys the album
 * rows; it falls back to the most recently linked account.
 */
import { createDecipheriv, scryptSync } from 'node:crypto'

import { neon } from '@neondatabase/serverless'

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

const username = await resolveUsername()
const credentials = await resolveCredentials()
const where = REFETCH ? '' : 'and (cover_url is null or mbid is null or year is null)'

const albumRows = await db.query(
  `select id, artist, title from public.albums
   where username = $1 ${where}
   order by created_at asc, lower(artist) asc
   limit $2`,
  [username, LIMIT],
)

const albums = albumRows.map((row) => ({
  id: String(row.id),
  artist: String(row.artist),
  title: String(row.title),
}))

console.log(
  `Dopasowuję ${albums.length} ${REFETCH ? 'wszystkich albumów' : 'albumów bez danych'} dla @${username}\n`,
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
     where a.id = s.id and a.username = $2`,
    [JSON.stringify(batch), username],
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

const [summary] = await db.query(
  `select count(*)::int as albums,
          count(cover_url)::int as covers,
          count(mbid)::int as mbids,
          count(year)::int as years,
          count(track_count)::int as tracks,
          count(distinct category)::int as categories,
          count(distinct genre)::int as genres
   from public.albums where username = $1`,
  [username],
)

console.log(`\nGotowe w ${Math.round((Date.now() - started) / 1000)}s. Biblioteka @${username}:`)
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
