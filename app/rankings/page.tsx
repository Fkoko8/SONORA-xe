import Link from 'next/link'
import { ArrowDown, ArrowUp, Crown, Disc3, Heart, Star, Tags, TrendingUp, Users } from 'lucide-react'

import { moveAlbumAction, seedRankingAction } from '@/app/library/actions'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { listAlbums, listArtists, listGenres, type Album } from '@/lib/albums'
import { requireSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

const VIEWS = [
  { id: 'rating', label: 'Wg oceny', icon: Star },
  { id: 'manual', label: 'Ręczny ranking', icon: Crown },
  { id: 'artists', label: 'Wykonawcy', icon: Users },
  { id: 'genres', label: 'Gatunki', icon: Tags },
  { id: 'favorites', label: 'Ulubione', icon: Heart },
  { id: 'plays', label: 'Najczęściej słuchane', icon: TrendingUp },
] as const

type ViewId = (typeof VIEWS)[number]['id']

function RankMedal({ index }: { index: number }) {
  const styles = [
    'bg-primary/20 text-primary ring-primary/40',
    'bg-muted text-foreground ring-border',
    'bg-muted/70 text-muted-foreground ring-border',
  ]
  return (
    <span
      className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ring-1 ${
        styles[index] ?? 'bg-card text-muted-foreground ring-border/60'
      }`}
    >
      {index + 1}
    </span>
  )
}

function AlbumList({
  albums,
  showRank,
  reorder,
}: {
  albums: Album[]
  showRank?: boolean
  reorder?: boolean
}) {
  if (albums.length === 0) {
    return (
      <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
        Brak albumów w tym rankingu.
      </p>
    )
  }

  return (
    <ol className="mt-4 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
      {albums.map((album, index) => (
        <li key={album.id} className="flex items-center gap-4 px-4 py-3">
          {showRank ? <RankMedal index={index} /> : null}

          <Link href={`/library/${album.id}`} className="shrink-0">
            <AlbumCover src={album.cover_url} alt={album.title} className="size-12 rounded-lg" />
          </Link>

          <div className="min-w-0 flex-1">
            <Link
              href={`/library/${album.id}`}
              className="block truncate text-sm font-medium hover:underline"
            >
              {album.title}
              {album.is_favorite ? <Heart className="ml-1.5 inline size-3 fill-current text-primary" /> : null}
            </Link>
            <p className="truncate text-xs text-muted-foreground">
              {album.artist}
              {album.year ? ` · ${album.year}` : ''}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-3 text-xs">
            {album.played_count > 0 ? (
              <span className="text-muted-foreground">{album.played_count} odsłuchów</span>
            ) : null}
            {album.rating !== null ? (
              <span className="font-display text-base font-semibold text-primary">
                {album.rating.toFixed(1)}
              </span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </div>

          {reorder ? (
            <div className="flex shrink-0 items-center gap-1">
              <form action={moveAlbumAction}>
                <input type="hidden" name="id" value={album.id} />
                <input type="hidden" name="direction" value="up" />
                <button
                  type="submit"
                  title="W górę"
                  className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition hover:text-foreground"
                >
                  <ArrowUp className="size-3.5" />
                </button>
              </form>
              <form action={moveAlbumAction}>
                <input type="hidden" name="id" value={album.id} />
                <input type="hidden" name="direction" value="down" />
                <button
                  type="submit"
                  title="W dół"
                  className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition hover:text-foreground"
                >
                  <ArrowDown className="size-3.5" />
                </button>
              </form>
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  )
}

export default async function RankingsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>
}) {
  const session = await requireSession()
  const { view } = await searchParams
  const active: ViewId = (VIEWS.find((entry) => entry.id === view)?.id ?? 'rating') as ViewId

  const [byRating, byRank, byPlays, favorites, artists, genres] = await Promise.all([
    listAlbums(session.name, { sort: 'rating', limit: 50 }),
    listAlbums(session.name, { sort: 'rank', limit: 50 }),
    listAlbums(session.name, { sort: 'plays', limit: 50 }),
    listAlbums(session.name, { favoritesOnly: true, sort: 'rating', limit: 50 }),
    listArtists(session.name),
    listGenres(session.name),
  ])

  const ratedOnly = byRating.filter((album) => album.rating !== null)
  const manualOnly = byRank.filter((album) => album.rank_position !== null)
  const playedOnly = byPlays.filter((album) => album.played_count > 0)

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <header>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Rankingi</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Ocena liczbowa i ręczna pozycja są od siebie niezależne — zmiana oceny
            przelicza ranking „Wg oceny”, ale nie rusza kolejności ustawionej ręcznie.
          </p>
        </header>

        <nav className="mt-6 flex flex-wrap gap-2">
          {VIEWS.map((entry) => (
            <Link
              key={entry.id}
              href={`/rankings?view=${entry.id}`}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${
                active === entry.id
                  ? 'bg-primary/15 text-primary ring-1 ring-primary/30'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              }`}
            >
              <entry.icon className="size-3.5" />
              {entry.label}
            </Link>
          ))}
        </nav>

        <section className="mt-6">
          {active === 'rating' ? (
            <>
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Ranking według oceny
              </h2>
              <AlbumList albums={ratedOnly} showRank />
            </>
          ) : null}

          {active === 'manual' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg font-semibold tracking-tight">
                  Ręczny ranking
                </h2>
                {manualOnly.length === 0 ? (
                  <form action={seedRankingAction}>
                    <button
                      type="submit"
                      className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-sm transition hover:bg-muted"
                    >
                      Utwórz pozycje startowe z ocen
                    </button>
                  </form>
                ) : null}
              </div>
              <AlbumList albums={manualOnly} showRank reorder />
            </>
          ) : null}

          {active === 'plays' ? (
            <>
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Najczęściej słuchane albumy
              </h2>
              <AlbumList albums={playedOnly} showRank />
            </>
          ) : null}

          {active === 'favorites' ? (
            <>
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Ulubione albumy
              </h2>
              <AlbumList albums={favorites} showRank />
            </>
          ) : null}

          {active === 'artists' ? (
            <>
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Ranking wykonawców
              </h2>
              {artists.length === 0 ? (
                <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
                  Brak wykonawców w bibliotece.
                </p>
              ) : (
                <ol className="mt-4 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                  {artists.map((artist, index) => (
                    <li key={artist.artist} className="flex items-center gap-4 px-4 py-3">
                      <RankMedal index={index} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{artist.artist}</p>
                        <p className="text-xs text-muted-foreground">
                          {artist.albums} {artist.albums === 1 ? 'album' : 'albumów'} ·{' '}
                          {artist.plays} odsłuchów
                        </p>
                      </div>
                      <span className="font-display text-base font-semibold text-primary">
                        {artist.avgRating ? artist.avgRating.toFixed(2) : '—'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </>
          ) : null}

          {active === 'genres' ? (
            <>
              <h2 className="font-display text-lg font-semibold tracking-tight">Ranking gatunków</h2>
              {genres.length === 0 ? (
                <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
                  Żaden album nie ma jeszcze gatunku.
                </p>
              ) : (
                <ol className="mt-4 space-y-2">
                  {genres.map((genre, index) => {
                    const max = genres[0]?.count ?? 1
                    return (
                      <li
                        key={genre.genre}
                        className="flex items-center gap-4 rounded-xl border border-border/70 bg-card/40 px-4 py-3"
                      >
                        <RankMedal index={index} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-3">
                            <span className="truncate text-sm font-medium">{genre.genre}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {genre.count} {genre.count === 1 ? 'album' : 'albumów'}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${Math.round((genre.count / max) * 100)}%` }}
                            />
                          </div>
                        </div>
                        <Disc3 className="size-4 shrink-0 text-muted-foreground" />
                      </li>
                    )
                  })}
                </ol>
              )}
            </>
          ) : null}
        </section>
      </main>
    </>
  )
}
