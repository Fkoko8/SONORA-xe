import catalogue from '@/db/rock-catalogue.json'

import { sql } from '@/lib/db'

/**
 * Seeds the global SONORA CATALOG from the bundled album list.
 *
 * The catalog is shared by everyone, so this deliberately bypasses the
 * per-user helpers and writes through the owner connection: `sonora_app` has
 * SELECT only on `albums`, which is what stops a user from inventing albums
 * from inside the app. The bulk album importer discussed for later will write
 * here too, through the same door.
 *
 * Re-running is safe. The conflict target is the catalog's own
 * (artist, title) index, so an existing album keeps everything and only its
 * category and genre are refreshed to match the catalogue.
 */

type CatalogueEntry = { artist: string; title: string; genre: string }

const { category: CATEGORY, albums: ALBUMS } = catalogue as unknown as {
  category: string
  note: string
  albums: CatalogueEntry[]
}

/**
 * The draw pools the roulette knows about. Two for now — Rock and Rap — and
 * the architecture does not change when a third arrives: `albums.category` is
 * just a column, so a new pool is a data question, not a code one.
 */
export const ROULETTE_CATEGORIES = [CATEGORY, 'Rap'] as const

export type RouletteCategory = (typeof ROULETTE_CATEGORIES)[number]

export const ROCK_CATEGORY = CATEGORY
export const ROCK_CATALOGUE_SIZE = ALBUMS.length
/** Distinct descriptive genres inside the catalogue — never draw pools. */
export const ROCK_GENRE_COUNT = new Set(ALBUMS.map((entry) => entry.genre)).size

export type CatalogueResult = {
  added: number
  /** Entries the catalog already contained. */
  existing: number
  category: string
}

export async function seedCatalogue(): Promise<CatalogueResult> {
  const [row] = await sql().query(
    `with seeded as (
       insert into public.albums (title, artist, category, genre)
       select entry.title, entry.artist, $1, entry.genre
       from jsonb_to_recordset($2::jsonb) as entry(title text, artist text, genre text)
       on conflict (lower(artist), lower(title)) do update
         set category = excluded.category,
             genre = excluded.genre,
             updated_at = now()
       returning (xmax = 0) as inserted
     )
     select count(*) filter (where inserted)::int as added,
            count(*) filter (where not inserted)::int as existing
     from seeded`,
    [
      CATEGORY,
      JSON.stringify(ALBUMS.map(({ artist, title, genre }) => ({ artist, title, genre }))),
    ],
  )

  const result = (row as Record<string, unknown> | undefined) ?? {}
  return {
    added: Number(result.added ?? 0),
    existing: Number(result.existing ?? 0),
    category: CATEGORY,
  }
}