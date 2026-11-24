import { asUser, asUserOne, q } from '@/lib/db'
import { getRecentTracks, lfAlbumName, lfArtistName, type LastfmSession } from '@/lib/lastfm'

export type SyncState = {
  lastSyncedAt: string | null
  lastScrobbleUts: number | null
  totalPlaycount: number | null
  lastError: string | null
}

export type SyncResult = {
  fetched: number
  inserted: number
  linked: number
  reachedKnownPoint: boolean
  state: SyncState
}

const PAGE_SIZE = 200
const MAX_PAGES = 5

export async function getSyncState(username: string): Promise<SyncState> {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `select last_synced_at, last_scrobble_uts, total_playcount, last_error
       from public.sync_state where username = $1`,
      [username],
    ),
  ])

  return {
    lastSyncedAt: (row?.last_synced_at as string) ?? null,
    lastScrobbleUts: row?.last_scrobble_uts ? Number(row.last_scrobble_uts) : null,
    totalPlaycount: row?.total_playcount ? Number(row.total_playcount) : null,
    lastError: (row?.last_error as string) ?? null,
  }
}

/**
 * Incremental sync: walks backwards through recent tracks and stops as soon as
 * a page contains nothing newer than the last stored scrobble.
 *
 * Play counts are derived from scrobbles. The first matched scrobble moves an
 * album from the listening queue to `listened`; this means at least one track
 * was scrobbled, not that the whole album was heard. Ratings, reviews and notes
 * remain user-owned and are never touched by sync.
 */
export async function syncScrobbles(
  session: LastfmSession,
  totalPlaycount?: number,
): Promise<SyncResult> {
  const username = session.name
  const state = await getSyncState(username)
  const knownUts = state.lastScrobbleUts ?? 0

  let fetched = 0
  let inserted = 0
  let newestUts = knownUts
  let reachedKnownPoint = false
  const pages: Array<{ uts: number; artist: string; track: string; album: string | null }> = []

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const recent = await getRecentTracks(session, PAGE_SIZE, page)
    const tracks = recent.track ?? []
    if (tracks.length === 0) {
      reachedKnownPoint = true
      break
    }

    let newOnThisPage = 0
    for (const track of tracks) {
      // "Now playing" entries have no timestamp and are not scrobbles yet.
      if (track['@attr']?.nowplaying === 'true' || !track.date?.uts) continue

      const uts = Number(track.date.uts)
      if (!Number.isFinite(uts)) continue

      fetched += 1
      newestUts = Math.max(newestUts, uts)
      if (uts <= knownUts) continue

      newOnThisPage += 1
      pages.push({
        uts,
        artist: lfArtistName(track.artist) ?? 'Nieznany wykonawca',
        track: track.name,
        album: lfAlbumName(track.album),
      })
    }

    if (newOnThisPage === 0 || tracks.length < PAGE_SIZE) {
      reachedKnownPoint = true
      break
    }
  }

  if (pages.length > 0) {
    // `on conflict do nothing` is what makes re-syncing idempotent. Rows are
    // sent in chunks because a single HTTP transaction has a practical size
    // limit and a first-time sync can cover hundreds of scrobbles.
    const CHUNK = 150
    const statements = pages.map((entry) =>
      q(
        `insert into public.scrobbles (username, uts, artist, album, track)
         values ($1, $2, $3, $4, $5)
         on conflict (username, uts, artist, track) do nothing
         returning id`,
        [username, entry.uts, entry.artist, entry.album, entry.track],
      ),
    )

    for (let start = 0; start < statements.length; start += CHUNK) {
      const results = await asUser(username, statements.slice(start, start + CHUNK))
      inserted += results.filter((rows) => rows.length > 0).length
    }
  }

  const linked = await linkScrobbles(username)

  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `insert into public.sync_state (username, last_synced_at, last_scrobble_uts, total_playcount, last_error)
       values ($1, now(), $2, $3, null)
       on conflict (username) do update set
         last_synced_at = now(),
         last_scrobble_uts = greatest(public.sync_state.last_scrobble_uts, excluded.last_scrobble_uts),
         total_playcount = coalesce(excluded.total_playcount, public.sync_state.total_playcount),
         last_error = null,
         updated_at = now()
       returning last_synced_at, last_scrobble_uts, total_playcount, last_error`,
      [username, newestUts || null, totalPlaycount ?? null],
    ),
    // Keep a per-run history so "last sync" is never the only visible fact.
    q(
      `insert into public.sync_history (username, inserted) values ($1, $2)`,
      [username, inserted],
    ),
  ])

  return {
    fetched,
    inserted,
    linked,
    reachedKnownPoint,
    state: {
      lastSyncedAt: (row?.last_synced_at as string) ?? null,
      lastScrobbleUts: row?.last_scrobble_uts ? Number(row.last_scrobble_uts) : null,
      totalPlaycount: row?.total_playcount ? Number(row.total_playcount) : null,
      lastError: null,
    },
  }
}

