import { asUser, asUserOne, q } from '@/lib/db'
import { recordAlbumEvents, type AlbumEventChange } from '@/lib/album-events'

/**
 * MY LIBRARY — which catalog albums this user owns, plus everything they
 * personally decided about them.
 *
 * Every row here is a `(username, album_id)` pair, not an album copy. The
 * album's own facts (title, artist, cover, year, category) come from the
 * catalog through a join; the rating, status, review and notes live on the
 * membership row because they belong to a person.
 *
 * That split is why `Album` still looks like one flat record to the UI: the
 * pages never need to know which table a value came from.
 */

export const ALBUM_STATUSES = [
  'want_to_listen',
  'listening',
  'listened',
  'abandoned',
] as const

export type AlbumStatus = (typeof ALBUM_STATUSES)[number]

export const STATUS_LABELS: Record<AlbumStatus, string> = {
  want_to_listen: 'Do odsłuchania',
  listening: 'W trakcie',
  listened: 'Odsłuchane',
  abandoned: 'Porzucone',
}

/** One row of My Library: catalog facts joined with this user's own data. */
export type Album = {
  id: string
  mbid: string | null
  artist_mbid: string | null
  title: string
  artist: string
  year: number | null
  /** Roulette draw pool ("Rock", "Rap"). */
  category: string | null
  /** Descriptive only ("Grunge", "Hip-Hop") — never a draw pool. */
  genre: string | null
  cover_url: string | null
  release_type: string | null
  track_count: number | null
  duration_ms: number | null
  status: AlbumStatus
  status_manually_set: boolean
  rating: number | null
  rank_position: number | null
  is_favorite: boolean
  review: string | null
  notes: string | null
  played_count: number
  last_played_at: string | null
  /** When the user added this album to their own library. */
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

/**
 * The columns every read selects: catalog columns aliased into the flat shape,
 * followed by the membership columns. `a` is always the catalog, `l` the
 * user's membership row.
 */
const SELECT = `
  a.id, a.mbid, a.artist_mbid, a.title, a.artist, a.year, a.category, a.genre,
  a.cover_url, a.release_type, a.track_count, a.duration_ms,
  l.status, l.status_manually_set, l.rating, l.rank_position, l.is_favorite, l.review, l.notes,
  l.played_count, l.last_played_at, l.created_at, l.updated_at
`

const FROM = `
  from public.library_albums l
  join public.albums a on a.id = l.album_id
`

/** A scrobble can be linked by id already or await the next catalog match. */
export const HAS_ALBUM_SCROBBLE = `exists (
  select 1 from public.scrobbles s
  where s.album_id = a.id
     or (s.album_id is null and s.album is not null
         and lower(s.artist) = lower(a.artist)
         and lower(s.album) = lower(a.title))
)`

/**
 * The same flat shape, but for reads that start in the *catalog* and only
 * optionally join the user's membership (roulette draws, collection items,
 * similar albums). The membership side is a LEFT JOIN, so the row still exists
 * for an album the user does not own — `mapAlbumRow` then reports neutral
 * values instead of `undefined`, which is what used to leak into the UI as an
 * empty status label.
 */
export const CATALOG_SELECT = `
  a.id, a.mbid, a.artist_mbid, a.title, a.artist, a.year, a.category, a.genre,
  a.cover_url, a.release_type, a.track_count, a.duration_ms,
  l.status, l.status_manually_set, l.rating, l.rank_position, l.is_favorite, l.review, l.notes,
  l.played_count, l.last_played_at, l.created_at, l.updated_at
`

/** Joins the user's membership onto a catalog query, without dropping rows. */
export const MEMBERSHIP_JOIN = `
  left join public.library_albums l
    on l.album_id = a.id and l.username = current_setting('app.username', true)
`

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
    // A catalog row read without a membership (a roulette draw on an album the
    // user does not own) has no status at all. Falling back to the column
    // default keeps the type honest instead of rendering `undefined`.
    status: (row.status as AlbumStatus | null | undefined) ?? 'want_to_listen',
    status_manually_set: Boolean(row.status_manually_set),
    rating: toNumber(row.rating),
    rank_position: toNumber(row.rank_position),
    is_favorite: Boolean(row.is_favorite),
    review: (row.review as string) ?? null,
    notes: (row.notes as string) ?? null,
    played_count: toNumber(row.played_count) ?? 0,
    last_played_at: (row.last_played_at as string) ?? null,
    created_at: String(row.created_at ?? row.album_created_at ?? ''),
    updated_at: String(row.updated_at ?? row.created_at ?? ''),
  }
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

