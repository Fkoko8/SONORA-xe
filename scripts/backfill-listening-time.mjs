/**
 * Fetch track durations from Last.fm itself for every album in the user's
 * current Last.fm scrobble history.
 *
 * Run:
 *   pnpm db:migrate
 *   pnpm listening:backfill -- --username <lastfm-login>
 *   pnpm listening:backfill -- --username <lastfm-login> --limit 20
 *
 * The scrobble history is read from user.getRecentTracks. Only track metadata
 * (artist / album / title / duration) is cached in SONORA's database.
 */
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
    ) value = value.slice(1, -1)
    process.env[key] ??= value
  }
}

loadEnv()

const args = process.argv.slice(2)
const value = (name) => {
  const index = args.indexOf(name)
  return index < 0 ? undefined : args[index + 1]
}

const username = (value('--username') ?? '').trim()
if (!username) {
  console.error('Podaj użytkownika Last.fm: --username <login>')
  process.exit(1)
}

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  console.error('DATABASE_URL is not set. Add it in Settings → Environment first.')
  process.exit(1)
}

const db = neon(databaseUrl)
const limitRaw = Number(value('--limit'))
const albumLimit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : null
const API_ROOT = 'https://ws.audioscrobbler.com/2.0/'
const PAGE_SIZE = 200
const REQUEST_DELAY_MS = 350
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function normalize(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/\s+/g, ' ')
    .trim()
}

function textValue(value, keys) {
  if (typeof value === 'string') return value.trim() || null
  if (!value || typeof value !== 'object') return null
  for (const key of keys) {
    const candidate = value[key]
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return null
}

async function resolveApiKey() {
  if (process.env.LASTFM_API_KEY) return process.env.LASTFM_API_KEY
  const rows = await db.query(
    "select api_key from public.app_settings where id = 'lastfm' limit 1",
  )
  if (rows[0]?.api_key) return String(rows[0].api_key)
  throw new Error('Brak LASTFM_API_KEY i klucza Last.fm w public.app_settings.')
}

async function lastfmGet(apiKey, method, params) {
  const search = new URLSearchParams({
    method,
    api_key: apiKey,
    format: 'json',
    ...Object.fromEntries(Object.entries(params).map(([key, item]) => [key, String(item)])),
  })

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(API_ROOT + '?' + search.toString(), {
      headers: { 'user-agent': 'SONORA/1.0 (https://github.com/Fkoko8/SONORA-xe)' },
      cache: 'no-store',
    })
    const raw = await response.text()
    let payload
    try {
      payload = JSON.parse(raw)
    } catch {
      if (attempt < 3 && response.status >= 500) {
        await sleep(1000 * (attempt + 1))
        continue
      }
      throw new Error('Last.fm zwrócił nieprawidłową odpowiedź JSON (HTTP ' + response.status + ').')
    }

    const code = Number(payload.error ?? 0)
    if (code) {
      if ([8, 11, 16, 29].includes(code) && attempt < 3) {
        await sleep(1200 * (attempt + 1))
        continue
      }
      throw new Error('Last.fm API ' + code + ': ' + String(payload.message ?? 'nieznany błąd'))
    }
    if (!response.ok) {
      if (attempt < 3 && response.status >= 500) {
        await sleep(1000 * (attempt + 1))
        continue
      }
      throw new Error('Last.fm HTTP ' + response.status)
    }
    return payload
  }

  throw new Error('Nie udało się pobrać danych z Last.fm.')
}

