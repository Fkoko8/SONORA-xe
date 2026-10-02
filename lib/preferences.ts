import { asUser, asUserOne, q } from '@/lib/db'
import type { AlbumStatus } from '@/lib/albums'

export type RouletteFilters = {
  scope?:
    | 'all'
    | 'unlistened'
    | 'unrated'
    | 'favorites'
    | 'genre'
    | 'artist'
    | 'year'
    | 'want_to_listen'
  genre?: string
  artist?: string
  yearFrom?: number
  yearTo?: number
}

export type Preferences = {
  rouletteFilters: RouletteFilters
  excludeRecent: number
  defaultStatus: AlbumStatus
}

export const DEFAULT_PREFERENCES: Preferences = {
  rouletteFilters: { scope: 'unlistened' },
  excludeRecent: 5,
  defaultStatus: 'want_to_listen',
}

function mapPreferences(row: Record<string, unknown>): Preferences {
  return {
    rouletteFilters: (row.roulette_filters as RouletteFilters) ?? DEFAULT_PREFERENCES.rouletteFilters,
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