const SORT_SQL: Record<NonNullable<AlbumFilters['sort']>, string> = {
  recent: 'l.created_at desc',
  title: 'lower(a.title) asc',
  artist: 'lower(a.artist) asc, lower(a.title) asc',
  // NULLS LAST keeps unrated albums at the bottom instead of the top.
  rating: 'l.rating desc nulls last, lower(a.title) asc',
  plays: 'l.played_count desc, lower(a.title) asc',
  rank: 'l.rank_position asc nulls last, lower(a.title) asc',
  last_played: 'l.last_played_at desc nulls last, lower(a.title) asc',
  // Most recently rated first; unrated albums sink to the bottom.
  rated: 'l.updated_at desc, l.rating desc nulls last',
}

function buildWhere(filters: AlbumFilters, params: unknown[]) {
  const clauses: string[] = []

  if (filters.search?.trim()) {
    params.push(`%${filters.search.trim()}%`)
    // $n is reused for both columns, so only one parameter is pushed.
    clauses.push(`(a.title ilike $${params.length} or a.artist ilike $${params.length})`)
  }

  if (filters.statuses?.length) {
    params.push(filters.statuses)
    clauses.push(`l.status = any($${params.length}::text[])`)
  }

  if (filters.category) {
    params.push(filters.category)
    clauses.push(`lower(a.category) = lower($${params.length})`)
  }

  if (filters.genre) {
    params.push(filters.genre)
    clauses.push(`lower(a.genre) = lower($${params.length})`)
  }

  if (filters.yearFrom !== undefined) {
    params.push(filters.yearFrom)
    clauses.push(`a.year >= $${params.length}`)
  }

  if (filters.yearTo !== undefined) {
    params.push(filters.yearTo)
    clauses.push(`a.year <= $${params.length}`)
  }

  if (filters.ratingMin !== undefined) {
    params.push(filters.ratingMin)
    clauses.push(`l.rating >= $${params.length}`)
  }

  if (filters.ratingMax !== undefined) {
    params.push(filters.ratingMax)
    clauses.push(`l.rating <= $${params.length}`)
  }

  if (filters.artist?.trim()) {
    params.push(filters.artist.trim())
    clauses.push(`a.artist ilike $${params.length}`)
  }

  if (filters.favoritesOnly) clauses.push('l.is_favorite = true')
  if (filters.unratedOnly) clauses.push('l.rating is null')
  if (filters.hasReview) clauses.push(`l.review is not null and l.review <> ''`)
  if (filters.noReview) clauses.push(`(l.review is null or l.review = '')`)
  if (filters.playedOnce) clauses.push('l.played_count = 1')
  if (filters.unplayedOnly) {
    clauses.push(`l.played_count = 0 and l.status <> 'listened' and not ${HAS_ALBUM_SCROBBLE}`)
  }
  /*
   * "Played" is a fact with two sources, and both count: a Last.fm scrobble,
   * or the user marking the album themselves. A scrobble records at least one
   * track, not a complete album listen; the UI labels that distinction.
   */
  if (filters.playedAny) {
    clauses.push(`(l.played_count > 0 or l.status = 'listened' or ${HAS_ALBUM_SCROBBLE})`)
  }

  return clauses.length ? `where ${clauses.join(' and ')}` : ''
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
  /** Played at all: a Last.fm scrobble, or marked `listened` by the user. */
  playedAny?: boolean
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

export async function listAlbums(username: string, filters: AlbumFilters = {}) {
  const params: unknown[] = []
  const where = buildWhere(filters, params)
  const orderBy = SORT_SQL[filters.sort ?? 'recent']
  const limit = Math.min(Math.max(filters.limit ?? 60, 1), 200)
  const offset = Math.max(filters.offset ?? 0, 0)
  params.push(limit, offset)

  const [rows] = await asUser(username, [
    q(`select ${SELECT} ${FROM} ${where}
       order by ${orderBy} limit $${params.length - 1} offset $${params.length}`, params),
  ])

  return (rows as Record<string, unknown>[]).map(mapAlbumRow)
}

export async function countAlbums(username: string, filters: AlbumFilters = {}) {
  const params: unknown[] = []
  const where = buildWhere(filters, params)
  const row = await asUserOne<{ n: number }>(username, [
    q(`select count(*)::int as n ${FROM} ${where}`, params),
  ])
  return row?.n ?? 0
}

/**
 * Every matching album of My Library, read page by page.
 *
 * `listAlbums` caps a single page at 200 rows, so any caller that needs "all of
 * it" — an export, a picker — has to walk the pages itself. Doing it here keeps
 * the silent-truncation bug from coming back.
 */
export async function listAllAlbums(username: string, filters: AlbumFilters = {}) {
  const pageSize = 200
  const albums: Album[] = []
  let offset = 0

  for (;;) {
    const page = await listAlbums(username, { ...filters, limit: pageSize, offset })
    albums.push(...page)
    if (page.length < pageSize) break
    offset += pageSize
  }

  return albums
}

/** One album of My Library. Null when it exists in the catalog but not here. */
export async function getAlbum(username: string, id: string) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(`select ${SELECT} ${FROM} where a.id = $1`, [id]),
  ])
  return row ? mapAlbumRow(row) : null
}

