'use client'

import { useActionState, useState } from 'react'
import { Check, LoaderCircle, NotebookPen, Trash2 } from 'lucide-react'

import {
  clearUserTextAction,
  updateAlbumAction,
  type LibraryState,
} from '@/app/library/actions'
import { cn } from '@/lib/utils'

const initial: LibraryState = {}

type Field = 'review' | 'notes'

const COPY: Record<
  Field,
  { label: string; hint: string; placeholder: string; rows: number }
> = {
  review: {
    label: 'Twoja recenzja',
    hint: 'Co album dla Ciebie znaczy. Wysyłka idzie do Twojej biblioteki — katalog SONORA nigdy jej nie zmienia.',
    placeholder: 'Czego słuchasz w tym albumie?',
    rows: 6,
  },
  notes: {
    label: 'Notatki',
    hint: 'Krótkie przypomnienia: na której piosence wrócić, co kupić na koncert.',
    placeholder: 'np. wrócić do „Come as You Are”',
    rows: 3,
  },
}

function Feedback({ state }: { state: LibraryState }) {
  if (state.error) return <p className="text-xs text-destructive">{state.error}</p>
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

/**
 * Review and notes on an album the user owns.
 *
 * Both fields live on the membership row, never on the catalog album — a review
 * belongs to a person. Each one saves on its own, so a long review is not
 * re-sent every time a note is added, and clearing is an explicit action rather
 * than "submit an empty box".
 */
export function UserNotesEditor({
  albumId,
  review,
  notes,
}: {
  albumId: string
  review: string | null
  notes: string | null
}) {
  return (
    <div className="space-y-6">
      <FieldEditor
        albumId={albumId}
        field="review"
        initialValue={review}
        // Re-keyed on the stored value so a cleared review really disappears.
        resetKey={review ?? ''}
      />
      <FieldEditor
        albumId={albumId}
        field="notes"
        initialValue={notes}
        resetKey={notes ?? ''}
      />
    </div>
  )
}

function FieldEditor({
  albumId,
  field,
  initialValue,
  resetKey,
}: {
  albumId: string
  field: Field
  initialValue: string | null
  resetKey: string
}) {
  const [saveState, saveForm, saving] = useActionState(updateAlbumAction, initial)
  const [clearState, clearForm, clearing] = useActionState(clearUserTextAction, initial)
  const [confirming, setConfirming] = useState(false)

  const copy = COPY[field]
  const feedback = saveState.error || saveState.message ? saveState : clearState

  return (
    <form action={saveForm} className="space-y-2">
      <input type="hidden" name="id" value={albumId} />
      {/* The other field is submitted as-is so saving one never clears the other. */}
      {field === 'review' ? (
        <input type="hidden" name="notes" value={initialValue ?? ''} />
      ) : (
        <input type="hidden" name="review" value={initialValue ?? ''} />
      )}

      <label className="block space-y-1.5">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <NotebookPen className="size-3.5 text-primary" />
          {copy.label}
        </span>
        <textarea
          key={`${field}-${resetKey}`}
          name={field}
          rows={copy.rows}
          maxLength={5000}
          defaultValue={initialValue ?? ''}
          placeholder={copy.placeholder}
          className="w-full rounded-xl border border-border bg-background/60 px-3 py-2.5 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
        />
      </label>

      <p className="text-xs text-muted-foreground">{copy.hint}</p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs transition hover:bg-muted disabled:opacity-60"
        >
          {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          Zapisz
        </button>

        {initialValue ? (
          confirming ? (
            <>
              <input type="hidden" name="id" value={albumId} />
              <input type="hidden" name="field" value={field} />
              <button
                type="submit"
                formAction={clearForm}
                disabled={clearing}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-destructive/15 px-2.5 text-xs text-destructive transition hover:bg-destructive/25 disabled:opacity-60"
              >
                {clearing ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <Trash2 className="size-3.5" />
                )}
                Potwierdź usunięcie
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className={cn(
                  'h-8 rounded-lg border border-border px-2.5 text-xs text-muted-foreground',
                  'transition hover:bg-muted',
                )}
              >
                Anuluj
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              title={`Usuń: ${copy.label.toLowerCase()}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs text-muted-foreground transition hover:border-destructive/50 hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
              Usuń
            </button>
          )
        ) : null}

        {feedback.message ? (
          <span className="flex items-center gap-1 text-xs text-emerald-500">
            {feedback.message}
          </span>
        ) : null}
        {feedback.error ? <span className="text-xs text-destructive">{feedback.error}</span> : null}
      </div>
    </form>
  )
}