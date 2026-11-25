import Link from 'next/link'
import { Compass, Library, Music4, Search, Sparkles, Tags, Users } from 'lucide-react'

import { DiscoverAddButton } from '@/app/discover/add-button'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { requireSession } from '@/lib/auth'
import {
  getArtistTopAlbums,
  getSimilarArtists,
  getSimilarTracks,
  getTagTopAlbums,
  getTopArtists,
  getTopAlbums,
  getTopTracks,
  searchAlbum,
  searchArtist,
  searchTrack,
  lfArtistName,
  lfAlbumName,
  pickLargestImage,
  type LastfmSession,
  type LfImage,
} from '@/lib/lastfm'
import { listAlbums } from '@/lib/albums'
import { getArtistImages, portraitFor } from '@/lib/artist-image'
import {
  browseCatalog,
  countCatalog,
  findCatalogByArtistTitles,
  getCatalogSize,
  libraryAlbumIds,
  listCatalogCategories,
  listCatalogGenres,
} from '@/lib/catalog'
import { searchReleaseGroups } from '@/lib/musicbrainz'

export const dynamic = 'force-dynamic'

const VIEWS = [
  { id: 'similar', label: 'Podobni wykonawcy', icon: Users },
  { id: 'recommended', label: 'Dla Ciebie', icon: Sparkles },
  { id: 'genres', label: 'Wg gatunku', icon: Tags },
  { id: 'catalog', label: 'Katalog', icon: Library },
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

/**
 * One catalog result. Discover browses the SONORA catalog, so every tile is an
 * album that already exists in the pool and can be assigned to My Library with
 * a single click — nothing here creates a new album.
 */
function AlbumTile({
  albumId,
  title,
  artist,
  coverUrl,
  year,
  category,
  inLibrary,
}: {
  albumId: string
  title: string
  artist: string
  coverUrl?: string | null
  year?: number | null
  category?: string | null
  inLibrary?: boolean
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
          <Link href={`/album/${albumId}`} prefetch={false} className="line-clamp-2 text-sm font-medium hover:underline">
            {title}
          </Link>
          <p className="line-clamp-1 text-xs text-muted-foreground">
            {artist}
            {year ? ` · ${year}` : ''}
          </p>
        </div>
        {category ? (
          <p className="text-[0.65rem] tracking-[0.18em] text-primary uppercase">{category}</p>
        ) : null}
        <DiscoverAddButton albumId={albumId} inLibrary={inLibrary} />
      </div>
    </li>
  )
}

/**
 * Resolves external results (Last.fm tags, MusicBrainz search) onto catalog
 * albums. A result that is not in the catalog yet is reported separately
 * instead of being shown as addable, because adding it is not possible until
 * the catalog import brings it in.
 */
async function matchToCatalog(
  username: string,
  candidates: Array<{ title: string; artist: string; coverUrl?: string | null; year?: number | null }>,
) {
  // One JSONB query replaces a serial SELECT for every external candidate.
  const catalogByPosition = await findCatalogByArtistTitles(
    username,
    candidates.map(({ artist, title }) => ({ artist, title })),
  ).catch(() => new Map())

  const matched: Array<{
    albumId: string
    title: string
    artist: string
    coverUrl: string | null
    year: number | null
    category: string | null
  }> = []
  const missing: typeof candidates = []

  candidates.forEach((candidate, position) => {
    const catalogAlbum = catalogByPosition.get(position)
    if (catalogAlbum) {
      matched.push({
        albumId: catalogAlbum.id,
        title: catalogAlbum.title,
        artist: catalogAlbum.artist,
        coverUrl: catalogAlbum.cover_url ?? candidate.coverUrl ?? null,
        year: catalogAlbum.year ?? candidate.year ?? null,
        category: catalogAlbum.category,
      })
    } else {
      missing.push(candidate)
    }
  })

  const owned = await libraryAlbumIds(
    username,
    matched.map((entry) => entry.albumId),
  ).catch(() => new Set<string>())

  return {
    albums: matched.map((entry) => ({ ...entry, inLibrary: owned.has(entry.albumId) })),
    missing,
  }
}

/**
 * Recommendations come from real Last.fm "similar artist" data, then get matched
 * back onto the SONORA catalog so every suggestion is one the user can actually
 * add. A suggestion outside the catalog is dropped rather than offered.
 */
async function loadRecommended(session: LastfmSession, username: string) {
  const [topTracks, alreadyPlayedAlbums] = await Promise.all([
    safe(getTopTracks(session, 15), []),
    safe(getTopAlbums(session, 100), []),
  ])
  const seeds = topTracks.slice(0, 8)
  const similarByTrack = await Promise.all(
    seeds.map((track) => safe(getSimilarTracks(session, extractArtistName(track) ?? '', track.name, 6), [])),
  )

  const artistScores = new Map<string, { name: string; score: number }>()
  similarByTrack.forEach((tracks, index) => {
    const seedWeight = Math.max(1, Number(seeds[index]?.playcount ?? 1))
    for (const track of tracks) {
      const artist = extractArtistName(track)
      if (!artist) continue
      const key = artist.trim().toLocaleLowerCase()
      if (!key) continue
      const score = (Number(track.match ?? 0) || 0.1) * Math.log2(seedWeight + 1)
      const current = artistScores.get(key)
      if (current) current.score += score
      else artistScores.set(key, { name: artist, score })
    }
  })

  const knownArtists = new Set((await safe(getTopArtists(session, 100), [])).map((artist) => artist.name.toLocaleLowerCase()))
  const suggestedArtists = [...artistScores.values()]
    .filter((artist) => !knownArtists.has(artist.name.toLocaleLowerCase()))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)

  const albumsByArtist = await Promise.all(
    suggestedArtists.map((artist) => safe(getArtistTopAlbums(session, artist.name, 3), [])),
  )
  const playedAlbumKeys = new Set(alreadyPlayedAlbums.map((album) =>
    `${album.name.trim().toLocaleLowerCase()}::${(extractArtistName(album) ?? '').trim().toLocaleLowerCase()}`,
  ))
  const candidates = albumsByArtist.flatMap((albums, index) => {
    const artist = suggestedArtists[index]
    return albums.map((album) => ({
      title: album.name,
      artist: extractArtistName(album) ?? artist.name,
      coverUrl: pickLargestImage(album.image),
    }))
  }).filter((album) =>
    !playedAlbumKeys.has(`${album.title.trim().toLocaleLowerCase()}::${album.artist.trim().toLocaleLowerCase()}`),
  )

  const { albums } = await matchToCatalog(username, dedupe(candidates).slice(0, 24))
  return {
    basedOn: seeds.slice(0, 5).map((track) => `${track.name} — ${extractArtistName(track) ?? 'Nieznany wykonawca'}`),
    albums: albums.slice(0, 12),
  }
}

