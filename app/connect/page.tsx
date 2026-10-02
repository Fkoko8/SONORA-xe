import { headers } from 'next/headers'
import { ExternalLink, ShieldCheck, Sparkles } from 'lucide-react'

import { ConnectForm } from '@/app/connect/connect-form'
import { resolveCredentials } from '@/lib/app-settings'
import { getSession } from '@/lib/session'

export default async function ConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const session = await getSession()
  if (session) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <div className="max-w-md rounded-2xl border border-border bg-card/60 p-8 text-center backdrop-blur">
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            Jesteś już połączony
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Sesja dla użytkownika {session.name} jest aktywna.
          </p>
          <a
            href="/dashboard"
            className="mt-6 inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
          >
            Przejdź do pulpitu
          </a>
        </div>
      </main>
    )
  }

  const { error } = await searchParams
  // Environment first, then the credentials saved through the profile.
  const { credentials, source } = await resolveCredentials()
  const host = (await headers()).get('x-forwarded-host') ?? (await headers()).get('host')
  const origin =
    process.env.NEXT_PUBLIC_APP_URL ??
    (host ? `https://${host}` : 'http://localhost:3000')

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-16">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,oklch(0.72_0.16_45/0.22),transparent_70%)]" />

      <div className="w-full max-w-lg rounded-3xl border border-border/80 bg-card/70 p-8 shadow-2xl shadow-black/30 backdrop-blur-xl">
        <div className="flex items-center gap-2 text-xs font-medium tracking-[0.2em] text-primary uppercase">
          <Sparkles className="size-3.5" />
          Krok 1 z 2
        </div>
        <h1 className="font-display mt-4 text-3xl font-semibold tracking-tight">
          Podepnij swoje konto Last.fm
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {credentials
            ? 'Klucze API są już zapisane na tym serwerze, więc zostało jedno kliknięcie — zaloguj się na Last.fm i zezwól na dostęp do swojego profilu.'
            : 'Aplikacja komunikuje się bezpośrednio z publicznym API Last.fm. Wpisz API Key i Shared Secret tylko ten jeden raz — zapamiętamy je w Twoim profilu.'}
        </p>

        <div className="mt-7">
          <ConnectForm
            initialApiKey={credentials?.apiKey ?? ''}
            hasStoredCredentials={Boolean(credentials)}
          />
        </div>

        {error ? (
          <p className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="mt-7 space-y-3 border-t border-border/70 pt-6 text-sm text-muted-foreground">
          <p className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            {source === 'env'
              ? 'Klucze pochodzą ze zmiennych środowiskowych tej instancji i nigdy nie opuszczają serwera.'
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