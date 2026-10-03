import { asUser, asUserOne, q } from '@/lib/db'
import { recordAlbumEvents, type AlbumEventChange } from '@/lib/album-events'

export const ALBUM_STATUSES = [
  'want_to_listen',
  'listening',
  'listened',
  'abandoned',
] as const

export type AlbumStatus = (typeof ALBUM_STATUSES)[number]

export const STATUS_LABELS: Record<AlbumStatus, string> = {
  want_to_listen: 'Want to Listen',
  listening: 'Listening',
  listened: 'Listened',
  abandoned: 'Abandoned',
}

export type Album = {
  id: string
  username: string
  mbid: string | null
  artist_mbid: string | null
  title: string
  artist: string
  year: number | null
  /** Roulette draw pool ("Rock"). */
  category: string | null
  /** Descriptive only ("Grunge", "Thrash Metal", …) — never a draw pool. */
  genre: string | null
  cover_url: string | null
  release_type: string | null
  track_count: number | null
  duration_ms: number | null
  status: AlbumStatus
  rating: number | null
  rank_position: number | null
  is_favorite: boolean
  review: string | null
  notes: string | null
  played_count: number
  last_played_at: string | null
  created_at: string
  updated_at: string
}

export type AlbumTrack = {
  id: string
  position: number
  title: string
  duration_ms: number | null
  play_count: number
}

export type AlbumInput = {
  mbid?: string | null
  artist_mbid?: string | null
  title: string
  artist: string
  year?: number | null
  category?: string | null
  genre?: string | null
  cover_url?: string | null
  release_type?: string | null
  track_count?: number | null
  duration_ms?: number | null
  status?: AlbumStatus
  rating?: number | null
  rank_position?: number | null
  is_favorite?: boolean
  review?: string | null
  notes?: string | null
}

export type AlbumFilters = {
  search?: string
  artist?: string
  statuses?: AlbumStatus[]
  category?: string
  genre?: string
  yearFrom?: number
  yearTo?: number
  ratingMin?: number
  ratingMax?: number
  favoritesOnly?: boolean
  unratedOnly?: boolean
  /** Albums with a written review. */
  hasReview?: boolean
  /** Albums without any review. */
  noReview?: boolean
  /** Played exactly once — "single listen" smart filter. */
  playedOnce?: boolean
  /** Not played at all yet. */
  unplayedOnly?: boolean
  sort?:
    | 'recent'
    | 'title'
    | 'artist'
    | 'rating'
    | 'plays'
    | 'rank'
    | 'last_played'
    | 'rated'
  limit?: number
  offset?: number
}

/* ------------------------------------------------------------------ */
/* Row mapping                                                         */
/* ------------------------------------------------------------------ */

/**
 * Postgres returns `numeric` and `bigint` as strings to avoid precision loss,
 * so every numeric column is coerced explicitly instead of trusted.
 */
