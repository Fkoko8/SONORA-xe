'use client'

import { useActionState, useState } from 'react'
import { ArrowDown, ArrowUp, Check, FolderPlus, LoaderCircle, Plus, Trash2 } from 'lucide-react'

import {
  addAlbumToCollectionAction,
  createCollectionAction,
  deleteCollectionAction,
  moveCollectionItemAction,
  removeAlbumFromCollectionAction,
  renameCollectionAction,
  type CollectionState,
} from '@/app/collections/actions'

const initial: CollectionState = {}

function Feedback({ state }: { state: CollectionState }) {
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

export function CreateCollectionForm() {
  const [state, formAction, pending] = useActionState(createCollectionAction, initial)

  return (
    <form
      action={formAction}
      className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/70 bg-card/50 p-4 backdrop-blur"
    >
      <input
        name="name"
        required
        maxLength={120}
        placeholder="Nazwa nowej kolekcji, np. Must Listen"
        className="h-10 min-w-[240px] flex-1 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
      />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
      >
        {pending ? <LoaderCircle className="size-4 animate-spin" /> : <FolderPlus className="size-4" />}
        Utwórz
      </button>
      <Feedback state={state} />
    </form>
  )
}

export function CollectionActions({ id, name }: { id: string; name: string }) {
  const [renameState, renameForm, renaming] = useActionState(renameCollectionAction, initial)
  const [deleteState, deleteForm, deleting] = useActionState(deleteCollectionAction, initial)
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={renameForm} className="flex items-center gap-2">
        <input type="hidden" name="id" value={id} />
        <input
          name="name"
          defaultValue={name}
          required
          maxLength={120}
          aria-label="Nowa nazwa kolekcji"
          className="h-9 w-44 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
        />
        <button
          type="submit"
          disabled={renaming}
          className="h-9 rounded-lg border border-border px-3 text-sm transition hover:bg-muted disabled:opacity-60"
        >
          Zmień nazwę
        </button>
      </form>

      {confirming ? (
        <form action={deleteForm} className="flex items-center gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="confirm" value="yes" />
          <button
            type="submit"
            disabled={deleting}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-destructive/15 px-3 text-sm text-destructive transition hover:bg-destructive/25 disabled:opacity-60"
          >
            {deleting ? <LoaderCircle className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            Potwierdź usunięcie
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="h-9 rounded-lg border border-border px-3 text-sm text-muted-foreground"
          >
            Anuluj
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-destructive/40 px-3 text-sm text-destructive transition hover:bg-destructive/10"
        >
          <Trash2 className="size-3.5" />
          Usuń kolekcję
        </button>
      )}

      <div className="w-full">
        <Feedback state={renameState.error ? renameState : deleteState} />
      </div>
    </div>
  )
}

export function AddAlbumPicker({
  collectionId,
  albums,
}: {
  collectionId: string
  albums: Array<{ id: string; label: string }>
}) {
  const [state, formAction, pending] = useActionState(addAlbumToCollectionAction, initial)
  const [selected, setSelected] = useState('')

  if (albums.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Wszystkie albumy z biblioteki są już w tej kolekcji.
      </p>
    )
  }

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="collectionId" value={collectionId} />
      <input type="hidden" name="albumId" value={selected} />

      <select
        value={selected}
        onChange={(event) => setSelected(event.target.value)}
        aria-label="Album do dodania"
        className="h-10 min-w-[260px] flex-1 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
      >
        <option value="">Wybierz album z biblioteki…</option>
        {albums.map((album) => (
          <option key={album.id} value={album.id}>
            {album.label}
          </option>
        ))}
      </select>

      <button
        type="submit"
        disabled={!selected || pending}
        className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
      >
        {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Dodaj
      </button>
      <Feedback state={state} />
    </form>
  )
}

export function ItemControls({
  itemId,
  index,
  total,
}: {
  itemId: string
  index: number
  total: number
}) {
  const [state, formAction, pending] = useActionState(moveCollectionItemAction, initial)
  const [removeState, removeForm, removing] = useActionState(
    removeAlbumFromCollectionAction,
    initial,
  )

  return (
    <div className="flex shrink-0 items-center gap-1">
      <form action={formAction}>
        <input type="hidden" name="itemId" value={itemId} />
        <input type="hidden" name="direction" value="up" />
        <button
          type="submit"
          disabled={pending || index === 0}
          title="W górę"
          className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition hover:text-foreground disabled:opacity-40"
        >
          <ArrowUp className="size-3.5" />
        </button>
      </form>
      <form action={formAction}>
        <input type="hidden" name="itemId" value={itemId} />
        <input type="hidden" name="direction" value="down" />
        <button
          type="submit"
          disabled={pending || index === total - 1}
          title="W dół"
          className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition hover:text-foreground disabled:opacity-40"
        >
          <ArrowDown className="size-3.5" />
        </button>
      </form>
      <form action={removeForm}>
        <input type="hidden" name="itemId" value={itemId} />
        <button
          type="submit"
          disabled={removing}
          title="Usuń z kolekcji"
          className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition hover:border-destructive/50 hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </button>
      </form>
      <span className="w-0 overflow-hidden text-xs text-destructive">
        {removeState.error ?? ''}
      </span>
      <span className="sr-only">{state.message ?? ''}</span>
    </div>
  )
}