export async function recordSyncError(username: string, message: string) {
  await asUser(username, [
    q(
      `insert into public.sync_state (username, last_error) values ($1, $2)
       on conflict (username) do update set last_error = $2, updated_at = now()`,
      [username, message.slice(0, 500)],
    ),
    q(
      `insert into public.sync_history (username, inserted, error) values ($1, 0, $2)`,
      [username, message.slice(0, 500)],
    ),
  ])
}

export type SyncHistoryEntry = {
  id: string
  inserted: number
  error: string | null
  createdAt: string
}

export async function getSyncHistory(username: string, limit = 10): Promise<SyncHistoryEntry[]> {
  const [rows] = await asUser(username, [
    q(
      `select id, inserted, error, created_at from public.sync_history
       where username = $1 order by created_at desc limit $2`,
      [username, limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    inserted: Number(row.inserted ?? 0),
    error: (row.error as string) ?? null,
    createdAt: String(row.created_at),
  }))
}

/**
 * Attaches scrobbles to catalog albums by artist+album name, then refreshes the
 * play counters on the user's own membership rows.
 *
 * The link step reads only the catalog, so a scrobble can be matched even when
 * the album is not in My Library — listening is Last.fm's business. The counters
 * are written to `library_albums` because that is the only place a play count
 * may live now.
 */
export async function linkScrobbles(username: string, albumId?: string) {
  const params: unknown[] = []
  const albumFilter = albumId ? (params.push(albumId), ` and a.id = $${params.length}`) : ''

  const [linkRows, countRows] = await asUser(username, [
    q(
      `update public.scrobbles s
       set album_id = a.id
       from public.albums a
       where s.album_id is null
         and s.album is not null
         and lower(s.artist) = lower(a.artist)
         and lower(s.album) = lower(a.title)${albumFilter}
       returning s.id`,
      params,
    ),
    q(
      `with aggregates as materialized (
         select album_id, count(*)::int as n, to_timestamp(max(uts)) as last_uts
         from public.scrobbles
         where album_id is not null
         group by album_id
       ), previous as materialized (
         select l.username, l.album_id, l.status, l.status_manually_set,
                coalesce(agg.n, 0)::int as n, agg.last_uts
         from public.library_albums l
         left join aggregates agg on agg.album_id = l.album_id
         where l.played_count is distinct from coalesce(agg.n, 0)
            or l.last_played_at is distinct from agg.last_uts
            or (
              not l.status_manually_set
              and (
                (coalesce(agg.n, 0) > 0 and l.status in ('want_to_listen', 'listening'))
                or (coalesce(agg.n, 0) = 0 and l.status = 'listened')
              )
            )
         for update of l
       ), updated as (
         update public.library_albums l
         set played_count = previous.n,
             last_played_at = previous.last_uts,
             status = case
               when not previous.status_manually_set
                    and previous.n > 0
                    and previous.status in ('want_to_listen', 'listening')
                 then 'listened'
               when not previous.status_manually_set
                    and previous.n = 0
                    and previous.status = 'listened'
                 then 'want_to_listen'
               else previous.status
             end,
             updated_at = now()
         from previous
         where l.username = previous.username and l.album_id = previous.album_id
         returning l.username, l.album_id, l.status
       ), status_events as (
         insert into public.album_events (username, album_id, kind, old_value, new_value)
         select previous.username, previous.album_id, 'status', previous.status, updated.status
         from previous
         join updated using (username, album_id)
         where previous.status is distinct from updated.status
         returning username, album_id
       )
       select updated.album_id
       from updated
       left join status_events using (username, album_id)`,
      [],
    ),
  ])

  return (linkRows as unknown[]).length + (countRows as unknown[]).length
}

export type ListeningActivityPoint = { month: string; scrobbles: number }

export async function getMonthlyActivity(username: string, months = 12) {
  const [rows] = await asUser(username, [
    q(
      `select to_char(to_timestamp(uts) at time zone 'UTC', 'YYYY-MM') as month,
              count(*)::int as scrobbles
       from public.scrobbles
       where uts >= extract(epoch from (now() - ($1 || ' months')::interval))::bigint
       group by month order by month asc`,
      [String(months)],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    month: String(row.month),
    scrobbles: Number(row.scrobbles ?? 0),
  })) satisfies ListeningActivityPoint[]
}

export type DailyActivityPoint = { day: string; scrobbles: number }

/** Scrobble counts per day for the last `days` days (local timezone). */
export async function getDailyActivity(username: string, days = 30) {
  const [rows] = await asUser(username, [
    q(
      `with bounds as (
         select (current_date - ($1 || ' days')::interval)::date as start
       ), series as (
         select generate_series(start, current_date, interval '1 day')::date as day
         from bounds
       ), counts as (
         select (to_timestamp(uts) at time zone 'UTC')::date as day, count(*)::int as n
         from public.scrobbles
         where uts >= extract(epoch from (current_date - ($1 || ' days')::interval))::bigint
         group by 1
       )
       select to_char(s.day, 'MM-DD') as day, coalesce(c.n, 0)::int as scrobbles
       from series s left join counts c on c.day = s.day
       order by s.day asc`,
      [String(days)],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    day: String(row.day),
    scrobbles: Number(row.scrobbles ?? 0),
  })) satisfies DailyActivityPoint[]
}

export type YearlyActivityPoint = { year: string; scrobbles: number }

/** All-time scrobble counts grouped by year. */
export async function getYearlyActivity(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select to_char(to_timestamp(uts) at time zone 'UTC', 'YYYY') as year,
              count(*)::int as scrobbles
       from public.scrobbles
       group by year order by year asc`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    year: String(row.year),
    scrobbles: Number(row.scrobbles ?? 0),
  })) satisfies YearlyActivityPoint[]
}

export async function getTopScrobbledArtists(username: string, limit = 10) {
  const [rows] = await asUser(username, [
    q(
      `select artist, count(*)::int as scrobbles
       from public.scrobbles group by artist
       order by scrobbles desc, lower(artist) asc limit $1`,
      [limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    artist: String(row.artist),
    scrobbles: Number(row.scrobbles ?? 0),
  }))
}

export async function getTopScrobbledTracks(username: string, limit = 10) {
  const [rows] = await asUser(username, [
    q(
      `select track, artist, count(*)::int as scrobbles
       from public.scrobbles group by track, artist
       order by scrobbles desc, lower(track) asc limit $1`,
      [limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    track: String(row.track),
    artist: String(row.artist),
    scrobbles: Number(row.scrobbles ?? 0),
  }))
}

export async function getRecentScrobbles(username: string, limit = 12) {
  const [rows] = await asUser(username, [
    q(
      `select s.id, s.uts, s.artist, s.album, s.track, s.album_id, a.cover_url
       from public.scrobbles s
       left join public.albums a on a.id = s.album_id
       order by s.uts desc limit $1`,
      [limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    uts: Number(row.uts),
    artist: String(row.artist),
    album: (row.album as string) ?? null,
    track: String(row.track),
    albumId: (row.album_id as string) ?? null,
    coverUrl: (row.cover_url as string) ?? null,
  }))
}

/** Individual scrobbles linked to one album, newest first. */
export async function getAlbumListeningHistory(username: string, albumId: string, limit = 20) {
  const [rows] = await asUser(username, [
    q(
      `select id, uts, track from public.scrobbles
       where album_id = $1 order by uts desc limit $2`,
      [albumId, limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    uts: Number(row.uts),
    track: String(row.track),
  }))
}

/** First and last known listen of one album, straight from the mirror. */
export async function getAlbumPlayBounds(username: string, albumId: string) {
  const [rows] = await asUser(username, [
    q(
      `select min(uts)::bigint as first_uts, max(uts)::bigint as last_uts,
              count(*)::int as total
       from public.scrobbles where album_id = $1`,
      [albumId],
    ),
  ])
  const row = rows?.[0] ?? {}
  return {
    firstUts: row.first_uts ? Number(row.first_uts) : null,
    lastUts: row.last_uts ? Number(row.last_uts) : null,
    total: Number(row.total ?? 0),
  }
}

export type TopScrobbledAlbum = {
  id: string
  title: string
  artist: string
  coverUrl: string | null
  scrobbles: number
}

/** Most-returned albums: ranked by how many distinct days they were played. */
export async function getMostReturnedAlbums(username: string, limit = 8) {
  const [rows] = await asUser(username, [
    q(
      `select a.id, a.title, a.artist, a.cover_url, count(*)::int as scrobbles,
              count(distinct (to_timestamp(s.uts) at time zone 'UTC')::date)::int as days
       from public.scrobbles s
       join public.albums a on a.id = s.album_id
       group by a.id, a.title, a.artist, a.cover_url
       order by days desc, scrobbles desc
       limit $1`,
      [limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    artist: String(row.artist),
    coverUrl: (row.cover_url as string) ?? null,
    scrobbles: Number(row.scrobbles ?? 0),
  })) satisfies TopScrobbledAlbum[]
}

/** Albums the user has owned longest without ever playing them. */
export async function getLongestPostponed(username: string, limit = 8) {
  const [rows] = await asUser(username, [
    q(
      `select a.id, a.title, a.artist, a.cover_url, a.year, l.created_at
       from public.library_albums l
       join public.albums a on a.id = l.album_id
       where l.played_count = 0 and l.status in ('want_to_listen', 'listening')
       order by l.created_at asc
       limit $1`,
      [limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    artist: String(row.artist),
    coverUrl: (row.cover_url as string) ?? null,
    year: row.year === null || row.year === undefined ? null : Number(row.year),
    addedAt: String(row.created_at),
  }))
}

/** Track-level play counts for one album, as stored from Last.fm scrobbles. */
export async function refreshAlbumTrackPlays(username: string, albumId: string) {
  await asUser(username, [
    q(
      `update public.album_tracks t
       set play_count = coalesce((
         select count(*)::int from public.scrobbles s
         where s.username = $1 and s.album_id = t.album_id
           and lower(trim(s.track)) = lower(trim(t.title))
       ), 0)
       where t.username = $1 and t.album_id = $2`,
      [username, albumId],
    ),
  ])
}
