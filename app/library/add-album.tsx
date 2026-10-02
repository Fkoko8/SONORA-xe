'use client'

import { useActionState, useState } from 'react'
import { Check, LoaderCircle, Plus, Search } from 'lucide-react'

import { addAlbumAction, searchAlbumsAction, type LibraryState } from '@/app/library/actions'
import { AlbumCover } from '@/components/albums/album-cover'
import { ALBUM_STATUSES, STATUS_LABELS } from '@/lib/albums'

const initial: LibraryState = {}

export function AddAlbumPanel() {
  const [searchState, searchForm, searching] = useActionState(searchAlbumsAction, initial)
  const [addState, addForm, adding] = useActionState(addAlbumAction, initial)
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

  const results = searchState.results ?? []

  return (
    <section className="rounded-2xl border border-border/70 bg-card/50 backdrop-blur">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
      >
        <span className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight">
          <Plus className="size-4 text-primary" />
          Dodaj album
        </span>
        <span className="text-sm text-muted-foreground">
          {open ? 'Zwiń' : 'Wyszukaj w MusicBrainz'}
        </span>
      </button>

      {open ? (
        <div className="border-t border-border/60 px-5 py-5">
          <form action={searchForm} className="flex flex-wrap gap-2">
            <label className="min-w-[220px] flex-1">
              <span className="sr-only">Szukaj albumu</span>
              <input
                name="query"
                required
                minLength={2}
                placeholder="Nazwa albumu lub wykonawca"
                className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
              />
            </label>
            <button
              type="submit"
              disabled={searching}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
            >
              {searching ? <LoaderCircle className="size-4 animate-spin" /> : <Search className="size-4" />}
              Szukaj
            </button>
          </form>

          {searchState.error ? (
            <p className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {searchState.error}
            </p>
          ) : null}
          {searchState.message && results.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{searchState.message}</p>
          ) : null}
          {addState.error ? (
            <p className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {addState.error}
            </p>
          ) : null}
          {addState.message ? (
            <p className="mt-3 flex items-center gap-2 text-sm text-emerald-500">
              <Check className="size-4" />
              {addState.message}
            </p>
          ) : null}

          {results.length > 0 ? (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {results.map((result) => {
                const active = selected === result.mbid
                return (
                  <li
                    key={result.mbid}
                    className={`flex gap-3 rounded-xl border p-3 transition ${
                      active ? 'border-primary/50 bg-primary/8' : 'border-border/60 bg-background/40'
                    }`}
                  >
                    <AlbumCover
                      src={result.coverUrl}
                      alt={result.title}
                      className="size-16 shrink-0 rounded-lg"
                      iconClassName="size-5"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{result.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{result.artist}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {[result.year, result.primaryType].filter(Boolean).join(' · ') || '—'}
                      </p>

                      <form
                        action={addForm}
                        onSubmit={() => setSelected(result.mbid)}
                        className="mt-2 flex items-center gap-2"
                      >
                        <input type="hidden" name="title" value={result.title} />
                        <input type="hidden" name="artist" value={result.artist} />
                        <input type="hidden" name="mbid" value={result.mbid} />
                        <input type="hidden" name="artistMbid" value={result.artistMbid ?? ''} />
                        <input type="hidden" name="year" value={result.year ?? ''} />
                        <input type="hidden" name="coverUrl" value={result.coverUrl ?? ''} />
                        <input type="hidden" name="releaseType" value={result.primaryType ?? ''} />
                        <select
                          name="status"
                          defaultValue="want_to_listen"
                          aria-label="Status początkowy"
                          className="h-8 rounded-lg border border-border bg-background/60 px-2 text-xs outline-none"
                        >
                          {ALBUM_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {STATUS_LABELS[status]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          disabled={adding}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
                        >
                          {adding && active ? (
                            <LoaderCircle className="size-3.5 animate-spin" />
                          ) : (
                            <Plus className="size-3.5" />
                          )}
                          Dodaj
                        </button>
                      </form>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : null}

          <details className="mt-5 rounded-xl border border-border/60 px-4 py-3">
            <summary className="cursor-pointer text-sm text-muted-foreground">
              Dodaj ręcznie (bez MusicBrainz)
            </summary>
            <form action={addForm} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input
                name="title"
                required
                placeholder="Tytuł albumu"
                className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
              />
              <input
                name="artist"
                required
                placeholder="Wykonawca"
                className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
              />
              <input
                name="year"
                type="number"
                min={1800}
                max={2200}
                placeholder="Rok"
                className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
              />
              <input
                name="category"
                placeholder="Kategoria (pula ruletki)"
                className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
              />
              <input
                name="genre"
                placeholder="Gatunek"
                className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
              />
              <input
                name="coverUrl"
                placeholder="URL okładki (opcjonalnie)"
                className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring sm:col-span-2"
              />
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={adding}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
                >
                  <Plus className="size-4" />
                  Dodaj ręcznie
                </button>
              </div>
            </form>
          </details>
        </div>
      ) : null}
    </section>
  )
}