function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function mapAlbumRow(row: Record<string, unknown>): Album {
  return {
    id: String(row.id),
    username: String(row.username),
    mbid: (row.mbid as string) ?? null,
    artist_mbid: (row.artist_mbid as string) ?? null,
    title: String(row.title),
    artist: String(row.artist),
    year: toNumber(row.year),
    category: (row.category as string) ?? null,
    genre: (row.genre as string) ?? null,
    cover_url: (row.cover_url as string) ?? null,
    release_type: (row.release_type as string) ?? null,
    track_count: toNumber(row.track_count),
    duration_ms: toNumber(row.duration_ms),
    status: row.status as AlbumStatus,
    rating: toNumber(row.rating),
    rank_position: toNumber(row.rank_position),
    is_favorite: Boolean(row.is_favorite),
    review: (row.review as string) ?? null,
    notes: (row.notes as string) ?? null,
    played_count: toNumber(row.played_count) ?? 0,
    last_played_at: (row.last_played_at as string) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

const ALBUM_COLUMNS = `
  id, username, mbid, artist_mbid, title, artist, year, category, genre, cover_url,
  release_type, track_count, duration_ms, status, rating, rank_position,
  is_favorite, review, notes, played_count, last_played_at, created_at, updated_at
`

const SORT_SQL: Record<NonNullable<AlbumFilters['sort']>, string> = {
  recent: 'created_at desc',
  title: 'lower(title) asc',
  artist: 'lower(artist) asc, lower(title) asc',
  // NULLS LAST keeps unrated albums at the bottom instead of the top.
  rating: 'rating desc nulls last, lower(title) asc',
  plays: 'played_count desc, lower(title) asc',
  rank: 'rank_position asc nulls last, lower(title) asc',
  last_played: 'last_played_at desc nulls last, lower(title) asc',
  // Most recently rated first; unrated albums sink to the bottom.
  rated: 'updated_at desc, rating desc nulls last',
}

function buildWhere(filters: AlbumFilters, params: unknown[]) {
  const clauses: string[] = []

  if (filters.search?.trim()) {
    params.push(`%${filters.search.trim()}%`)
    // $n is reused for both columns, so only one parameter is pushed.
    clauses.push(`(title ilike $${params.length} or artist ilike $${params.length})`)
  }

  if (filters.statuses?.length) {
    params.push(filters.statuses)
    clauses.push(`status = any($${params.length}::text[])`)
  }

  if (filters.category) {
    params.push(filters.category)
    clauses.push(`lower(category) = lower($${params.length})`)
  }

  if (filters.genre) {
    params.push(filters.genre)
    clauses.push(`lower(genre) = lower($${params.length})`)
  }

  if (filters.yearFrom !== undefined) {
    params.push(filters.yearFrom)
    clauses.push(`year >= $${params.length}`)
  }

  if (filters.yearTo !== undefined) {
    params.push(filters.yearTo)
    clauses.push(`year <= $${params.length}`)
  }

  if (filters.ratingMin !== undefined) {
    params.push(filters.ratingMin)
    clauses.push(`rating >= $${params.length}`)
  }

  if (filters.ratingMax !== undefined) {
    params.push(filters.ratingMax)
    clauses.push(`rating <= $${params.length}`)
  }

  if (filters.artist?.trim()) {
    params.push(filters.artist.trim())
    clauses.push(`artist ilike $${params.length}`)
  }

  if (filters.favoritesOnly) clauses.push('is_favorite = true')
  if (filters.unratedOnly) clauses.push('rating is null')
  if (filters.hasReview) clauses.push(`review is not null and review <> ''`)
  if (filters.noReview) clauses.push(`(review is null or review = '')`)
  if (filters.playedOnce) clauses.push('played_count = 1')
  if (filters.unplayedOnly) clauses.push('played_count = 0')

  return clauses.length ? `where ${clauses.join(' and ')}` : ''
}

export async function listAlbums(username: string, filters: AlbumFilters = {}) {
  const params: unknown[] = []
  const where = buildWhere(filters, params)
  const orderBy = SORT_SQL[filters.sort ?? 'recent']
  const limit = Math.min(Math.max(filters.limit ?? 60, 1), 200)
  const offset = Math.max(filters.offset ?? 0, 0)
  params.push(limit, offset)

  const [rows] = await asUser(username, [
    q(
      `select ${ALBUM_COLUMNS} from public.albums ${where}
       order by ${orderBy} limit $${params.length - 1} offset $${params.length}`,
      params,
    ),
  ])

  return (rows as Record<string, unknown>[]).map(mapAlbumRow)
}

export async function countAlbums(username: string, filters: AlbumFilters = {}) {
  const params: unknown[] = []
  const where = buildWhere(filters, params)
  const row = await asUserOne<{ n: number }>(
    username,
    [q(`select count(*)::int as n from public.albums ${where}`, params)],
  )
  return row?.n ?? 0
}

export async function getAlbum(username: string, id: string) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(`select ${ALBUM_COLUMNS} from public.albums where id = $1`, [id]),
  ])
  return row ? mapAlbumRow(row) : null
}

export async function replaceAlbumTracks(
  username: string,
  albumId: string,
  tracks: Array<{ position: number; title: string; durationMs: number | null }>,
) {
  const statements = [q(`delete from public.album_tracks where album_id = $1`, [albumId])]

  for (const track of tracks) {
    statements.push(
      q(
        `insert into public.album_tracks (username, album_id, position, title, duration_ms)
         values ($1, $2, $3, $4, $5)`,
        [username, albumId, track.position, track.title, track.durationMs],
      ),
    )
  }

  await asUser(username, statements)
}

