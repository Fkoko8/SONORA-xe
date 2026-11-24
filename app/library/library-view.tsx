import Link from 'next/link'
import { Album as AlbumIcon, ArrowUpRight, LayoutGrid, ListChecks, Music4 } from 'lucide-react'

import { AlbumQuickActions } from '@/app/library/album-actions'
import { BulkCheckbox, BulkProvider } from '@/app/library/bulk'
import { LibraryFilters, type LibraryQuery } from '@/app/library/library-filters'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import {
  countAlbums,
  listAlbums,
  listGenres,
  STATUS_LABELS,
  type AlbumFilters,
  type AlbumStatus,
} from '@/lib/albums'
import { requireSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 24

function toFilters(query: LibraryQuery): AlbumFilters {
  const ratingMin = query.ratingMin ? Number(query.ratingMin) : undefined
  const ratingMax = query.ratingMax ? Number(query.ratingMax) : undefined
  const yearFrom = query.yearFrom ? Number(query.yearFrom) : undefined
  const yearTo = query.yearTo ? Number(query.yearTo) : undefined
  return {
    search: query.q,
    artist: query.artist,
    statuses:
      query.status && query.status !== 'all'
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
    playedAny: query.played === 'any',
    sort: (query.sort as AlbumFilters['sort']) ?? 'recent',
  }
}

/**
 * The album list, shared by every panel that shows library albums.
 *
 * It is the old library page with one difference: `forced` may pin a filter, so
 * "Odsłuchane" is the same list narrowed to played albums rather than a second
 * implementation that quietly falls behind on sorting, pagination or the quick
 * actions. The panel decides the heading and what the list is narrowed to.
 */
export async function LibraryView({
  username,
  query,
  basePath,
  heading,
  subtitle,
  emptyTitle,
  emptyHint,
  forced,
}: {
  username: string
  query: LibraryQuery
  /** Where paging and the view switch link back to. */
  basePath: string
  heading: string
  subtitle: (total: number, filtered: boolean) => string
  emptyTitle: string
  emptyHint: string
  /** Filters the panel decides, so no link can quietly undo them. */
  forced?: Partial<AlbumFilters>
}) {
  // A panel is a library with one rule forced on it, so both views share the
  // filters, the pagination and the quick actions instead of drifting apart.
  const filters = { ...toFilters(query), ...forced }
  const page = Math.max(Number(query.page ?? '1') || 1, 1)
  const view = query.view === 'list' ? 'list' : 'grid'

  let albums: Awaited<ReturnType<typeof listAlbums>> = []
  let total = 0
  let genres: Awaited<ReturnType<typeof listGenres>> = []
  let error: string | null = null

  try {
    // A page that is past the end (after deleting the last album on it, say)
    // falls back to the last page that has rows instead of showing an empty grid.
    const first = await listAlbums(username, {
      ...filters,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    })
    const offset = first.length === 0 && page > 1 ? (page - 2) * PAGE_SIZE : (page - 1) * PAGE_SIZE
    albums = first.length === 0 && page > 1 ? await listAlbums(username, { ...filters, limit: PAGE_SIZE, offset }) : first
    total = await countAlbums(username, filters)
    genres = await listGenres(username)
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'Nie udało się odczytać biblioteki.'
  }

  const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1)
  const hasFilters = Boolean(
    query.q ||
      query.artist ||
      query.genre ||
      query.fav ||
      query.unrated ||
      query.unlistened ||
      query.ratingMin ||
      query.ratingMax ||
      query.yearFrom ||
      query.yearTo ||
      query.review ||
      (query.played && query.played !== 'any'),
  )

  /** Keeps the active filters and changes only one parameter. */
  function pageHref(next: Record<string, string | number>) {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries({ ...query, ...next })) {
      if (value === undefined || value === '' || value === '1') continue
      params.set(key, String(value))
    }
    // "1" is the default for several flags, so it is added back explicitly.
    for (const key of ['fav', 'unrated', 'unlistened'] as const) {
      if (query[key] === '1') params.set(key, '1')
    }
    return `${basePath}?${params.toString()}`
  }

  return (
    <>
      <AppNav username={username} />
      <main className="mx-auto max-w-7xl px-6 py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">{heading}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{subtitle(total, hasFilters)}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Same page data, two densities — the choice lives in the URL so a
                link always reopens the way it was left. */}
            <nav className="flex overflow-hidden rounded-lg border border-border">
              <Link
                href={pageHref({ view: 'grid', page: 1 })}
                aria-current={view === 'grid' ? 'page' : undefined}
                title="Widok kafelków"
                className={`flex size-9 items-center justify-center transition ${
                  view === 'grid'
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <LayoutGrid className="size-4" />
              </Link>
              <Link
                href={pageHref({ view: 'list', page: 1 })}
                aria-current={view === 'list' ? 'page' : undefined}
                title="Widok listy"
                className={`flex size-9 items-center justify-center transition ${
                  view === 'list'
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <ListChecks className="size-4" />
              </Link>
            </nav>

            <Link
              href="/discover?view=catalog"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
            >
              Dodaj z katalogu
            </Link>
          </div>
        </header>

        {basePath === '/library' ? (
          <nav aria-label="Kategorie biblioteki" className="mt-5 flex flex-wrap gap-2 border-b border-border/70 pb-4">
            {[
              { href: '/library?played=any', label: 'Odsłuchane', active: query.played === 'any' || query.status === 'listened' },
              { href: '/library?status=want_to_listen', label: 'Chcę odsłuchać', active: query.status === 'want_to_listen' },
              { href: '/library?status=all', label: 'Wszystkie', active: query.status === 'all' },
            ].map((section) => (
              <Link
                key={section.href}
                href={section.href}
                aria-current={section.active ? 'page' : undefined}
                className={`rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  section.active
                    ? 'bg-primary/12 text-primary'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                }`}
              >
                {section.label}
              </Link>
            ))}
          </nav>
        ) : null}

        <div className="mt-6 space-y-4">
          <LibraryFilters query={query} genres={genres} view={view} />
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
              {hasFilters ? 'Brak wyników' : emptyTitle}
            </h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              {hasFilters
                ? 'Żaden album nie spełnia tych kryteriów. Wyczyść filtry, żeby zobaczyć pełną listę.'
                : emptyHint}
            </p>
            {hasFilters ? (
              <Link
                href={basePath}
                className="mt-5 inline-flex h-9 items-center rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
              >
                Wyczyść filtry
              </Link>
            ) : null}
          </div>
        ) : null}

        {!error && albums.length > 0 ? (
          <BulkProvider>
            {view === 'grid' ? (
              <ul className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {albums.map((album) => (
                  <li
                    key={album.id}
                    className="flex gap-4 rounded-2xl border border-border/70 bg-card/50 p-4 backdrop-blur transition hover:border-primary/30"
                  >
                    <Link href={`/album/${album.id}`} prefetch={false} className="shrink-0">
                      <AlbumCover
                        src={album.cover_url}
                        alt={album.title}
                        className="size-24 rounded-xl"
                      />
                    </Link>

                    <AlbumCardBody album={album} />
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="mt-8 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                {albums.map((album) => (
                  <li
                    key={album.id}
                    className="flex flex-wrap items-center gap-4 px-4 py-3 transition hover:bg-muted/40"
                  >
                    <Link href={`/album/${album.id}`} prefetch={false} className="shrink-0">
                      <AlbumCover
                        src={album.cover_url}
                        alt={album.title}
                        className="size-12 rounded-lg"
                        iconClassName="size-4"
                      />
                    </Link>

                    <div className="min-w-0 flex-1 sm:min-w-[180px]">
                      <Link
                        href={`/album/${album.id}`} prefetch={false}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {album.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {album.artist}
                        {album.year ? ` · ${album.year}` : ''}
                      </p>
                    </div>

                    <span className="w-28 shrink-0 text-xs text-muted-foreground">
                      {album.rating !== null ? (
                        <span className="text-primary">★ {album.rating.toFixed(1)}</span>
                      ) : (
                        'bez oceny'
                      )}
                    </span>

                    <span className="hidden w-32 shrink-0 text-xs text-muted-foreground sm:block">
                      {album.played_count > 0 ? `${album.played_count} odsłuchów` : '—'}
                    </span>

                    <div className="w-full sm:w-auto">
                      <AlbumCardBody album={album} />
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {pages > 1 ? (
              <nav className="mt-6 flex items-center justify-between gap-3 text-sm">
                {page > 1 ? (
                  <Link
                    href={pageHref({ page: page - 1 })}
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
                    href={pageHref({ page: page + 1 })}
                    className="rounded-lg border border-border px-3 py-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    Następna →
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            ) : null}
          </BulkProvider>
        ) : null}
      </main>
    </>
  )
}

/** Title, badges and the quick actions — shared by both view modes. */
function AlbumCardBody({ album }: { album: Awaited<ReturnType<typeof listAlbums>>[number] }) {
  return (
    <div className="min-w-0 flex-1 space-y-2">
      <div>
        <Link href={`/album/${album.id}`} prefetch={false} className="line-clamp-1 font-medium hover:underline">
          {album.title}
        </Link>
        <p className="line-clamp-1 text-sm text-muted-foreground">
          {album.artist}
          {album.year ? ` · ${album.year}` : ''}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="rounded-md bg-muted px-1.5 py-0.5">{STATUS_LABELS[album.status]}</span>
        {album.genre ? (
          <span className="rounded-md bg-muted px-1.5 py-0.5">{album.genre}</span>
        ) : null}
        {album.played_count > 0 ? <span>{album.played_count} odsłuchów</span> : null}
        {album.review ? (
          <span className="rounded-md bg-primary/12 px-1.5 py-0.5 text-primary">recenzja</span>
        ) : null}
        {album.notes ? (
          <span className="rounded-md bg-primary/12 px-1.5 py-0.5 text-primary">notatki</span>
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
        href={`/album/${album.id}`} prefetch={false}
        className="inline-flex items-center gap-1 text-xs text-primary transition hover:underline"
      >
        Szczegóły
        <ArrowUpRight className="size-3" />
      </Link>
    </div>
  )
}
