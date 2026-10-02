import { asUser, asUserOne, q } from '@/lib/db'
import { mapAlbumRow, type Album, type AlbumStatus } from '@/lib/albums'
import type { RouletteFilters } from '@/lib/preferences'

export type RouletteDraw = {
  id: string
  album: Album
  filters: RouletteFilters
  createdAt: string
}

export const ROULETTE_SCOPES = [
  'unlistened',
  'all',
  'unrated',
  'favorites',
  'genre',
  'artist',
  'year',
  'want_to_listen',
] as const

export const SCOPE_LABELS: Record<RouletteFilters['scope'] & string, string> = {
  unlistened: 'Nieprzesłuchane',
  all: 'Wszystkie albumy',
  unrated: 'Bez oceny',
  favorites: 'Ulubione',
  genre: 'Wg gatunku',
  artist: 'Wg wykonawcy',
  year: 'Wg roku',
  want_to_listen: 'Want to Listen',
}

function scopeClause(filters: RouletteFilters, params: unknown[]): string {
  switch (filters.scope) {
    case 'unlistened':
      return `status in ('want_to_listen', 'listening')`
    case 'unrated':
      return 'rating is null'
    case 'favorites':
      return 'is_favorite = true'
    case 'want_to_listen':
      return `status = 'want_to_listen'`
    case 'all':
    default:
      return 'true'
  }
}

function buildRouletteWhere(filters: RouletteFilters, excludeIds: string[], params: unknown[]) {
  const clauses = [scopeClause(filters, params)]

  if (filters.genre) {
    params.push(filters.genre)
    clauses.push(`lower(genre) = lower($${params.length})`)
  }
  if (filters.artist) {
    params.push(filters.artist)
    clauses.push(`lower(artist) = lower($${params.length})`)
  }
  if (filters.yearFrom !== undefined) {
    params.push(filters.yearFrom)
    clauses.push(`year >= $${params.length}`)
  }
  if (filters.yearTo !== undefined) {
    params.push(filters.yearTo)
    clauses.push(`year <= $${params.length}`)
  }
  if (excludeIds.length > 0) {
    params.push(excludeIds)
    clauses.push(`id <> all($${params.length}::uuid[])`)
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
    q(`select count(*)::int as n from public.albums ${where}`, params),
  ])
  return row?.n ?? 0
}

export async function getRecentDraws(username: string, limit = 10) {
  const [rows] = await asUser(username, [
    q(
      // Draw columns are aliased so they cannot collide with the album's own
      // `id` / `created_at` when both are selected into one row.
      `select d.id as draw_id, d.filters as draw_filters, d.created_at as drawn_at, a.*
       from public.roulette_draws d
       join public.albums a on a.id = d.album_id
       order by d.created_at desc limit $1`,
      [limit],
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.draw_id),
    album: mapAlbumRow(row),
    filters: (row.draw_filters as RouletteFilters) ?? {},
    createdAt: String(row.drawn_at),
  })) satisfies RouletteDraw[]
}

/**
 * Draws a random album, excluding the most recent draws so the same record is
 * not offered twice in a row, and records the draw so history survives reloads.
 */
export async function drawAlbum(
  username: string,
  filters: RouletteFilters,
  excludeRecent: number,
): Promise<{ album: Album | null; poolSize: number }> {
  const recent = await getRecentDraws(username, Math.max(excludeRecent, 0))
  const excludeIds = recent.map((draw) => draw.album.id)

  const poolSize = await countRoulettePool(username, filters, excludeIds)

  // If excluding the recent draws empties the pool, retry without exclusion
  // rather than telling the user there is nothing to draw.
  const fallback = poolSize === 0
  const effectiveExclude = fallback ? [] : excludeIds
  const effectivePool = fallback ? await countRoulettePool(username, filters) : poolSize

  if (effectivePool === 0) return { album: null, poolSize: 0 }

  const params: unknown[] = []
  const where = buildRouletteWhere(filters, effectiveExclude, params)

  const [rows] = await asUser(username, [
    q(
      `with picked as (
         select id from public.albums ${where} order by random() limit 1
       ), recorded as (
         insert into public.roulette_draws (username, album_id, filters)
         select $${params.length + 1}, id, $${params.length + 2}::jsonb from picked
         returning album_id
       )
       select a.* from public.albums a join recorded r on r.album_id = a.id`,
      [...params, username, JSON.stringify(filters)],
    ),
  ])

  const row = (rows as Record<string, unknown>[])[0]
  return { album: row ? mapAlbumRow(row) : null, poolSize: effectivePool }
}

export async function clearDrawHistory(username: string) {
  await asUser(username, [q(`delete from public.roulette_draws where username = $1`, [username])])
}

export function isAlbumStatus(value: string): value is AlbumStatus {
  return ['want_to_listen', 'listening', 'listened', 'abandoned'].includes(value)
}
