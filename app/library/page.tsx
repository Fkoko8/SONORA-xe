import { LibraryView } from '@/app/library/library-view'
import type { LibraryQuery } from '@/app/library/library-filters'
import { requireSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

/**
 * The whole library: every album the user tracks, whatever its state.
 *
 * This is the reference list. The two panels the app leads with — played and not
 * yet played — are the same list narrowed, so they live in their own pages and
 * this one stays the place where nothing is hidden.
 */
export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<LibraryQuery>
}) {
  const session = await requireSession()
  const requestedQuery = await searchParams
  let query =
    requestedQuery.status === undefined && requestedQuery.played === undefined
      ? { ...requestedQuery, played: 'any' }
      : requestedQuery
  if (query.status && query.status !== 'listened' && query.played === 'any') {
    query = { ...query, played: undefined }
  }

  return (
    <LibraryView
      username={session.name}
      query={query}
      basePath="/library"
      heading="Moja biblioteka"
      subtitle={(total, filtered) =>
        `${total} ${total === 1 ? 'album' : 'albumów'}${filtered ? ' po filtrach' : ''} · ${
          query.status === 'want_to_listen'
            ? 'Twoja kolejka do odsłuchania'
            : query.status === 'all'
              ? 'wszystkie statusy biblioteki'
              : 'co najmniej jeden scrobble lub oznaczone ręcznie; niekoniecznie cały album'
        }`
      }
      emptyTitle={
        query.status === 'want_to_listen'
          ? 'Kolejka do odsłuchania jest pusta'
          : query.status === 'all'
            ? 'Biblioteka jest pusta'
            : 'Nie masz jeszcze odsłuchanych albumów'
      }
      emptyHint={
        query.status === 'want_to_listen' || query.status === 'all'
          ? 'Przeglądaj katalog SONORA i dodawaj albumy do swojej osobistej biblioteki.'
          : 'Zsynchronizuj Last.fm albo oznacz album ręcznie jako odsłuchany. Scrobble z pojedynczego utworu przenosi album do tej sekcji, ale nie potwierdza odsłuchania całości.'
      }
    />
  )
}