async function fetchAllScrobbles(apiKey) {
  const first = await lastfmGet(apiKey, 'user.getRecentTracks', {
    user: username,
    limit: PAGE_SIZE,
    page: 1,
  })
  const recent = first.recenttracks
  const attrs = recent?.['@attr'] ?? {}
  const total = Number(attrs.total ?? 0) || 0
  const totalPages = Math.max(1, Number(attrs.totalPages ?? Math.ceil(total / PAGE_SIZE)) || 1)
  const albums = new Map()
  const tracksByKey = new Map()
  const scrobbles = []

  function collect(tracks) {
    const items = Array.isArray(tracks) ? tracks : tracks ? [tracks] : []
    for (const item of items) {
      if (item?.['@attr']?.nowplaying === 'true' || !item?.date?.uts) continue
      const artist = textValue(item.artist, ['#text', 'name'])
      const album = textValue(item.album, ['#text', 'name'])
      const track = String(item?.name ?? '').trim()
      const uts = Number(item.date.uts)
      if (!artist || !track || !Number.isFinite(uts) || uts <= 0) continue

      const albumValue = item.album && typeof item.album === 'object' ? item.album : null
      scrobbles.push({
        artist,
        album,
        track,
        uts,
        mbid: typeof item.mbid === 'string' && item.mbid.trim() ? item.mbid.trim() : null,
        albumMbid:
          typeof albumValue?.mbid === 'string' && albumValue.mbid.trim()
            ? albumValue.mbid.trim()
            : null,
      })

      const trackKey = normalize(artist) + '::' + normalize(album) + '::' + normalize(track)
      if (!tracksByKey.has(trackKey)) tracksByKey.set(trackKey, { artist, album, track })

      if (!album) continue
      const albumKey = normalize(artist) + '::' + normalize(album)
      if (!albums.has(albumKey)) albums.set(albumKey, { artist, album })
    }
  }

  collect(recent?.track ?? [])
  for (let page = 2; page <= totalPages; page += 1) {
    const result = await lastfmGet(apiKey, 'user.getRecentTracks', {
      user: username,
      limit: PAGE_SIZE,
      page,
    })
    collect(result.recenttracks?.track ?? [])
    if (page < totalPages) await sleep(REQUEST_DELAY_MS)
  }

  return {
    total,
    totalPages,
    albums: [...albums.values()],
    tracks: [...tracksByKey.values()],
    scrobbles,
  }
}

function normalizeTrackRows(album, responseAlbum) {
  const rawTracks = responseAlbum?.tracks?.track
  const tracks = Array.isArray(rawTracks) ? rawTracks : rawTracks ? [rawTracks] : []
  const canonicalAlbum = textValue(responseAlbum?.name, []) ?? album.album
  const aliases = new Map()

  for (const item of tracks) {
    const title = textValue(item?.name, [])
    if (!title) continue
    const artist = textValue(item?.artist, ['name', '#text']) ?? album.artist
    const seconds = Number(item?.duration ?? 0)
    const durationMs = Number.isFinite(seconds) && seconds > 0
      ? Math.round(seconds * 1000)
      : null

    const albumNames = new Set([album.album, canonicalAlbum])
    for (const albumName of albumNames) {
      const row = {
        artist,
        album: albumName,
        track: title,
        artist_key: normalize(artist),
        album_key: normalize(albumName),
        track_key: normalize(title),
        duration_ms: durationMs,
        source: 'lastfm-album-info',
      }
      aliases.set(row.artist_key + '::' + row.album_key + '::' + row.track_key, row)
    }
  }

  return [...aliases.values()]
}

async function saveTrackRows(rows) {
  if (rows.length === 0) return 0
  const result = await db.query(
    `insert into public.lastfm_track_durations
       (username, artist_key, album_key, track_key, artist, album, track, duration_ms, source, checked_at)
     select
       $1,
       item.artist_key,
       item.album_key,
       item.track_key,
       item.artist,
       item.album,
       item.track,
       item.duration_ms,
       item.source,
       now()
     from jsonb_to_recordset($2::jsonb) as item(
       artist_key text,
       album_key text,
       track_key text,
       artist text,
       album text,
       track text,
       duration_ms integer,
       source text
     )
     on conflict (username, artist_key, album_key, track_key) do update set
       artist = excluded.artist,
       album = excluded.album,
       track = excluded.track,
       duration_ms = coalesce(excluded.duration_ms, public.lastfm_track_durations.duration_ms),
       source = excluded.source,
       checked_at = now()
     returning 1`,
    [username, JSON.stringify(rows)],
  )
  return result.length
}

async function fetchTrackDuration(apiKey, track) {
  const payload = await lastfmGet(apiKey, 'track.getInfo', {
    artist: track.artist,
    track: track.track,
    autocorrect: 1,
  })
  const raw = Number(payload.track?.duration ?? 0)
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null
}

async function saveTrackFallback(track, durationMs) {
  return saveTrackRows([{
    artist: track.artist,
    album: track.album,
    track: track.track,
    artist_key: normalize(track.artist),
    album_key: normalize(track.album),
    track_key: normalize(track.track),
    duration_ms: durationMs,
    source: 'lastfm-track-info',
  }])
}

const apiKey = await resolveApiKey()
const history = await fetchAllScrobbles(apiKey)