/**
 * "Because you rated…" — starts from the artists of the user's highest-rated
 * library albums and walks Last.fm's similarity graph. Every input is real:
 * the rating comes from SONORA, the similarity from Last.fm.
 */
async function loadRatedRecommendations(session: LastfmSession, username: string) {
  const rated = await listAlbums(session.name, {
    sort: 'rating',
    limit: 5,
  }).catch(() => [])

  const ratedArtists = [...new Set(rated.map((album) => album.artist))].slice(0, 3)
  const similarByArtist = await Promise.all(
    ratedArtists.map((artist) => safe(getSimilarArtists(session, artist, 3), [])),
  )
  const seen = new Set<string>()
  const similar = similarByArtist.flat().filter((entry) => {
    const key = entry.name.trim().toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 6)

  const albumsByArtist = await Promise.all(
    similar.map((entry) => safe(getArtistTopAlbums(session, entry.name, 1), [])),
  )
  const candidates = albumsByArtist.flatMap((albums, index) => {
    const artist = similar[index]
    return albums.map((album) => ({
      title: album.name,
      artist: extractArtistName(album) ?? artist.name,
      coverUrl: pickLargestImage(album.image),
    }))
  })

  const { albums } = await matchToCatalog(username, dedupe(candidates).slice(0, 14))
  return { basedOn: ratedArtists, albums: albums.slice(0, 9) }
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
  searchParams: Promise<{
    view?: string
    q?: string
    tag?: string
    artist?: string
    category?: string
    genre?: string
    sort?: string
    page?: string
  }>
}) {
  const session = await requireSession()
  const params = await searchParams
  const view: ViewId = (VIEWS.find((entry) => entry.id === params.view)?.id ?? 'similar') as ViewId

  const tag = params.tag?.trim() || 'rock'
  const query = params.q?.trim() ?? ''

  /* --- catalog browse --------------------------------------------------- */
  // The catalog is the pool Discover browses: every tile here can be assigned
  // to My Library, and nothing on this screen creates an album.
  const catalogCategory = params.category || undefined
  const catalogGenre = params.genre || undefined
  const catalogSort = (params.sort as 'title' | 'artist' | 'year' | 'recent') || 'title'
  const pageSize = 60
  const catalogPage = Math.max(Number(params.page ?? '1') || 1, 1)
  const catalogOffset = (catalogPage - 1) * pageSize

  const catalogFilters = {
    search: query || undefined,
    category: catalogCategory,
    genre: catalogGenre,
    sort: catalogSort,
  }

  const [catalogRows, catalogCategories, catalogGenres, catalogTotal, catalogMatching] =
    await Promise.all([
      view === 'catalog'
        ? browseCatalog(session.name, {
            ...catalogFilters,
            limit: pageSize,
            offset: catalogOffset,
          }).catch(() => [])
        : Promise.resolve([]),
      view === 'catalog'
        ? listCatalogCategories(session.name).catch(() => [])
        : Promise.resolve([]),
      view === 'catalog'
        ? listCatalogGenres(session.name).catch(() => [])
        : Promise.resolve([]),
      view === 'catalog' ? getCatalogSize(session.name).catch(() => 0) : Promise.resolve(0),
      view === 'catalog'
        ? countCatalog(session.name, catalogFilters).catch(() => 0)
        : Promise.resolve(0),
    ])
  const catalogPages = Math.max(Math.ceil(catalogMatching / pageSize), 1)

  /* --- similar artists ------------------------------------------------- */
  let similar: Array<{ name: string; url: string; image?: LfImage[]; portrait: string | null }> = []
  let similarBasedOn: string[] = []

  if (view === 'similar') {
    const topTracks = await safe(getTopTracks(session, 12), [])
    const seeds = topTracks.slice(0, 8)
    similarBasedOn = seeds.slice(0, 4).map((track) =>
      `${track.name} — ${extractArtistName(track) ?? 'Nieznany wykonawca'}`,
    )
    const results = await Promise.all(
      seeds.map((track) => safe(
        getSimilarTracks(session, extractArtistName(track) ?? '', track.name, 6),
        [],
      )),
    )
    const artistScores = new Map<string, { name: string; url: string; image?: LfImage[]; score: number }>()
    results.forEach((tracks) => {
      for (const track of tracks) {
        const name = extractArtistName(track)
        if (!name) continue
        const key = name.trim().toLocaleLowerCase()
        if (!key) continue
        const current = artistScores.get(key)
        const score = Number(track.match ?? 0) || 0.1
        if (current) current.score += score
        else {
          const artistUrl = typeof track.artist === 'object' && track.artist !== null &&
            'url' in track.artist && typeof track.artist.url === 'string'
            ? track.artist.url
            : `https://www.last.fm/music/${encodeURIComponent(name)}`
          artistScores.set(key, { name, url: artistUrl, image: track.image, score })
        }
      }
    })
    const knownArtists = new Set((await safe(getTopArtists(session, 100), [])).map((artist) => artist.name.toLocaleLowerCase()))
    const unique = [...artistScores.values()]
      .filter((artist) => !knownArtists.has(artist.name.toLocaleLowerCase()))
      .sort((a, b) => b.score - a.score)
    const portraits = await getArtistImages(unique.slice(0, 12).map((artist) => artist.name), session)
    similar = unique.slice(0, 12).map((artist) => ({
      name: artist.name,
      url: artist.url,
      image: artist.image,
      portrait: portraitFor(artist, portraits),
    }))
  }

  /* --- recommendations -------------------------------------------------- */
  let recommended: Awaited<ReturnType<typeof loadRecommended>> = { basedOn: [], albums: [] }
  let ratedBased: Awaited<ReturnType<typeof loadRatedRecommendations>> = {
    basedOn: [],
    albums: [],
  }
  if (view === 'recommended') {
    ;[recommended, ratedBased] = await Promise.all([
      loadRecommended(session, session.name),
      loadRatedRecommendations(session, session.name),
    ])
  }

  /* --- genre browsing --------------------------------------------------- */
  let genreAlbums: Awaited<ReturnType<typeof matchToCatalog>>['albums'] = []
  if (view === 'genres') {
    const albums = await safe(getTagTopAlbums(session, tag, 18), [])
    genreAlbums = (
      await matchToCatalog(
        session.name,
        albums.map((album) => ({
          title: album.name,
          artist: extractArtistName(album) ?? 'Nieznany wykonawca',
          coverUrl: pickLargestImage(album.image),
        })),
      )
    ).albums.slice(0, 12)
  }

  /* --- search ----------------------------------------------------------- */
  let artistHits: Array<{ name: string; url: string }> = []
  let albumHits: Awaited<ReturnType<typeof matchToCatalog>>['albums'] = []
  let trackHits: Array<{ title: string; artist: string; album: string | null }> = []
  let notInCatalog: Array<{ title: string; artist: string }> = []

  if (view === 'search' && query.length >= 2) {
    // The catalog is searched first: it is the only pool a user can add from.
    const catalogHits = await safe(browseCatalog(session.name, { search: query, limit: 24 }), [])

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

    // External hits are matched onto the catalog and shown only when they land
    // there, so "Add to Library" is never offered for something that does not
    // exist in the pool.
    const seen = new Set(catalogHits.map((album) => album.id))
    const external = dedupe([
      ...lfmAlbums.map((album) => ({
        title: album.name,
        artist: extractArtistName(album) ?? 'Nieznany wykonawca',
        coverUrl: pickLargestImage(album.image),
      })),
      ...mbResults.map((result) => ({
        title: result.title,
        artist: result.artist,
        coverUrl: result.coverUrl,
      })),
    ]).filter((candidate) => !seen.has(candidate.title.toLowerCase()))

    const matched = await matchToCatalog(session.name, external.slice(0, 12))
    notInCatalog = matched.missing.map((entry) => ({
      title: entry.title,
      artist: entry.artist,
    }))

    albumHits = [
      ...catalogHits.map((album) => ({
        albumId: album.id,
        title: album.title,
        artist: album.artist,
        coverUrl: album.cover_url,
        year: album.year,
        category: album.category,
        inLibrary: album.inLibrary,
      })),
      ...matched.albums,
    ].slice(0, 18)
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
            Rekomendacje analizują Twoje najczęściej słuchane utwory, szukają do nich podobnych nagrań i wykonawców, a potem dobierają albumy z katalogu SONORA.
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
              Wykonawcy podobni do utworów, których słuchasz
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
                {similar.map((artist) => {
                  // The cover of one of the artist's albums stands in for the
                  // photo Last.fm no longer has; the placeholder appears only
                  // when none of their albums has artwork either.
                  const image = artist.portrait
                  return (
                    <li key={artist.name} className="space-y-2">
                      <a href={artist.url} target="_blank" rel="noreferrer" className="group block">
                        <div className="aspect-square overflow-hidden rounded-xl border border-border/60 bg-muted">
                          {image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={image}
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
                  )
                })}
              </ul>
            )}
          </section>
        ) : null}

        {view === 'recommended' ? (
          <section className="mt-8">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Albumy dopasowane do Twoich odsłuchów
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

        {view === 'catalog' ? (
          <section className="mt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Katalog SONORA
              </h2>
              <p className="text-xs text-muted-foreground">
                {catalogTotal} {catalogTotal === 1 ? 'album' : 'albumów'} w puli
                {catalogMatching !== catalogTotal
                  ? ` · ${catalogMatching} po filtrach`
                  : ''}
              </p>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              To jest wspólna baza albumów SONORA. Wybierz z niej to, co chcesz mieć
              w swojej bibliotece — dodanie przypisuje album do Ciebie, nie tworzy go
              od nowa.
            </p>

            <form method="get" className="mt-5 flex flex-wrap items-end gap-3">
              <input type="hidden" name="view" value="catalog" />
              {/* A new filter starts again from the first page. */}
              <label className="min-w-[200px] flex-1">
                <span className="sr-only">Szukaj w katalogu</span>
                <input
                  name="q"
                  defaultValue={query}
                  placeholder="Wykonawca lub album"
                  className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
                />
              </label>

              <label>
                <span className="mb-1 block text-xs text-muted-foreground">Kategoria</span>
                <select
                  name="category"
                  defaultValue={catalogCategory ?? ''}
                  className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
                >
                  <option value="">Wszystkie</option>
                  {catalogCategories.map((entry) => (
                    <option key={entry.category} value={entry.category}>
                      {entry.category} ({entry.albums})
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span className="mb-1 block text-xs text-muted-foreground">Gatunek</span>
                <select
                  name="genre"
                  defaultValue={catalogGenre ?? ''}
                  className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
                >
                  <option value="">Wszystkie</option>
                  {catalogGenres.map((entry) => (
                    <option key={entry.genre} value={entry.genre}>
                      {entry.genre} ({entry.albums})
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span className="mb-1 block text-xs text-muted-foreground">Sortuj</span>
                <select
                  name="sort"
                  defaultValue={catalogSort}
                  className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
                >
                  <option value="title">Tytuł</option>
                  <option value="artist">Wykonawca</option>
                  <option value="year">Rok</option>
                  <option value="recent">Najnowsze</option>
                </select>
              </label>

              <button
                type="submit"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
              >
                <Search className="size-4" />
                Pokaż
              </button>
            </form>

            {catalogRows.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
                {catalogTotal === 0
                  ? 'Katalog SONORA jest jeszcze pusty. Zasil go z Ustawień, zanim zaczniesz dodawać albumy do biblioteki.'
                  : 'Żaden album w katalogu nie pasuje do tych filtrów.'}
              </p>
            ) : (
              <>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {catalogRows.map((album) => (
                    <AlbumTile
                      key={album.id}
                      albumId={album.id}
                      title={album.title}
                      artist={album.artist}
                      coverUrl={album.cover_url}
                      year={album.year}
                      category={album.category}
                      inLibrary={album.inLibrary}
                    />
                  ))}
                </ul>

                {catalogPages > 1 ? (
                  <nav className="mt-6 flex items-center justify-between gap-3 text-sm">
                    {catalogPage > 1 ? (
                      <Link
                        href={`/discover?view=catalog&q=${encodeURIComponent(query)}&category=${encodeURIComponent(catalogCategory ?? '')}&genre=${encodeURIComponent(catalogGenre ?? '')}&sort=${catalogSort}&page=${catalogPage - 1}`}
                        className="rounded-lg border border-border px-3 py-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                      >
                        ← Poprzednia
                      </Link>
                    ) : (
                      <span />
                    )}
                    <span className="text-xs text-muted-foreground">
                      Strona {catalogPage} z {catalogPages}
                    </span>
                    {catalogPage < catalogPages ? (
                      <Link
                        href={`/discover?view=catalog&q=${encodeURIComponent(query)}&category=${encodeURIComponent(catalogCategory ?? '')}&genre=${encodeURIComponent(catalogGenre ?? '')}&sort=${catalogSort}&page=${catalogPage + 1}`}
                        className="rounded-lg border border-border px-3 py-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                      >
                        Następna →
                      </Link>
                    ) : (
                      <span />
                    )}
                  </nav>
                ) : null}
              </>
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
                  <h3 className="font-display text-base font-semibold tracking-tight">
                    Albumy z katalogu
                  </h3>
                  {albumHits.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">Brak wyników.</p>
                  ) : (
                    <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                      {albumHits.map((album) => (
                        <AlbumTile key={`${album.artist}-${album.title}`} {...album} />
                      ))}
                    </ul>
                  )}
                {notInCatalog.length > 0 ? (
                    <div className="mt-4 rounded-xl border border-dashed border-border/70 px-3 py-3">
                      <p className="text-xs text-muted-foreground">
                        <span className="text-foreground">Not in SONORA Catalog</span> — te
                        wyniki istnieją w Last.fm / MusicBrainz, ale nie w puli SONORA, więc
                        nie da się ich dodać do biblioteki:
                      </p>
                      <ul className="mt-2 space-y-1">
                        {notInCatalog.map((entry) => (
                          <li key={`${entry.artist}-${entry.title}`} className="truncate text-xs">
                            {entry.artist} — {entry.title}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                Wpisz co najmniej 2 znaki, żeby wyszukać w katalogu SONORA oraz w Last.fm
                i MusicBrainz.
              </p>
            )}
          </section>
        ) : null}
      </main>
    </>
  )
}