/**
 * Every catalog album this user owns, as a plain `artist::title` → id map.
 *
 * Import needs this to recognise a duplicate, and it deliberately has no
 * limit: reading only the first page of the library used to make rows beyond
 * it look "new" and re-add an album the user already had.
 */
export async function libraryAlbumIndex(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select lower(a.artist) || '::' || lower(a.title) as key, a.id, a.title
       ${FROM}`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    key: String(row.key),
    id: String(row.id),
    title: String(row.title),
  }))
}

export async function replaceAlbumTracks(
  username: string,
  albumId: string,
  tracks: Array<{ position: number; title: string; durationMs: number | null }>,
) {
  const statements = [
    q(
      `delete from public.album_tracks
       where username = $1 and album_id = $2`,
      [username, albumId],
    ),
  ]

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

/* ------------------------------------------------------------------ */
/* Membership                                                          */
/* ------------------------------------------------------------------ */

/**
 * Adds a catalog album to My Library. This is an assignment, never a copy:
 * the album row in the catalog is left exactly as it is, so two users owning
 * the same album share one record.
 *
 * Returns the joined album on success and null when the id is not in the
 * catalog — the album has to exist in the pool before it can be owned.
 */
export async function addToLibrary(
  username: string,
  albumId: string,
  status: AlbumStatus = 'want_to_listen',
  statusManuallySet = false,
) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `insert into public.library_albums (username, album_id, status, status_manually_set)
       select $1, a.id, $3, $4 from public.albums a where a.id = $2
       on conflict (username, album_id) do nothing
       returning album_id`,
      [username, albumId, status, statusManuallySet],
    ),
  ])

  if (!row) return null

  const album = await getAlbum(username, albumId)
  if (album) {
    // The journey timeline starts when the album enters the user's library.
    await recordAlbumEvents(username, [
      { albumId: album.id, kind: 'created', newValue: album.title },
    ]).catch(() => {})
  }
  return album
}

/**
 * Removes the album from My Library. The catalog row is deliberately left
 * alone: it belongs to SONORA, not to this user, and another member of the
 * pool still has it.
 *
 * The removal is a user decision like any other, so it is written to the
 * journey timeline — the album keeps its catalog identity, which is what lets
 * the history still name it after the membership is gone.
 */
export async function removeFromLibrary(username: string, id: string) {
  const [rows] = await asUser(username, [
    q(
      `delete from public.library_albums l
       using public.albums a
       where l.album_id = $1 and a.id = l.album_id
       returning l.album_id, a.title`,
      [id],
    ),
  ])

  const removed = rows as Record<string, unknown>[]
  if (removed.length === 0) return false

  await recordAlbumEvents(username, [
    {
      albumId: id,
      kind: 'removed',
      oldValue: String(removed[0].title ?? ''),
      newValue: null,
    },
  ]).catch(() => {})

  return true
}

/** Flips membership: add when absent, remove when present. */
export async function toggleLibrary(username: string, id: string) {
  const owned = await asUserOne<{ n: number }>(username, [
    q(`select count(*)::int as n from public.library_albums where album_id = $1`, [id]),
  ])
  if ((owned?.n ?? 0) > 0) {
    await removeFromLibrary(username, id)
    return { inLibrary: false, album: null }
  }
  const album = await addToLibrary(username, id)
  return { inLibrary: album !== null, album }
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

/**
 * Applies a patch to this user's membership row. Album facts are never touched
 * here — they belong to the catalog and are changed only by the importer.
 */
export async function updateAlbum(
  username: string,
  id: string,
  patch: Partial<{
    status: AlbumStatus
    rating: number | null
    rank_position: number | null
    is_favorite: boolean
    review: string | null
    notes: string | null
    played_count: number
    last_played_at: string | null
  }>,
) {
  const columns: Record<string, unknown> = {
    status: patch.status,
    status_manually_set: patch.status !== undefined ? true : undefined,
    rating: patch.rating,
    rank_position: patch.rank_position,
    is_favorite: patch.is_favorite,
    review: patch.review,
    notes: patch.notes,
    played_count: patch.played_count,
    last_played_at: patch.last_played_at,
  }

  const assignments: string[] = []
  const params: unknown[] = []

  for (const [column, value] of Object.entries(columns)) {
    if (value === undefined) continue
    params.push(value)
    assignments.push(`${column} = $${params.length}`)
  }

  if (assignments.length === 0) return getAlbum(username, id)

  // Snapshot first so every user-owned change can be logged to the journey
  // with its previous value.
  const previous = await getAlbum(username, id)

  params.push(id)
  const [rows] = await asUser(username, [
    q(
      `update public.library_albums set ${assignments.join(', ')}, updated_at = now()
       where album_id = $${params.length} returning album_id`,
      params,
    ),
  ])

  if (!(rows as unknown[]).length) return null
  const updated = await getAlbum(username, id)
  if (!updated) return null

  if (previous) {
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

/** Convenience wrapper: the membership row is the only thing deleted. */
export async function deleteAlbum(username: string, id: string) {
  return removeFromLibrary(username, id)
}

export async function toggleFavorite(username: string, id: string, favorite: boolean) {
  return updateAlbum(username, id, { is_favorite: favorite })
}

export async function setAlbumStatus(username: string, id: string, status: AlbumStatus) {
  return updateAlbum(username, id, { status })
}

/* ------------------------------------------------------------------ */
/* Ranking                                                             */
/* ------------------------------------------------------------------ */

/**
 * Manual ranking, independent from the numeric rating. Only albums that
 * already have a position take part, and the swap is computed in SQL so two
 * consecutive moves cannot interleave.
 */
export async function reorderAlbum(username: string, id: string, direction: 'up' | 'down') {
  const [rows] = await asUser(username, [
    q(
      `with ordered as (
         select album_id,
                row_number() over (
                  order by rank_position asc nulls last, a.title asc
                ) as rn
         from public.library_albums l
         join public.albums a on a.id = l.album_id
         where rank_position is not null
       ),
       target as (
         select rn, lead(rn) over (order by rn) as next_rn,
                     lag(rn) over (order by rn) as prev_rn
         from ordered where album_id = $1
       ),
       swapped as (
         select
           case when $2 = 'up' then prev_rn else next_rn end as other_rn,
           rn as own_rn
         from target
       )
       update public.library_albums l
       set rank_position = case when s.other_rn is null then null else s.rn end,
           updated_at = now()
       from swapped s
       where l.username = $3
         and l.rank_position is not null
         and l.album_id in (
           select o.album_id from ordered o
           where o.rn in (s.own_rn, s.other_rn)
         )
       returning l.album_id, l.rank_position`,
      [id, direction, username],
    ),
  ])

  // Two rows moved means a swap happened; one row means we were already at
  // the edge and only the numbering was refreshed.
  return (rows as unknown[]).length > 1
}

/**
 * Assigns ranking positions to albums that do not have one yet.
 *
 * The seed order is deliberately *not* the rating: a manual ranking is the
 * user's own sequence, so it starts from the order the albums were added and
 * the user moves entries himself from there.
 */
export async function seedRankPositions(username: string) {
  await asUser(username, [
    q(
      `update public.library_albums l set rank_position = sub.rn, updated_at = now()
       from (
         select l2.album_id,
                row_number() over (order by l2.created_at asc, a2.title asc) as rn
         from public.library_albums l2
         join public.albums a2 on a2.id = l2.album_id
         where l2.rank_position is null
       ) sub
       where l.album_id = sub.album_id`,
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

/* ------------------------------------------------------------------ */
/* Library groupings                                                   */
/* ------------------------------------------------------------------ */

/** Descriptive genres inside the user's own library. */
export async function listGenres(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select a.genre, count(*)::int as n
       ${FROM} where a.genre is not null
       group by a.genre order by n desc, a.genre asc`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    genre: String(row.genre),
    count: toNumber(row.n) ?? 0,
  }))
}

