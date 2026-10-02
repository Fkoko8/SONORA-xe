import { listAlbums } from '@/lib/albums'
import { requireSession } from '@/lib/auth'
import { getPreferences } from '@/lib/preferences'

export const dynamic = 'force-dynamic'

/**
 * Exports only the data that belongs to the signed-in Last.fm identity. RLS
 * applies here too, so the dump can never include another user's rows.
 */
export async function GET() {
  const session = await requireSession()

  const [albums, preferences] = await Promise.all([
    listAlbums(session.name, { limit: 200 }),
    getPreferences(session.name),
  ])

  const payload = {
    exportedAt: new Date().toISOString(),
    username: session.name,
    version: 1,
    preferences,
    albums: albums.map((album) => ({
      title: album.title,
      artist: album.artist,
      year: album.year,
      category: album.category,
      genre: album.genre,
      cover_url: album.cover_url,
      status: album.status,
      rating: album.rating,
      is_favorite: album.is_favorite,
      review: album.review,
      notes: album.notes,
      played_count: album.played_count,
      mbid: album.mbid,
    })),
  }

  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="sonora-${session.name}-${new Date()
        .toISOString()
        .slice(0, 10)}.json"`,
    },
  })
}
