import Link from 'next/link'
import { Search, SlidersHorizontal } from 'lucide-react'

import { ALBUM_STATUSES, STATUS_LABELS } from '@/lib/albums'

export type LibraryQuery = {
  q?: string
  artist?: string
  status?: string
  genre?: string
  sort?: string
  fav?: string
  unrated?: string
  unlistened?: string
  ratingMin?: string
  ratingMax?: string
  yearFrom?: string
  yearTo?: string
  review?: string
  played?: string
  page?: string
  view?: string
}

const SORTS: Array<{ value: string; label: string }> = [
  { value: 'recent', label: 'Ostatnio dodane' },
  { value: 'rated', label: 'Ostatnio ocenione' },
  { value: 'title', label: 'Tytuł' },
  { value: 'artist', label: 'Wykonawca' },
  { value: 'rating', label: 'Ocena' },
  { value: 'plays', label: 'Liczba odtworzeń' },
  { value: 'last_played', label: 'Ostatnio słuchane' },
  { value: 'rank', label: 'Pozycja w rankingu' },
]

/**
 * A plain GET form: filters become URL parameters, so the results stay
 * shareable and the page keeps working without client-side state.
 */
export function LibraryFilters({
  query,
  genres,
  view,
}: {
  query: LibraryQuery
  genres: Array<{ genre: string; count: number }>
  /** Carried through so choosing new filters keeps the chosen density. */
  view: string
}) {
  return (
    <form
      method="get"
      className="rounded-2xl border border-border/70 bg-card/50 p-4 backdrop-blur"
    >
      {/* No `page` field on purpose: applying filters starts from page one. */}
      <input type="hidden" name="view" value={view} />

      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[200px] flex-1 space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Szukaj
          </span>
          <span className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              name="q"
              defaultValue={query.q ?? ''}
              placeholder="Tytuł lub wykonawca"
              className="h-10 w-full rounded-lg border border-border bg-background/60 pl-9 pr-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
            />
          </span>
        </label>

        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Status
          </span>
          <select
            name="status"
            defaultValue={query.status ?? 'all'}
            className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
          >
            <option value="all">Wszystkie statusy</option>
            {ALBUM_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Gatunek
          </span>
          <select
            name="genre"
            defaultValue={query.genre ?? ''}
            className="h-10 max-w-[180px] rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
          >
            <option value="">Wszystkie</option>
            {genres.map((entry) => (
              <option key={entry.genre} value={entry.genre}>
                {entry.genre} ({entry.count})
              </option>
            ))}
          </select>
        </label>
      </div>

      <details
        open={Boolean(
          query.artist || query.ratingMin || query.ratingMax || query.yearFrom || query.yearTo ||
          query.review || (query.played && query.played !== 'any') || query.fav || query.unrated ||
          query.unlistened || (query.sort && query.sort !== 'recent'),
        )}
        className="mt-3 rounded-xl border border-border/60 bg-background/25 px-3"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm text-muted-foreground [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            <SlidersHorizontal aria-hidden="true" className="size-4 text-secondary" />
            Więcej filtrów
          </span>
          <span className="text-xs">wykonawca, ocena, rok, odsłuchy</span>
        </summary>

        <div className="flex flex-wrap items-end gap-3 pb-3">
          <label className="min-w-[160px] space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Wykonawca
          </span>
          <input
            name="artist"
            defaultValue={query.artist ?? ''}
            placeholder="np. Nirvana"
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
          />
        </label>

        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Min. ocena
          </span>
          <input
            name="ratingMin"
            type="number"
            min={1}
            max={10}
            step={0.1}
            defaultValue={query.ratingMin ?? ''}
            className="h-10 w-24 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
          />
        </label>

        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Maks. ocena
          </span>
          <input
            name="ratingMax"
            type="number"
            min={1}
            max={10}
            step={0.1}
            defaultValue={query.ratingMax ?? ''}
            className="h-10 w-24 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
          />
        </label>

        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Lata
          </span>
          <span className="flex items-center gap-1.5">
            <input
              name="yearFrom"
              type="number"
              min={1800}
              max={2200}
              defaultValue={query.yearFrom ?? ''}
              placeholder="od"
              className="h-10 w-20 rounded-lg border border-border bg-background/60 px-2 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
            />
            <span className="text-xs text-muted-foreground">–</span>
            <input
              name="yearTo"
              type="number"
              min={1800}
              max={2200}
              defaultValue={query.yearTo ?? ''}
              placeholder="do"
              className="h-10 w-20 rounded-lg border border-border bg-background/60 px-2 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
            />
          </span>
        </label>

        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Recenzja
          </span>
          <select
            name="review"
            defaultValue={query.review ?? ''}
            className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
          >
            <option value="">Dowolna</option>
            <option value="with">Z recenzją</option>
            <option value="without">Bez recenzji</option>
          </select>
        </label>

        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Odsłuchy
          </span>
          <select
            name="played"
            defaultValue={query.played ?? (query.status ? '' : 'any')}
            className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
          >
            <option value="">Dowolne</option>
            <option value="any">Odsłuchane (scrobble lub ręcznie)</option>
            <option value="never">Nigdy nie słuchane</option>
            <option value="once">Dokładnie raz</option>
          </select>
        </label>

        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Sortuj
          </span>
          <select
            name="sort"
            defaultValue={query.sort ?? 'recent'}
            className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
          >
            {SORTS.map((sort) => (
              <option key={sort.value} value={sort.value}>
                {sort.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            name="fav"
            value="1"
            defaultChecked={query.fav === '1'}
            className="size-4 rounded border-border accent-[var(--primary)]"
          />
          Tylko ulubione
        </label>

        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            name="unrated"
            value="1"
            defaultChecked={query.unrated === '1'}
            className="size-4 rounded border-border accent-[var(--primary)]"
          />
          Tylko bez oceny
        </label>

        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            name="unlistened"
            value="1"
            defaultChecked={query.unlistened === '1'}
            className="size-4 rounded border-border accent-[var(--primary)]"
          />
          Nieprzesłuchane
        </label>
      </div>
      </details>

      <div className="mt-4 flex justify-end gap-2">
        <Link
          href="/library"
          className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            Wyczyść
        </Link>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
        >
          <SlidersHorizontal aria-hidden="true" className="size-4" />
          Filtruj
        </button>
      </div>
    </form>
  )
}