/**
 * Manual ranking. Only albums that already have a position are renumbered, so
 * the ordering stays independent from the numeric rating.
 */
export async function reorderAlbum(username: string, id: string, direction: 'up' | 'down') {
  await asUser(username, [
    q(
      `update public.albums set rank_position = sub.rn, updated_at = now()
       from (
         select id, row_number() over (order by rank_position asc nulls last, lower(title) asc) as rn
         from public.albums where rank_position is not null
       ) sub
       where public.albums.id = sub.id and public.albums.rank_position is distinct from sub.rn`,
      [],
    ),
  ])

  const [rows] = await asUser(username, [
    q(
      `select id, rank_position from public.albums
       where rank_position is not null order by rank_position asc`,
      [],
    ),
  ])

  const ordered = (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    rank: toNumber(row.rank_position) ?? 0,
  }))

  const index = ordered.findIndex((entry) => entry.id === id)
  if (index === -1) return false

  const swapWith = direction === 'up' ? index - 1 : index + 1
  if (swapWith < 0 || swapWith >= ordered.length) return false

  const a = ordered[index]
  const b = ordered[swapWith]

  await asUser(username, [
    q(`update public.albums set rank_position = $1, updated_at = now() where id = $2`, [b.rank, a.id]),
    q(`update public.albums set rank_position = $1, updated_at = now() where id = $2`, [a.rank, b.id]),
  ])
  return true
}

/** Assigns ranking positions to albums that do not have one yet. */
export async function seedRankPositions(username: string) {
  await asUser(username, [
    q(
      `update public.albums set rank_position = sub.rn, updated_at = now()
       from (
         select id, row_number() over (order by rating desc nulls last, lower(title) asc) as rn
         from public.albums where rank_position is null
       ) sub
       where public.albums.id = sub.id`,
      [],
    ),
  ])
}

export async function getAlbumTracks(username: string, albumId: string) {
  const [rows] = await asUser(username, [
    q(
      `select id, position, title, duration_ms, play_count
       from public.album_tracks where album_id = $1 order by position asc`,
      [albumId],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    position: toNumber(row.position) ?? 0,
    title: String(row.title),
    duration_ms: toNumber(row.duration_ms),
    play_count: toNumber(row.play_count) ?? 0,
  })) satisfies AlbumTrack[]
}

export async function listGenres(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select genre, count(*)::int as n from public.albums
       where genre is not null group by genre order by n desc, genre asc`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    genre: String(row.genre),
    count: toNumber(row.n) ?? 0,
  }))
}

/** Draw pools offered by the roulette — the only thing it filters on. */
export async function listCategories(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select category, count(*)::int as n from public.albums
       where category is not null group by category order by n desc, category asc`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    category: String(row.category),
    count: toNumber(row.n) ?? 0,
  }))
}

