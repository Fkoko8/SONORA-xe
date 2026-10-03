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
  const query = await searchParams

  return (
    <LibraryView
      username={session.name}
      query={query}
      basePath="/library"
      heading="Moja biblioteka"
      subtitle={(total, filtered) =>
        `${filtered ? `${total} ` : ''}${total} ${total === 1 ? 'album' : 'albumów'}${
          filtered ? ' po filtrach' : ''
        } · tylko albumy dodane przez Ciebie`
      }
      emptyTitle="Biblioteka jest pusta"
      emptyHint="Przeglądaj katalog SONORA i dodawaj stąd albumy, które chcesz mieć w swojej bibliotece."
    />
  )
}