import catalogue from '@/db/rock-catalogue.json'

import { asUserOne, q } from '@/lib/db'

type CatalogueEntry = { artist: string; title: string; genre: string }

const { category: CATEGORY, albums: ALBUMS } = catalogue as unknown as {
  category: string
  note: string
  albums: CatalogueEntry[]
}

/**
 * The single draw pool this catalogue belongs to. Genres stay descriptive —
 * they are stored and displayed, but the roulette never filters on them, so a
 * genre can never become a pool of its own.
 */
export const ROCK_CATEGORY = CATEGORY
export const ROCK_CATALOGUE_SIZE = ALBUMS.length
/** Distinct descriptive genres inside the catalogue — never draw pools. */
export const ROCK_GENRE_COUNT = new Set(ALBUMS.map((entry) => entry.genre)).size

export type CatalogueResult = {
  added: number
  /** Entries the library already contained. */
  existing: number
}

/**
 * Upserts the catalogue for one identity. Album rows are private (RLS keys them
 * on the Last.fm username), so this always runs as the signed-in user and can
 * never touch another account's library.
 *
 * Re-running is safe: the conflict target is the same unique index the library
 * uses, so existing albums keep their rating, review and notes — only the
 * category and genre are refreshed to match the catalogue.
 */
export async function seedRockCatalogue(username: string): Promise<CatalogueResult> {
  const result = await asUserOne<{ added: number; existing: number }>(username, [
    q(
      `with seeded as (
         insert into public.albums (username, title, artist, category, genre, status)
         select $1, entry.title, entry.artist, $2, entry.genre, 'want_to_listen'
         from jsonb_to_recordset($3::jsonb) as entry(title text, artist text, genre text)
         on conflict (username, lower(artist), lower(title)) do update
           set category = excluded.category,
               genre = excluded.genre,
               updated_at = now()
         returning (xmax = 0) as inserted
       )
       select count(*) filter (where inserted)::int as added,
              count(*) filter (where not inserted)::int as existing
       from seeded`,
      [
        username,
        CATEGORY,
        JSON.stringify(ALBUMS.map(({ artist, title, genre }) => ({ artist, title, genre }))),
      ],
    ),
  ])

  return {
    added: Number(result?.added ?? 0),
    existing: Number(result?.existing ?? 0),
  }
}
