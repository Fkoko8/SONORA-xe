import { asUser, asUserOne, q } from '@/lib/db'
import { lastfmRequest, type LastfmScrobble, type LastfmSession } from '@/lib/lastfm'

type DurationTrack = {
  artist: string
  album: string | null
  track: string
  plays: number
}

function normalize(value: string | null | undefined) {
  return (value ?? '').normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim()
}

function key(artist: string, album: string | null, track: string) {
  return `${normalize(artist)}::${normalize(album)}::${normalize(track)}`
}

/**
 * Resolve a bounded batch of missing track durations on each statistics visit.
 * Failed or unavailable lookups are retried after seven days; successful
 * durations remain cached. The scrobble history stays sourced from Last.fm.
 */
export async function syncMissingListeningDurations(
  session: LastfmSession,
  limit = 30,
): Promise<{ checked: number; saved: number; remaining: number }> {
  const username = session.name
  const cache = await asUserOne<Record<string, unknown>>(username, [
    q(
      `select scrobbles from public.lastfm_history_cache where username = $1 limit 1`,
      [username],
    ),
  ])

  if (!cache?.scrobbles) return { checked: 0, saved: 0, remaining: 0 }

  const payload = typeof cache.scrobbles === 'string'
    ? JSON.parse(cache.scrobbles)
    : cache.scrobbles
  if (!Array.isArray(payload)) return { checked: 0, saved: 0, remaining: 0 }

  const scrobbles = payload.filter((item): item is LastfmScrobble => {
    if (!item || typeof item !== 'object') return false
    const value = item as Record<string, unknown>
    return typeof value.artist === 'string' &&
      typeof value.track === 'string' &&
      Number.isFinite(Number(value.uts))
  })

  const counts = new Map<string, DurationTrack>()
  for (const scrobble of scrobbles) {
    const id = key(scrobble.artist, scrobble.album, scrobble.track)
    const current = counts.get(id)
    if (current) current.plays += 1
    else counts.set(id, {
      artist: scrobble.artist,
      album: scrobble.album,
      track: scrobble.track,
      plays: 1,
    })
  }

  const [knownRows] = await asUser(username, [
    q(
      `select artist_key, album_key, track_key, duration_ms, checked_at
       from public.lastfm_track_durations where username = $1`,
      [username],
    ),
  ])
  const now = Date.now()
  const retryAfterMs = 7 * 24 * 60 * 60 * 1000
  const known = new Map<string, { hasDuration: boolean; checkedAt: number }>((knownRows as Record<string, unknown>[]).map((row) => {
    const id = `${String(row.artist_key ?? '')}::${String(row.album_key ?? '')}::${String(row.track_key ?? '')}`
    const duration = Number(row.duration_ms ?? 0)
    const checkedAt = new Date(String(row.checked_at ?? '')).getTime()
    return [id, { hasDuration: Number.isFinite(duration) && duration > 0, checkedAt }] as const
  }))

  const candidates = [...counts.values()]
    .filter((track) => {
      const cached = known.get(key(track.artist, track.album, track.track))
      if (!cached) return true
      if (cached.hasDuration) return false
      // A temporary Last.fm error or missing response must not permanently
      // exclude a popular track from future duration backfills.
      return !Number.isFinite(cached.checkedAt) || now - cached.checkedAt >= retryAfterMs
    })
    .sort((a, b) => b.plays - a.plays || a.artist.localeCompare(b.artist))
  const batch = candidates.slice(0, Math.max(1, Math.min(limit, 30)))
  const rows: Array<{
    artist_key: string
    album_key: string
    track_key: string
    artist: string
    album: string | null
    track: string
    duration_ms: number | null
    source: string
  }> = []

  for (const track of batch) {
    let durationMs: number | null = null
    try {
      const response = await lastfmRequest<{
        track?: { duration?: string | number }
      }>(
        'track.getInfo',
        { artist: track.artist, track: track.track, autocorrect: 1 },
        { ...session },
      )
      const duration = Number(response.track?.duration ?? 0)
      if (Number.isFinite(duration) && duration > 0) durationMs = Math.round(duration)
    } catch (error) {
      // Store the failed lookup with checked_at; it becomes eligible for retry
      // after seven days instead of being excluded permanently.
      console.warn('[listening-time] Could not resolve duration', track.artist, track.track, error)
    }

    rows.push({
      artist_key: normalize(track.artist),
      album_key: normalize(track.album),
      track_key: normalize(track.track),
      artist: track.artist,
      album: track.album,
      track: track.track,
      duration_ms: durationMs,
      source: 'lastfm-track-info',
    })

    // Keep the bounded batch gentle on Last.fm's API.
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  if (rows.length > 0) {
    await asUser(username, [
      q(
        `insert into public.lastfm_track_durations
           (username, artist_key, album_key, track_key, artist, album, track, duration_ms, source, checked_at)
         select $1, item.artist_key, item.album_key, item.track_key, item.artist, item.album,
                item.track, item.duration_ms, item.source, now()
         from jsonb_to_recordset($2::jsonb) as item(
           artist_key text, album_key text, track_key text, artist text, album text,
           track text, duration_ms integer, source text
         )
         on conflict (username, artist_key, album_key, track_key) do update set
           duration_ms = coalesce(excluded.duration_ms, public.lastfm_track_durations.duration_ms),
           source = excluded.source,
           checked_at = now()`,
        [username, JSON.stringify(rows)],
      ),
    ])
  }

  return {
    checked: batch.length,
    saved: rows.filter((row) => row.duration_ms !== null).length,
    remaining: Math.max(0, candidates.length - batch.length),
  }
}
