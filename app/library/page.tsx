import Link from 'next/link' 
import { Album as AlbumIcon, ArrowUpRight, Music4 } from 'lucide-react'

import { AddAlbumPanel } from '@/app/library/add-album'
import { AlbumQuickActions } from '@/app/library/album-actions'
import { BulkCheckbox, BulkProvider } from '@/app/library/bulk'
import { LibraryFilters, type LibraryQuery } from '@/app/library/library-filters'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import {
  listAlbums,
  listGenres,
  STATUS_LABELS,
  type AlbumFilters,
  type AlbumStatus,
} from '@/lib/albums'
import { requireSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

function toFilters(query: LibraryQuery): AlbumFilters {
  const ratingMin = query.ratingMin ? Number(query.ratingMin) : undefined
  const ratingMax = query.ratingMax ? Number(query.ratingMax) : undefined
  const yearFrom = query.yearFrom ? Number(query.yearFrom) : undefined
  const yearTo = query.yearTo ? Number(query.yearTo) : undefined
  return {
    search: query.q,
    artist: query.artist,
    statuses: query.status
      ? [query.status as AlbumStatus]
      : query.unlistened === '1'
        ? ['want_to_listen', 'listening']
        : undefined,
    genre: query.genre || undefined,
    ratingMin: Number.isFinite(ratingMin) ? ratingMin : undefined,
    ratingMax: Number.isFinite(ratingMax) ? ratingMax : undefined,
    yearFrom: Number.isFinite(yearFrom) ? yearFrom : undefined,
    yearTo: Number.isFinite(yearTo) ? yearTo : undefined,
    favoritesOnly: query.fav === '1',
    unratedOnly: query.unrated === '1',
    hasReview: query.review === 'with',
    noReview: query.review === 'without',
    playedOnce: query.played === 'once',
    unplayedOnly: query.played === 'never',
    sort: (query.sort as AlbumFilters['sort']) ?? 'recent',
    limit: 200,
  }
}

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<LibraryQuery>
}) {
  const session = await requireSession()
  const query = await searchParams

  let albums: Awaited<ReturnType<typeof listAlbums>> = []
  let genres: Awaited<ReturnType<typeof listGenres>> = []
  let error: string | null = null

  try {
    ;[albums, genres] = await Promise.all([
      listAlbums(session.name, toFilters(query)),
      listGenres(session.name),
    ])
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'Nie udało się odczytać biblioteki.'
  }

  const hasFilters = Boolean(
    query.q ||
      query.artist ||
      query.status ||
      query.genre ||
      query.fav ||
      query.unrated ||
      query.unlistened ||
      query.ratingMin ||
      query.ratingMax ||
      query.yearFrom ||
      query.yearTo ||
      query.review ||
      query.played,
  )

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-7xl px-6 py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">
              Moja biblioteka
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {albums.length} {albums.length === 1 ? 'album' : 'albumów'}
              {hasFilters ? ' po filtrach' : ''}
            </p>
          </div>
        </header>

        <div className="mt-6 space-y-4">
          <AddAlbumPanel />
          <LibraryFilters query={query} genres={genres} />
        </div>

        {error ? (
          <div className="mt-8 rounded-2xl border border-destructive/40 bg-destructive/10 p-6">
            <h2 className="font-display text-lg font-semibold">Problem z bazą danych</h2>
            <p className="mt-1 text-sm text-destructive">{error}</p>
          </div>
        ) : null}

        {!error && albums.length === 0 ? (
          <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/30 px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 ring-1 ring-primary/30">
              {hasFilters ? (
                <Music4 className="size-5 text-primary" />
              ) : (
                <AlbumIcon className="size-5 text-primary" />
              )}
            </span>
            <h2 className="font-display mt-4 text-xl font-semibold tracking-tight">
              {hasFilters ? 'Brak wyników' : 'Biblioteka jest pusta'}
            </h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              {hasFilters
                ? 'Żaden album nie spełnia tych kryteriów. Wyczyść filtry, żeby zobaczyć całą bibliotekę.'
                : 'Dodaj pierwszy album powyżej — wyszukaj go w MusicBrainz albo wpisz dane ręcznie.'}
            </p>
            {hasFilters ? (
              <Link
                href="/library"
                className="mt-5 inline-flex h-9 items-center rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
              >
                Wyczyść filtry
              </Link>
            ) : null}
          </div>
        ) : null}

        {!error && albums.length > 0 ? (
          <BulkProvider>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {albums.map((album) => (
                <li
                  key={album.id}
                  className="flex gap-4 rounded-2xl border border-border/70 bg-card/50 p-4 backdrop-blur transition hover:border-primary/30"
                >
                  <Link href={`/library/${album.id}`} className="shrink-0">
                    <AlbumCover
                      src={album.cover_url}
                      alt={album.title}
                      className="size-24 rounded-xl"
                    />
                  </Link>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div>
                      <Link
                        href={`/library/${album.id}`}
                        className="line-clamp-1 font-medium hover:underline"
                      >
                        {album.title}
                      </Link>
                      <p className="line-clamp-1 text-sm text-muted-foreground">
                        {album.artist}
                        {album.year ? ` · ${album.year}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="rounded-md bg-muted px-1.5 py-0.5">
                        {STATUS_LABELS[album.status]}
                      </span>
                      {album.genre ? (
                        <span className="rounded-md bg-muted px-1.5 py-0.5">{album.genre}</span>
                      ) : null}
                      {album.played_count > 0 ? (
                        <span>{album.played_count} odsłuchów</span>
                      ) : null}
                      <BulkCheckbox id={album.id} title={album.title} />
                    </div>

                    <AlbumQuickActions
                      id={album.id}
                      rating={album.rating}
                      status={album.status}
                      favorite={album.is_favorite}
                    />

                    <Link
                      href={`/library/${album.id}`}
                      className="inline-flex items-center gap-1 text-xs text-primary transition hover:underline"
                    >
                      Szczegóły
                      <ArrowUpRight className="size-3" />
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </BulkProvider>
        ) : null}
      </main>
    </>
  )
}
