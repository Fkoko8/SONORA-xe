import { asUser, asUserOne, q } from '@/lib/db'
import {
  CATALOG_SELECT,
  HAS_ALBUM_SCROBBLE,
  MEMBERSHIP_JOIN,
  mapAlbumRow,
  type AlbumStatus,
} from '@/lib/albums'
import type { RouletteFilters } from '@/lib/preferences'

/**
 * ROULETTE — a random pick from the SONORA CATALOG, filtered by category.
 *
 * The pool is the catalog, not My Library: the whole point is to be offered an
 * album you do not own yet. A draw reports whether the album is already in your
 * library so the UI can offer "Add to Library" without a second lookup.
 *
 * Category is the draw pool ("Rock", "Rap") and genre is only a descriptive
 * label, so a genre never becomes a pool of its own.
 */

export type RouletteDraw = {
  id: string
  album: ReturnType<typeof mapAlbumRow>
  /** Whether the drawn album is already in this user's My Library. */
  inLibrary: boolean
  filters: RouletteFilters
  createdAt: string
}

/**
 * Build the catalog query. `inLibrary` is resolved with a subquery rather than
 * a join so the draw stays a single statement over `albums` alone.
 *
 * The scope decides *which part of the catalog* is in play. Because the pool is
 * the catalog and not My Library, the scopes that used to mean "my library,
 * filtered" now mean the catalog narrowed by this user's membership:
 * `unlistened` is what the user does not own, `favorites` / `unrated` /
 * `want_to_listen` are their own albums meeting that state. `unplayed` also
 * excludes matching Last.fm scrobbles before they have been linked to a catalog
 * row. `category`,
 * `artist` and `year` are plain modes and add no membership clause.
 */
function buildRouletteWhere(filters: RouletteFilters, excludeIds: string[], params: unknown[]) {
  const clauses: string[] = ['true']

  if (filters.category) {
    params.push(filters.category)
    clauses.push(`lower(a.category) = lower($${params.length})`)
  }
  if (filters.artist) {
    params.push(filters.artist)
    clauses.push(`lower(a.artist) = lower($${params.length})`)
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

  // Membership-dependent scopes. The catalog is global, so each of these is a
  // statement about the relation between the album and *this* user's library.
  const owned = `exists (
    select 1 from public.library_albums l where l.album_id = a.id
  )`
  switch (filters.scope) {
    case 'unplayed':
      // The pool the draw is for: what the user has not heard yet, whether it
      // is in their collection or not. Playing an album takes it out of the
      // pool, so the roulette cannot offer the same record twice.
      clauses.push(`not (
        exists (
          select 1 from public.library_albums l
          where l.album_id = a.id and (l.played_count > 0 or l.status = 'listened')
        )
        or ${HAS_ALBUM_SCROBBLE}
      )`)
      break
    case 'unlistened':
      clauses.push(`not ${owned}`)
      break
    case 'unrated':
      clauses.push(
        `${owned} and exists (
          select 1 from public.library_albums l where l.album_id = a.id and l.rating is null
        )`,
      )
      break
    case 'favorites':
      clauses.push(
        `${owned} and exists (
          select 1 from public.library_albums l where l.album_id = a.id and l.is_favorite
        )`,
      )
      break
    case 'want_to_listen':
      clauses.push(
        `${owned} and exists (
          select 1 from public.library_albums l
          where l.album_id = a.id and l.status = 'want_to_listen'
        )`,
      )
      break
    default:
      // 'all' and the mode selectors take the whole catalog.
      break
  }

  if (excludeIds.length > 0) {
    params.push(excludeIds)
    clauses.push(`a.id <> all($${params.length}::uuid[])`)
  }

  return `where ${clauses.join(' and ')}`
}

export async function countRoulettePool(
  username: string,
  filters: RouletteFilters,
  excludeIds: string[] = [],
) {
  const params: unknown[] = []
  const where = buildRouletteWhere(filters, excludeIds, params)
  const row = await asUserOne<{ n: number }>(username, [
    q(`select count(*)::int as n from public.albums a ${where}`, params),
  ])
  return row?.n ?? 0
}

export async function getRecentDraws(username: string, limit = 10) {
  const [rows] = await asUser(username, [
    q(
      // Draw columns are aliased so they cannot collide with the album's own
      // `id` / `created_at` when both are selected into one row. The user's
      // membership is joined in so a drawn album carries its real status and
      // rating instead of an empty one.
      `select d.id as draw_id, d.filters as draw_filters, d.created_at as drawn_at,
              ${CATALOG_SELECT}
       from public.roulette_draws d
       join public.albums a on a.id = d.album_id
       ${MEMBERSHIP_JOIN}
       order by d.created_at desc limit $1`,
      [limit],
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.draw_id),
    album: mapAlbumRow(row),
    inLibrary: row.status !== null && row.status !== undefined,
    filters: (row.draw_filters as RouletteFilters) ?? {},
    createdAt: String(row.drawn_at),
  })) satisfies RouletteDraw[]
}

/**
 * Draws a random catalog album, excluding the most recent draws so the same
 * record is not offered twice in a row, and records the draw so history
 * survives reloads.
 */
export async function drawAlbum(
  username: string,
  filters: RouletteFilters,
  excludeRecent: number,
): Promise<{ album: ReturnType<typeof mapAlbumRow> | null; inLibrary: boolean; poolSize: number }> {
  const recent = await getRecentDraws(username, Math.max(excludeRecent, 0))
  const excludeIds = recent.map((draw) => draw.album.id)

  const poolSize = await countRoulettePool(username, filters, excludeIds)

  // If excluding the recent draws empties the pool, retry without exclusion
  // rather than telling the user there is nothing to draw.
  const fallback = poolSize === 0
  const effectiveExclude = fallback ? [] : excludeIds
  const effectivePool = fallback ? await countRoulettePool(username, filters) : poolSize

  if (effectivePool === 0) return { album: null, inLibrary: false, poolSize: 0 }

  const params: unknown[] = []
  const where = buildRouletteWhere(filters, effectiveExclude, params)

  const [rows] = await asUser(username, [
    q(
      `with picked as (
         select a.id from public.albums a ${where} order by random() limit 1
       ), recorded as (
         insert into public.roulette_draws (username, album_id, filters)
         select $${params.length + 1}, id, $${params.length + 2}::jsonb from picked
         returning album_id
       )
       select ${CATALOG_SELECT}
       from public.albums a
       join recorded r on r.album_id = a.id
       ${MEMBERSHIP_JOIN}`,
      [...params, username, JSON.stringify(filters)],
    ),
  ])

  const row = (rows as Record<string, unknown>[])[0]
  return {
    album: row ? mapAlbumRow(row) : null,
    inLibrary: Boolean(row) && row!.status !== null && row!.status !== undefined,
    poolSize: effectivePool,
  }
}

export async function clearDrawHistory(username: string) {
  await asUser(username, [q(`delete from public.roulette_draws where username = $1`, [username])])
}

export function isAlbumStatus(value: string): value is AlbumStatus {
  return ['want_to_listen', 'listening', 'listened', 'abandoned'].includes(value)
}
