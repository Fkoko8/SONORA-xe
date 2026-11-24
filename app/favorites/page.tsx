import Link from 'next/link'
import { ArrowUpRight, Disc3, Heart, Music4, Users } from 'lucide-react'

import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { listAlbums, STATUS_LABELS } from '@/lib/albums'
import { requireSession } from '@/lib/auth'
import { getLovedTracks, lfArtistName } from '@/lib/lastfm'

export const dynamic = 'force-dynamic'

const SORTS = [
  { value: 'rating', label: 'Według oceny' },
  { value: 'recent', label: 'Ostatnio dodane' },
  { value: 'plays', label: 'Najczęściej słuchane' },
  { value: 'title', label: 'Tytuł' },
] as const

export default async function FavoritesPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string }>,
}) {
  const session = await requireSession()
  const { sort } = await searchParams

  const activeSort = (SORTS.find((entry) => entry.value === sort)?.value ?? 'rating') as
    (typeof SORTS)[number]['value']

  const [albums, loved] = await Promise.all([
    listAlbums(session.name, { favoritesOnly: true, sort: activeSort, limit: 200 }),
    getLovedTracks(session, 50).catch(() => []),
  ])

  // Artists of the loved tracks, counted — real Last.fm data, not invented.
  const artistCounts = new Map<string, number>()
  for (const track of loved) {
    const artist = lfArtistName(track.artist)
    if (!artist) continue
    artistCounts.set(artist, (artistCounts.get(artist) ?? 0) + 1)
  }
  const favoriteArtists = [...artistCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display flex items-center gap-2 text-3xl font-semibold tracking-tight">
              <Heart className="size-7 text-primary" />
              Ulubione
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {albums.length} ulubionych albumów z Twojej biblioteki oraz utwory polubione
              na Last.fm.
            </p>
          </div>

          <nav className="flex flex-wrap gap-1.5">
            {SORTS.map((entry) => (
              <Link
                key={entry.value}
                href={`/favorites?sort=${entry.value}`}
                className={`rounded-lg px-2.5 py-1 text-xs transition ${
                  activeSort === entry.value
                    ? 'bg-primary/15 text-primary ring-1 ring-primary/30'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                }`}
              >
                {entry.label}
              </Link>
            ))}
          </nav>
        </header>

        <section className="mt-8">
          <h2 className="font-display text-lg font-semibold tracking-tight">
            Ulubione albumy
          </h2>

          {albums.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/30 px-6 py-14 text-center">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 ring-1 ring-primary/30">
                <Heart className="size-5 text-primary" />
              </span>
              <h2 className="font-display mt-4 text-xl font-semibold tracking-tight">
                Brak ulubionych albumów
              </h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                Kliknij serduszko przy albumie w bibliotece albo zaznacz wiele naraz
                operacjami masowymi.
              </p>
              <Link
                href="/library"
                className="mt-5 inline-flex h-9 items-center rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
              >
                Przejdź do biblioteki
              </Link>
            </div>
          ) : (
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {albums.map((album) => (
                <li
                  key={album.id}
                  className="flex gap-4 rounded-2xl border border-border/70 bg-card/50 p-4 backdrop-blur transition hover:border-primary/30"
                >
                  <Link href={`/library/${album.id}`} prefetch={false} className="shrink-0">
                    <AlbumCover
                      src={album.cover_url}
                      alt={album.title}
                      className="size-20 rounded-xl"
                    />
                  </Link>
                  <div className="min-w-0 flex-1 space-y-1">
                    <Link
                      href={`/library/${album.id}`} prefetch={false}
                      className="line-clamp-1 font-medium hover:underline"
                    >
                      {album.title}
                    </Link>
                    <p className="line-clamp-1 text-sm text-muted-foreground">
                      {album.artist}
                      {album.year ? ` · ${album.year}` : ''}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {STATUS_LABELS[album.status]}
                      {album.rating !== null ? ` · ocena ${album.rating.toFixed(1)}` : ''}
                      {album.played_count > 0 ? ` · ${album.played_count} odsłuchów` : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="mt-10 grid gap-8 lg:grid-cols-2">
          <section>
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Music4 className="size-4 text-primary" />
              Ulubione utwory (Last.fm)
            </h2>
            {loved.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
                Brak polubionych utworów na Last.fm. polub utwór na Last.fm, a pojawi się
                tutaj po synchronizacji.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                {loved.slice(0, 20).map((track, index) => (
                  <li
                    key={`${track.name}-${index}`}
                    className="flex items-center gap-3 px-4 py-2.5 text-sm"
                  >
                    <Heart className="size-3.5 shrink-0 fill-current text-primary" />
                    <div className="min-w-0 flex-1">
                      <a
                        href={track.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block truncate hover:underline"
                      >
                        {track.name}
                      </a>
                      <p className="truncate text-xs text-muted-foreground">
                        {lfArtistName(track.artist) ?? 'Nieznany wykonawca'}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Users className="size-4 text-primary" />
              Ulubieni wykonawcy
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Policzeni z utworów, które polubiłeś na Last.fm.
            </p>
            {favoriteArtists.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
                Polub kilka utworów na Last.fm, a ich wykonawcy pojawią się tutaj.
              </p>
            ) : (
              <ol className="mt-4 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                {favoriteArtists.map(([artist, count], index) => (
                  <li key={artist} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="w-5 shrink-0 text-right text-xs text-muted-foreground">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{artist}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {count} {count === 1 ? 'utwór' : 'utworów'}
                    </span>
                  </li>
                ))}
              </ol>
            )}

            <Link
              href="/rankings?view=favorites"
              className="mt-6 inline-flex items-center gap-1 text-sm text-primary hover:underline"
            >
              Ranking ulubionych
              <ArrowUpRight className="size-3.5" />
            </Link>
          </section>
        </div>

        <p className="mt-10 flex items-center gap-2 text-xs text-muted-foreground">
          <Disc3 className="size-3.5" />
          Ulubione albumy i utwory z Last.fm to różne źródła — SONORA nigdy nie nadpisuje
          Twoich danych danymi z Last.fm.
        </p>
      </main>
    </>
  )
}
