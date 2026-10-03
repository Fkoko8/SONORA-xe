'use client'

import { useActionState, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Check, Dices, LoaderCircle, Sparkles } from 'lucide-react'

import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { AddToLibraryButton } from '@/app/roulette/add-to-library-button'
import { drawAction, markListenedAction, saveFiltersAction, type RouletteState } from '@/app/roulette/actions'
import { ROULETTE_SCOPES, SCOPE_LABELS, type Preferences } from '@/lib/preferences'
import type { RouletteDraw } from '@/lib/roulette'
import { STATUS_LABELS } from '@/lib/albums'

const initial: RouletteState = {}

export function RouletteClient({
  username,
  preferences,
  history,
  categories,
  genres,
  initialPoolSize,
}: {
  username: string
  preferences: Preferences
  history: RouletteDraw[]
  categories: string[]
  genres: string[]
  initialPoolSize: number
}) {
  const [drawState, drawForm, drawing] = useActionState(drawAction, initial)
  const [saveState, saveForm, saving] = useActionState(saveFiltersAction, initial)
  const [listenedState, listenedForm] = useActionState(markListenedAction, initial)
  const [spinning, setSpinning] = useState(false)
  const [scope, setScope] = useState(preferences.rouletteFilters.scope ?? 'all')

  // The spin animation runs whenever a new draw arrives, not on every render.
  useEffect(() => {
    if (!drawState.drawId) return
    setSpinning(true)
    const timer = setTimeout(() => setSpinning(false), 900)
    return () => clearTimeout(timer)
  }, [drawState.drawId])

  const album = drawState.album
  const filters = preferences.rouletteFilters
  const poolSize = drawState.poolSize ?? initialPoolSize
  // The draw comes from the catalog, so it may be an album the user does not
  // own yet. Rating and status only exist once it is in My Library.
  const inLibrary = drawState.inLibrary ?? false

  return (
    <>
      <AppNav username={username} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">Album Roulette</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Losowanie idzie po <span className="text-foreground">katalogu SONORA</span>,
              nie po Twojej bibliotece — możesz wylosować album, którego jeszcze nie
              masz. Każdy wynik jest zapisywany, więc historia przetrwa odświeżenie.
            </p>
            {categories.length === 0 ? (
              <p className="mt-2 text-sm text-amber-400">
                Katalog nie zawiera jeszcze żadnej kategorii — zasadź go w Ustawieniach,
                żeby losowanie miało skąd czerpać.
              </p>
            ) : null}
          </div>
          <form action={saveForm} className="flex items-center gap-2">
            <input type="hidden" name="scope" value={scope} />
            <input type="hidden" name="category" value={filters.category ?? ''} />
            <input type="hidden" name="artist" value={filters.artist ?? ''} />
            <input type="hidden" name="genre" value={filters.genre ?? ''} />
            <input type="hidden" name="yearFrom" value={filters.yearFrom ?? ''} />
            <input type="hidden" name="yearTo" value={filters.yearTo ?? ''} />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Wyklucz ostatnie
              <input
                name="excludeRecent"
                type="number"
                min={0}
                max={50}
                defaultValue={preferences.excludeRecent}
                className="h-8 w-16 rounded-lg border border-border bg-background/60 px-2 text-xs outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="h-9 rounded-lg border border-border px-3 text-sm transition hover:bg-muted disabled:opacity-60"
            >
              Zapamiętaj filtry
            </button>
          </form>
        </header>

        {saveState.message ? (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-emerald-500">
            <Check className="size-4" />
            {saveState.message}
          </p>
        ) : null}

        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.2fr]">
          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display text-lg font-semibold tracking-tight">Filtry losowania</h2>

            <form id="roulette-draw-form" action={drawForm} className="mt-4 space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
                  Zakres
                </span>
                <select
                  name="scope"
                  value={scope}
                  onChange={(event) => setScope(event.target.value as typeof scope)}
                  className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
                >
                  {ROULETTE_SCOPES.map((value) => (
                    <option key={value} value={value}>
                      {SCOPE_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>

              {scope === 'category' ? (
                <label className="block space-y-1.5">
                  <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
                    Kategoria losowania
                  </span>
                  <input
                    name="category"
                    list="roulette-categories"
                    defaultValue={filters.category ?? ''}
                    className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
                  />
                  <datalist id="roulette-categories">
                    {categories.map((category) => (
                      <option key={category} value={category} />
                    ))}
                  </datalist>
                  <span className="block text-xs text-muted-foreground">
                    Gatunki (np. Grunge, Thrash Metal) są tylko opisem albumu — nigdy
                    osobną pulą losowania.
                  </span>
                </label>
              ) : null}

              {scope === 'artist' ? (
                <label className="block space-y-1.5">
                  <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
                    Wykonawca
                  </span>
                  <input
                    name="artist"
                    defaultValue={filters.artist ?? ''}
                    className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
                  />
                </label>
              ) : null}

              <label className="block space-y-1.5">
                <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
                  Gatunek (dodatkowy filtr)
                </span>
                <input
                  name="genre"
                  list="roulette-genres"
                  defaultValue={filters.genre ?? ''}
                  placeholder="np. Grunge — zawęża dowolny zakres"
                  className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
                />
                <datalist id="roulette-genres">
                  {genres.map((genre) => (
                    <option key={genre} value={genre} />
                  ))}
                </datalist>
                <span className="block text-xs text-muted-foreground">
                  Gatunek to opis albumu — zawęża pulę, ale nigdy nie tworzy osobnej
                  kategorii losowania.
                </span>
              </label>

              {scope === 'year' ? (
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1.5">
                    <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
                      Od roku
                    </span>
                    <input
                      name="yearFrom"
                      type="number"
                      defaultValue={filters.yearFrom ?? ''}
                      className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
                      Do roku
                    </span>
                    <input
                      name="yearTo"
                      type="number"
                      defaultValue={filters.yearTo ?? ''}
                      className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
                    />
                  </label>
                </div>
              ) : null}

              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  name="persist"
                  className="size-4 rounded border-border accent-[var(--primary)]"
                />
                Zapisz te filtry jako domyślne
              </label>

              <button
                type="submit"
                disabled={drawing}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
              >
                {drawing ? <LoaderCircle className="size-4 animate-spin" /> : <Dices className="size-4" />}
                {drawing ? 'Losuję…' : 'Losuj album'}
              </button>
            </form>

            {drawState.error ? (
              <div className="mt-4 rounded-lg border border-primary/30 bg-primary/8 px-3 py-2 text-sm">
                <p className="text-primary">{drawState.error}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Pula losowania to katalog SONORA — nowe albumy trafiają do niego przez
                  import, nie przez aplikację.
                </p>
              </div>
            ) : null}

            {poolSize > 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Pula losowania: {poolSize} {poolSize === 1 ? 'album' : 'albumów'}
                {drawState.poolSize !== undefined ? ' (po wykluczeniu ostatnich losowań)' : ''}
              </p>
            ) : (
              <p className="mt-3 text-xs text-muted-foreground">
                {filters.category
                  ? `Pula „${filters.category}” nie ma jeszcze żadnych albumów.`
                  : 'Pula losowania jest pusta dla tych filtrów.'}
              </p>
            )}
          </section>

          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Sparkles className="size-4 text-primary" />
              Wynik losowania
            </h2>

            {!album ? (
              <div className="mt-4 flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border/70 px-6 text-center">
                <Dices className="size-8 text-muted-foreground" />
                <p className="mt-3 text-sm text-muted-foreground">
                  {drawState.error
                    ? 'Nie ma czego wylosować przy tych filtrach.'
                    : 'Wybierz filtry i kliknij „Losuj album”.'}
                </p>
              </div>
            ) : (
              <div
                className={`mt-4 flex flex-wrap gap-5 ${
                  spinning ? 'animate-[spin_0.9s_ease-in-out_1]' : ''
                }`}
              >
                <AlbumCover
                  src={album.cover_url}
                  alt={album.title}
                  className="size-28 shrink-0 rounded-2xl sm:size-36 md:size-40"
                  iconClassName="size-10"
                />
                <div className="min-w-[200px] flex-1 space-y-3">
                  <div>
                    <Link
                      href={`/album/${album.id}`}
                      className="font-display text-2xl font-semibold tracking-tight hover:underline"
                    >
                      {album.title}
                    </Link>
                    <p className="text-muted-foreground">{album.artist}</p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs">
                    {inLibrary ? (
                      <span className="rounded-md bg-primary/15 px-2 py-1 text-primary">
                        {STATUS_LABELS[album.status]}
                      </span>
                    ) : (
                      <span className="rounded-md border border-primary/30 bg-primary/8 px-2 py-1 text-primary">
                        Tylko w katalogu — nie masz go jeszcze
                      </span>
                    )}
                    {album.category ? (
                      <span className="rounded-md bg-muted px-2 py-1">{album.category}</span>
                    ) : null}
                    {album.genre ? (
                      <span className="rounded-md bg-muted px-2 py-1">{album.genre}</span>
                    ) : null}
                    {album.year ? (
                      <span className="rounded-md bg-muted px-2 py-1">{album.year}</span>
                    ) : null}
                    {inLibrary && album.rating !== null ? (
                      <span className="rounded-md bg-muted px-2 py-1">
                        Ocena {album.rating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/album/${album.id}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm transition hover:bg-muted"
                    >
                      Szczegóły
                      <ArrowUpRight className="size-3.5" />
                    </Link>

                    {inLibrary ? (
                      <form action={listenedForm}>
                        <input type="hidden" name="id" value={album.id} />
                        <button
                          type="submit"
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary/15 px-3 text-sm text-primary transition hover:bg-primary/25"
                        >
                          <Check className="size-3.5" />
                          Przesłuchane
                        </button>
                      </form>
                    ) : (
                      <AddToLibraryButton albumId={album.id} title={album.title} />
                    )}

                    <button
                      type="submit"
                      form="roulette-draw-form"
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm transition hover:bg-muted"
                    >
                      <Dices className="size-3.5" />
                      Losuj ponownie
                    </button>
                  </div>

                  {listenedState.message ? (
                    <p className="flex items-center gap-1.5 text-sm text-emerald-500">
                      <Check className="size-4" />
                      {listenedState.message}
                    </p>
                  ) : null}
                </div>
              </div>
            )}

            <h3 className="font-display mt-8 text-base font-semibold tracking-tight">
              Historia losowań
            </h3>
            {history.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Brak wcześniejszych losowań.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {history.map((draw) => (
                  <li key={draw.id} className="flex items-center gap-3 text-sm">
                    <AlbumCover
                      src={draw.album.cover_url}
                      alt={draw.album.title}
                      className="size-9 rounded-md"
                      iconClassName="size-3.5"
                    />
                    <Link
                      href={`/album/${draw.album.id}`}
                      className="min-w-0 flex-1 truncate hover:underline"
                    >
                      {draw.album.title}
                    </Link>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {new Date(draw.createdAt).toLocaleString('pl-PL')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>
    </>
  )
}
