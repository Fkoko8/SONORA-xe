'use client'

import { useActionState } from 'react'
import { Check, LoaderCircle, RefreshCw, Save } from 'lucide-react'

import {
  refreshTracklistAction,
  updateAlbumAction,
  type LibraryState,
} from '@/app/library/actions'
import type { Album } from '@/lib/albums'

const initial: LibraryState = {}

function Feedback({ state }: { state: LibraryState }) {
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

export function AlbumEditor({ album }: { album: Album }) {
  const [updateState, updateForm, updating] = useActionState(updateAlbumAction, initial)
  const [trackState, trackForm, refreshing] = useActionState(refreshTracklistAction, initial)

  return (
    <div className="space-y-6">
      <form action={updateForm} className="space-y-4">
        <input type="hidden" name="id" value={album.id} />

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">Tytuł</span>
            <input
              name="title"
              defaultValue={album.title}
              required
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              Wykonawca
            </span>
            <input
              name="artist"
              defaultValue={album.artist}
              required
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">Rok</span>
            <input
              name="year"
              type="number"
              min={1800}
              max={2200}
              defaultValue={album.year ?? ''}
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              Kategoria losowania
            </span>
            <input
              name="category"
              defaultValue={album.category ?? ''}
              placeholder="np. Rock"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              Gatunek
            </span>
            <input
              name="genre"
              defaultValue={album.genre ?? ''}
              placeholder="np. Grunge"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              Rodzaj wydania
            </span>
            <input
              name="releaseType"
              defaultValue={album.release_type ?? ''}
              placeholder="np. Album, EP, Single"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
            />
          </label>

          <label className="space-y-1.5 sm:col-span-2">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              URL okładki
            </span>
            <input
              name="coverUrl"
              defaultValue={album.cover_url ?? ''}
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
            />
          </label>

          <label className="space-y-1.5 sm:col-span-2">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              Prywatna recenzja
            </span>
            <textarea
              name="review"
              rows={4}
              defaultValue={album.review ?? ''}
              placeholder="Co myślisz o tym albumie?"
              className="w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-sm outline-none focus:border-ring"
            />
          </label>

          <label className="space-y-1.5 sm:col-span-2">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              Notatki
            </span>
            <textarea
              name="notes"
              rows={3}
              defaultValue={album.notes ?? ''}
              placeholder="Notatki, np. gdzie kupić, którą wersję wybrać"
              className="w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-sm outline-none focus:border-ring"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={updating}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
          >
            {updating ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
            Zapisz metadane
          </button>
          <Feedback state={updateState} />
        </div>
      </form>

      <form action={trackForm} className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-4">
        <input type="hidden" name="id" value={album.id} />
        <button
          type="submit"
          disabled={refreshing}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm transition hover:bg-muted disabled:opacity-60"
        >
          {refreshing ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          Odśwież tracklistę z MusicBrainz
        </button>
        <Feedback state={trackState} />
      </form>
    </div>
  )
}
