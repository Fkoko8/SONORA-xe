'use client'

import { useActionState, useState } from 'react'
import { Check, Heart, LoaderCircle, Star, Trash2 } from 'lucide-react'

import {
  rateAlbumAction,
  removeFromLibraryAction,
  setStatusAction,
  toggleFavoriteAction,
  type LibraryState,
} from '@/app/library/actions'
import { ALBUM_STATUSES, STATUS_LABELS, type AlbumStatus } from '@/lib/albums'
import { cn } from '@/lib/utils'

const initial: LibraryState = {}

function Feedback({ state }: { state: LibraryState }) {
  if (state.error) {
    return <p className="text-xs text-destructive">{state.error}</p>
  }
  if (state.message) {
    return (
      <p className="flex items-center gap-1 text-xs text-emerald-500">
        <Check className="size-3" />
        {state.message}
      </p>
    )
  }
  return null
}

/** Rating, status and favourite in one row; each writes straight to Postgres. */
export function AlbumQuickActions({
  id,
  rating,
  status,
  favorite,
}: {
  id: string
  rating: number | null
  status: AlbumStatus
  favorite: boolean
}) {
  const [rateState, rateForm, ratingPending] = useActionState(rateAlbumAction, initial)
  const [statusState, statusForm, statusPending] = useActionState(setStatusAction, initial)
  const [favState, favForm, favPending] = useActionState(toggleFavoriteAction, initial)
  const [removeState, removeForm, removePending] = useActionState(
    removeFromLibraryAction,
    initial,
  )
  const [confirming, setConfirming] = useState(false)

  const pending = ratingPending || statusPending || favPending
  const feedback = rateState.error || rateState.message
    ? rateState
    : statusState.error || statusState.message
      ? statusState
      : favState.error || favState.message
        ? favState
        : removeState

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <form action={rateForm} className="flex items-center gap-1">
          <input type="hidden" name="id" value={id} />
          <label className="relative">
            <span className="sr-only">Ocena</span>
            <Star className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              // `key` follows the stored value: an uncontrolled input keeps its
              // DOM state across a server revalidation, so without it the box
              // would still show the rating the user just replaced.
              key={`rating-${rating ?? 'none'}`}
              name="rating"
              type="number"
              min={1}
              max={10}
              step={0.1}
              defaultValue={rating ?? ''}
              placeholder="—"
              aria-label="Ocena od 1.0 do 10.0"
              className="h-8 w-20 rounded-lg border border-border bg-background/60 pl-7 pr-2 text-xs outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
            />
          </label>
          <button
            type="submit"
            className="h-8 rounded-lg border border-border px-2 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            Zapisz
          </button>
        </form>

        <form action={statusForm}>
          <input type="hidden" name="id" value={id} />
          <label className="relative">
            <span className="sr-only">Status</span>
            <select
              key={`status-${status}`}
              name="status"
              defaultValue={status}
              onChange={(event) => event.currentTarget.form?.requestSubmit()}
              aria-label="Status albumu"
              className="h-8 rounded-lg border border-border bg-background/60 px-2 text-xs outline-none"
            >
              {ALBUM_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {STATUS_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
        </form>

        <form action={favForm}>
          <input type="hidden" name="id" value={id} />
          {/* The desired *next* state, computed from what is stored right now —
              the button therefore always says what it is about to do. */}
          <input type="hidden" name="favorite" value={favorite ? 'false' : 'true'} />
          <button
            type="submit"
            title={favorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}
            className={cn(
              'flex size-8 items-center justify-center rounded-lg border transition',
              favorite
                ? 'border-primary/50 bg-primary/15 text-primary'
                : 'border-border text-muted-foreground hover:text-primary',
            )}
          >
            <Heart className={cn('size-3.5', favorite && 'fill-current')} />
          </button>
        </form>

        {confirming ? (
          <form action={removeForm} className="flex items-center gap-1">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="confirm" value="yes" />
            <button
              type="submit"
              disabled={removePending}
              title="Usuń z biblioteki (katalog bez zmian)"
              className="h-8 rounded-lg bg-destructive/15 px-2 text-xs text-destructive transition hover:bg-destructive/25 disabled:opacity-50"
            >
              Usuń
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="h-8 rounded-lg border border-border px-2 text-xs text-muted-foreground"
            >
              Anuluj
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            title="Usuń z biblioteki (katalog SONORA bez zmian)"
            className="flex size-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition hover:border-destructive/50 hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </button>
        )}

        {pending ? <LoaderCircle className="size-3.5 animate-spin text-muted-foreground" /> : null}
      </div>

      <Feedback state={feedback} />
    </div>
  )
}
