/**
 * Artist artwork: a portrait when one can be found, an album cover when not.
 *
 * Last.fm no longer has artist photographs. Both `artist.getInfo` and
 * `user.getTopArtists` answer every single artist — Nirvana, Radiohead, Beyoncé,
 * all twenty of one listener's top artists — with the same grey stand-in file
 * `2a96cbd8b46e442fc41c2b86b821562f.png`, served with HTTP 200 at every size so
 * that nothing in the wild breaks on a missing URL. The photographs are still on
 * last.fm, but only on the `+images` pages, whose hashes are internal database
 * ids: not derivable from the artist's name, the URL or the MBID, and behind a
 * JavaScript challenge that a server cannot pass.
 *
 * So the portrait comes from Deezer, whose public API still answers
 * `search/artist` with a real `picture_big` for most artists. Where Deezer has
 * no photo, the consolation prize is the cover of one of the artist's albums
 * from Last.fm, which is real and per-release: Nevermind is `e8693de0…`, OK
 * Computer is `62d26c6c…`.
 *
 * Either way the answer is cached in `artist_images`, because a page of top
 * artists must not re-ask on every render, and because a miss is worth
 * remembering: "this artist has no picture anywhere" is an answer, not an
 * absence.
 *
 * Server-only: the cache is written on the owner connection.
 */
import { getArtistTopAlbums, pickLargestImage, type LastfmSession, type LfImage } from '@/lib/lastfm'
import { hasDatabase, q } from '@/lib/db'

/** Re-check a cached answer after this long; album artwork moves rarely. */
const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000

/**
 * A miss is re-checked sooner than a hit.
 *
 * "This artist has no artwork" is usually Last.fm not knowing a collaboration
 * written out as "Lil Uzi Vert; Nicki Minaj" — artwork for the artist behind it
 * does exist. A week is soon enough to notice, late enough not to re-ask on
 * every render.
 */
const MISS_STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000

/**
 * How many artists one render may resolve.
 *
 * Every miss costs one Last.fm request, and a slow panel is worse than a
 * placeholder. The rest are simply served without a picture and picked up on
 * the next render or by `pnpm artists:backfill`.
 */
const MAX_FETCH_PER_CALL = 8

/** Last.fm asks for well under this; going slower keeps us inside the limit. */
const CONCURRENCY = 3

export type ArtistImage = {
  imageUrl: string
  /** The album the picture belongs to, when it is an album cover. */
  sourceAlbum: string | null
  /** 'deezer' for a portrait, 'lastfm-album' for a cover. */
  source: string
}

function key(name: string) {
  return name.trim().toLowerCase()
}

type CachedRow = {
  artist_key: string
  artist: string
  image_url: string | null
  source_album: string | null
  source: string | null
  fetched_at: Date | string
}

function isStale(fetchedAt: Date | string, miss: boolean) {
  const time = new Date(fetchedAt).getTime()
  // An unparseable timestamp is treated as stale rather than trusted forever.
  if (Number.isNaN(time)) return true
  return Date.now() - time > (miss ? MISS_STALE_AFTER_MS : STALE_AFTER_MS)
}

/**
 * The artist behind a collaboration.
 *
 * Last.fm files no top albums under "Gunna Feat. Offset" or
 * "Lil Uzi Vert; Nicki Minaj", so those entries come back empty and the artist
 * would show nothing at all. Cutting at the collaboration marker names the
 * performer whose albums do exist.
 *
 * The cut is deliberately narrow, because a wrong picture is worse than none:
 * `&` is not a separator — it is as likely to be half a band's name — and
 * neither is a bare `x` or a slash. "Simon & Garfunkel", "AC/DC" and "Blink-182"
 * have to survive it whole.
 */
export function collaborationHead(artist: string) {
  const head = artist
    .replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ')
    .split(/\s*(?:feat\.|ft\.|featuring|,|;)\s*/i)[0]
    .replace(/\s+/g, ' ')
    .trim()

  // Too short to be a useful lookup, and the head must be a real shortening.
  return head.length >= 3 && head.toLowerCase() !== artist.trim().toLowerCase() ? head : null
}

/** The names to try, best first: the artist as written, then the performer. */
function lookupNames(artist: string) {
  const head = collaborationHead(artist)
  return head ? [artist, head] : [artist]
}

