'use client'

import { useActionState, useEffect, useState } from 'react'
import { Check, Library, LoaderCircle, Plus, Trash2 } from 'lucide-react'

import { toggleLibraryAction, type LibraryState } from '@/app/library/actions'

const initial: LibraryState = {}

/**
 * The single membership control on the album page.
 *
 * Both directions live in one control because the state it shows *is* the
 * membership: "Add to Library" for an album that is only in the catalog, and
 * "In your library" with a way out for one that is owned. Removal needs its own
 * two-step confirmation, and the wording says out loud that the album stays in
 * the SONORA catalog, so the distinction is never a surprise.
 *
 * After a successful action the button reflects the new state immediately —
 * the revalidated page renders the same thing a moment later.
 */
export function LibraryToggle({
  albumId,
  inLibrary,
  title,
}: {
  albumId: string
  inLibrary: boolean
  title: string
}) {
  const [state, formAction, pending] = useActionState(toggleLibraryAction, initial)
  const [owned, setOwned] = useState(inLibrary)
  const [confirming, setConfirming] = useState(false)

  // The action's answer is authoritative: it knows whether the row was added or
  // dropped, without waiting for the page to be re-rendered.
  useEffect(() => {
    if (state.message?.startsWith('Dodano')) setOwned(true)
    if (state.message?.startsWith('Usunięto')) {
      setOwned(false)
      setConfirming(false)
    }
  }, [state.message])

  useEffect(() => {
    setOwned(inLibrary)
  }, [inLibrary])

  if (owned) {
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-2 text-sm text-emerald-500">
          <Check className="size-4" />
          W Twojej bibliotece
        </p>

        {confirming ? (
          <form action={formAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={albumId} />
            <button
              type="submit"
              disabled={pending}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-destructive/15 px-4 text-sm text-destructive transition hover:bg-destructive/25 disabled:opacity-60"
            >
              {pending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              Potwierdź usunięcie z biblioteki
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="h-9 rounded-xl border border-border px-4 text-sm text-muted-foreground transition hover:bg-muted"
            >
              Anuluj
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            title="Usuń z biblioteki — katalog SONORA zostaje nietknięty"
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-border px-4 text-sm text-muted-foreground transition hover:border-destructive/50 hover:text-destructive"
          >
            <Trash2 className="size-4" />
            Usuń z biblioteki
          </button>
        )}

        <p className="text-xs text-muted-foreground">
          Album zostaje w katalogu SONORA — usuwasz tylko przypisanie do siebie.
        </p>

        {state.error ? <p className="text-xs text-destructive">{state.error}</p> : null}
      </div>
    )
  }

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="id" value={albumId} />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
      >
        {pending ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : state.message ? (
          <Plus className="size-4" />
        ) : (
          <Library className="size-4" />
        )}
        {state.message ? 'Dodaj do biblioteki' : `Dodaj „${title}” do biblioteki`}
      </button>
      {state.error ? <p className="text-xs text-destructive">{state.error}</p> : null}
      {state.message ? (
        <p className="text-xs text-muted-foreground">{state.message}</p>
      ) : null}
    </form>
  )
}