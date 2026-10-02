'use client'

import { useActionState } from 'react'
import { Check, KeyRound, LoaderCircle, Save } from 'lucide-react'

import { changePasswordAction, type AccountState } from '@/app/profile/actions'

const initial: AccountState = {}

export function PasswordPanel({ minLength }: { minLength: number }) {
  const [state, formAction, pending] = useActionState(changePasswordAction, initial)

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Obecne hasło
          </span>
          <input
            name="currentPassword"
            type="password"
            required
            autoComplete="current-password"
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Nowe hasło
          </span>
          <input
            name="newPassword"
            type="password"
            required
            minLength={minLength}
            maxLength={200}
            autoComplete="new-password"
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
            Powtórz
          </span>
          <input
            name="newPasswordConfirmation"
            type="password"
            required
            minLength={minLength}
            maxLength={200}
            autoComplete="new-password"
            className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none focus:border-ring"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
        >
          {pending ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          Zmień hasło
        </button>
        {state.message ? (
          <span className="flex items-center gap-1.5 text-sm text-emerald-500">
            <Check className="size-4" />
            {state.message}
          </span>
        ) : null}
        {state.error ? (
          <span className="text-sm text-destructive">{state.error}</span>
        ) : null}
      </div>

      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-primary" />
        Minimum {minLength} znaków. Hasło jest hashowane algorytmem scrypt — w bazie leży
        tylko skrót, więc samego hasła nie da się z niego odzyskać.
      </p>
    </form>
  )
}
