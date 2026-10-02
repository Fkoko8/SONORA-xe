'use client'

import { useActionState } from 'react'
import { Check, Download, LoaderCircle, LogOut, RotateCcw, Save, Upload } from 'lucide-react'

import type { SyncActionState } from '@/app/actions'
import {
  importDataAction,
  resetPreferencesAction,
  saveLibraryPreferencesAction,
  saveRouletteFiltersAction,
  type SettingsState,
} from '@/app/settings/actions'
import { ALBUM_STATUSES, STATUS_LABELS, type AlbumStatus } from '@/lib/albums'
import { ROULETTE_SCOPES, SCOPE_LABELS } from '@/lib/roulette'
import type { Preferences } from '@/lib/preferences'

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
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">Gatunek</span>
          <input
            name="genre"
            defaultValue={filters.genre ?? ''}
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
    </form>
  )
}

export function DataTransferPanel({ username }: { username: string }) {
  const [state, formAction, pending] = useActionState(importDataAction, initial)

  return (
    <div className="space-y-5">
      <div>
        <a
          href="/api/export"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
        >
          <Download className="size-4" />
          Eksportuj bibliotekę (JSON)
        </a>
        <p className="mt-2 text-xs text-muted-foreground">
          Plik zawiera albumy, oceny, recenzje i notatki dla konta @{username}.
        </p>
      </div>

      <form action={formAction} className="space-y-3 border-t border-border/60 pt-5">
        <label className="block space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Import z pliku JSON
          </span>
          <input
            type="file"
            name="file"
            accept="application/json,.json"
            required
            className="block w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1 file:text-xs"
          />
        </label>

        <p className="text-xs text-muted-foreground">
          Import scala dane: istniejące albumy (ten sam wykonawca i tytuł) pozostają
          nietknięte, więc nie nadpisze Twoich ocen ani recenzji.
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
        Rozłącz Last.fm i wyloguj
      </button>
    </form>
  )
}

export type { SyncActionState }
