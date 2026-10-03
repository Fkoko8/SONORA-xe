import Link from 'next/link'
import { Compass, Music4, Search, Sparkles, Tags, Users } from 'lucide-react'

import { DiscoverAddButton } from '@/app/discover/add-button'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { requireSession } from '@/lib/auth'
import {
  getArtistTopAlbums,
  getSimilarArtists,
  getTagTopAlbums,
  getTopArtists,
  searchAlbum,
  searchArtist,
  searchTrack,
  lfArtistName,
  lfAlbumName,
  type LastfmSession,
} from '@/lib/lastfm'
import { listAlbums } from '@/lib/albums'
import { searchReleaseGroups } from '@/lib/musicbrainz'

export const dynamic = 'force-dynamic'

const VIEWS = [
  { id: 'similar', label: 'Podobni wykonawcy', icon: Users },
  { id: 'recommended', label: 'Dla Ciebie', icon: Sparkles },
  { id: 'genres', label: 'Wg gatunku', icon: Tags },
  { id: 'search', label: 'Szukaj', icon: Search },
] as const

type ViewId = (typeof VIEWS)[number]['id']

const DEFAULT_TAGS = ['rock', 'pop', 'electronic', 'hip hop', 'jazz', 'metal', 'indie', 'classical']

async function safe<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise
  } catch {
    return fallback
  }
}

function AlbumTile({
  title,
  artist,
  coverUrl,
  mbid,
}: {
  title: string
  artist: string
  coverUrl?: string | null
  mbid?: string | null
}) {
  return (
    <li className="flex gap-3 rounded-2xl border border-border/70 bg-card/50 p-3 backdrop-blur">
      <AlbumCover
        src={coverUrl}
        alt={title}
        className="size-20 shrink-0 rounded-xl"
        iconClassName="size-5"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="line-clamp-2 text-sm font-medium">{title}</p>
          <p className="line-clamp-1 text-xs text-muted-foreground">{artist}</p>
        </div>
        <DiscoverAddButton title={title} artist={artist} coverUrl={coverUrl} mbid={mbid} />
      </div>
    </li>
  )
}

async function loadRecommended(session: LastfmSession) {
  const top = await safe(getTopArtists(session, 3), [])
  const albums: Array<{ title: string; artist: string; coverUrl?: string | null }> = []

  for (const artist of top) {
    const similar = await safe(getSimilarArtists(session, artist.name, 3), [])
    for (const entry of similar) {
      const topAlbums = await safe(getArtistTopAlbums(session, entry.name, 1), [])
      for (const album of topAlbums) {
        albums.push({
          title: album.name,
          artist: extractArtistName(album) ?? entry.name,
          coverUrl: album.image?.[3]?.['#text'] || null,
        })
      }
    }
  }

  // Recommendations come from real "similar artist" data, never invented.
  return { basedOn: top.map((artist) => artist.name), albums: dedupe(albums).slice(0, 12) }
}

/**
 * "Because you rated…" — starts from the artists of the user's highest-rated
 * library albums and walks Last.fm's similarity graph. Every input is real:
 * the rating comes from SONORA, the similarity from Last.fm.
 */
async function loadRatedRecommendations(session: LastfmSession) {
  const rated = await listAlbums(session.name, {
    sort: 'rating',
    limit: 5,
  }).catch(() => [])

  const ratedArtists = [...new Set(rated.map((album) => album.artist))].slice(0, 3)
  const albums: Array<{ title: string; artist: string; coverUrl?: string | null }> = []

  for (const artist of ratedArtists) {
    const similar = await safe(getSimilarArtists(session, artist, 3), [])
    for (const entry of similar.slice(0, 2)) {
      const topAlbums = await safe(getArtistTopAlbums(session, entry.name, 1), [])
      for (const album of topAlbums) {
        albums.push({
          title: album.name,
          artist: extractArtistName(album) ?? entry.name,
          coverUrl: album.image?.[3]?.['#text'] || null,
        })
      }
    }
  }

  return { basedOn: ratedArtists, albums: dedupe(albums).slice(0, 9) }
}

function extractArtistName(album: { artist?: unknown }) {
  const artist = album.artist
  if (typeof artist === 'string') return artist
  if (artist && typeof artist === 'object' && 'name' in artist) {
    return String((artist as { name?: unknown }).name ?? '')
  }
  return null
}

