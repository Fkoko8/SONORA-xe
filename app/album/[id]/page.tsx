import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  ArrowLeft,
  ExternalLink,
  Music4,
  NotebookPen,
} from 'lucide-react'

import { AlbumQuickActions } from '@/app/library/album-actions'
import { LibraryToggle } from '@/app/album/library-toggle'
import { UserNotesEditor } from '@/app/album/user-notes'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { getAlbum, getAlbumTracks, STATUS_LABELS } from '@/lib/albums'
import { getAlbumEvents, type AlbumEventKind } from '@/lib/album-events'
import { requireSession } from '@/lib/auth'
import { getCatalogAlbum, getSimilarCatalogAlbums } from '@/lib/catalog'
import { getAlbumListeningHistory, getAlbumPlayBounds } from '@/lib/scrobbles'

export const dynamic = 'force-dynamic'

const EVENT_LABELS: Record<AlbumEventKind, string> = {
  created: 'Dodano do biblioteki',
  removed: 'Usunięto z biblioteki',
  rating: 'Zmieniono ocenę',
  status: 'Zmieniono status',
  favorite: 'Zmieniono ulubione',
  review: 'Zmieniono recenzję',
  notes: 'Zmieniono notatki',
}

function formatDuration(ms: number | null) {
  if (!ms) return '—'
  const totalSeconds = Math.round(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return hours > 0
    ? `${hours} godz. ${minutes} min`
    : `${minutes}:${String(seconds).padStart(2, '0')}`
}

function formatTrackLength(ms: number | null) {
  if (!ms) return '—'
  const totalSeconds = Math.round(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/**
 * Album details for any album in the SONORA catalog.
 *
 * The page works the same whether or not the album is in My Library. Metadata,
 * cover and tracklist come from the catalog; the rating, status and favourite
 * controls only appear once the album has actually been added, because those
 * are the user's data and there is nowhere to put them before that.
 */
export default async function AlbumPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession()
  const { id } = await params

  // Library row first: when it exists it already carries the joined album, so
  // an owned album needs one query instead of two.
  const owned = await getAlbum(session.name, id).catch(() => null)
  const catalog = owned ? null : await getCatalogAlbum(session.name, id).catch(() => null)

  const album = owned ?? catalog
  if (!album) notFound()

  const inLibrary = Boolean(owned)
  // Only the library row carries the user's own fields; the catalog row has no
  // rating or status, so those are read through `owned` and never off `album`.
  const mine = owned

  // Listening data exists per user regardless of library membership, so the
  // scrobble panels are read either way; they simply stay empty for an album
  // with no plays.
  const [tracks, history, bounds, events, similar] = await Promise.all([
    getAlbumTracks(session.name, id).catch(() => []),
    getAlbumListeningHistory(session.name, id, 15).catch(() => []),
    getAlbumPlayBounds(session.name, id).catch(() => ({
      firstUts: null,
      lastUts: null,
      total: 0,
    })),
    inLibrary ? getAlbumEvents(session.name, id, 30).catch(() => []) : Promise.resolve([]),
    // Similar albums come from the catalog, not the library: a user browsing an
    // album they do not own still deserves real suggestions.
    catalog
      ? getSimilarCatalogAlbums(session.name, catalog, 6).catch(() => [])
      : Promise.resolve([]),
  ])

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-7xl px-5 py-6 sm:px-8 sm:py-8 lg:px-10">
        <Link
          href={inLibrary ? '/library' : '/discover?view=catalog'}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm text-muted-foreground underline-offset-4 transition hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {inLibrary ? 'Wróć do biblioteki' : 'Wróć do katalogu'}
        </Link>

        <header className="mt-5 grid items-center gap-8 rounded-[1.75rem] border border-border/70 bg-card/25 p-4 sm:p-7 md:grid-cols-[minmax(250px,0.85fr)_1.15fr] md:gap-10 lg:p-10">
          <div className="mx-auto w-full max-w-[390px]">
            <AlbumCover
              src={album.cover_url}
              alt={`${album.title} — okładka`}
              className="aspect-square w-full rounded-xl shadow-2xl shadow-black/35"
              iconClassName="size-12"
            />
          </div>

          <div className="min-w-0 py-2 md:py-5">
            <h1 className="font-display max-w-[15ch] text-4xl font-semibold leading-[1.02] tracking-[-0.04em] text-balance sm:text-5xl lg:text-6xl">
              {album.title}
            </h1>
            <p className="mt-3 text-xl text-muted-foreground sm:text-2xl">{album.artist}</p>

            <div className="mt-5 flex flex-wrap items-center gap-2 text-xs">
              {album.year ? <span className="rounded-md bg-muted px-2.5 py-1.5">{album.year}</span> : null}
              {album.category ? (
                <span className="rounded-md bg-primary/12 px-2.5 py-1.5 text-primary">{album.category}</span>
              ) : null}
              {album.genre ? <span className="rounded-md bg-muted px-2.5 py-1.5">{album.genre}</span> : null}
              {album.release_type ? <span className="rounded-md bg-muted px-2.5 py-1.5">{album.release_type}</span> : null}
              {mine?.is_favorite ? <span className="rounded-md bg-primary/12 px-2.5 py-1.5 text-primary">Ulubiony</span> : null}
            </div>

            <dl className="mt-7 grid grid-cols-3 border-y border-border/70 py-4">
              <div className="pr-2">
                <dt className="text-xs text-muted-foreground">Scrobble’e Last.fm</dt>
                <dd className="font-display mt-1 text-xl font-semibold tabular-nums">
                  {bounds.total.toLocaleString('pl-PL')}
                </dd>
              </div>
              <div className="border-l border-border/70 px-3">
                <dt className="text-xs text-muted-foreground">Utwory</dt>
                <dd className="font-display mt-1 text-xl font-semibold tabular-nums">
                  {(album.track_count ?? tracks.length) || '—'}
                </dd>
              </div>
              <div className="border-l border-border/70 pl-3">
                <dt className="text-xs text-muted-foreground">Czas albumu</dt>
                <dd className="font-display mt-1 text-xl font-semibold tabular-nums">
                  {formatDuration(album.duration_ms)}
                </dd>
              </div>
            </dl>
            <p className="mt-2 max-w-[65ch] text-xs leading-5 text-muted-foreground">
              Scrobble potwierdza zarejestrowany utwór, nie pełne przesłuchanie albumu.
            </p>

            <div className="mt-7 flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="font-display text-lg font-semibold tracking-tight">Twoja biblioteka</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {mine ? `Dodano ${new Date(mine.created_at).toLocaleDateString('pl-PL')}` : 'Wspólny album katalogowy; jeszcze nie zapisany u Ciebie.'}
                </p>
              </div>
              <LibraryToggle albumId={id} inLibrary={inLibrary} title={album.title} />
            </div>

            {mine ? (
              <div className="mt-5 border-t border-border/70 pt-5">
                <p className="mb-3 text-xs text-muted-foreground">
                  Ocena i status to Twoje oznaczenia; nie zmieniają wspólnego katalogu.
                </p>
                <AlbumQuickActions
                  id={id}
                  rating={mine.rating}
                  status={mine.status}
                  favorite={mine.is_favorite}
                />
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
              {bounds.firstUts ? (
                <span>Pierwszy scrobble: {new Date(bounds.firstUts * 1000).toLocaleDateString('pl-PL')}</span>
              ) : null}
              {bounds.lastUts ? (
                <span>Ostatni scrobble: {new Date(bounds.lastUts * 1000).toLocaleDateString('pl-PL')}</span>
              ) : null}
              {album.mbid ? (
                <a
                  href={`https://musicbrainz.org/release-group/${album.mbid}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-10 items-center gap-1 underline-offset-4 transition hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  MusicBrainz
                  <ExternalLink aria-hidden="true" className="size-3" />
                </a>
              ) : null}
            </div>
          </div>
        </header>

        <div className="mt-14 grid gap-10 lg:grid-cols-[1.35fr_0.85fr] lg:gap-16">
          <section>
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
              <NotebookPen className="size-4 text-primary" />
              Twoje notatki
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {inLibrary
                ? 'Recenzja i notatki należą do Ciebie — zapisują się w bibliotece i nigdy nie trafiają do katalogu SONORA.'
                : 'Dodaj album do biblioteki, a będzie można prowadzić tu własną recenzję i notatki.'}
            </p>

            {inLibrary && mine ? (
              <div className="mt-4">
                <UserNotesEditor
                  albumId={id}
                  review={mine.review}
                  notes={mine.notes}
                />
              </div>
            ) : null}

            <h2 className="font-display mt-8 text-lg font-semibold tracking-tight">
              Tracklista
            </h2>
            {tracks.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
                Brak tracklisty. Po dodaniu do biblioteki możesz ją pobrać z MusicBrainz.
              </p>
            ) : (
              <ol className="mt-4 divide-y divide-border/60 border-y border-border/70">
                {tracks.map((track) => (
                  <li key={track.id} className="flex min-h-12 items-center gap-4 py-2.5 text-sm">
                    <span className="w-7 shrink-0 text-right font-display text-xs tabular-nums text-muted-foreground">
                      {track.position}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{track.title}</span>
                    {track.play_count > 0 ? (
                      <span className="shrink-0 text-xs tabular-nums text-primary">
                        {track.play_count}×
                      </span>
                    ) : null}
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatTrackLength(track.duration_ms)}
                    </span>
                  </li>
                ))}
              </ol>
            )}

            <h2 className="font-display mt-8 text-lg font-semibold tracking-tight">
              Historia słuchania
            </h2>
            {history.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
                Brak zapisanych odtworzeń. Uruchom synchronizację Last.fm w panelu.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-border/60 border-y border-border/70">
                {history.map((entry) => (
                  <li key={entry.id} className="flex min-h-11 items-center gap-3 py-2 text-sm">
                    <Music4 aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate">{entry.track}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {new Date(entry.uts * 1000).toLocaleString('pl-PL')}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <h2 className="font-display mt-8 text-lg font-semibold tracking-tight">
              Podobne albumy
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Z katalogu SONORA: najpierw ten sam wykonawca, potem ten sam gatunek.
            </p>
            {similar.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
                Brak podobnych albumów w katalogu.
              </p>
            ) : (
              <ul className="mt-5 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5">
                {similar.map((entry) => (
                  <li key={entry.id} className="min-w-0">
                    <Link href={`/album/${entry.id}`} className="group block min-h-11 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <AlbumCover
                        src={entry.cover_url}
                        alt={entry.title}
                        className="aspect-square w-full rounded-md transition-transform duration-300 group-hover:-translate-y-1"
                        iconClassName="size-7"
                      />
                      <span className="mt-2 block truncate text-sm font-medium group-hover:underline">{entry.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {entry.artist}
                        {entry.year ? ` · ${entry.year}` : ''}
                      </span>
                      {entry.category ? (
                        <span className="mt-1 block text-xs text-primary">
                          {entry.category}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-9">
            <div>
              <h2 className="font-display text-xl font-semibold tracking-tight">Trzy warstwy albumu</h2>
              <dl className="mt-4 divide-y divide-border/70 border-y border-border/70 text-sm">
                <div className="py-4">
                  <dt className="font-medium">Wspólny katalog SONORA</dt>
                  <dd className="mt-1 leading-6 text-muted-foreground">
                    Okładka i metadane albumu — wspólne dla wszystkich.
                  </dd>
                </div>
                <div className="py-4">
                  <dt className="font-medium">Twoja biblioteka</dt>
                  <dd className="mt-1 leading-6 text-muted-foreground">
                    {inLibrary
                      ? 'Status, ocena, ulubione i notatki są prywatne.'
                      : 'Dodaj album, aby zapisać własny status i opinię.'}
                  </dd>
                </div>
                <div className="py-4">
                  <dt className="font-medium">Last.fm</dt>
                  <dd className="mt-1 leading-6 text-muted-foreground">
                    Scrobble’e pokazują zarejestrowane utwory, niekoniecznie cały album.
                  </dd>
                </div>
              </dl>
            </div>

            {inLibrary && events.length > 0 ? (
              <div>
                <h2 className="font-display text-xl font-semibold tracking-tight">Historia zmian</h2>
                <ul className="mt-4 divide-y divide-border/70 border-y border-border/70 text-sm">
                  {events.slice(0, 8).map((event) => (
                    <li key={event.id} className="flex min-h-11 items-center gap-3 py-2">
                      <span className="w-20 shrink-0 text-xs tabular-nums text-muted-foreground">
                        {new Date(event.createdAt).toLocaleDateString('pl-PL')}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{EVENT_LABELS[event.kind]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        </div>
      </main>
    </>
  )
}
