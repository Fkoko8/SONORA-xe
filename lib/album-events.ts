import { asUser, q } from '@/lib/db'

/**
 * Append-only history of the user's own decisions about an album. Last.fm data
 * never writes here — this table exists so the journey page can show *when*
 * a rating, status or favourite changed instead of guessing from updated_at.
 *
 * `created` is "added to My Library" and `removed` is "dropped from My
 * Library". Both are journey-worthy: the album row stays in the SONORA catalog
 * either way, so the event keeps a valid album_id for good.
 */
export const ALBUM_EVENT_KINDS = [
  'created',
  'removed',
  'rating',
  'status',
  'favorite',
  'review',
  'notes',
] as const

export type AlbumEventKind = (typeof ALBUM_EVENT_KINDS)[number]

export type AlbumEventChange = {
  albumId: string
  kind: AlbumEventKind
  oldValue?: string | number | boolean | null
  newValue?: string | number | boolean | null
}

export type AlbumEvent = {
  id: string
  albumId: string
  title: string
  artist: string
  coverUrl: string | null
  kind: AlbumEventKind
  oldValue: string | null
  newValue: string | null
  createdAt: string
}

function serialize(value: string | number | boolean | null | undefined): string | null {
  if (value === null || value === undefined) return null
  return String(value)
}

/** Writes every change in one transaction; an empty list is a no-op. */
export async function recordAlbumEvents(username: string, changes: AlbumEventChange[]) {
  if (changes.length === 0) return

  await asUser(
    username,
    changes.map((change) =>
      q(
        `insert into public.album_events (username, album_id, kind, old_value, new_value)
         values ($1, $2, $3, $4, $5)`,
        [
          username,
          change.albumId,
          change.kind,
          serialize(change.oldValue),
          serialize(change.newValue),
        ],
      ),
    ),
  )
}

const EVENT_COLUMNS = `
  e.id, e.album_id, e.kind, e.old_value, e.new_value, e.created_at,
  a.title, a.artist, a.cover_url
`

/**
 * Event joins read the catalog for the album's own facts only. The event table
 * is already per-user (it has a `username`), so nothing here needs the
 * membership row.
 */

function mapEvent(row: Record<string, unknown>): AlbumEvent {
  return {
    id: String(row.id),
    albumId: String(row.album_id),
    kind: String(row.kind) as AlbumEventKind,
    oldValue: (row.old_value as string) ?? null,
    newValue: (row.new_value as string) ?? null,
    createdAt: String(row.created_at),
    title: String(row.title),
    artist: String(row.artist),
    coverUrl: (row.cover_url as string) ?? null,
  }
}

