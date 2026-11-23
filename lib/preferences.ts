import { asUser, asUserOne, q } from '@/lib/db'
import type { AlbumStatus } from '@/lib/albums'

/**
 * The roulette draws from the SONORA CATALOG, so a "scope" narrows that pool.
 *
 * `category`, `artist` and `year` are plain modes — they pick which extra
 * filter the form shows and add no membership clause of their own. The rest
 * describe the relation between a catalog album and My Library. `genre` is
 * deliberately absent: a descriptive tag would silently become a draw pool.
 */
export const ROULETTE_SCOPES = [
  'unplayed',
  'unlistened',
  'all',
  'unrated',
  'favorites',
  'category',
  'artist',
  'year',
  'want_to_listen',
] as const

export type RouletteScope = (typeof ROULETTE_SCOPES)[number]

export const SCOPE_LABELS: Record<RouletteScope, string> = {
  all: 'Cały katalog',
  unplayed: 'Czego jeszcze nie odsłuchałeś',
  unlistened: 'Nie w Twojej bibliotece',
  unrated: 'W bibliotece, bez oceny',
  favorites: 'Ulubione',
  category: 'Wg kategorii',
  artist: 'Wg wykonawcy',
  year: 'Wg roku',
  want_to_listen: 'Do odsłuchania',
}

export type RouletteFilters = {
  scope?: RouletteScope
  category?: string
  artist?: string
  /** Descriptive genre filter that narrows any scope — never its own pool. */
  genre?: string
  yearFrom?: number
  yearTo?: number
}

export type Preferences = {
  rouletteFilters: RouletteFilters
  excludeRecent: number
  defaultStatus: AlbumStatus
}

/*
 * `unplayed`, not `unlistened`.
 *
 * The catalog was imported as a backlog of records to get to, so nearly all of
 * it is unheard while almost none of it is unowned — and the default scope has
 * to answer "what should I listen to next", which is the first question. With
 * `unlistened` the default pool was empty: 0 of 106.
 */
export const DEFAULT_PREFERENCES: Preferences = {
  rouletteFilters: { scope: 'unplayed' },
  excludeRecent: 5,
  defaultStatus: 'want_to_listen',
}

function mapPreferences(row: Record<string, unknown>): Preferences {
  const stored = (row.roulette_filters ?? {}) as RouletteFilters
  const scope = ROULETTE_SCOPES.includes(stored.scope as RouletteScope)
    ? (stored.scope as RouletteScope)
    : DEFAULT_PREFERENCES.rouletteFilters.scope

  return {
    // A scope saved before the category split ("genre") no longer exists and is
    // dropped here rather than silently disabling the draw.
    rouletteFilters: { ...stored, scope },
    excludeRecent: Number(row.exclude_recent ?? DEFAULT_PREFERENCES.excludeRecent),
    defaultStatus: (row.default_status as AlbumStatus) ?? DEFAULT_PREFERENCES.defaultStatus,
  }
}

/** Creates the row on first read so callers never have to handle a missing one. */
export async function getPreferences(username: string): Promise<Preferences> {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `insert into public.preferences (username) values ($1)
       -- a no-op update so the existing row is returned by RETURNING
       on conflict (username) do update set username = excluded.username
       returning roulette_filters, exclude_recent, default_status`,
      [username],
    ),
  ])
  return row ? mapPreferences(row) : DEFAULT_PREFERENCES
}

export async function savePreferences(username: string, patch: Partial<Preferences>) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `insert into public.preferences (username, roulette_filters, exclude_recent, default_status)
       values ($1, coalesce($2::jsonb, '{}'::jsonb), coalesce($3, 5), coalesce($4, 'want_to_listen'))
       on conflict (username) do update set
         roulette_filters = coalesce($2::jsonb, public.preferences.roulette_filters),
         exclude_recent = coalesce($3, public.preferences.exclude_recent),
         default_status = coalesce($4, public.preferences.default_status),
         updated_at = now()
       returning roulette_filters, exclude_recent, default_status`,
      [
        username,
        patch.rouletteFilters ? JSON.stringify(patch.rouletteFilters) : null,
        patch.excludeRecent ?? null,
        patch.defaultStatus ?? null,
      ],
    ),
  ])
  return row ? mapPreferences(row) : DEFAULT_PREFERENCES
}

export async function resetPreferences(username: string) {
  await asUser(username, [q(`delete from public.preferences where username = $1`, [username])])
  return DEFAULT_PREFERENCES
}
