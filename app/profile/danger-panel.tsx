'use client'

import { useActionState, useState } from 'react'
import { LoaderCircle, TriangleAlert, UserRoundX } from 'lucide-react'

import { deleteAccountAction, type AccountState } from '@/app/profile/actions'

const initial: AccountState = {}

export function DangerZonePanel({ login }: { login: string }) {
  const [state, formAction, pending] = useActionState(deleteAccountAction, initial)
  const [open, setOpen] = useState(false)

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <TriangleAlert className="size-4 shrink-0 text-destructive" />
          Usunięcie konta kasuje bibliotekę, oceny, recenzje i kolekcje — bez możliwości
          odzyskania.
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-destructive/40 px-4 text-sm text-destructive transition hover:bg-destructive/10"
        >
          <UserRoundX className="size-4" />
          Usuń konto
        </button>
      </div>
    )
  }

  return (
    <form action={formAction} className="space-y-4">
      <p className="flex items-start gap-2 text-sm text-destructive">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" />
        Tej operacji nie można cofnąć. Zostaną usunięte: konto, sesje, połączenie z Last.fm
        oraz cała biblioteka SONORA (albumy, oceny, recenzje, notatki, kolekcje, historia).
        Konto na Last.fm nie jest dotknięte.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Hasło
          </span>
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
          />
        </label>

        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Wpisz login „{login}” dla potwierdzenia
          </span>
          <input
            name="confirmation"
            required
            autoComplete="off"
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-destructive px-4 text-sm font-medium text-destructive-foreground transition hover:bg-destructive/85 disabled:opacity-60"
        >
          {pending ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <UserRoundX className="size-4" />
          )}
          Trwale usuń konto
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={pending}
          className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm transition hover:bg-muted disabled:opacity-60"
        >
          Anuluj
        </button>
        {state.error ? <span className="text-sm text-destructive">{state.error}</span> : null}
      </div>
    </form>
  )
}
