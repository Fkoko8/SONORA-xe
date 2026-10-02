'use client'

import { useActionState } from 'react'
import { Check, KeyRound, LoaderCircle, Save, ShieldCheck, Trash2 } from 'lucide-react'

import {
  clearCredentialsAction,
  saveCredentialsAction,
  type ProfileState,
} from '@/app/profile/actions'

const initial: ProfileState = {}

function Feedback({ state }: { state: ProfileState }) {
  if (state.error) {
    return (
      <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
        {state.error}
      </p>
    )
  }
  if (state.message) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-emerald-500">
        <Check className="size-4" />
        {state.message}
      </p>
    )
  }
  return null
}

export function CredentialsPanel({
  storedApiKey,
  updatedAt,
  updatedBy,
  source,
}: {
  storedApiKey: string | null
  updatedAt: string | null
  updatedBy: string | null
  source: 'env' | 'database' | 'none'
}) {
  const [saveState, saveForm, saving] = useActionState(saveCredentialsAction, initial)
  const [clearState, clearForm, clearing] = useActionState(clearCredentialsAction, initial)

  const saved = source !== 'none'

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
            saved
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-400'
          }`}
        >
          <span className={`size-1.5 rounded-full ${saved ? 'bg-emerald-400' : 'bg-amber-400'}`} />
          {saved ? 'Zapisane' : 'Brak zapisanych kluczy'}
        </span>

        <span className="text-xs text-muted-foreground">
          Źródło:{' '}
          {source === 'env'
            ? 'zmienne środowiskowe serwera'
            : source === 'database'
              ? 'profil w bazie danych'
              : '—'}
        </span>
      </div>

      {storedApiKey ? (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-3">
            <dt className="text-xs text-muted-foreground">API Key</dt>
            <dd className="mt-0.5 font-mono text-xs">{storedApiKey}</dd>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-3">
            <dt className="text-xs text-muted-foreground">Shared Secret</dt>
            <dd className="mt-0.5 font-mono text-xs">••••••••••••••••</dd>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-3 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Zapisane</dt>
            <dd className="mt-0.5">
              {updatedAt ? new Date(updatedAt).toLocaleString('pl-PL') : '—'}
              {updatedBy ? ` przez @${updatedBy}` : ''}
            </dd>
          </div>
        </dl>
      ) : null}

      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
        Shared Secret jest szyfrowany algorytmem AES-256-GCM, zanim trafi do bazy, i nigdy
        nie jest wysyłany do przeglądarki. Do odszyfrowania potrzebny jest klucz
        <code className="mx-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
          SESSION_SECRET
        </code>
        serwera.
      </p>

      <form action={saveForm} className="space-y-4 border-t border-border/60 pt-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              API Key
            </span>
            <input
              name="apiKey"
              required
              minLength={32}
              maxLength={32}
              spellCheck={false}
              autoComplete="off"
              placeholder="32 znaki"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 font-mono text-sm outline-none focus:border-ring"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
              Shared Secret
            </span>
            <input
              name="apiSecret"
              type="password"
              required
              minLength={32}
              maxLength={32}
              spellCheck={false}
              autoComplete="off"
              placeholder="32 znaki"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 font-mono text-sm outline-none focus:border-ring"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
          >
            {saving ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
            {storedApiKey ? 'Zaktualizuj klucze' : 'Zapisz klucze'}
          </button>
          <Feedback state={saveState} />
        </div>
      </form>

      {saved ? (
        <form action={clearForm} className="border-t border-border/60 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={clearing}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-destructive/40 px-3 text-sm text-destructive transition hover:bg-destructive/10 disabled:opacity-60"
            >
              {clearing ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              Usuń zapisane klucze
            </button>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <KeyRound className="size-3.5" />
              Usunięcie nie rozłącza aktywnej sesji.
            </span>
          </div>
          <div className="mt-3">
            <Feedback state={clearState} />
          </div>
        </form>
      ) : null}
    </div>
  )
}