async function readCache(names: string[]) {
  const keys = [...new Set(names.map(key))].filter(Boolean)
  if (!keys.length) return new Map<string, CachedRow>()

  const rows = await q(
    `select artist_key, artist, image_url, source_album, source, fetched_at
       from public.artist_images
      where artist_key = any($1::text[])`,
    [keys],
  )

  const cached = new Map<string, CachedRow>()
  for (const row of rows as unknown as CachedRow[]) {
    cached.set(row.artist_key, row)
  }
  return cached
}

/**
 * A cached answer for this artist, or for the performer behind a collaboration.
 *
 * "Gunna feat. Leon Bridges" and "Gunna" share a picture, and only one of them
 * may have been asked for. The artist's own row wins; the performer's is the
 * fallback, which is why the head name is read alongside it.
 */
function pickCached(cached: Map<string, CachedRow>, artist: string) {
  const own = cached.get(key(artist))
  if (own) return own

  const head = collaborationHead(artist)
  return head ? (cached.get(key(head)) ?? null) : null
}

async function writeCache(
  rows: Array<[string, string, string | null, string | null, string | null]>,
) {
  for (const [artistKey, artist, imageUrl, sourceAlbum, source] of rows) {
    await q(
      `insert into public.artist_images (artist_key, artist, image_url, source_album, source, fetched_at)
            values ($1, $2, $3, $4, $5, now())
       on conflict (artist_key) do update
              set artist = excluded.artist,
                  image_url = excluded.image_url,
                  source_album = excluded.source_album,
                  source = excluded.source,
                  fetched_at = now()`,
      [artistKey, artist, imageUrl, sourceAlbum, source],
    )
  }
}

/**
 * Deezer's artist pictures, and the two ways it says "I have none".
 *
 * For an artist with no photo Deezer answers with a stub: `picture_xl` is still
 * present, but the URL has no artist id in it — `/images/artist//250x250…` — and
 * the stub has no releases (`nb_album: 0`). One of those two signals is enough,
 * and both are free, so the picture never has to be downloaded just to be
 * rejected: across the 171 artists SONORA knows, that rule caught all 22 stubs
 * and let through none of Deezer's grey default.
 */
const DEEZER_ARTIST_ID = /\/images\/artist\/([0-9a-f]{32})\//

type DeezerArtist = {
  id: number
  name: string
  nb_album?: number
  picture_medium?: string
  picture_big?: string
  picture_xl?: string
}

/** Lowercased, accents dropped, punctuation to spaces: "Ke$ha" -> "ke sha". */
function normalizeName(name: string) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Whether Deezer matched the artist we asked about.
 *
 * Its search happily returns a different artist who happens to share a word, and
 * showing that person's face would be worse than showing nothing. An exact match
 * after normalization is accepted, as is one that extends the other — Deezer
 * spells "Beyoncé" and "AC/DC" the way the listener does not always.
 */
function sameArtist(wanted: string, found: string) {
  const a = normalizeName(wanted)
  const b = normalizeName(found)
  if (!a || !b) return false
  if (a === b) return true
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a]
  return shorter.length >= 3 && longer.startsWith(`${shorter} `)
}

/** A real portrait from Deezer, or null. */
async function resolveFromDeezer(artist: string) {
  const response = await fetch(
    `https://api.deezer.com/search/artist?q=${encodeURIComponent(artist)}&limit=5`,
  )
  const found = (await response.json())?.data as DeezerArtist[] | undefined
  if (!found?.length) return null

  for (const candidate of found) {
    if (!sameArtist(artist, candidate.name)) continue

    const url = candidate.picture_big ?? candidate.picture_medium ?? candidate.picture_xl
    if (!url) continue

    const id = DEEZER_ARTIST_ID.exec(url)?.[1]
    if (!id || candidate.nb_album === 0) continue

    return { imageUrl: url, source: 'deezer', sourceAlbum: null }
  }

  return null
}

/**
 * The cover of an artist's most-played album that actually has artwork.
 *
 * `pickLargestImage` rejects Last.fm's stand-in, so an album without real
 * artwork is skipped rather than adopted as the artist's face. The name as
 * written is tried first and the performer behind a collaboration second,
 * because Last.fm files no albums under the joined-up form.
 */
