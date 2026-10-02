'use client'

import { useActionState } from 'react'
import { Check, LoaderCircle, RefreshCw } from 'lucide-react'

import type { SyncActionState } from '@/app/actions'

const initial: SyncActionState = {}

/**
 * The action is bound on the server with `syncNowAction.bind(null, {})`, so it
 * arrives here as a plain FormData action.
 */
export function SyncButton({ action }: { action: (formData: FormData) => Promise<SyncActionState> }) {
  const [state, formAction, pending] = useActionState(
    async (_prev: SyncActionState, formData: FormData) => action(formData),
    initial,
  )

  return (
    <div className="flex flex-col items-start gap-1">
      <form action={formAction}>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm transition hover:bg-muted disabled:opacity-60"
        >
          {pending ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          {pending ? 'Synchronizuję…' : 'Synchronizuj'}
        </button>
      </form>

      {state.message ? (
        <p className="flex items-center gap-1 text-xs text-emerald-500">
          <Check className="size-3" />
          {state.message}
        </p>
      ) : null}
      {state.error ? <p className="max-w-xs text-xs text-destructive">{state.error}</p> : null}
    </div>
  )
}
