'use client'

import { useActionState } from 'react'
import { Check, LoaderCircle, Plus } from 'lucide-react'

import { addToLibraryAction, type LibraryState } from '@/app/library/actions'

const initial: LibraryState = {}

/**
 * Adds a catalog album to My Library without leaving Discover.
 *
 * The button takes a catalog `id`, never an artist and title typed by hand:
 * the album has to exist in the SONORA catalog first, so a discovery result
 * that is not in the pool is refused instead of creating a duplicate record.
 */
export function DiscoverAddButton({
  albumId,
  inLibrary,
}: {
  albumId: string
  /** Known upfront from the catalog query, so no round trip is needed. */
  inLibrary?: boolean
}) {
  const [state, formAction, pending] = useActionState(addToLibraryAction, initial)

  if (inLibrary) {
    return (
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <Check className="size-3 text-primary" />
        W bibliotece
      </p>
    )
  }

  if (state.message) {
    return (
      <p className="flex items-center gap-1 text-xs text-emerald-500">
        <Check className="size-3" />
        Dodano
      </p>
    )
  }

  return (
    <form action={formAction} className="space-y-1">
      <input type="hidden" name="id" value={albumId} />
      <input type="hidden" name="status" value="want_to_listen" />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs transition hover:bg-muted disabled:opacity-60"
      >
        {pending ? <LoaderCircle className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
        Do biblioteki
      </button>
      {state.error ? <p className="text-xs text-destructive">{state.error}</p> : null}
    </form>
  )
}