function dedupe<T extends { title: string; artist: string }>(items: T[]) {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = `${item.artist.toLowerCase()}::${item.title.toLowerCase()}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; q?: string; tag?: string; artist?: string }>
}) {
  const session = await requireSession()
  const params = await searchParams
  const view: ViewId = (VIEWS.find((entry) => entry.id === params.view)?.id ?? 'similar') as ViewId

  const tag = params.tag?.trim() || 'rock'

  /* --- similar artists ------------------------------------------------- */
  let similar: Array<{ name: string; url: string; image?: Array<{ '#text': string; size: string }> }> = []
  let similarBasedOn: string[] = []

  if (view === 'similar') {
    const top = await safe(getTopArtists(session, 5), [])
    similarBasedOn = top.map((artist) => artist.name)
    const results = await Promise.all(
      top.slice(0, 3).map((artist) => safe(getSimilarArtists(session, artist.name, 6), [])),
    )
    const seen = new Set<string>()
    similar = results.flat().filter((artist) => {
      const key = artist.name.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  /* --- recommendations -------------------------------------------------- */
  let recommended: Awaited<ReturnType<typeof loadRecommended>> = { basedOn: [], albums: [] }
  let ratedBased: Awaited<ReturnType<typeof loadRatedRecommendations>> = {
    basedOn: [],
    albums: [],
  }
  if (view === 'recommended') {
    ;[recommended, ratedBased] = await Promise.all([
      loadRecommended(session),
      loadRatedRecommendations(session),
    ])
  }

  /* --- genre browsing --------------------------------------------------- */
  let genreAlbums: Array<{ title: string; artist: string; coverUrl?: string | null }> = []
  if (view === 'genres') {
    const albums = await safe(getTagTopAlbums(session, tag, 12), [])
    genreAlbums = albums.map((album) => ({
      title: album.name,
      artist: extractArtistName(album) ?? 'Nieznany wykonawca',
      coverUrl: album.image?.[3]?.['#text'] || null,
    }))
  }

  /* --- search ----------------------------------------------------------- */
  const query = params.q?.trim() ?? ''
  let artistHits: Array<{ name: string; url: string }> = []
  let albumHits: Array<{ title: string; artist: string; coverUrl?: string | null; mbid?: string | null }> = []
  let trackHits: Array<{ title: string; artist: string; album: string | null }> = []

  if (view === 'search' && query.length >= 2) {
    const [lfmArtists, lfmAlbums, lfmTracks, mbResults] = await Promise.all([
      safe(searchArtist(session, query, 6), []),
      safe(searchAlbum(session, query, 6), []),
      safe(searchTrack(session, query, 8), []),
      safe(searchReleaseGroups(query, 6), []),
    ])

    trackHits = lfmTracks.map((track) => ({
      title: track.name,
      artist: lfArtistName(track.artist) ?? 'Nieznany wykonawca',
      album: lfAlbumName(track.album),
    }))

    artistHits = lfmArtists.map((artist) => ({ name: artist.name, url: artist.url }))
    albumHits = dedupe([
      ...lfmAlbums.map((album) => ({
        title: album.name,
        artist: extractArtistName(album) ?? 'Nieznany wykonawca',
        coverUrl: album.image?.[3]?.['#text'] || null,
        mbid: null,
      })),
      // MusicBrainz hits carry an MBID, so the added album also gets a tracklist.
      ...mbResults.map((result) => ({
        title: result.title,
        artist: result.artist,
        coverUrl: result.coverUrl,
        mbid: result.mbid,
      })),
    ]).slice(0, 12)
  }

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <header>
          <h1 className="font-display flex items-center gap-2 text-3xl font-semibold tracking-tight">
            <Compass className="size-7 text-primary" />
            Odkrywaj
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Rekomendacje powstają z prawdziwych danych Last.fm: podobieństwa wykonawców i ich
            najpopularniejszych albumów. Nic nie jest generowane sztucznie.
          </p>
        </header>

        <nav className="mt-6 flex flex-wrap gap-2">
          {VIEWS.map((entry) => (
            <Link
              key={entry.id}
              href={`/discover?view=${entry.id}${entry.id === 'genres' ? `&tag=${encodeURIComponent(tag)}` : ''}`}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${
                view === entry.id
                  ? 'bg-primary/15 text-primary ring-1 ring-primary/30'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              }`}
            >
              <entry.icon className="size-3.5" />
              {entry.label}
            </Link>
          ))}
        </nav>

        {view === 'similar' ? (
          <section className="mt-8">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Podobni do Twoich najczęstszych wykonawców
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {similarBasedOn.length > 0
                ? `Na podstawie: ${similarBasedOn.join(', ')}`
                : 'Brak danych z Last.fm — za mało odsłuchów.'}
            </p>

            {similar.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
                Last.fm nie zwrócił podobnych wykonawców.
              </p>
            ) : (
              <ul className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                {similar.map((artist) => (
                  <li key={artist.name} className="space-y-2">
                    <a href={artist.url} target="_blank" rel="noreferrer" className="group block">
                      <div className="aspect-square overflow-hidden rounded-xl border border-border/60 bg-muted">
                        {artist.image?.[3]?.['#text'] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={artist.image[3]['#text']}
                            alt={artist.name}
                            loading="lazy"
                            className="size-full object-cover transition duration-500 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex size-full items-center justify-center text-muted-foreground">
                            <Music4 className="size-5" />
                          </div>
                        )}
                      </div>
                      <p className="mt-2 truncate text-sm font-medium">{artist.name}</p>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {view === 'recommended' ? (
          <section className="mt-8">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Bo słuchałeś tych wykonawców
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {recommended.basedOn.length > 0
                ? `Na podstawie wykonawców: ${recommended.basedOn.join(', ')}`
                : 'Brak danych — potrzebne są odsłuchy na Last.fm.'}
            </p>

            {recommended.albums.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
                Nie udało się zebrać rekomendacji.
              </p>
            ) : (
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {recommended.albums.map((album) => (
                  <AlbumTile key={`${album.artist}-${album.title}`} {...album} />
                ))}
              </ul>
            )}

            <h2 className="font-display mt-8 text-lg font-semibold tracking-tight">
              Bo wysoko oceniłeś ich albumy
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {ratedBased.basedOn.length > 0
                ? `Od artystów Twoich najlepiej ocenionych albumów: ${ratedBased.basedOn.join(', ')}`
                : 'Oceń kilka albumów, a pojawią się tu rekomendacje na ich podstawie.'}
            </p>

            {ratedBased.albums.length === 0 ? null : (
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {ratedBased.albums.map((album) => (
                  <AlbumTile key={`${album.artist}-${album.title}`} {...album} />
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {view === 'genres' ? (
          <section className="mt-8">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Popularne albumy w gatunku
            </h2>

            <div className="mt-3 flex flex-wrap gap-2">
              {DEFAULT_TAGS.map((entry) => (
                <Link
                  key={entry}
                  href={`/discover?view=genres&tag=${encodeURIComponent(entry)}`}
                  className={`rounded-lg px-2.5 py-1 text-sm transition ${
                    entry === tag
                      ? 'bg-primary/15 text-primary ring-1 ring-primary/30'
                      : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {entry}
                </Link>
              ))}
            </div>

            <form method="get" className="mt-4 flex max-w-sm gap-2">
              <input type="hidden" name="view" value="genres" />
              <input
                name="tag"
                defaultValue={tag}
                placeholder="Własny tag, np. shoegaze"
                className="h-9 flex-1 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
              />
              <button
                type="submit"
                className="h-9 rounded-lg border border-border px-3 text-sm transition hover:bg-muted"
              >
                Pokaż
              </button>
            </form>

            {genreAlbums.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
                Brak albumów dla tagu „{tag}”.
              </p>
            ) : (
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {genreAlbums.map((album) => (
                  <AlbumTile key={`${album.artist}-${album.title}`} {...album} />
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {view === 'search' ? (
          <section className="mt-8">
            <form method="get" className="flex max-w-xl gap-2">
              <input type="hidden" name="view" value="search" />
              <input
                name="q"
                defaultValue={query}
                placeholder="Wykonawca lub album"
                className="h-10 flex-1 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
              />
              <button
                type="submit"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
              >
                <Search className="size-4" />
                Szukaj
              </button>
            </form>

            {query.length >= 2 ? (
              <div className="mt-6 grid gap-8 lg:grid-cols-3">
                <div>
                  <h3 className="font-display text-base font-semibold tracking-tight">Wykonawcy</h3>
                  {artistHits.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">Brak wyników.</p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {artistHits.map((artist) => (
                        <li key={artist.name}>
                          <a
                            href={artist.url}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-2 text-sm hover:underline"
                          >
                            <Users className="size-3.5 text-muted-foreground" />
                            {artist.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="font-display text-base font-semibold tracking-tight">Utwory</h3>
                  {trackHits.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">Brak wyników.</p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {trackHits.map((track, index) => (
                        <li
                          key={`${track.artist}-${track.title}-${index}`}
                          className="flex items-center gap-2 text-sm"
                        >
                          <Music4 className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate">
                            {track.title}
                            <span className="text-muted-foreground"> — {track.artist}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="font-display text-base font-semibold tracking-tight">Albumy</h3>
                  {albumHits.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">Brak wyników.</p>
                  ) : (
                    <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                      {albumHits.map((album) => (
                        <AlbumTile key={`${album.artist}-${album.title}`} {...album} />
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                Wpisz co najmniej 2 znaki, żeby wyszukać w Last.fm i MusicBrainz.
              </p>
            )}
          </section>
        ) : null}
      </main>
    </>
  )
}