export async function listArtists(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select artist, count(*)::int as albums, coalesce(avg(rating), 0)::numeric(4,2) as avg_rating,
              coalesce(sum(played_count), 0)::int as plays
       from public.albums group by artist order by albums desc, lower(artist) asc`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    artist: String(row.artist),
    albums: toNumber(row.albums) ?? 0,
    avgRating: toNumber(row.avg_rating),
    plays: toNumber(row.plays) ?? 0,
  }))
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export async function createAlbum(username: string, input: AlbumInput) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `insert into public.albums (
         username, mbid, artist_mbid, title, artist, year, category, genre, cover_url,
         release_type, track_count, duration_ms, status, rating, rank_position, is_favorite,
         review, notes
       )
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       returning ${ALBUM_COLUMNS}`,
      [
        username,
        input.mbid ?? null,
        input.artist_mbid ?? null,
        input.title.trim(),
        input.artist.trim(),
        input.year ?? null,
        input.category ?? null,
        input.genre ?? null,
        input.cover_url ?? null,
        input.release_type ?? null,
        input.track_count ?? null,
        input.duration_ms ?? null,
        input.status ?? 'want_to_listen',
        input.rating ?? null,
        input.rank_position ?? null,
        input.is_favorite ?? false,
        input.review ?? null,
        input.notes ?? null,
      ],
    ),
  ])

  const album = row ? mapAlbumRow(row) : null
  if (album) {
    // The journey timeline starts when the album enters the library.
    await recordAlbumEvents(username, [
      { albumId: album.id, kind: 'created', newValue: album.title },
    ]).catch(() => {})
  }
  return album
}

export async function updateAlbum(
  username: string,
  id: string,
  patch: Partial<AlbumInput> & { rank_position?: number | null },
) {
  const columns: Record<string, unknown> = {
    mbid: patch.mbid,
    artist_mbid: patch.artist_mbid,
    title: patch.title,
    artist: patch.artist,
    year: patch.year,
    category: patch.category,
    genre: patch.genre,
    cover_url: patch.cover_url,
    release_type: patch.release_type,
    track_count: patch.track_count,
    duration_ms: patch.duration_ms,
    status: patch.status,
    rating: patch.rating,
    is_favorite: patch.is_favorite,
    review: patch.review,
    notes: patch.notes,
    rank_position: patch.rank_position,
  }

  const assignments: string[] = []
  const params: unknown[] = []

  for (const [column, value] of Object.entries(columns)) {
    if (value === undefined) continue
    params.push(value)
    assignments.push(`${column} = $${params.length}`)
  }

  if (assignments.length === 0) return getAlbum(username, id)

  // Snapshot the row first so every user-owned field change can be logged to
  // the journey with its previous value. Last.fm never goes through here.
  const previous = await getAlbum(username, id)

  params.push(id)
  const [rows] = await asUser(username, [
    q(
      `update public.albums set ${assignments.join(', ')}, updated_at = now()
       where id = $${params.length} returning ${ALBUM_COLUMNS}`,
      params,
    ),
  ])
  const row = (rows as Record<string, unknown>[])[0]
  const updated = row ? mapAlbumRow(row) : null

  if (updated && previous) {
    const changes: AlbumEventChange[] = []
    if (patch.rating !== undefined && patch.rating !== previous.rating) {
      changes.push({
        albumId: id,
        kind: 'rating',
        oldValue: previous.rating,
        newValue: updated.rating,
      })
    }
    if (patch.status !== undefined && patch.status !== previous.status) {
      changes.push({
        albumId: id,
        kind: 'status',
        oldValue: previous.status,
        newValue: updated.status,
      })
    }
    if (patch.is_favorite !== undefined && patch.is_favorite !== previous.is_favorite) {
      changes.push({
        albumId: id,
        kind: 'favorite',
        oldValue: previous.is_favorite,
        newValue: updated.is_favorite,
      })
    }
    if (patch.review !== undefined && patch.review !== previous.review) {
      changes.push({
        albumId: id,
        kind: 'review',
        oldValue: previous.review ? 'written' : null,
        newValue: updated.review ? 'written' : null,
      })
    }
    if (patch.notes !== undefined && patch.notes !== previous.notes) {
      changes.push({
        albumId: id,
        kind: 'notes',
        oldValue: previous.notes ? 'written' : null,
        newValue: updated.notes ? 'written' : null,
      })
    }
    await recordAlbumEvents(username, changes).catch(() => {})
  }

  return updated
}

export async function deleteAlbum(username: string, id: string) {
  const [rows] = await asUser(username, [
    q(`delete from public.albums where id = $1 returning id`, [id]),
  ])
  return (rows as Record<string, unknown>[]).length > 0
}

export async function toggleFavorite(username: string, id: string, favorite: boolean) {
  const previous = await getAlbum(username, id)

  const [rows] = await asUser(username, [
    q(
      `update public.albums set is_favorite = $1, updated_at = now()
       where id = $2 returning ${ALBUM_COLUMNS}`,
      [favorite, id],
    ),
  ])
  const row = (rows as Record<string, unknown>[])[0]

  if (row && previous && previous.is_favorite !== favorite) {
    await recordAlbumEvents(username, [
      { albumId: id, kind: 'favorite', oldValue: previous.is_favorite, newValue: favorite },
    ]).catch(() => {})
  }

  return row ? mapAlbumRow(row) : null
}

export async function setAlbumStatus(username: string, id: string, status: AlbumStatus) {
  const previous = await getAlbum(username, id)

  const [rows] = await asUser(username, [
    q(
      `update public.albums set status = $1, updated_at = now()
       where id = $2 returning ${ALBUM_COLUMNS}`,
      [status, id],
    ),
  ])
  const row = (rows as Record<string, unknown>[])[0]

  if (row && previous && previous.status !== status) {
    await recordAlbumEvents(username, [
      { albumId: id, kind: 'status', oldValue: previous.status, newValue: status },
    ]).catch(() => {})
  }

  return row ? mapAlbumRow(row) : null
}

/* ------------------------------------------------------------------ */
/* Bulk operations                                                     */
/* ------------------------------------------------------------------ */

export type BulkOperation =
  | { type: 'status'; status: AlbumStatus }
  | { type: 'favorite'; favorite: boolean }
  | { type: 'delete' }

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Applies one operation to a set of albums in a single transaction. Ids are
 * validated up front (they arrive from a form) and RLS still scopes every
 * statement to the signed-in username, so a forged id matches nothing.
 */
export async function bulkUpdateAlbums(
  username: string,
  ids: string[],
  operation: BulkOperation,
): Promise<number> {
  const valid = [...new Set(ids.filter((id) => UUID_PATTERN.test(id)))]
  if (valid.length === 0) return 0

  if (operation.type === 'delete') {
    const [rows] = await asUser(username, [
      q(`delete from public.albums where id = any($1::uuid[]) returning id`, [valid]),
    ])
    return (rows as unknown[]).length
  }

  if (operation.type === 'status') {
    const [rows] = await asUser(username, [
      q(
        `update public.albums set status = $2, updated_at = now()
         where id = any($1::uuid[]) and status is distinct from $2
         returning id`,
        [valid, operation.status],
      ),
    ])
    return (rows as unknown[]).length
  }

  const [rows] = await asUser(username, [
    q(
      `update public.albums set is_favorite = $2, updated_at = now()
       where id = any($1::uuid[]) and is_favorite is distinct from $2
       returning id`,
      [valid, operation.favorite],
    ),
  ])
  return (rows as unknown[]).length
}

/* ------------------------------------------------------------------ */
/* Statistics                                                          */
/* ------------------------------------------------------------------ */

export type LibraryStats = {
  totalAlbums: number
  listenedAlbums: number
  ratedAlbums: number
  averageRating: number | null
  favoriteAlbums: number
  totalPlays: number
  uniqueArtists: number
  totalScrobbles: number
  genreCount: number
}

export async function getLibraryStats(username: string): Promise<LibraryStats> {
  const results = await asUser(username, [
    q(
      `select
         count(*)::int as total_albums,
         count(*) filter (where status = 'listened')::int as listened_albums,
         count(rating)::int as rated_albums,
         avg(rating)::numeric(4,2) as average_rating,
         count(*) filter (where is_favorite)::int as favorite_albums,
         coalesce(sum(played_count), 0)::int as total_plays,
         count(distinct lower(artist))::int as unique_artists,
         count(distinct lower(genre))::int as genre_count
       from public.albums`,
      [],
    ),
    q(`select count(*)::int as n from public.scrobbles`, []),
  ])

  const albumRow = results[0]?.[0] ?? {}
  const scrobbleRow = results[1]?.[0] ?? {}

  return {
    totalAlbums: toNumber(albumRow.total_albums) ?? 0,
    listenedAlbums: toNumber(albumRow.listened_albums) ?? 0,
    ratedAlbums: toNumber(albumRow.rated_albums) ?? 0,
    averageRating: toNumber(albumRow.average_rating),
    favoriteAlbums: toNumber(albumRow.favorite_albums) ?? 0,
    totalPlays: toNumber(albumRow.total_plays) ?? 0,
    uniqueArtists: toNumber(albumRow.unique_artists) ?? 0,
    genreCount: toNumber(albumRow.genre_count) ?? 0,
    totalScrobbles: toNumber(scrobbleRow.n) ?? 0,
  }
}

export async function getRatingDistribution(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select floor(rating)::int as bucket, count(*)::int as n
       from public.albums where rating is not null
       group by bucket order by bucket asc`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    bucket: toNumber(row.bucket) ?? 0,
    count: toNumber(row.n) ?? 0,
  }))
}
