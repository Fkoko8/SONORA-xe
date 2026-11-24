import { countAlbums, listAllAlbums } from '@/lib/albums'
import { listCollections, getCollectionItems } from '@/lib/collections'
import { requireSession } from '@/lib/auth'
import { getPreferences } from '@/lib/preferences'
import { objectsToCsv } from '@/lib/csv'

export const dynamic = 'force-dynamic'

const CSV_HEADERS = [
  'title',
  'artist',
  'year',
  'category',
  'genre',
  'status',
  'status_manually_set',
  'rating',
  'is_favorite',
  'rank_position',
  'review',
  'notes',
  'played_count',
  'last_played_at',
  'created_at',
  'mbid',
]

/**
 * Every album of My Library, read page by page.
 *
 * The export used to call `listAlbums` once with a hard limit, so a library
 * larger than that was silently cut — the user got a smaller backup than they
 * expected and nothing said so. `listAllAlbums` walks the pages, and the total
 * is counted separately so the response can advertise whether anything was
 * missing.
 */
async function readWholeLibrary(username: string) {
  const albums = await listAllAlbums(username, { sort: 'title' })
  const total = await countAlbums(username).catch(() => albums.length)
  return { albums, total }
}

/**
 * Exports only the data that belongs to the signed-in Last.fm identity. RLS
 * applies here too, so the dump can never include another user's rows.
 *
 *   GET /api/export            — full JSON backup (albums, preferences,
 *                                 collections, timestamps, manual ranking)
 *   GET /api/export?format=csv — flat CSV of the albums themselves
 *
 * Both formats contain the complete library; neither is capped.
 */
export async function GET(request: Request) {
  const session = await requireSession()
  const url = new URL(request.url)
  const format = url.searchParams.get('format')

  const [{ albums, total }, preferences, collections] = await Promise.all([
    readWholeLibrary(session.name),
    getPreferences(session.name),
    listCollections(session.name).catch(() => []),
  ])

  const stamp = new Date().toISOString().slice(0, 10)

  if (format === 'csv') {
    const rows = albums.map((album) => ({
      title: album.title,
      artist: album.artist,
      year: album.year ?? '',
      category: album.category ?? '',
      genre: album.genre ?? '',
      status: album.status,
      status_manually_set: album.status_manually_set ? '1' : '0',
      rating: album.rating ?? '',
      is_favorite: album.is_favorite ? '1' : '0',
      rank_position: album.rank_position ?? '',
      review: album.review ?? '',
      notes: album.notes ?? '',
      played_count: album.played_count,
      last_played_at: album.last_played_at ?? '',
      created_at: album.created_at,
      mbid: album.mbid ?? '',
    }))

    return new Response(objectsToCsv(CSV_HEADERS, rows), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="sonora-${session.name}-${stamp}.csv"`,
        // A truncated export must never be mistaken for a complete one.
        'x-sonora-album-count': String(albums.length),
        'x-sonora-library-count': String(total),
      },
    })
  }

  // Collections keep their own ordering, so every list is read in full.
  const collectionPayload = await Promise.all(
    collections.map(async (collection) => ({
      name: collection.name,
      createdAt: collection.createdAt,
      albums: (await getCollectionItems(session.name, collection.id)).map((item) => ({
        title: item.album.title,
        artist: item.album.artist,
        position: item.position,
        inLibrary: item.inLibrary,
      })),
    })),
  )

  const payload = {
    exportedAt: new Date().toISOString(),
    username: session.name,
    version: 2,
    preferences,
    collections: collectionPayload,
    albums: albums.map((album) => ({
      title: album.title,
      artist: album.artist,
      year: album.year,
      category: album.category,
      genre: album.genre,
      cover_url: album.cover_url,
      release_type: album.release_type,
      status: album.status,
      status_manually_set: album.status_manually_set,
      rating: album.rating,
      rank_position: album.rank_position,
      is_favorite: album.is_favorite,
      review: album.review,
      notes: album.notes,
      played_count: album.played_count,
      last_played_at: album.last_played_at,
      created_at: album.created_at,
      mbid: album.mbid,
    })),
  }

  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="sonora-${session.name}-${stamp}.json"`,
      'x-sonora-album-count': String(albums.length),
      'x-sonora-library-count': String(total),
    },
  })
}