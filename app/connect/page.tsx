import { headers } from 'next/headers'
import Link from 'next/link'
import { ExternalLink, Link2Off, ShieldCheck, Sparkles } from 'lucide-react'

import { ConnectForm } from '@/app/connect/connect-form'
import { connectListenBrainzAction, removeLastfmLinkAction } from '@/app/connect/actions'
import { getLastfmLink, getLastfmLinkState } from '@/lib/accounts'
import { resolveCredentials } from '@/lib/app-settings'
import { requireAccount } from '@/lib/auth'

export const dynamic = 'force-dynamic'

/**
 * Reached when the local account exists but no Last.fm account is attached to
 * it yet. Linking happens once: afterwards the stored session key signs every
 * call, so this screen does not come back on its own.
 */
export default async function ConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const account = await requireAccount()

  const { error } = await searchParams
  const { credentials, source } = await resolveCredentials()
  const [link, linkState] = await Promise.all([
    getLastfmLink(account.id),
    getLastfmLinkState(account.id),
  ])

  const host = (await headers()).get('x-forwarded-host') ?? (await headers()).get('host')
  const origin =
    process.env.NEXT_PUBLIC_APP_URL ?? (host ? `https://${host}` : 'http://localhost:3000')

  if (link) {
    return (
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-16">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,oklch(0.62_0.2_340/0.2),transparent_70%)]" />

        <div className="w-full max-w-md rounded-3xl border border-border/80 bg-card/70 p-8 text-center shadow-2xl shadow-black/30 backdrop-blur-xl">
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            Konto powiązane
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Konto SONORA <span className="text-foreground">@{account.login}</span> ma podpięte
            konto {link.lastfmUsername.startsWith('lb:') ? 'ListenBrainz' : 'Last.fm'}{' '}
            <span className="text-foreground">@{link.lastfmUsername.replace(/^lb:/, '')}</span>. Klucz
            sesji jest zapisany, więc kolejne logowanie nie wymaga wejścia na Last.fm.
          </p>

          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
            >
              Przejdź do pulpitu
            </Link>
            <form action={removeLastfmLinkAction}>
              <button
                type="submit"
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:bg-muted"
              >
                <Link2Off className="size-4" />
                Odłącz
              </button>
            </form>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-16">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,oklch(0.62_0.2_340/0.2),transparent_70%)]" />

      <div className="w-full max-w-lg rounded-3xl border border-border/80 bg-card/70 p-8 shadow-2xl shadow-black/30 backdrop-blur-xl">
        <div className="flex items-center gap-2 text-xs font-medium tracking-[0.2em] text-primary uppercase">
          <Sparkles className="size-3.5" />
          Ostatni krok
        </div>
        <h1 className="font-display mt-4 text-3xl font-semibold tracking-tight">
          Podepnij konto Last.fm
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Zaloguj się jako <span className="text-foreground">@{account.login}</span>. Twoje hasło
          zostaje w SONORA — na Last.fm wchodzisz raz, żeby przyznać dostęp, a klucz sesji
          zapisujemy u nas.
        </p>

        <div className="mt-7">
          <ConnectForm initialApiKey={credentials?.apiKey ?? ''} hasStoredCredentials={Boolean(credentials)} />
        </div>

        <form action={connectListenBrainzAction} className="mt-7 space-y-3 border-t border-border/70 pt-6">
          <h2 className="font-display text-lg font-semibold">Albo połącz ListenBrainz</h2>
          <p className="text-sm text-muted-foreground">
            Darmowe. Wklej User token z{' '}
            <a href="https://listenbrainz.org/settings/" target="_blank" rel="noreferrer" className="underline">
              ustawień ListenBrainz
            </a>
            .
          </p>
          <input
            name="token"
            type="password"
            required
            autoComplete="off"
            aria-label="Token ListenBrainz"
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          />
          <button type="submit" className="h-10 w-full rounded-lg border border-border text-sm font-medium hover:bg-muted">
            Połącz ListenBrainz
          </button>
        </form>

        {linkState.state === 'unreadable' ? (
          <p className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            Poprzednie połączenie z <span className="font-medium">@{linkState.lastfmUsername}</span>{' '}
            zapisano przy innym <code className="mx-1 rounded bg-muted px-1 py-0.5 font-mono text-xs">SESSION_SECRET</code>,
            więc nie da się go odczytać. Zatwierdź dostęp ponownie, a odtworzymy bibliotekę
            bez utraty danych.
          </p>
        ) : null}

        {error ? (
          <p className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="mt-7 space-y-3 border-t border-border/70 pt-6 text-sm text-muted-foreground">
          <p className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            {source === 'env'
              ? 'Klucze API pochodzą ze zmiennych środowiskowych tej instancji i nigdy nie opuszczają serwera.'
              : 'Sekret jest zapisywany zaszyfrowany (AES-256-GCM) po stronie serwera i nigdy nie trafia do przeglądarki.'}
          </p>
          <p className="flex items-start gap-2">
            <ExternalLink className="mt-0.5 size-4 shrink-0 text-primary" />
            Adres zwrotny ustaw na
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
              {origin}/api/lastfm/callback
            </code>
          </p>
        </div>
      </div>
    </main>
  )
}