async function resolveFromLastfm(session: LastfmSession, artist: string) {
  for (const candidate of lookupNames(artist)) {
    // `artist.getTopAlbums` answers with flat entries — the album's own `name` is
    // the release title, and `artist` is the performer object.
    const albums = await getArtistTopAlbums(session, candidate, 5)

    for (const album of albums) {
      const url = pickLargestImage(album.image)
      if (url) {
        return { imageUrl: url, sourceAlbum: album.name ?? null, source: 'lastfm-album' }
      }
    }
  }

  // Remembered as a deliberate "no artwork" so the next render does not ask again.
  return { imageUrl: null, sourceAlbum: null, source: null }
}

/**
 * A portrait if one exists, an album cover if it does not.
 *
 * The order matters: a photograph of the artist beats a picture of one of their
 * records, and the album cover only exists because Deezer came up empty.
 */
async function resolveArtist(session: LastfmSession | undefined, artist: string) {
  const portrait = await resolveFromDeezer(artist).catch(() => null)
  if (portrait) return portrait

  // Without a Last.fm session the album route is closed, so a Deezer-only
  // installation still works — it just has fewer pictures.
  if (!session) return { imageUrl: null, sourceAlbum: null, source: null }

  return resolveFromLastfm(session, artist)
}

/** Runs `worker` over `items` with a fixed number of requests in flight. */
async function mapWithLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>) {
  const results: R[] = []
  let cursor = 0

  async function run() {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index])
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return results
}

/**
 * Artist artwork for the given names, keyed by the lowercased artist name.
 *
 * Only artists that really have a picture are in the result: an absent entry
 * means "use the placeholder", which is what an artist with no cover anywhere
 * deserves. Failures are swallowed — a page missing pictures is a far better
 * outcome than a page that fails to render because Last.fm is slow.
 */
export async function getArtistImages(
  names: string[],
  session?: LastfmSession,
): Promise<Map<string, ArtistImage>> {
  const resolved = new Map<string, ArtistImage>()
  const wanted = [...new Set(names.map((name) => name.trim()).filter(Boolean))]
  if (!wanted.length) return resolved

  if (!hasDatabase()) return resolved

  try {
    // A collaboration's performer is cached under its own name, so both spellings
    // are read in one go: the answer may already be sitting in `artist_images`.
    const candidates = new Set<string>()
    for (const name of wanted) {
      for (const candidate of lookupNames(name)) candidates.add(candidate)
    }
    const cached = await readCache([...candidates])

    // Anything cached and fresh is already the answer, miss included.
    const stale: string[] = []
    for (const name of wanted) {
      const row = pickCached(cached, name)
      if (!row || isStale(row.fetched_at, !row.image_url)) stale.push(name)
      else if (row.image_url) {
        resolved.set(key(name), {
          imageUrl: row.image_url,
          sourceAlbum: row.source_album,
          source: row.source ?? 'lastfm-album',
        })
      }
    }

    if (!stale.length) return resolved

    const toFetch = stale.slice(0, MAX_FETCH_PER_CALL)
    const settled = await mapWithLimit(toFetch, CONCURRENCY, async (artist) => {
      try {
        return { artist, answer: await resolveArtist(session, artist) }
      } catch {
        // A failed request is not a "no artwork" answer, so nothing is cached
        // and the next render tries again.
        return null
      }
    })

    const rows: Array<[string, string, string | null, string | null, string | null]> = []
    for (const entry of settled) {
      if (!entry) continue
      const { artist, answer } = entry
      rows.push([key(artist), artist, answer.imageUrl, answer.sourceAlbum, answer.source])
      if (answer.imageUrl) resolved.set(key(artist), answer)
    }

    await writeCache(rows)
  } catch {
    // No database, no network, no cache — the caller still renders.
  }

  return resolved
}
/**
 * The picture to show for an artist.
 *
 * A real Last.fm artist image always wins — the cache only has to cover the
 * artists whose own entry is nothing but the grey stand-in, which is all of
 * them today, but this keeps the day working if that ever changes.
 */
export function portraitFor(
  artist: { name: string; image?: LfImage[] },
  images: Map<string, ArtistImage>,
): string | null {
  return pickLargestImage(artist.image) ?? images.get(key(artist.name))?.imageUrl ?? null
}
