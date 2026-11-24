/**
 * Backfills MusicBrainz tracklists for albums that actually occur in one
 * Last.fm user's scrobble history.
 *
 * Run after `pnpm db:migrate`:
 *   node scripts/backfill-listening-time.mjs --username <lastfm-login>
 *   node scripts/backfill-listening-time.mjs --username <lastfm-login> --limit 20
 *   node scripts/backfill-listening-time.mjs --username <lastfm-login> --all
 *
 * MusicBrainz is rate-limited, so requests are deliberately sequential and
 * spaced by at least 1.05 seconds. Progress is saved per album.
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
    ) {
      value = value.slice(1, -1)
    }
    process.env[key] ??= value
  }
}

loadEnv()

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const value = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? undefined : args[index + 1]
}

const username = (value('--username') ?? '').trim()
if (!username) {
  console.error('Podaj użytkownika Last.fm: --username <login>')
  process.exit(1)
}

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Add it in Settings → Environment first.')
  process.exit(1)
}

const limitValue = Number(value('--limit'))
const limit =
  Number.isFinite(limitValue) && limitValue > 0 ? Math.floor(limitValue) : null
const refetchAll = flag('--all')
const db = neon(url)

const MB_ROOT = 'https://musicbrainz.org/ws/2'
const MB_AGENT = 'SONORA/1.0 (https://github.com/Fkoko8/SONORA-xe)'
const MB_DELAY_MS = 1050
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function fetchTracklist(releaseGroupMbid) {
  const params = new URLSearchParams({
    'release-group': releaseGroupMbid,
    inc: 'recordings',
    fmt: 'json',
    limit: '1',
  })

  let response
  for (let attempt = 0; attempt < 3; attempt += 1) {
    response = await fetch(`${MB_ROOT}/release?${params.toString()}`, {
      headers: { 'user-agent': MB_AGENT, accept: 'application/json' },
      cache: 'no-store',
    })

    if (response.ok) break
    if (![429, 503].includes(response.status) || attempt === 2) {
      throw new Error(`MusicBrainz HTTP ${response.status}`)
    }
    await sleep(1500 * (attempt + 1))
  }

  const payload = await response.json()
  const release = payload.releases?.[0]
  if (!release?.media?.length) return []

  const tracks = []
  for (const medium of release.media) {
    for (const track of medium.tracks ?? []) {
      // MusicBrainz positions restart on every disc; flatten to one
      // sequential list because SONORA stores a single album tracklist.
      const rawDuration = Number(track.length)
      tracks.push({
        position: tracks.length + 1,
        title: String(track.title ?? 'Utwór bez tytułu'),
        durationMs:
          Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : null,
      })
    }
  }

  return tracks
}

const whereLimit = limit === null ? '' : 'limit $3'
const albums = await db.query(
  `select
     a.id,
     a.mbid,
     a.artist,
     a.title,
     count(distinct s.id)::int as scrobbles
   from public.scrobbles s
   join lateral (
     select min(candidate.id::text)::uuid as album_id
     from public.albums candidate
     where candidate.id = s.album_id
        or (
          s.album_id is null
          and s.album is not null
          and lower(btrim(candidate.artist)) = lower(btrim(s.artist))
          and lower(btrim(candidate.title)) = lower(btrim(s.album))
        )
     having count(*) = 1
   ) resolved on true
   join public.albums a on a.id = resolved.album_id
   left join public.album_tracks t
     on t.username = s.username and t.album_id = a.id
   where s.username = $1
     and a.mbid is not null
   group by a.id, a.mbid, a.artist, a.title, a.track_count
   having $2::boolean
       or count(distinct t.id) = 0
       or bool_or(t.id is not null and (t.duration_ms is null or t.duration_ms <= 0))
       or (
         a.track_count is not null
         and count(distinct t.id) < a.track_count
       )
   order by scrobbles desc, lower(a.artist), lower(a.title)
   ${whereLimit}`,
  limit === null ? [username, refetchAll] : [username, refetchAll, limit],
)

console.log(
  `Znaleziono ${albums.length} albumów ze scrobblami ${refetchAll ? '(pełne odświeżenie)' : 'bez kompletnej tracklisty'} dla @${username}.\n`,
)

let saved = 0
let skipped = 0
let failed = 0

for (const [index, album] of albums.entries()) {
  try {
    const tracks = await fetchTracklist(String(album.mbid))
    if (tracks.length === 0) {
      skipped += 1
      console.log(`  [${index + 1}/${albums.length}] BRAK  ${album.artist} — ${album.title}`)
      continue
    }

    const rows = tracks.map((track) => ({
      position: track.position,
      title: track.title,
      duration_ms: track.durationMs,
    }))

    await db.transaction([
      db.query(
        `delete from public.album_tracks
         where username = $1 and album_id = $2`,
        [username, album.id],
      ),
      db.query(
        `insert into public.album_tracks
           (username, album_id, position, title, duration_ms)
         select $1, $2, item.position, item.title, item.duration_ms
         from jsonb_to_recordset($3::jsonb) as item(
           position integer,
           title text,
           duration_ms integer
         )`,
        [username, album.id, JSON.stringify(rows)],
      ),
    ])

    saved += 1
    const covered = tracks.filter((track) => track.durationMs !== null).length
    console.log(
      `  [${index + 1}/${albums.length}] OK    ${album.artist} — ${album.title} (${covered}/${tracks.length} z czasem)`,
    )
  } catch (error) {
    failed += 1
    console.error(
      `  [${index + 1}/${albums.length}] BŁĄD  ${album.artist} — ${album.title}: ${error.message}`,
    )
  }

  // Keep the client under MusicBrainz's public request rate.
  if (index < albums.length - 1) await sleep(MB_DELAY_MS)
}

console.log('\nZakończono:')
console.log(`  zapisane: ${saved}`)
console.log(`  pominięte: ${skipped}`)
console.log(`  błędy:    ${failed}`)
if (failed > 0) process.exitCode = 1
