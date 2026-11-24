import Link from 'next/link'
import { Dices, Music4, Plus } from 'lucide-react'

import { DiscoverAddButton } from '@/app/discover/add-button'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import {
  countUnplayedAlbums,
  listUnplayedAlbums,
  listUnplayedGenres,
  type AlbumFilters,
} from '@/lib/albums'
import { requireSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 24

type Query = {
  q?: string
  artist?: string
  genre?: string
  yearFrom?: string
  yearTo?: string
  page?: string
}

/**
 * PANEL 2 — Do odsłuchania: the backlog, and the pool the roulette draws from.
 *
 * The catalog was imported as a list of records to get to, so most of it is
 * unheard: 92 albums here against 14 already played. This is therefore the
 * panel the roulette offers from, which is why the rule is exactly the inverse
 * of the played panel — an album cannot be in both, so listening to one moves
 * it and the draw never repeats something already heard.
 *
 * Membership is not required for a row to appear: the pool is the catalog. What
 * the panel adds is the two ways forward — add it to the collection, or go
 * straight to the roulette.
 */
export default async function UnplayedPage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await requireSession()
  const query = await searchParams

  const page = Math.max(Number(query.page ?? '1') || 1, 1)
  const yearFrom = Number(query.yearFrom)
  const yearTo = Number(query.yearTo)

  const filters: AlbumFilters = {
    search: query.q,
    artist: query.artist,
    genre: query.genre,
    yearFrom: Number.isFinite(yearFrom) ? yearFrom : undefined,
    yearTo: Number.isFinite(yearTo) ? yearTo : undefined,
  }

  let albums: Awaited<ReturnType<typeof listUnplayedAlbums>> = []
  let genres: Awaited<ReturnType<typeof listUnplayedGenres>> = []
  let total = 0
  let error: string | null = null

  try {
    const offset = (page - 1) * PAGE_SIZE
    albums = await listUnplayedAlbums(session.name, { ...filters, limit: PAGE_SIZE, offset })
    total = await countUnplayedAlbums(session.name, filters)
    genres = await listUnplayedGenres(session.name)
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'Nie udało się odczytać puli albumów.'
  }

  const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1)
  const hasFilters = Boolean(query.q || query.artist || query.genre || query.yearFrom || query.yearTo)

  function pageHref(nextPage: number) {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === '' || key === 'page') continue
      params.set(key, value)
    }
    if (nextPage > 1) params.set('page', String(nextPage))
    const qs = params.toString()
    return qs ? `/unplayed?${qs}` : '/unplayed'
  }

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-7xl px-6 py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">Do odsłuchania</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {total} {total === 1 ? 'album' : 'albumów'}
              {hasFilters ? ' po filtrach' : ''} · z tej puli losuje ruletka
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/roulette"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
            >
              <Dices className="size-4" />
              Losuj
            </Link>
            <Link
              href="/discover?view=catalog"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
            >
              <Plus className="size-4" />
              Dodaj z katalogu
            </Link>
          </div>
        </header>

        <form method="get" action="/unplayed" className="mt-6 flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted-foreground sm:min-w-[220px]">
            Szukaj
            <input
              name="q"
              defaultValue={query.q ?? ''}
              placeholder="tytuł lub wykonawca"
              className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Gatunek
            <select
              name="genre"
              defaultValue={query.genre ?? ''}
              className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
            >
              <option value="">wszystkie</option>
              {genres.map((genre) => (
                <option key={genre.genre} value={genre.genre}>
                  {genre.genre} ({genre.count})
                </option>
              ))}
            </select>
          </label>
          <label className="flex w-28 flex-col gap-1 text-xs text-muted-foreground">
            Od roku
            <input
              name="yearFrom"
              defaultValue={query.yearFrom ?? ''}
              inputMode="numeric"
              className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
            />
          </label>
          <button
            type="submit"
            className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
          >
            Filtruj
          </button>
          {hasFilters ? (
            <Link
              href="/unplayed"
              className="h-9 rounded-lg border border-border px-4 text-sm leading-9 transition hover:bg-muted"
            >
              Wyczyść
            </Link>
          ) : null}
        </form>

        {error ? (
          <div className="mt-8 rounded-2xl border border-destructive/40 bg-destructive/10 p-6">
            <h2 className="font-display text-lg font-semibold">Problem z bazą danych</h2>
            <p className="mt-1 text-sm text-destructive">{error}</p>
          </div>
        ) : null}

        {!error && albums.length === 0 ? (
          <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/30 px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 ring-1 ring-primary/30">
              <Music4 className="size-5 text-primary" />
            </span>
            <h2 className="font-display mt-4 text-xl font-semibold tracking-tight">
              {hasFilters ? 'Brak wyników' : 'Wszystko odsłuchane'}
            </h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              {hasFilters
                ? 'Żaden album w puli nie spełnia tych kryteriów. Wyczyść filtry.'
                : 'Nie ma już niczego, czego nie odsłuchałeś. Ruletka nie ma z czego losować — dodaj albumy do katalogu.'}
            </p>
            {hasFilters ? (
              <Link
                href="/unplayed"
                className="mt-5 inline-flex h-9 items-center rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
              >
                Wyczyść filtry
              </Link>
            ) : null}
          </div>
        ) : null}

        {!error && albums.length > 0 ? (
          <>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {albums.map((album) => (
                <li
                  key={album.id}
                  className="flex gap-4 rounded-2xl border border-border/70 bg-card/50 p-4 backdrop-blur transition hover:border-primary/30"
                >
                  <Link href={`/album/${album.id}`} prefetch={false} className="shrink-0">
                    <AlbumCover src={album.cover_url} alt={album.title} className="size-24 rounded-xl" />
                  </Link>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div>
                      <Link
                        href={`/album/${album.id}`} prefetch={false}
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
                      {album.genre ? (
                        <span className="rounded-md bg-muted px-1.5 py-0.5">{album.genre}</span>
                      ) : null}
                      {album.category ? (
                        <span className="rounded-md bg-muted px-1.5 py-0.5">{album.category}</span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <DiscoverAddButton albumId={album.id} />
                      <Link
                        href={`/album/${album.id}`} prefetch={false}
                        className="text-xs text-primary transition hover:underline"
                      >
                        Szczegóły
                      </Link>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {pages > 1 ? (
              <nav className="mt-6 flex items-center justify-between gap-3 text-sm">
                {page > 1 ? (
                  <Link
                    href={pageHref(page - 1)}
                    className="rounded-lg border border-border px-3 py-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    ← Poprzednia
                  </Link>
                ) : (
                  <span />
                )}
                <span className="text-xs text-muted-foreground">
                  Strona {page} z {pages} · {total} albumów
                </span>
                {page < pages ? (
                  <Link
                    href={pageHref(page + 1)}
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
        ) : null}
      </main>
    </>
  )
}