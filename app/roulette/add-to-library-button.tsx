'use client'

import { useActionState } from 'react'
import { Check, Library, LoaderCircle, Plus } from 'lucide-react'

import { addToLibraryAction, type LibraryState } from '@/app/library/actions'

const initial: LibraryState = {}

/**
 * Offered when a roulette draw lands on a catalog album the user does not own.
 * Adding it creates a membership row only — the album itself was already in the
 * catalog and stays there either way.
 */
export function AddToLibraryButton({ albumId, title }: { albumId: string; title: string }) {
  const [state, formAction, pending] = useActionState(addToLibraryAction, initial)

  if (state.message) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-emerald-500">
        <Check className="size-3.5" />
        Dodano do biblioteki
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
        title={`Dodaj „${title}” do swojej biblioteki`}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
      >
        {pending ? (
          <LoaderCircle className="size-3.5 animate-spin" />
        ) : state.error ? (
          <Plus className="size-3.5" />
        ) : (
          <Library className="size-3.5" />
        )}
        Do biblioteki
      </button>
      {state.error ? <p className="text-xs text-destructive">{state.error}</p> : null}
    </form>
  )
}