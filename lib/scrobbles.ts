import { asUser, asUserOne, q } from '@/lib/db'
import { getListens, isListenBrainz } from '@/lib/listenbrainz'
import { getRecentTracks, lfAlbumName, lfArtistName, type LastfmSession, type LfTrack } from '@/lib/lastfm'

export type SyncState = {
  lastSyncedAt: string | null
  lastScrobbleUts: number | null
  totalPlaycount: number | null
  lastError: string | null
  historyCursorUts?: number | null
  historyComplete?: boolean
}

export type SyncResult = {
  fetched: number
  inserted: number
  linked: number
  reachedKnownPoint: boolean
  historyFetched: number
  historyComplete: boolean
  state: SyncState
}

const PAGE_SIZE = 200
const MAX_PAGES = 5

export type ScrobbleRecord = {
  uts: number
  artist: string
  track: string
  album: string | null
}

export type ScrobbleBatch = {
  scrobbles: ScrobbleRecord[]
  fetched: number
  minUts: number | null
  maxUts: number | null
  reachedKnownPoint: boolean
  exhausted: boolean
}

/**
 * Collects one bounded segment of Last.fm history. knownAfterUts is used by
 * incremental sync; beforeUts is used to resume the historical backfill.
 * Kept independent from storage so pagination can be tested with fixtures.
 */
export async function collectRecentScrobbleBatch(
  fetchPage: (page: number) => Promise<{ track?: LfTrack[] }>,
  options: {
    pageSize?: number
    maxPages?: number
    knownAfterUts?: number
    beforeUts?: number
  } = {},
): Promise<ScrobbleBatch> {
  const pageSize = Math.max(1, options.pageSize ?? PAGE_SIZE)
  const maxPages = Math.max(1, options.maxPages ?? MAX_PAGES)
  const scrobbles: ScrobbleRecord[] = []
  let fetched = 0
  let minUts: number | null = null
  let maxUts: number | null = null
  let reachedKnownPoint = false
  let exhausted = false

  for (let page = 1; page <= maxPages; page += 1) {
    const response = await fetchPage(page)
    const tracks = response.track ?? []
    if (tracks.length === 0) {
      exhausted = true
      break
    }

    let foundKnownOnPage = false

    for (const track of tracks) {
      if (track['@attr']?.nowplaying === 'true' || !track.date?.uts) continue
      const uts = Number(track.date.uts)
      if (!Number.isSafeInteger(uts) || uts <= 0) continue

      fetched += 1

      if (options.knownAfterUts !== undefined && uts <= options.knownAfterUts) {
        foundKnownOnPage = true
        continue
      }
      if (options.beforeUts !== undefined && uts >= options.beforeUts) continue

      const artist = lfArtistName(track.artist)
      const title = track.name?.trim()
      if (!artist || !title) continue

      minUts = minUts === null ? uts : Math.min(minUts, uts)
      maxUts = maxUts === null ? uts : Math.max(maxUts, uts)
      scrobbles.push({
        uts,
        artist,
        track: title,
        album: lfAlbumName(track.album),
      })
    }

    if (foundKnownOnPage) {
      reachedKnownPoint = true
      break
    }
    // Count raw API items, not timestamped scrobbles: Last.fm may append a
    // now-playing item to the first page, and that must not imply exhaustion.
    if (tracks.length < pageSize) {
      exhausted = true
      break
    }
  }

  return { scrobbles, fetched, minUts, maxUts, reachedKnownPoint, exhausted }
}

