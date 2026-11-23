'use client'

import { useActionState } from 'react'
import { Check, Database, Download, LoaderCircle, LogOut, Radio, RotateCcw, Save, Upload } from 'lucide-react'

import type { SyncActionState } from '@/app/actions'
import {
  importDataAction,
  importScrobbledAlbumsAction,
  resetPreferencesAction,
  saveLibraryPreferencesAction,
  saveRouletteFiltersAction,
  matchLastfmAction,
  seedCatalogueAction,
  type SettingsState,
} from '@/app/settings/actions'
import { ALBUM_STATUSES, STATUS_LABELS, type AlbumStatus } from '@/lib/albums'
import { ROULETTE_SCOPES, SCOPE_LABELS, type Preferences } from '@/lib/preferences'

const initial: SettingsState = {}

function Feedback({ state }: { state: SettingsState }) {
  if (state.error) {
    return (
      <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
        {state.error}
      </p>
    )
  }
  if (state.message) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-emerald-500">
        <Check className="size-4" />
        {state.message}
      </p>
    )
  }
  return null
}

export function LibraryPreferencesForm({ preferences }: { preferences: Preferences }) {
  const [state, formAction, pending] = useActionState(saveLibraryPreferencesAction, initial)

  return (
    <form action={formAction} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
          Domyślny status nowego albumu
        </span>
        <select
          name="defaultStatus"
          defaultValue={preferences.defaultStatus}
          className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
        >
          {ALBUM_STATUSES.map((status: AlbumStatus) => (
            <option key={status} value={status}>
              {STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1.5">
        <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
          Wykluczaj ostatnie losowania (liczba albumów)
        </span>
        <input
          name="excludeRecent"
          type="number"
          min={0}
          max={50}
          defaultValue={preferences.excludeRecent}
          className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
        />
      </label>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
        >
          {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
          Zapisz
        </button>
        <Feedback state={state} />
      </div>
    </form>
  )
}

export function RoulettePreferencesForm({ preferences }: { preferences: Preferences }) {
  const [state, formAction, pending] = useActionState(saveRouletteFiltersAction, initial)
  const filters = preferences.rouletteFilters

  return (
    <form action={formAction} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
          Domyślny zakres losowania
        </span>
        <select
          name="scope"
          defaultValue={filters.scope ?? 'unlistened'}
          className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
        >
          {ROULETTE_SCOPES.map((scope) => (
            <option key={scope} value={scope}>
              {SCOPE_LABELS[scope]}
            </option>
          ))}
        </select>
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Kategoria losowania
          </span>
          <input
            name="category"
            defaultValue={filters.category ?? ''}
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Wykonawca
          </span>
          <input
            name="artist"
            defaultValue={filters.artist ?? ''}
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Gatunek (dodatkowy filtr)
          </span>
          <input
            name="genre"
            defaultValue={filters.genre ?? ''}
            placeholder="np. Grunge"
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">Od roku</span>
          <input
            name="yearFrom"
            type="number"
            defaultValue={filters.yearFrom ?? ''}
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">Do roku</span>
          <input
            name="yearTo"
            type="number"
            defaultValue={filters.yearTo ?? ''}
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
        >
          {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
          Zapisz filtry
        </button>

        <button
          type="submit"
          formAction={resetPreferencesAction}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
        >
          <RotateCcw className="size-4" />
          Przywróć domyślne
        </button>

        <Feedback state={state} />
      </div>
      <p className="text-xs text-muted-foreground">
        Kategoria to pula losowania (np. Rock). Gatunek albumu (np. Grunge) jest tylko
        opisem i nie tworzy osobnej puli.
      </p>
    </form>
  )
}

/**
 * Operator panel for the shared SONORA catalog.
 *
 * This is not the user's library: the catalog is one album list for the whole
 * installation, seeded through the owner connection because the app role has
 * SELECT only on `albums`. Membership is a separate thing entirely, done from
 * Discover or the album page.
 */
export function CataloguePanel({
  category,
  size,
  inLibrary,
  genreCount,
}: {
  category: string
  size: number
  /** How many of the catalog albums this user has added to My Library. */
  inLibrary: number
  genreCount: number
}) {
  const [state, formAction, pending] = useActionState(seedCatalogueAction, initial)

  return (
    <form action={formAction} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-1">
          <span className="size-1.5 rounded-full bg-emerald-400" />
          {size} albumów w katalogu
        </span>
        <span className="text-muted-foreground">
          Pula losowania: {category} · {genreCount}{' '}
          {genreCount === 1 ? 'gatunek' : 'gatunków'} opisowych
        </span>
        <span className="text-muted-foreground">
          · {inLibrary} z nich masz w bibliotece
        </span>
      </div>

      <p className="text-sm text-muted-foreground">
        Katalog SONORA jest wspólną pulą albumów — ta sama dla wszystkich użytkowników, i
        nie jest Twoją biblioteką. Cała pula trafia do jednej kategorii losowania „
        {category}”. Gatunki (Grunge, Classic Rock, Thrash Metal…) zostają wyłącznie opisem
        albumu — nigdy nie tworzą osobnej puli.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
        >
          {pending ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Database className="size-4" />
          )}
          Zasiej / odśwież katalog
        </button>
        <span className="text-xs text-muted-foreground">
          Ponowne uruchomienie odświeża tylko opisy; nie dotyka Twoich ocen ani notatek.
        </span>
      </div>

      <p className="text-xs text-muted-foreground">
        Albumy dodajesz do swojej biblioteki osobno — w sekcji{' '}
        <span className="text-foreground">Odkrywaj → Katalog</span>.
      </p>

      <Feedback state={state} />
    </form>
  )
}

export function MatchPanel({ unmatched }: { unmatched: number }) {
  const [state, formAction, pending] = useActionState(matchLastfmAction, initial)
  const complete = unmatched === 0

  return (
    <form action={formAction} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 ${
            complete
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-400'
          }`}
        >
          <span
            className={`size-1.5 rounded-full ${complete ? 'bg-emerald-400' : 'bg-amber-400'}`}
          />
          {complete ? 'Kompletne' : `${unmatched} albumów bez danych`}
        </span>
      </div>

      <p className="text-sm text-muted-foreground">
        Albumy w katalogu dostają prawdziwe dane z Last.fm: okładkę, identyfikator
        MusicBrainz, rok wydania i liczbę utworów. Dopasowanie działa partiami po 12 — kliknij
        tyle razy, ile trzeba. Gatunek i kategoria pozostają takie, jak je ma katalog.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || complete}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
        >
          {pending ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Radio className="size-4" />
          )}
          {complete ? 'Wszystko dopasowane' : 'Dopasuj z Last.fm'}
        </button>
        {state.message ? <span className="text-xs text-muted-foreground">{state.message}</span> : null}
      </div>

      <Feedback state={state} />
    </form>
  )
}

export function ScrobbledAlbumImportPanel({ pendingAlbums }: { pendingAlbums: number }) {
  const [state, formAction, pending] = useActionState(importScrobbledAlbumsAction, initial)
  const complete = pendingAlbums === 0

  return (
    <form action={formAction} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 ${
            complete
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-400'
          }`}
        >
          <span className={`size-1.5 rounded-full ${complete ? 'bg-emerald-400' : 'bg-amber-400'}`} />
          {complete ? 'Historia zaimportowana' : `${pendingAlbums} albumów czeka na import`}
        </span>
      </div>

      <p className="text-sm text-muted-foreground">
        Nowe albumy ze scrobble’i trafiają do wspólnego katalogu SONORA i Twojej biblioteki
        jako „Odsłuchane”. Last.fm uzupełnia dostępne okładki, identyfikatory, lata i liczbę
        utworów. Jeśli API nie ma metadanych, zapisujemy samą nazwę i wykonawcę ze scrobble’a;
        kategoria ruletki pozostaje nieprzypisana.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || complete}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
        >
          {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Radio className="size-4" />}
          {pending ? 'Importuję…' : complete ? 'Brak albumów do importu' : 'Importuj następną partię'}
        </button>
        {state.message ? <span className="text-xs text-muted-foreground">{state.message}</span> : null}
      </div>

      <Feedback state={state} />
    </form>
  )
}

export function DataTransferPanel({ username }: { username: string }) {
  const [state, formAction, pending] = useActionState(importDataAction, initial)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-3">
        <a
          href="/api/export"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
        >
          <Download className="size-4" />
          Eksport JSON (pełny backup)
        </a>
        <a
          href="/api/export?format=csv"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
        >
          <Download className="size-4" />
          Eksport CSV
        </a>
      </div>
      <p className="text-xs text-muted-foreground">
        Backup dla konta @{username} obejmuje albumy, oceny, statusy, recenzje, notatki,
        ulubione, kolejność rankingu, daty i kolekcje. CSV to prosta tabela albumów.
      </p>

      <form action={formAction} className="space-y-3 border-t border-border/60 pt-5">
        <label className="block space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Import z pliku (JSON lub CSV)
          </span>
          <input
            type="file"
            name="file"
            accept="application/json,.json,.csv,text/csv"
            required
            className="block w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1 file:text-xs"
          />
        </label>

        <p className="text-xs text-muted-foreground">
          Import przypisuje do Twojej biblioteki wyłącznie albumy, które już istnieją
          w katalogu SONORA — nie tworzy nowych albumów, więc nie powstaną duplikaty
          wspólnych rekordów. Albumy spoza katalogu są pomijane i wypisywane z nazwy. Istniejące
          wpisy pozostają nietknięte, więc nie nadpisze to Twoich ocen ani recenzji. Kolekcje
          z backupu JSON są odtwarzane automatycznie.
        </p>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
          >
            {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Upload className="size-4" />}
            Importuj
          </button>
          <Feedback state={state} />
        </div>
      </form>
    </div>
  )
}

export function DisconnectForm({ action }: { action: () => Promise<void> }) {
  return (
    <form action={action}>
      <button
        type="submit"
        className="inline-flex h-10 items-center gap-2 rounded-lg border border-destructive/40 px-4 text-sm text-destructive transition hover:bg-destructive/10"
      >
        <LogOut className="size-4" />
        Wyloguj się z SONORA
      </button>
    </form>
  )
}

export type { SyncActionState }
