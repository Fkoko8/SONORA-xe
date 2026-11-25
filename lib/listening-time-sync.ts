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
): Promise<{ checked: number; saved: number; remaining: number; totalTracks: number; resolvedTracks: number; waitingForRetry: boolean }> {
  const username = session.name
  const cache = await asUserOne<Record<string, unknown>>(username, [
    q(
      `select scrobbles from public.lastfm_history_cache where username = $1 limit 1`,
      [username],
    ),
  ])

  if (!cache?.scrobbles) return { checked: 0, saved: 0, remaining: 0, totalTracks: 0, resolvedTracks: 0, waitingForRetry: false }

  const payload = typeof cache.scrobbles === 'string'
    ? JSON.parse(cache.scrobbles)
    : cache.scrobbles
  if (!Array.isArray(payload)) return { checked: 0, saved: 0, remaining: 0, totalTracks: 0, resolvedTracks: 0, waitingForRetry: false }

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
  const totalTracks = counts.size
  const resolvedBeforeBatch = [...counts.keys()].filter((id) => known.get(id)?.hasDuration).length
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

  // Cache album tracklists within this invocation so several tracks from the
  // same album do not trigger repeated album.getInfo requests.
  const albumDurations = new Map<string, Map<string, number>>()
  for (const track of batch) {
    let durationMs: number | null = null
    let source = 'lastfm-track-info'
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
      console.warn('[listening-time] Track duration lookup failed', track.artist, track.track, error)
    }

    // track.getInfo occasionally has no duration. Ask album.getInfo for the
    // album's own tracklist before marking this item unresolved.
    if (!durationMs && track.album) {
      const albumKey = `${normalize(track.artist)}::${normalize(track.album)}`
      let trackDurations = albumDurations.get(albumKey)
      if (!trackDurations) {
        trackDurations = new Map<string, number>()
        try {
          const albumInfo = await lastfmRequest<{
            album?: { tracks?: { track?: Array<{ name?: string; duration?: string | number }> | { name?: string; duration?: string | number } } }
          }>(
            'album.getInfo',
            { artist: track.artist, album: track.album, autocorrect: 1 },
            { ...session },
          )
          const rawTracks = albumInfo.album?.tracks?.track
          const albumTracks = !rawTracks ? [] : Array.isArray(rawTracks) ? rawTracks : [rawTracks]
          for (const albumTrack of albumTracks) {
            const value = Number(albumTrack.duration ?? 0)
            if (albumTrack.name && Number.isFinite(value) && value > 0) {
              trackDurations.set(normalize(albumTrack.name), Math.round(value))
            }
          }
        } catch (error) {
          console.warn('[listening-time] Album tracklist lookup failed', track.artist, track.album, error)
        }
        albumDurations.set(albumKey, trackDurations)
      }
      const albumDuration = trackDurations.get(normalize(track.track))
      if (albumDuration) {
        durationMs = albumDuration
        source = 'lastfm-album-info'
      }
    }

    rows.push({
      artist_key: normalize(track.artist),
      album_key: normalize(track.album),
      track_key: normalize(track.track),
      artist: track.artist,
      album: track.album,
      track: track.track,
      duration_ms: durationMs,
      source,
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

  const saved = rows.filter((row) => row.duration_ms !== null).length
  const unresolved = Math.max(0, totalTracks - resolvedBeforeBatch - saved)
  const remaining = Math.max(0, unresolved)
  const waitingForRetry = remaining > 0 && candidates.length <= batch.length

  return {
    checked: batch.length,
    saved,
    remaining,
    totalTracks,
    resolvedTracks: Math.min(totalTracks, resolvedBeforeBatch + saved),
    waitingForRetry,
  }
}