export async function getSyncState(username: string): Promise<SyncState> {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `select last_synced_at, last_scrobble_uts, total_playcount, last_error,
              history_cursor_uts, history_complete
       from public.sync_state where username = $1`,
      [username],
    ),
  ])

  return {
    lastSyncedAt: (row?.last_synced_at as string) ?? null,
    lastScrobbleUts: row?.last_scrobble_uts ? Number(row.last_scrobble_uts) : null,
    totalPlaycount: row?.total_playcount ? Number(row.total_playcount) : null,
    lastError: (row?.last_error as string) ?? null,
    historyCursorUts:
      row?.history_cursor_uts === null || row?.history_cursor_uts === undefined
        ? null
        : Number(row.history_cursor_uts),
    historyComplete: Boolean(row?.history_complete),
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
/** Last.fm pages by number; ListenBrainz continues below the oldest listen seen. */
function pageFetcher(session: LastfmSession, to?: number) {
  let maxTs = to === undefined ? undefined : to + 1
  return async (page: number) => {
    if (!isListenBrainz(session.name)) {
      return getRecentTracks(session, PAGE_SIZE, page, to === undefined ? {} : { to })
    }
    const track = await getListens(session.name, session.sk, PAGE_SIZE, maxTs)
    const oldest = track.at(-1)?.date?.uts
    if (oldest) maxTs = Number(oldest)
    return { track }
  }
}

export async function syncScrobbles(
  session: LastfmSession,
  totalPlaycount?: number,
): Promise<SyncResult> {
  const username = session.name
  const state = await getSyncState(username)
  const knownUts = state.lastScrobbleUts ?? 0

  // Existing accounts may have only the newest pages from an older sync.
  const oldestRow = await asUserOne<{ oldest_uts: string | number | null }>(username, [
    q(
      `select min(uts)::bigint as oldest_uts
       from public.scrobbles where username = $1`,
      [username],
    ),
  ])
  const oldestStoredUts =
    oldestRow?.oldest_uts === null || oldestRow?.oldest_uts === undefined
      ? null
      : Number(oldestRow.oldest_uts)

  const head = await collectRecentScrobbleBatch(
    pageFetcher(session),
    { pageSize: PAGE_SIZE, maxPages: MAX_PAGES, knownAfterUts: knownUts },
  )

  const newestUts = Math.max(knownUts, head.maxUts ?? 0)
  let historyCursorUts = state.historyCursorUts ?? null
  let historyComplete = state.historyComplete ?? false
  let historyFetched = 0
  let entries = [...head.scrobbles]

  // Start before the oldest stored row, or before the head batch if its page
  // ceiling was reached. A short head page means the API history is exhausted.
  if (!historyComplete && historyCursorUts === null) {
    if (head.exhausted) {
      historyComplete = true
    } else {
      const anchor =
        !head.reachedKnownPoint && head.minUts !== null
          ? head.minUts
          : oldestStoredUts ?? head.minUts
      if (anchor !== null) historyCursorUts = anchor - 1
      else historyComplete = true
    }
  }

  if (!historyComplete && historyCursorUts !== null) {
    if (historyCursorUts <= 0) {
      historyCursorUts = null
      historyComplete = true
    } else {
      const history = await collectRecentScrobbleBatch(
        pageFetcher(session, historyCursorUts),
        { pageSize: PAGE_SIZE, maxPages: MAX_PAGES, beforeUts: historyCursorUts },
      )
      historyFetched = history.fetched
      entries = entries.concat(history.scrobbles)

      if (history.exhausted || history.minUts === null) {
        historyCursorUts = null
        historyComplete = true
      } else {
        historyCursorUts = history.minUts - 1
        if (historyCursorUts <= 0) {
          historyCursorUts = null
          historyComplete = true
        }
      }
    }
  }

  let inserted = 0
  if (entries.length > 0) {
    // Cursor advances only after every chunk commits. A replay is safe because
    // the unique key makes each insert idempotent.
    const CHUNK = 150
    const statements = entries.map((entry) =>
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
      `insert into public.sync_state
         (username, last_synced_at, last_scrobble_uts, total_playcount,
          history_cursor_uts, history_complete, last_error)
       values ($1, now(), $2, $3, $4, $5, null)
       on conflict (username) do update set
         last_synced_at = now(),
         last_scrobble_uts = greatest(public.sync_state.last_scrobble_uts, excluded.last_scrobble_uts),
         total_playcount = coalesce(excluded.total_playcount, public.sync_state.total_playcount),
         history_cursor_uts = excluded.history_cursor_uts,
         history_complete = excluded.history_complete,
         last_error = null,
         updated_at = now()
       returning last_synced_at, last_scrobble_uts, total_playcount, last_error,
                 history_cursor_uts, history_complete`,
      [username, newestUts || null, totalPlaycount ?? null, historyCursorUts, historyComplete],
    ),
    q(
      `insert into public.sync_history (username, inserted) values ($1, $2)`,
      [username, inserted],
    ),
  ])

  return {
    fetched: head.fetched,
    inserted,
    linked,
    reachedKnownPoint: head.reachedKnownPoint,
    historyFetched,
    historyComplete,
    state: {
      lastSyncedAt: (row?.last_synced_at as string) ?? null,
      lastScrobbleUts: row?.last_scrobble_uts ? Number(row.last_scrobble_uts) : null,
      totalPlaycount: row?.total_playcount ? Number(row.total_playcount) : null,
      lastError: null,
      historyCursorUts:
        row?.history_cursor_uts === null || row?.history_cursor_uts === undefined
          ? null
          : Number(row.history_cursor_uts),
      historyComplete: Boolean(row?.history_complete),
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

/** Canonical artist/album identities present in the local Last.fm mirror. */
export async function getScrobbledAlbumKeys(username: string): Promise<Set<string>> {
  const [rows] = await asUser(username, [
    q(
      `select distinct lower(trim(album)) || '::' || lower(trim(artist)) as album_key
       from public.scrobbles
       where username = $1 and nullif(trim(album), '') is not null`,
      [username],
    ),
  ])
  return new Set(
    (rows as Record<string, unknown>[]).map((row) => String(row.album_key)),
  )
}

export type ListeningActivityPoint = { month: string; scrobbles: number }

export async function getMonthlyActivity(username: string, months = 12) {
  const boundedMonths = Math.min(Math.max(Math.trunc(months), 1), 120)
  const [rows] = await asUser(username, [
    q(
      `select to_char(to_timestamp(uts) at time zone 'Europe/Warsaw', 'YYYY-MM') as month,
              count(*)::int as scrobbles
       from public.scrobbles
       where uts >= extract(epoch from (
         ((now() at time zone 'Europe/Warsaw') - ($1::int * interval '1 month'))
         at time zone 'Europe/Warsaw'
       ))::bigint
       group by month order by month asc`,
      [boundedMonths],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    month: String(row.month),
    scrobbles: Number(row.scrobbles ?? 0),
  })) satisfies ListeningActivityPoint[]
}

export type DailyActivityPoint = { day: string; scrobbles: number }

/** Scrobble counts per day for the last `days` days in Europe/Warsaw. */
export async function getDailyActivity(username: string, days = 30) {
  const boundedDays = Math.min(Math.max(Math.trunc(days), 1), 366)
  const [rows] = await asUser(username, [
    q(
      `with bounds as (
         select
           ((now() at time zone 'Europe/Warsaw')::date - ($1::int - 1)) as start_day,
           (now() at time zone 'Europe/Warsaw')::date as end_day
       ), series as (
         select generate_series(start_day, end_day, interval '1 day')::date as day
         from bounds
       ), counts as (
         select (to_timestamp(s.uts) at time zone 'Europe/Warsaw')::date as day,
                count(*)::int as n
         from public.scrobbles s
         cross join bounds b
         where s.uts >= extract(epoch from (b.start_day::timestamp at time zone 'Europe/Warsaw'))::bigint
         group by 1
       )
       select to_char(s.day, 'MM-DD') as day, coalesce(c.n, 0)::int as scrobbles
       from series s left join counts c on c.day = s.day
       order by s.day asc`,
      [boundedDays],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    day: String(row.day),
    scrobbles: Number(row.scrobbles ?? 0),
  })) satisfies DailyActivityPoint[]
}

export type YearlyActivityPoint = { year: string; scrobbles: number }

/** All-time scrobble counts grouped by year in Europe/Warsaw. */
export async function getYearlyActivity(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select to_char(to_timestamp(uts) at time zone 'Europe/Warsaw', 'YYYY') as year,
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
