import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Clock, Disc3, ExternalLink, Headphones, Music4 } from 'lucide-react'

import { AlbumEditor } from '@/app/library/[id]/album-editor'
import { AlbumQuickActions } from '@/app/library/album-actions'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { getAlbum, getAlbumTracks, STATUS_LABELS } from '@/lib/albums'
import { requireSession } from '@/lib/auth'
import { getAlbumListeningHistory } from '@/lib/scrobbles'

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

export default async function AlbumDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await requireSession()
  const { id } = await params

  const album = await getAlbum(session.name, id)
  if (!album) notFound()

  const [tracks, history] = await Promise.all([
    getAlbumTracks(session.name, id),
    getAlbumListeningHistory(session.name, id, 15),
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
