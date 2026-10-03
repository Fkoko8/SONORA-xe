import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  ArrowLeft,
  Check,
  Clock,
  Disc3,
  ExternalLink,
  Library as LibraryIcon,
  Music4,
  NotebookPen,
  Plus,
} from 'lucide-react'

import { AlbumQuickActions } from '@/app/library/album-actions'
import { LibraryToggle } from '@/app/album/library-toggle'
import { UserNotesEditor } from '@/app/album/user-notes'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { getAlbum, getAlbumTracks, STATUS_LABELS } from '@/lib/albums'
import { getAlbumEvents } from '@/lib/album-events'
import { requireSession } from '@/lib/auth'
import { getCatalogAlbum, getSimilarCatalogAlbums } from '@/lib/catalog'
import { getAlbumListeningHistory, getAlbumPlayBounds } from '@/lib/scrobbles'

export const dynamic = 'force-dynamic'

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
      <main className="mx-auto max-w-6xl px-6 py-8">
        <Link
          href={inLibrary ? '/library' : '/discover?view=catalog'}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {inLibrary ? 'Wróć do biblioteki' : 'Wróć do katalogu'}
        </Link>

        {!inLibrary ? (
          <p className="mt-4 inline-flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/8 px-4 py-2.5 text-sm text-primary">
            <LibraryIcon className="size-4" />
            Ten album jest w katalogu SONORA, ale nie w Twojej bibliotece.
          </p>
        ) : null}

        <header className="mt-6 flex flex-wrap gap-6">
          <AlbumCover
            src={album.cover_url}
            alt={album.title}
            // Scales down on a phone: a 192px cover next to the metadata column
            // was wider than the viewport.
            className="size-32 shrink-0 rounded-2xl sm:size-40 md:size-48"
            iconClassName="size-10"
          />

          <div className="w-full min-w-0 flex-1 space-y-4">
            <div>
              <h1 className="font-display text-3xl font-semibold tracking-tight text-balance">
                {album.title}
              </h1>
              <p className="mt-1 text-lg text-muted-foreground">{album.artist}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {mine ? (
                <span className="rounded-md bg-primary/15 px-2 py-1 text-primary">
                  {STATUS_LABELS[mine.status]}
                </span>
              ) : null}
              {album.year ? (
                <span className="rounded-md bg-muted px-2 py-1">{album.year}</span>
              ) : null}
              {album.category ? (
                <span className="rounded-md bg-primary/15 px-2 py-1 text-primary">
                  {album.category}
                </span>
              ) : null}
              {album.genre ? (
                <span className="rounded-md bg-muted px-2 py-1">{album.genre}</span>
              ) : null}
              {album.release_type ? (
                <span className="rounded-md bg-muted px-2 py-1">{album.release_type}</span>
              ) : null}
              {mine?.is_favorite ? (
                <span className="rounded-md bg-primary/15 px-2 py-1 text-primary">Ulubiony</span>
              ) : null}
            </div>

            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Disc3 className="size-3.5" />
                  Utwory
                </dt>
                <dd className="mt-0.5 font-display text-xl font-semibold">
                  {(album.track_count ?? tracks.length) || '—'}
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock className="size-3.5" />
                  Czas trwania
                </dt>
                <dd className="mt-0.5 font-display text-xl font-semibold">
                  {formatDuration(album.duration_ms)}
                </dd>
              </div>
              {mine ? (
                <div>
                  <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Music4 className="size-3.5" />
                    Odsłuchy
                  </dt>
                  <dd className="mt-0.5 font-display text-xl font-semibold">
                    {mine.played_count}
                  </dd>
                </div>
              ) : null}
            </dl>

            {/* Membership is the only thing that changes here. */}
            <LibraryToggle
              albumId={id}
              inLibrary={inLibrary}
              title={album.title}
            />

            {mine ? (
              <AlbumQuickActions
                id={id}
                rating={mine.rating}
                status={mine.status}
                favorite={mine.is_favorite}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Ocena, status i ulubione pojawią się tutaj po dodaniu albumu do biblioteki.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {mine ? (
                <span>Dodano: {new Date(mine.created_at).toLocaleDateString('pl-PL')}</span>
              ) : null}
              {bounds.firstUts ? (
                <span>
                  Pierwsze odsłuchanie:{' '}
                  {new Date(bounds.firstUts * 1000).toLocaleDateString('pl-PL')}
                </span>
              ) : null}
              {bounds.lastUts ? (
                <span>
                  Ostatnie odsłuchanie:{' '}
                  {new Date(bounds.lastUts * 1000).toLocaleDateString('pl-PL')}
                </span>
              ) : null}
            </div>

            {album.mbid ? (
              <a
                href={`https://musicbrainz.org/release-group/${album.mbid}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-foreground"
              >
                Zobacz w MusicBrainz
                <ExternalLink className="size-3" />
              </a>
            ) : null}
          </div>
        </header>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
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
              <ol className="mt-3 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                {tracks.map((track) => (
                  <li key={track.id} className="flex items-center gap-4 px-4 py-2.5 text-sm">
                    <span className="w-6 shrink-0 text-right text-muted-foreground">
                      {track.position}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{track.title}</span>
                    {track.play_count > 0 ? (
                      <span className="shrink-0 rounded-md bg-primary/15 px-1.5 py-0.5 text-xs text-primary">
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
              <ul className="mt-3 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                {history.map((entry) => (
                  <li key={entry.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                    <Music4 className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{entry.track}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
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
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {similar.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex gap-3 rounded-xl border border-border/60 bg-background/40 p-3"
                  >
                    <Link href={`/album/${entry.id}`} className="shrink-0">
                      <AlbumCover
                        src={entry.cover_url}
                        alt={entry.title}
                        className="size-14 rounded-lg"
                        iconClassName="size-4"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/album/${entry.id}`}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {entry.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {entry.artist}
                        {entry.year ? ` · ${entry.year}` : ''}
                      </p>
                      {entry.category ? (
                        <p className="mt-0.5 text-[0.65rem] tracking-[0.18em] text-primary uppercase">
                          {entry.category}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-6">
            <div className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Źródło danych
              </h2>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                  <div>
                    <dt className="font-medium">Katalog SONORA</dt>
                    <dd className="text-muted-foreground">
                      Metadane albumu — wykonawca, rok, okładka, gatunek, kategoria puli.
                    </dd>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  {inLibrary ? (
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                  ) : (
                    <Plus className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div>
                    <dt className="font-medium">Twoja biblioteka</dt>
                    <dd className="text-muted-foreground">
                      {inLibrary
                        ? 'Ocena, status, recenzja — wyłącznie Twoje dane.'
                        : 'Będziesz mógł oceniać i oznaczać albumy po dodaniu.'}
                    </dd>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Music4 className="mt-0.5 size-4 shrink-0 text-primary" />
                  <div>
                    <dt className="font-medium">Last.fm</dt>
                    <dd className="text-muted-foreground">
                      Historia odsłuchów — niezależna od tego, czy masz album w bibliotece.
                    </dd>
                  </div>
                </div>
              </dl>
            </div>

            {inLibrary && events.length > 0 ? (
              <div className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
                <h2 className="font-display text-lg font-semibold tracking-tight">
                  Historia zmian
                </h2>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {events.slice(0, 8).map((event) => (
                    <li key={event.id} className="flex items-baseline gap-3">
                      <span className="w-20 shrink-0 text-xs text-muted-foreground">
                        {new Date(event.createdAt).toLocaleDateString('pl-PL')}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{event.kind}</span>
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