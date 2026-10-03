'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useActionState } from 'react'
import { Check, Heart, LoaderCircle, Star, StarOff, Trash2 } from 'lucide-react'

import { bulkAlbumsAction, type LibraryState } from '@/app/library/actions'
import { ALBUM_STATUSES, STATUS_LABELS, type AlbumStatus } from '@/lib/albums'

const initial: LibraryState = {}

type BulkContextValue = {
  selected: Set<string>
  toggle: (id: string) => void
  clear: () => void
}

const BulkContext = createContext<BulkContextValue | null>(null)

function useBulk() {
  const value = useContext(BulkContext)
  if (!value) throw new Error('useBulk must be used inside BulkProvider')
  return value
}

/** Checkbox bound to the shared selection set; sits in each library card. */
export function BulkCheckbox({ id, title }: { id: string; title: string }) {
  const { selected, toggle } = useBulk()

  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none">
      <input
        type="checkbox"
        checked={selected.has(id)}
        onChange={() => toggle(id)}
        aria-label={`Zaznacz ${title}`}
        className="size-4 rounded border-border accent-[var(--primary)]"
      />
      Zaznacz
    </label>
  )
}

/**
 * Selection state for bulk library operations. The provider wraps the album
 * grid so the action bar always knows which ids are checked; ids travel to
 * the server action as plain form values and are re-validated there.
 */
export function BulkProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [state, formAction, pending] = useActionState(bulkAlbumsAction, initial)
  const [op, setOp] = useState<string>('')
  const [armed, setArmed] = useState(false)

  // A successful run disarms the two-step delete button.
  useEffect(() => {
    if (state.message) setArmed(false)
  }, [state.message])

  const value = useMemo<BulkContextValue>(
    () => ({
      selected,
      toggle: (id: string) => {
        setSelected((previous) => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      },
      clear: () => {
        setSelected(new Set())
        setArmed(false)
      },
    }),
    [selected],
  )

  const ids = [...selected]
  const visible = selected.size > 0 || Boolean(state.message) || Boolean(state.error)

  return (
    <BulkContext.Provider value={value}>
      {children}

      {visible ? (
        // Sits above the floating navigation island on phones, and at the usual offset
          // once the nav is back in the header.
        <div className="sticky bottom-28 z-30 mt-6 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/40 bg-card/95 p-3 shadow-lg backdrop-blur md:bottom-4">
          <span className="px-1 text-sm text-muted-foreground">
            Zaznaczono: <span className="font-medium text-foreground">{selected.size}</span>
          </span>

          <form action={formAction} className="flex flex-wrap items-center gap-2">
            {ids.map((id) => (
              <input key={id} type="hidden" name="ids" value={id} />
            ))}

            <select
              name="status"
              aria-label="Status docelowy"
              className="h-9 rounded-lg border border-border bg-background/60 px-2 text-sm outline-none"
              defaultValue="listened"
            >
              {ALBUM_STATUSES.map((status: AlbumStatus) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status]}
                </option>
              ))}
            </select>

            <input
              name="rating"
              type="number"
              min={1}
              max={10}
              step={0.1}
              placeholder="np. 8.5"
              aria-label="Ocena dla zaznaczonych albumów (pusta = usuń ocenę)"
              className="h-9 w-28 rounded-lg border border-border bg-background/60 px-2 text-sm outline-none"
            />
            <button
              type="submit"
              name="op"
              value="rating"
              disabled={pending}
              onClick={() => {
                setOp('rating')
                setArmed(false)
              }}
              title="Ustaw ocenę dla zaznaczonych albumów"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm transition hover:bg-muted disabled:opacity-60"
            >
              {pending && op === 'rating' ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <Star className="size-3.5" />
              )}
              Ocena
            </button>

            <button
              type="submit"
              name="op"
              value="rating_clear"
              disabled={pending}
              onClick={() => {
                setOp('rating_clear')
                setArmed(false)
              }}
              title="Usuń ocenę zaznaczonych albumów"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground transition hover:bg-muted disabled:opacity-60"
            >
              {pending && op === 'rating_clear' ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <StarOff className="size-3.5" />
              )}
              Bez oceny
            </button>

            <button
              type="submit"
              name="op"
              value="status"
              disabled={pending}
              onClick={() => {
                setOp('status')
                setArmed(false)
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
            >
              {pending && op === 'status' ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <Check className="size-3.5" />
              )}
              Ustaw status
            </button>

            <input type="hidden" name="favorite" value="true" />
            <button
              type="submit"
              name="op"
              value="favorite"
              disabled={pending}
              onClick={() => {
                setOp('favorite')
                setArmed(false)
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm transition hover:bg-muted disabled:opacity-60"
            >
              <Heart className="size-3.5" />
              Ulubione
            </button>

            <button
              type="submit"
              name="op"
              value="remove"
              disabled={pending}
              onClick={(event) => {
                // Two-step confirm: the first click arms the button, the second
                // (with `confirm` already present in the form) actually removes.
                if (!armed) {
                  event.preventDefault()
                  setArmed(true)
                  setOp('remove')
                }
              }}
              title="Usuń z biblioteki — katalog SONORA zostaje nietknięty"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-destructive/40 px-3 text-sm text-destructive transition hover:bg-destructive/10 disabled:opacity-60"
            >
              {pending && op === 'remove' ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <Trash2 className="size-3.5" />
              )}
              {armed ? `Potwierdź (${selected.size})` : 'Usuń z biblioteki'}
            </button>

            {armed ? <input type="hidden" name="confirm" value="yes" /> : null}
          </form>

          <button
            type="button"
            onClick={() => value.clear()}
            className="ml-auto h-9 rounded-lg border border-border px-3 text-sm text-muted-foreground transition hover:bg-muted"
          >
            Odznacz wszystko
          </button>

          {state.error ? <p className="w-full text-xs text-destructive">{state.error}</p> : null}
          {state.message ? (
            <p className="flex w-full items-center gap-1 text-xs text-emerald-500">
              <Check className="size-3" />
              {state.message}
            </p>
          ) : null}
        </div>
      ) : null}
    </BulkContext.Provider>
  )
}
