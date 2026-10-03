import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Clock, Disc3, ExternalLink, Headphones, History, Music4 } from 'lucide-react'

import { AlbumEditor } from '@/app/library/[id]/album-editor'
import { AlbumQuickActions } from '@/app/library/album-actions'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { getAlbum, getAlbumTracks, listAlbums, STATUS_LABELS } from '@/lib/albums'
import { getAlbumEvents, type AlbumEvent } from '@/lib/album-events'
import { requireSession } from '@/lib/auth'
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

const EVENT_LABELS: Record<AlbumEvent['kind'], string> = {
  created: 'Dodano do biblioteki',
  rating: 'Zmiana oceny',
  status: 'Zmiana statusu',
  favorite: 'Ulubione',
  review: 'Recenzja',
  notes: 'Notatki',
}

function formatEventValue(kind: AlbumEvent['kind'], value: string | null) {
  if (value === null) return '—'
  if (kind === 'rating') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed.toFixed(1) : value
  }
  if (kind === 'status') return STATUS_LABELS[value as keyof typeof STATUS_LABELS] ?? value
  if (kind === 'favorite') return value === 'true' ? 'tak' : 'nie'
  if (kind === 'review' || kind === 'notes') return value === 'written' ? 'zapisano' : 'usunięto'
  return value
}

function EventTimeline({ events }: { events: AlbumEvent[] }) {
  if (events.length === 0) {
    return (
      <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
        Brak historii zmian — pojawi się tutaj po pierwszej ocenie lub zmianie statusu.
      </p>
    )
  }

  return (
    <ol className="mt-3 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
      {events.map((event) => (
        <li key={event.id} className="flex items-baseline gap-3 px-4 py-2.5 text-sm">
          <span className="w-20 shrink-0 text-xs text-muted-foreground">
            {new Date(event.createdAt).toLocaleDateString('pl-PL')}
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-medium">{EVENT_LABELS[event.kind]}</span>
            {event.kind !== 'created' ? (
              <span className="text-muted-foreground">
                {' '}
                {formatEventValue(event.kind, event.oldValue)} →{' '}
                <span className="text-foreground">
                  {formatEventValue(event.kind, event.newValue)}
                </span>
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  )
}

export default async function AlbumDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await requireSession()
  const { id } = await params

  const album = await getAlbum(session.name, id)
  if (!album) notFound()

  const [tracks, history, bounds, events, similar] = await Promise.all([
    getAlbumTracks(session.name, id),
    getAlbumListeningHistory(session.name, id, 15),
    getAlbumPlayBounds(session.name, id),
    getAlbumEvents(session.name, id, 30),
    // "Similar" is computed from the user's own library: same artist first,
    // then the same genre, both excluding this album. No invented data.
    (async () => {
      const [byArtist, byGenre] = await Promise.all([
        listAlbums(session.name, { artist: album.artist, sort: 'rating', limit: 8 }),
        album.genre
          ? listAlbums(session.name, { genre: album.genre, sort: 'rating', limit: 8 })
          : Promise.resolve([]),
      ])
      const seen = new Set<string>([album.id])
      const merged: typeof byArtist = []
      for (const entry of [...byArtist, ...byGenre]) {
        if (seen.has(entry.id)) continue
        seen.add(entry.id)
        merged.push(entry)
      }
      return merged.slice(0, 6)
    })(),
  ])

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <Link
          href="/library"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Wróć do biblioteki
        </Link>

        <header className="mt-6 flex flex-wrap gap-6">
          <AlbumCover
            src={album.cover_url}
            alt={album.title}
            className="size-48 shrink-0 rounded-2xl"
            iconClassName="size-10"
          />

          <div className="min-w-[260px] flex-1 space-y-4">
            <div>
              <h1 className="font-display text-3xl font-semibold tracking-tight text-balance">
                {album.title}
              </h1>
              <p className="mt-1 text-lg text-muted-foreground">{album.artist}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md bg-primary/15 px-2 py-1 text-primary">
                {STATUS_LABELS[album.status]}
              </span>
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
              {album.is_favorite ? (
                <span className="rounded-md bg-primary/15 px-2 py-1 text-primary">Ulubiony</span>
              ) : null}
            </div>

            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Headphones className="size-3.5" />
                  Odsłuchy
                </dt>
                <dd className="mt-0.5 font-display text-xl font-semibold">{album.played_count}</dd>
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
              <div>
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Disc3 className="size-3.5" />
                  Utwory
                </dt>
                <dd className="mt-0.5 font-display text-xl font-semibold">
                  {(album.track_count ?? tracks.length) || '—'}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
              <span>
                Dodano: {new Date(album.created_at).toLocaleDateString('pl-PL')}
              </span>
              <span>
                Pierwsze odsłuchanie:{' '}
                {bounds.firstUts
                  ? new Date(bounds.firstUts * 1000).toLocaleDateString('pl-PL')
                  : '—'}
              </span>
              <span>
                Ostatnie odsłuchanie:{' '}
                {bounds.lastUts
                  ? new Date(bounds.lastUts * 1000).toLocaleDateString('pl-PL')
                  : '—'}
              </span>
            </div>

            <AlbumQuickActions
              id={album.id}
              rating={album.rating}
              status={album.status}
              favorite={album.is_favorite}
            />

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
            <h2 className="font-display text-lg font-semibold tracking-tight">Tracklista</h2>
            {tracks.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
                Brak tracklisty. Użyj „Odśwież tracklistę”, aby pobrać ją z MusicBrainz.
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

            <h2 className="font-display mt-8 flex items-center gap-2 text-lg font-semibold tracking-tight">
              <History className="size-4 text-primary" />
              Historia zmian SONORA
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Oceny, statusy i ulubione z datami — to osobna historia względem scrobble&apos;i
              z Last.fm.
            </p>
            <EventTimeline events={events} />

            <h2 className="font-display mt-8 text-lg font-semibold tracking-tight">
              Podobne albumy
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Z Twojej biblioteki: najpierw ten sam wykonawca, potem ten sam gatunek.
            </p>
            {similar.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
                Brak innych albumów tego wykonawcy lub gatunku w bibliotece.
              </p>
            ) : (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {similar.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex gap-3 rounded-xl border border-border/60 bg-background/40 p-3"
                  >
                    <Link href={`/library/${entry.id}`} className="shrink-0">
                      <AlbumCover
                        src={entry.cover_url}
                        alt={entry.title}
                        className="size-14 rounded-lg"
                        iconClassName="size-4"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/library/${entry.id}`}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {entry.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {entry.artist}
                        {entry.year ? ` · ${entry.year}` : ''}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {entry.rating !== null ? `Ocena ${entry.rating.toFixed(1)}` : STATUS_LABELS[entry.status]}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display text-lg font-semibold tracking-tight">Edycja</h2>
            <p className="mt-1 mb-4 text-sm text-muted-foreground">
              Ocena, status i ulubione są niezależne od metadanych poniżej.
            </p>
            <AlbumEditor album={album} />
          </section>
        </div>
      </main>
    </>
  )
}
