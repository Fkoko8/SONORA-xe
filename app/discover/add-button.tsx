'use client'

import { useActionState } from 'react'
import { Check, LoaderCircle, Plus } from 'lucide-react'

import { addAlbumAction, type LibraryState } from '@/app/library/actions'

const initial: LibraryState = {}

/** Adds a discovered album without leaving the Discover page. */
export function DiscoverAddButton({
  title,
  artist,
  coverUrl,
  mbid,
}: {
  title: string
  artist: string
  coverUrl?: string | null
  mbid?: string | null
}) {
  const [state, formAction, pending] = useActionState(addAlbumAction, initial)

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
      <input type="hidden" name="title" value={title} />
      <input type="hidden" name="artist" value={artist} />
      <input type="hidden" name="coverUrl" value={coverUrl ?? ''} />
      <input type="hidden" name="mbid" value={mbid ?? ''} />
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