// Save the exact Last.fm API snapshot so /statistics can serve it immediately.
// This is a short-lived cache, not the local scrobble mirror.
await db.query(
  `insert into public.lastfm_history_cache
     (username, total_scrobbles, fetched_scrobbles, is_complete, scrobbles, fetched_at)
   values ($1, $2, $3, $4, $5::jsonb, now())
   on conflict (username) do update set
     total_scrobbles = excluded.total_scrobbles,
     fetched_scrobbles = excluded.fetched_scrobbles,
     is_complete = excluded.is_complete,
     scrobbles = excluded.scrobbles,
     fetched_at = now()`,
  [
    username,
    history.total,
    history.scrobbles.length,
    history.scrobbles.length >= history.total,
    JSON.stringify(history.scrobbles),
  ],
)

const albums = albumLimit ? history.albums.slice(0, albumLimit) : history.albums
const allowedAlbumKeys = new Set(
  albums.map((album) => normalize(album.artist) + '::' + normalize(album.album)),
)
const cachedTrackKeys = new Set()

console.log('Last.fm API: ' + history.total.toLocaleString('pl-PL') + ' scrobble’i.')
console.log('Unikalne albumy ze scrobblami: ' + history.albums.length.toLocaleString('pl-PL') + '.')
console.log('Pobieram długości utworów z album.getInfo dla ' + albums.length + ' albumów.\n')

let saved = 0
let failed = 0
let albumsWithoutTracklist = 0
let fallbackSaved = 0
let fallbackFailed = 0

for (let index = 0; index < albums.length; index += 1) {
  const album = albums[index]
  try {
    const payload = await lastfmGet(apiKey, 'album.getInfo', {
      artist: album.artist,
      album: album.album,
      autocorrect: 1,
    })
    const rows = normalizeTrackRows(album, payload.album)
    if (rows.length === 0) {
      albumsWithoutTracklist += 1
      console.log('[' + (index + 1) + '/' + albums.length + '] BRAK TRACKLISTY  ' + album.artist + ' — ' + album.album)
    } else {
      saved += await saveTrackRows(rows)
      for (const row of rows) {
        if (row.duration_ms !== null) {
          cachedTrackKeys.add(row.artist_key + '::' + row.album_key + '::' + row.track_key)
        }
      }
      const withDuration = rows.filter((row) => row.duration_ms !== null).length
      console.log(
        '[' + (index + 1) + '/' + albums.length + '] OK  ' +
        album.artist + ' — ' + album.album + ' (' + withDuration + '/' + rows.length + ' z długością)',
      )
    }
  } catch (error) {
    failed += 1
    console.error(
      '[' + (index + 1) + '/' + albums.length + '] BŁĄD  ' +
      album.artist + ' — ' + album.album + ': ' + error.message,
    )
  }

  if (index < albums.length - 1) await sleep(REQUEST_DELAY_MS)
}

// Ask Last.fm for per-track duration where album.getInfo did not supply one.
// Track.getInfo reports milliseconds, while album.getInfo reports seconds.
const missingTracks = history.tracks.filter((track) => {
  if (albumLimit) {
    if (!track.album) return false
    const albumKey = normalize(track.artist) + '::' + normalize(track.album)
    if (!allowedAlbumKeys.has(albumKey)) return false
  }
  const key = normalize(track.artist) + '::' + normalize(track.album) + '::' + normalize(track.track)
  return !cachedTrackKeys.has(key)
})

console.log('\nBrakujące unikalne utwory do sprawdzenia przez track.getInfo: ' + missingTracks.length + '.')

for (let index = 0; index < missingTracks.length; index += 1) {
  const track = missingTracks[index]
  try {
    const durationMs = await fetchTrackDuration(apiKey, track)
    if (durationMs) {
      fallbackSaved += await saveTrackFallback(track, durationMs)
    }
    console.log(
      '[' + (index + 1) + '/' + missingTracks.length + '] ' +
      (durationMs ? 'OK' : 'BRAK DŁUGOŚCI') + '  ' +
      track.artist + ' — ' + track.track,
    )
  } catch (error) {
    fallbackFailed += 1
    console.error(
      '[' + (index + 1) + '/' + missingTracks.length + '] BŁĄD  ' +
      track.artist + ' — ' + track.track + ': ' + error.message,
    )
  }

  if (index < missingTracks.length - 1) await sleep(REQUEST_DELAY_MS)
}

console.log('\nZakończono:')
console.log('  wpisy z album.getInfo: ' + saved)
console.log('  wpisy z track.getInfo: ' + fallbackSaved)
console.log('  albumy bez tracklisty: ' + albumsWithoutTracklist)
console.log('  błędy albumów: ' + failed)
console.log('  błędy utworów: ' + fallbackFailed)
if (failed > 0 || fallbackFailed > 0) process.exitCode = 1
