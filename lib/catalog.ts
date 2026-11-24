import { asInstance, asUser, asUserOne, q } from '@/lib/db'

/**
 * SONORA CATALOG — the global pool of albums.
 *
 * This module is deliberately separate from `lib/albums` (My Library). The
 * catalog holds only an album's own facts: who made it, when, what it looks
 * like, and which roulette pool it belongs to. It has no user data and no
 * username — a rating or a review belongs to a person, not to an album.
 *
 * The catalog is written by the importer (scripts/), never from the app: the
 * RLS grant gives `sonora_app` SELECT only. A user browsing Discover can see
 * every album in the pool without owning any of it.
 */

export type CatalogAlbum = {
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
  created_at: string
  updated_at: string
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function mapCatalogRow(row: Record<string, unknown>): CatalogAlbum {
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
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

const CATALOG_COLUMNS = `
  id, mbid, artist_mbid, title, artist, year, category, genre, cover_url,
  release_type, track_count, duration_ms, created_at, updated_at
`

/** One catalog row. Readable by every signed-in identity, not just the owner. */
export async function getCatalogAlbum(username: string, id: string) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(`select ${CATALOG_COLUMNS} from public.albums where id = $1`, [id]),
  ])
  return row ? mapCatalogRow(row) : null
}

/**
 * Whether this user already owns the album. Read as a boolean alongside the
 * album so Album Details can show either "Add to Library" or "In Library"
 * without a second round trip.
 */
export async function isInLibrary(username: string, albumId: string) {
  const row = await asUserOne<{ n: number }>(username, [
    q(`select count(*)::int as n from public.library_albums where album_id = $1`, [
      albumId,
    ]),
  ])
  return (row?.n ?? 0) > 0
}

/** Ids of the albums the user owns, for marking search results in bulk. */
export async function libraryAlbumIds(username: string, ids: string[]) {
  if (ids.length === 0) return new Set<string>()
  const [rows] = await asUser(username, [
    q(`select album_id from public.library_albums where album_id = any($1::uuid[])`, [ids]),
  ])
  return new Set((rows as Record<string, unknown>[]).map((row) => String(row.album_id)))
}

export type CatalogBrowse = {
  search?: string
  category?: string
  genre?: string
  artist?: string
  yearFrom?: number
  yearTo?: number
  sort?: 'title' | 'artist' | 'year' | 'recent'
  limit?: number
  offset?: number
}

const SORT_SQL: Record<NonNullable<CatalogBrowse['sort']>, string> = {
  title: 'lower(a.title) asc',
  artist: 'lower(a.artist) asc, lower(a.title) asc',
  year: 'a.year desc nulls last, lower(a.title) asc',
  recent: 'a.created_at desc, lower(a.title) asc',
}

function buildBrowseWhere(filters: CatalogBrowse, params: unknown[]) {
  const clauses: string[] = []

  if (filters.search?.trim()) {
    params.push(`%${filters.search.trim()}%`)
    clauses.push(`(a.title ilike $${params.length} or a.artist ilike $${params.length})`)
  }
  if (filters.category) {
    params.push(filters.category)
    clauses.push(`lower(a.category) = lower($${params.length})`)
  }
  if (filters.genre) {
    params.push(filters.genre)
    clauses.push(`lower(a.genre) = lower($${params.length})`)
  }
  if (filters.artist?.trim()) {
    params.push(filters.artist.trim())
    clauses.push(`a.artist ilike $${params.length}`)
  }
  if (filters.yearFrom !== undefined) {
    params.push(filters.yearFrom)
    clauses.push(`a.year >= $${params.length}`)
  }
  if (filters.yearTo !== undefined) {
    params.push(filters.yearTo)
    clauses.push(`a.year <= $${params.length}`)
  }

  return clauses.length ? `where ${clauses.join(' and ')}` : ''
}