/** Change history for one album, newest first. */
export async function getAlbumEvents(username: string, albumId: string, limit = 50) {
  const [rows] = await asUser(username, [
    q(
      `select ${EVENT_COLUMNS}
       from public.album_events e
       join public.albums a on a.id = e.album_id
       where e.album_id = $1
       order by e.created_at desc limit $2`,
      [albumId, limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map(mapEvent)
}

/** Global timeline for the journey page, newest first. */
export async function getJournalEvents(username: string, limit = 80) {
  const [rows] = await asUser(username, [
    q(
      `select ${EVENT_COLUMNS}
       from public.album_events e
       join public.albums a on a.id = e.album_id
       order by e.created_at desc limit $1`,
      [limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map(mapEvent)
}

export type JourneyRow = {
  id: string
  title: string
  artist: string
  coverUrl: string | null
  status: string
  rating: number | null
  isFavorite: boolean
  addedAt: string
  firstPlayedAt: string | null
  lastPlayedAt: string | null
  firstRatedAt: string | null
  playedCount: number
}

/**
 * One row per album that has any story to tell: added, played or rated.
 * First listen comes from the real scrobble mirror, first rating from the
 * events table — neither is invented.
 */
export async function getJourneyRows(username: string, limit = 60) {
  const [rows] = await asUser(username, [
    q(
      `select a.id, a.title, a.artist, a.cover_url, l.status, l.rating, l.is_favorite,
              l.created_at, l.last_played_at, l.played_count,
              (select min(to_timestamp(s.uts)) from public.scrobbles s
                where s.album_id = a.id) as first_played_at,
              (select min(e.created_at) from public.album_events e
                where e.album_id = a.id and e.kind = 'rating') as first_rated_at
       from public.library_albums l
       join public.albums a on a.id = l.album_id
       where l.rating is not null
          or l.played_count > 0
          or exists (select 1 from public.album_events e where e.album_id = a.id)
       order by coalesce(l.last_played_at, l.updated_at) desc
       limit $1`,
      [limit],
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    artist: String(row.artist),
    coverUrl: (row.cover_url as string) ?? null,
    status: String(row.status),
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    isFavorite: Boolean(row.is_favorite),
    addedAt: String(row.created_at),
    firstPlayedAt: (row.first_played_at as string) ?? null,
    lastPlayedAt: (row.last_played_at as string) ?? null,
    firstRatedAt: (row.first_rated_at as string) ?? null,
    playedCount: Number(row.played_count ?? 0),
  })) satisfies JourneyRow[]
}

/**
 * The albums whose rating changed most recently — feeds the dashboard's
 * "ostatnio ocenione" section with real event timestamps.
 */
export async function getRecentlyRated(username: string, limit = 6) {
  const [rows] = await asUser(username, [
    q(
      `select distinct on (a.id)
              a.id, a.title, a.artist, a.cover_url, l.rating, a.year, l.status,
              l.is_favorite, l.played_count, e.created_at as rated_at
       from public.album_events e
       join public.library_albums l on l.album_id = e.album_id
       join public.albums a on a.id = e.album_id
       where e.kind = 'rating' and l.rating is not null
       order by a.id, e.created_at desc
       limit $1`,
      [limit],
    ),
  ])

  const ordered = (rows as Record<string, unknown>[])
    .map((row) => ({
      id: String(row.id),
      title: String(row.title),
      artist: String(row.artist),
      coverUrl: (row.cover_url as string) ?? null,
      rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
      year: row.year === null || row.year === undefined ? null : Number(row.year),
      status: String(row.status),
      isFavorite: Boolean(row.is_favorite),
      playedCount: Number(row.played_count ?? 0),
      ratedAt: String(row.rated_at),
    }))
    .sort((a, b) => (a.ratedAt < b.ratedAt ? 1 : -1))
    .slice(0, limit)

  return ordered
}

export type RatingTrendPoint = { month: string; average: number; count: number }

/** Average rating *given* per month, straight from the rating events. */
export async function getRatingTrend(username: string, months = 12): Promise<RatingTrendPoint[]> {
  const [rows] = await asUser(username, [
    q(
      `select to_char(date_trunc('month', e.created_at), 'YYYY-MM') as month,
              avg(nullif(e.new_value, '')::numeric(3,1))::numeric(3,2) as average,
              count(*)::int as count
       from public.album_events e
       where e.kind = 'rating'
         and e.created_at >= date_trunc('month', now()) - ($1 || ' months')::interval
         and e.new_value is not null and e.new_value <> ''
       group by month order by month asc`,
      [String(months)],
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => ({
    month: String(row.month),
    average: Number(row.average ?? 0),
    count: Number(row.count ?? 0),
  }))
}

/** Cumulative "albums marked as listened" over time, from status events. */
export async function getListenedTrend(username: string, months = 12) {
  const [rows] = await asUser(username, [
    q(
      `with monthly as (
         select date_trunc('month', e.created_at) as month
         from public.album_events e
         where e.kind = 'status' and e.new_value = 'listened'
       )
       select to_char(month, 'YYYY-MM') as month, count(*)::int as n
       from monthly
       where month >= date_trunc('month', now()) - ($1 || ' months')::interval
       group by month order by month asc`,
      [String(months)],
    ),
  ])

  let total = 0
  return (rows as Record<string, unknown>[]).map((row) => {
    total += Number(row.n ?? 0)
    return { month: String(row.month), total }
  })
}
