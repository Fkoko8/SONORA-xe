import Link from 'next/link'
import { ExternalLink, Library, Music4, RefreshCw, Settings, UserRound } from 'lucide-react'

import { CredentialsPanel } from '@/app/profile/credentials-panel'
import { AppNav } from '@/components/app-nav'
import { getLibraryStats } from '@/lib/albums'
import { getStoredCredentials, resolveCredentials } from '@/lib/app-settings'
import { requireSession } from '@/lib/auth'
import { getUserInfo, pickImage } from '@/lib/lastfm'
import { getSyncState } from '@/lib/scrobbles'

export const dynamic = 'force-dynamic'

function formatNumber(value: number) {
  return new Intl.NumberFormat('pl-PL').format(value)
}

function formatDateTime(iso: string | null) {
  if (!iso) return 'nigdy'
  return new Date(iso).toLocaleString('pl-PL')
}

export default async function ProfilePage() {
  const session = await requireSession()

  const [user, stats, sync, stored, resolved] = await Promise.all([
    getUserInfo(session).catch(() => null),
    getLibraryStats(session.name).catch(() => null),
    getSyncState(session.name).catch(() => null),
    getStoredCredentials().catch(() => ({ apiKey: null, updatedAt: null, updatedBy: null })),
    resolveCredentials(),
  ])

  const avatar = user ? pickImage(user.image, 'extralarge') : null
  const registered = user?.registered?.unixtime
    ? new Date(Number(user.registered.unixtime) * 1000).getFullYear()
    : null

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-4xl px-6 py-8">
        <header>
          <h1 className="font-display flex items-center gap-2 text-3xl font-semibold tracking-tight">
            <UserRound className="size-7 text-primary" />
            Profil
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Twoje konto Last.fm i zapisane poświadczenia API.
          </p>
        </header>

        <section className="mt-8 rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
          <div className="flex flex-wrap items-center gap-5">
            {avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatar}
                alt={session.name}
                className="size-20 rounded-full border border-border object-cover"
              />
            ) : (
              <div className="flex size-20 items-center justify-center rounded-full bg-muted">
                <Music4 className="size-7 text-muted-foreground" />
              </div>
            )}

            <div className="min-w-[220px] flex-1">
              <p className="font-display text-xl font-semibold tracking-tight">
                {user?.realname ?? session.name}
              </p>
              <p className="text-sm text-muted-foreground">@{session.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatNumber(Number(user?.playcount ?? 0))} scrobble&apos;i na Last.fm
                {registered ? ` · konto od ${registered}` : ''}
              </p>
            </div>

            <a
              href={user?.url ?? `https://www.last.fm/user/${session.name}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm transition hover:bg-muted"
            >
              Profil na Last.fm
              <ExternalLink className="size-3.5" />
            </a>
          </div>

          <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Library className="size-3.5" />
                Albumy w bibliotece
              </dt>
              <dd className="mt-0.5 font-display text-lg font-semibold">
                {formatNumber(stats?.totalAlbums ?? 0)}
              </dd>
            </div>
            <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-3">
              <dt className="text-xs text-muted-foreground">Przesłuchane</dt>
              <dd className="mt-0.5 font-display text-lg font-semibold">
                {formatNumber(stats?.listenedAlbums ?? 0)}
              </dd>
            </div>
            <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-3">
              <dt className="text-xs text-muted-foreground">Średnia ocena</dt>
              <dd className="mt-0.5 font-display text-lg font-semibold">
                {stats?.averageRating ? stats.averageRating.toFixed(2) : '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <RefreshCw className="size-3.5" />
                Ostatnia synchronizacja
              </dt>
              <dd className="mt-0.5 text-xs">{formatDateTime(sync?.lastSyncedAt ?? null)}</dd>
            </div>
          </dl>
        </section>

        <section className="mt-6 rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
          <h2 className="font-display text-lg font-semibold tracking-tight">
            Poświadczenia API Last.fm
          </h2>
          <p className="mt-1 mb-5 text-sm text-muted-foreground">
            Dzięki nim ekran logowania nie pyta Cię już o klucze — wystarczy jedno
            kliknięcie, żeby połączyć konto.
          </p>

          <CredentialsPanel
            storedApiKey={stored.apiKey ?? (resolved.credentials?.apiKey ?? null)}
            updatedAt={stored.updatedAt}
            updatedBy={stored.updatedBy}
            source={resolved.source}
          />
        </section>

        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/70 bg-card/40 px-5 py-4">
          <p className="text-sm text-muted-foreground">
            Preferencje biblioteki, import i eksport znajdziesz w ustawieniach.
          </p>
          <Link
            href="/settings"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm transition hover:bg-muted"
          >
            <Settings className="size-4" />
            Ustawienia
          </Link>
        </section>
      </main>
    </>
  )
}
