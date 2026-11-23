import { LibraryView } from '@/app/library/library-view'
import type { LibraryQuery } from '@/app/library/library-filters'
import { requireSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

/**
 * PANEL 1 — Odsłuchane: what the user has actually heard.
 *
 * Played is a fact, not a label: a Last.fm scrobble counts, and so does the
 * user marking an album `listened` themselves — some listening never reaches
 * Last.fm. The rule is pinned in `forced` so no link or filter can quietly widen
 * the panel back to the whole library, which is what `/library` is for.
 */
export default async function PlayedPage({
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
      basePath="/played"
      heading="Odsłuchane"
      subtitle={(total, filtered) =>
        `${filtered ? `${total} ` : ''}${total} ${total === 1 ? 'album' : 'albumów'}${
          filtered ? ' po filtrach' : ''
        } · co najmniej jeden scrobble lub oznaczone ręcznie; scrobble nie potwierdza pełnego odsłuchu albumu`
      }
      forced={{ playedAny: true }}
      emptyTitle="Nic jeszcze nie odsłuchałeś"
      emptyHint="Albumy wylosowane w ruletce i dodane do kolekcji lądują tutaj, gdy tylko je odsłuchasz — rozpoznane po scrobblu albo oznaczone ręcznie."
    />
  )
}