/* ------------------------------------------------------------------ */
/* PANEL 2 — everything not played yet, which is the roulette pool    */
/*                                                                     */
/* The catalog is mostly unheard: it was imported as a backlog, so     */
/* "not played" is far bigger than "not owned". The two are different  */
/* questions and were being answered by the same column, which left     */
/* the default roulette scope pointing at an empty set.                 */
/* ------------------------------------------------------------------ */

/**
 * The albums this user has not played yet, catalog-wide.
 *
 * Membership is joined in rather than required, because the pool is the
 * catalog: an album the user never added still belongs here, and the row it
 * produces is how the panel offers "Add to collection". Played means a
 * scrobble or a manual `listened`, exactly as in the played panel, so an
 * album moves between the two panels and never appears in both.
 */
const UNPLAYED_CLAUSE = `not (
  l.played_count > 0 or l.status = 'listened'
  or ${HAS_ALBUM_SCROBBLE}
)`

function buildUnplayedWhere(filters: AlbumFilters, params: unknown[]) {
  const clauses = [UNPLAYED_CLAUSE]

  if (filters.search?.trim()) {
    params.push(`%${filters.search.trim()}%`)
    clauses.push(`(a.title ilike $${params.length} or a.artist ilike $${params.length})`)
  }
  if (filters.artist?.trim()) {
    params.push(filters.artist.trim())
    clauses.push(`a.artist ilike $${params.length}`)
  }
  if (filters.genre) {
    params.push(filters.genre)
    clauses.push(`lower(a.genre) = lower($${params.length})`)
  }
  if (filters.category) {
    params.push(filters.category)
    clauses.push(`lower(a.category) = lower($${params.length})`)
  }
  if (filters.yearFrom !== undefined) {
    params.push(filters.yearFrom)
    clauses.push(`a.year >= $${params.length}`)
  }
  if (filters.yearTo !== undefined) {
    params.push(filters.yearTo)
    clauses.push(`a.year <= $${params.length}`)
  }

  return `where ${clauses.join(' and ')}`
}