/** Browse the catalog. A left join marks which results the user already owns. */
export async function browseCatalog(username: string, filters: CatalogBrowse = {}) {
  const params: unknown[] = []
  const where = buildBrowseWhere(filters, params)
  const orderBy = SORT_SQL[filters.sort ?? 'title']
  const limit = Math.min(Math.max(filters.limit ?? 60, 1), 200)
  const offset = Math.max(filters.offset ?? 0, 0)
  params.push(limit, offset)

  const [rows] = await asUser(username, [
    q(
      `select ${CATALOG_COLUMNS.split(',')
        .map((column) => `a.${column.trim()}`)
        .join(', ')},
              exists(
                select 1 from public.library_albums l
                where l.album_id = a.id
              ) as in_library
       from public.albums a ${where}
       order by ${orderBy} limit $${params.length - 1} offset $${params.length}`,
      params,
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => ({
    ...mapCatalogRow(row),
    inLibrary: Boolean(row.in_library),
  }))
}

export async function countCatalog(username: string, filters: CatalogBrowse = {}) {
  const params: unknown[] = []
  const where = buildBrowseWhere(filters, params).replaceAll('a.', '')
  const row = await asUserOne<{ n: number }>(username, [
    q(`select count(*)::int as n from public.albums ${where}`, params),
  ])
  return row?.n ?? 0
}

/**
 * The draw pools present in the catalog, with their sizes. Today the roulette
 * knows two: Rock and Rap. This reads whatever the catalog actually holds, so
 * adding a third category later needs no code change here.
 */
export async function listCatalogCategories(username: string) {
  const [rows] = await asUser(username, [
    q(
      `select category, count(*)::int as albums
       from public.albums where category is not null and category <> ''
       group by category order by albums desc, category asc`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    category: String(row.category),
    albums: Number(row.albums ?? 0),
  }))
}

export async function listCatalogGenres(username: string, limit = 40) {
  const [rows] = await asUser(username, [
    q(
      `select genre, count(*)::int as albums
       from public.albums where genre is not null and genre <> ''
       group by genre order by albums desc, genre asc limit $1`,
      [limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    genre: String(row.genre),
    albums: Number(row.albums ?? 0),
  }))
}

/**
 * Catalog albums related to the given one: same artist first, then the same
 * descriptive genre. Deliberately reads the catalog, not the library — a user
 * on an album they have not added should still get real suggestions.
 */
export async function getSimilarCatalogAlbums(username: string, album: CatalogAlbum, limit = 8) {
  const [rows] = await asUser(username, [
    q(
      `select ${CATALOG_COLUMNS.split(',')
        .map((column) => `a.${column.trim()}`)
        .join(', ')},
              case when lower(a.artist) = lower($1) then 0 else 1 end as rank
       from public.albums a
       where a.id <> $2
         and (lower(a.artist) = lower($1)
              or ($3::text is not null and lower(a.genre) = lower($3)))
       order by rank asc, lower(a.artist) asc, lower(a.title) asc
       limit $4`,
      [album.artist, album.id, album.genre, limit],
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => mapCatalogRow(row))
}

/** How large the whole pool is — shown on the catalog overview, not on Home. */
export async function getCatalogSize(username: string) {
  const row = await asUserOne<{ n: number }>(username, [
    q(`select count(*)::int as n from public.albums`, []),
  ])
  return row?.n ?? 0
}

/** A small, artwork-only sample from the shared catalog for the public home. */
export async function getCatalogHighlights(limit = 4) {
  const [rows] = await asInstance([
    q(
      `select id, title, artist, year, cover_url
       from public.albums
       where cover_url is not null and cover_url <> ''
       order by updated_at desc, lower(artist), lower(title)
       limit $1`,
      [Math.min(Math.max(limit, 1), 8)],
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    artist: String(row.artist),
    year: toNumber(row.year),
    coverUrl: String(row.cover_url),
  }))
}

/**
 * Resolves a catalog album by MusicBrainz id, so a discovery result from an
 * external source can be matched to a pool entry instead of creating one.
 */
export async function findCatalogByMbid(username: string, mbid: string) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(`select ${CATALOG_COLUMNS} from public.albums where mbid = $1`, [mbid]),
  ])
  return row ? mapCatalogRow(row) : null
}

export async function findCatalogByArtistTitle(username: string, artist: string, title: string) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `select ${CATALOG_COLUMNS} from public.albums
       where lower(artist) = lower($1) and lower(title) = lower($2)`,
      [artist, title],
    ),
  ])
  return row ? mapCatalogRow(row) : null
}

/**
 * Resolves many external artist/title pairs in one database round trip.
 * Discover previously issued one query per candidate, making a single
 * recommendation page wait on a long sequence of Neon HTTP transactions.
 */
export async function findCatalogByArtistTitles(
  username: string,
  candidates: Array<{ artist: string; title: string }>,
) {
  if (candidates.length === 0) return new Map<number, CatalogAlbum>()

  const [rows] = await asUser(username, [
    q(
      `with requested as (
         select *
         from jsonb_to_recordset($1::jsonb) as item(
           position integer,
           artist text,
           title text
         )
       )
       select requested.position, a.*
       from requested
       join public.albums a
         on lower(btrim(a.artist)) = lower(btrim(requested.artist))
        and lower(btrim(a.title)) = lower(btrim(requested.title))
       order by requested.position`,
      [
        JSON.stringify(
          candidates.map((candidate, position) => ({
            position,
            artist: candidate.artist,
            title: candidate.title,
          })),
        ),
      ],
    ),
  ])

  const result = new Map<number, CatalogAlbum>()
  for (const row of rows as Record<string, unknown>[]) {
    const { position, ...albumRow } = row
    result.set(Number(position), mapCatalogRow(albumRow))
  }
  return result
}
