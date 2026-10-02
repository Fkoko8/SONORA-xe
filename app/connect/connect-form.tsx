'use client'

import { useActionState } from 'react'
import { KeyRound, LoaderCircle, Wand2 } from 'lucide-react'

import {
  connectWithStoredCredentialsAction,
  startAuthAction,
  type ActionState,
} from '@/app/actions'

const initial: ActionState = {}

export function ConnectForm({
  initialApiKey,
  hasStoredCredentials,
}: {
  initialApiKey: string
  hasStoredCredentials: boolean
}) {
  const [envState, envForm, envPending] = useActionState(connectWithStoredCredentialsAction, initial)
  const [manualState, manualForm, manualPending] = useActionState(startAuthAction, initial)

  if (hasStoredCredentials) {
    return (
      <form action={envForm} className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/8 px-4 py-3">
          <Wand2 className="size-4 shrink-0 text-primary" />
          <p className="text-sm text-muted-foreground">
            Klucze API są już zapisane na tym serwerze — nie musisz ich wpisywać
            ponownie.
          </p>
        </div>

        {envState.error ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {envState.error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={envPending}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
        >
          {envPending ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <KeyRound className="size-4" />
          )}
          {envPending ? 'Przekierowujemy…' : 'Połącz konto Last.fm'}
        </button>
      </form>
    )
  }

  return (
    <form action={manualForm} className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="apiKey" className="text-sm font-medium">
          API Key
        </label>
        <input
          id="apiKey"
          name="apiKey"
          required
          defaultValue={initialApiKey}
          spellCheck={false}
          autoComplete="off"
          placeholder="32-znakowy klucz z last.fm/api"
          className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 font-mono text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
        />
      </div>

      <div className="space-y-2">
        <label htmlFor="apiSecret" className="text-sm font-medium">
          Shared Secret
        </label>
        <input
          id="apiSecret"
          name="apiSecret"
          required
          type="password"
          spellCheck={false}
          autoComplete="off"
          placeholder="32-znakowy sekret z panelu API"
          className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 font-mono text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
        />
      </div>

      {manualState.error ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {manualState.error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={manualPending}
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
      >
        {manualPending ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : (
          <KeyRound className="size-4" />
        )}
        {manualPending ? 'Przekierowujemy…' : 'Połącz konto Last.fm'}
      </button>
    </form>
  )
}