const UNPLAYED_ORDER: Record<string, string> = {
  recent: 'l.created_at desc nulls last, a.artist asc, a.title asc',
  title: 'a.title asc',
  artist: 'a.artist asc, a.title asc',
  year: 'a.year desc nulls last, a.artist asc',
}

export async function listUnplayedAlbums(username: string, filters: AlbumFilters = {}) {
  const params: unknown[] = []
  const where = buildUnplayedWhere(filters, params)
  const order = UNPLAYED_ORDER[filters.sort ?? 'recent'] ?? UNPLAYED_ORDER.recent

  const [rows] = await asUser(username, [
    q(
      `select ${CATALOG_SELECT}
       from public.albums a
       ${MEMBERSHIP_JOIN}
       ${where}
       order by ${order}
       ${filters.limit !== undefined ? `limit $${params.push(filters.limit)}` : ''}
       ${filters.offset !== undefined ? `offset $${params.push(filters.offset)}` : ''}`,
      params,
    ),
  ])

  return (rows as Record<string, unknown>[]).map(mapAlbumRow)
}

export async function countUnplayedAlbums(username: string, filters: AlbumFilters = {}) {
  const params: unknown[] = []
  const row = await asUserOne<{ n: number }>(username, [
    q(
      `select count(*)::int as n
       from public.albums a
       ${MEMBERSHIP_JOIN}
       ${buildUnplayedWhere(filters, params)}`,
      params,
    ),
  ])
  return row?.n ?? 0
}

/** Genres still waiting in the pool, for the panel's filter row. */
export async function listUnplayedGenres(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select a.genre, count(*)::int as n
       from public.albums a
       ${MEMBERSHIP_JOIN}
       ${UNPLAYED_CLAUSE ? `where a.genre is not null and ${UNPLAYED_CLAUSE}` : ''}
       group by a.genre order by n desc, a.genre asc`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    genre: String(row.genre),
    count: toNumber(row.n) ?? 0,
  }))
}

/**
 * Draw pools the user actually owns, for filtering My Library. The catalog's
 * own category list lives in `lib/catalog` — this is only the personal subset.
 */
export async function listCategories(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select a.category, count(*)::int as n
       ${FROM} where a.category is not null
       group by a.category order by n desc, a.category asc`,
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
      `select a.artist, count(*)::int as albums,
              coalesce(avg(l.rating), 0)::numeric(4,2) as avg_rating,
              coalesce(sum(l.played_count), 0)::int as plays
       ${FROM} group by a.artist order by albums desc, lower(a.artist) asc`,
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
/* Bulk operations                                                     */
/* ------------------------------------------------------------------ */

export type BulkOperation =
  | { type: 'status'; status: AlbumStatus }
  | { type: 'favorite'; favorite: boolean }
  /** `null` clears the rating, so "clear every rating" is one operation. */
  | { type: 'rating'; rating: number | null }
  | { type: 'remove' }

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type PreviousValue = {
  albumId: string
  title: string
  status: string | null
  rating: number | null
  isFavorite: boolean
}

/** Current values of the affected albums, so every bulk change can be logged. */
async function readPrevious(username: string, ids: string[]) {
  const [rows] = await asUser(username, [
    q(
      `select l.album_id, a.title, l.status,
              case when l.rating is null then null else l.rating::float8 end as rating,
              l.is_favorite
       from public.library_albums l
       join public.albums a on a.id = l.album_id
       where l.album_id = any($1::uuid[])`,
      [ids],
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => ({
    albumId: String(row.album_id),
    title: String(row.title),
    status: (row.status as string | null) ?? null,
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    isFavorite: Boolean(row.is_favorite),
  })) satisfies PreviousValue[]
}

/**
 * Applies one operation to a set of albums in a single transaction. Ids are
 * validated up front (they arrive from a form) and RLS still scopes every
 * statement to the signed-in username, so a forged id matches nothing.
 *
 * Every change the user made is appended to the journey timeline with its
 * previous value, exactly as the single-album path does. A bulk operation that
 * changed nothing (every row already had the value) records no event, so the
 * history never claims a change that did not happen.
 */
export async function bulkUpdateAlbums(
  username: string,
  ids: string[],
  operation: BulkOperation,
): Promise<number> {
  const valid = [...new Set(ids.filter((id) => UUID_PATTERN.test(id)))]
  if (valid.length === 0) return 0

  if (operation.type === 'remove') {
    const [rows] = await asUser(username, [
      q(
        `delete from public.library_albums l
         using public.albums a
         where l.album_id = any($1::uuid[]) and a.id = l.album_id
         returning l.album_id, a.title`,
        [valid],
      ),
    ])

    const removed = rows as Record<string, unknown>[]
    await recordAlbumEvents(
      username,
      removed.map((row) => ({
        albumId: String(row.album_id),
        kind: 'removed',
        oldValue: String(row.title ?? ''),
        newValue: null,
      })),
    ).catch(() => {})

    return removed.length
  }

  const previous = await readPrevious(username, valid)

  if (operation.type === 'status') {
    const [rows] = await asUser(username, [
      q(
        `update public.library_albums set status = $2, status_manually_set = true, updated_at = now()
         where album_id = any($1::uuid[])
           and (status is distinct from $2 or not status_manually_set)
         returning album_id`,
        [valid, operation.status],
      ),
    ])
    const changed = new Set((rows as Record<string, unknown>[]).map((row) => String(row.album_id)))
    await recordAlbumEvents(
      username,
      previous
        .filter((entry) => changed.has(entry.albumId) && entry.status !== operation.status)
        .map((entry) => ({
          albumId: entry.albumId,
          kind: 'status' as const,
          oldValue: entry.status,
          newValue: operation.status,
        })),
    ).catch(() => {})
    return changed.size
  }

  if (operation.type === 'rating') {
    const [rows] = await asUser(username, [
      q(
        `update public.library_albums set rating = $2::numeric(3,1), updated_at = now()
         where album_id = any($1::uuid[]) and rating is distinct from $2::numeric(3,1)
         returning album_id`,
        [valid, operation.rating],
      ),
    ])
    const changed = new Set((rows as Record<string, unknown>[]).map((row) => String(row.album_id)))
    await recordAlbumEvents(
      username,
      previous
        .filter((entry) => changed.has(entry.albumId) && entry.rating !== operation.rating)
        .map((entry) => ({
          albumId: entry.albumId,
          kind: 'rating' as const,
          oldValue: entry.rating,
          newValue: operation.rating,
        })),
    ).catch(() => {})
    return changed.size
  }

  const [rows] = await asUser(username, [
    q(
      `update public.library_albums set is_favorite = $2, updated_at = now()
       where album_id = any($1::uuid[]) and is_favorite is distinct from $2
       returning album_id`,
      [valid, operation.favorite],
    ),
  ])
  const changed = new Set((rows as Record<string, unknown>[]).map((row) => String(row.album_id)))
  await recordAlbumEvents(
    username,
    previous
      .filter((entry) => changed.has(entry.albumId) && entry.isFavorite !== operation.favorite)
      .map((entry) => ({
        albumId: entry.albumId,
        kind: 'favorite' as const,
        oldValue: entry.isFavorite,
        newValue: operation.favorite,
      })),
  ).catch(() => {})
  return changed.size
}

/* ------------------------------------------------------------------ */
/* Library statistics                                                  */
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

/**
 * Counts the user's own library only. The catalog's size is a different number
 * for a different purpose and is read from `lib/catalog` — mixing the two here
 * is exactly the confusion this split exists to prevent.
 */
export async function getLibraryStats(
  username: string,
  options: { includeScrobbles?: boolean } = {},
): Promise<LibraryStats> {
  const queries = [
    q(
      `select
         count(*)::int as total_albums,
         count(*) filter (where l.status = 'listened')::int as listened_albums,
         count(l.rating)::int as rated_albums,
         avg(l.rating)::numeric(4,2) as average_rating,
         count(*) filter (where l.is_favorite)::int as favorite_albums,
         coalesce(sum(l.played_count), 0)::int as total_plays,
         count(distinct lower(a.artist))::int as unique_artists,
         count(distinct lower(a.genre))::int as genre_count
       ${FROM}`,
      [],
    ),
  ]

  // The statistics page supplies the authoritative scrobble count from the
  // Last.fm API. Avoid a second, potentially incomplete local mirror query.
  if (options.includeScrobbles !== false) {
    queries.push(q(`select count(*)::int as n from public.scrobbles`, []))
  }

  const results = await asUser(username, queries)
  const albumRow = results[0]?.[0] ?? {}
  const scrobbleRow: Record<string, unknown> =
    options.includeScrobbles === false ? {} : (results[1]?.[0] ?? {})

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
      `select floor(l.rating)::int as bucket, count(*)::int as n
       ${FROM} where l.rating is not null
       group by bucket order by bucket asc`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    bucket: toNumber(row.bucket) ?? 0,
    count: toNumber(row.n) ?? 0,
  }))
}
