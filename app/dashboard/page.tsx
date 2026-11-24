import Link from 'next/link'
import { ArrowRight, BarChart3, Compass, Dices, Library, Music4, Radio, Star } from 'lucide-react'

import { loadDashboard, loadLibraryDashboard, syncNowAction } from '@/app/actions'
import { DashboardBoard } from '@/app/dashboard/dashboard-board'
import { SyncButton } from '@/app/dashboard/sync-button'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { requireSession } from '@/lib/auth'
import { lfArtistName, pickLargestImage } from '@/lib/lastfm'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

function formatCount(value: number) {
  return new Intl.NumberFormat('pl-PL').format(value)
}

function formatRelative(iso: string | null) {
  if (!iso) return 'nigdy'
  const diff = Date.now() - new Date(iso).getTime()
  const minutes = Math.round(diff / 60000)
  if (minutes < 1) return 'przed chwilą'
  if (minutes < 60) return `${minutes} min temu`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} godz. temu`
  return `${Math.round(hours / 24)} dni temu`
}

export default async function DashboardPage() {
  const session = await requireSession()
  const [lastfm, library] = await Promise.all([
    loadDashboard(session),
    loadLibraryDashboard(session),
  ])

  const {
    stats,
    recentlyAdded,
    recentlyPlayed,
    recentlyRated,
    awaiting,
    recentScrobbles,
    sync,
    databaseError,
  } = library
  const { user, nowPlaying, albums } = lastfm
  const topAlbum = albums[0]
  const libraryHighlight = recentlyPlayed[0] ?? recentlyAdded[0]
  const heroTitle = nowPlaying?.name ?? topAlbum?.name ?? libraryHighlight?.title ?? null
  const heroArtist = nowPlaying
    ? lfArtistName(nowPlaying.artist)
    : topAlbum
      ? lfArtistName(topAlbum.artist)
      : libraryHighlight?.artist ?? null
  const heroCover = nowPlaying
    ? pickLargestImage(nowPlaying.image)
    : topAlbum
      ? pickLargestImage(topAlbum.image)
      : libraryHighlight?.cover_url ?? null
  const heroPlayCount = topAlbum ? Number(topAlbum.playcount ?? 0) : libraryHighlight?.played_count ?? 0
  const syncForm = syncNowAction.bind(null, {})

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-7xl px-5 py-7 sm:px-8 sm:py-9 lg:px-10">
        <header className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              Twoje archiwum muzyczne
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              @{session.name}
              {user?.realname && user.realname.toLowerCase() !== session.name.toLowerCase()
                ? ` · ${user.realname}`
                : ''}
              {' · '}Synchronizacja {formatRelative(sync.lastSyncedAt)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SyncButton action={syncForm} />
            <Link
              href="/statistics"
              prefetch={false}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BarChart3 aria-hidden="true" className="size-4" />
              Pełna analiza
            </Link>
          </div>
        </header>

        {sync.lastError ? (
          <p className="mt-5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            Ostatnia synchronizacja zgłosiła błąd: {sync.lastError}
          </p>
        ) : null}

        {databaseError ? (
          <div className="mt-6 rounded-2xl border border-destructive/40 bg-destructive/10 p-5">
            <h2 className="font-display text-lg font-semibold">Biblioteka niedostępna</h2>
            <p className="mt-1 text-sm text-destructive">{databaseError}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Dane Last.fm są nadal dostępne. Sprawdź połączenie z bazą.
            </p>
          </div>
        ) : null}

        <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(300px,0.72fr)]">
          <section className="relative isolate overflow-hidden rounded-[1.75rem] border border-primary/25 bg-gradient-to-br from-primary/15 via-card to-secondary/15 p-5 sm:p-7 lg:p-8">
            <div className="pointer-events-none absolute -top-24 right-8 -z-10 size-72 rounded-full bg-secondary/10 blur-3xl" aria-hidden="true" />
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {nowPlaying ? (
                <span className="inline-flex min-h-8 items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 text-primary">
                  <span className="size-1.5 animate-pulse rounded-full bg-primary" />
                  Teraz grane na Last.fm
                </span>
              ) : (
                <span className="inline-flex min-h-8 items-center gap-2 rounded-full border border-border/70 bg-background/50 px-3">
                  <Radio aria-hidden="true" className="size-3.5 text-secondary" />
                  Twoje Last.fm
                </span>
              )}
              {stats ? <span>{formatCount(stats.totalAlbums)} albumów w bibliotece</span> : null}
            </div>

            {heroTitle ? (
              <div className="mt-7 grid items-end gap-6 sm:grid-cols-[minmax(0,1fr)_minmax(150px,0.6fr)]">
                <div className="min-w-0 pb-1">
                  <p className="text-sm text-muted-foreground">
                    {nowPlaying ? 'Ostatni ślad prowadzi do' : topAlbum ? 'Najczęściej wracasz do' : 'Album w Twoim archiwum'}
                  </p>
                  <h2 className="font-display mt-3 max-w-[15ch] text-3xl font-semibold leading-tight tracking-tight text-balance sm:text-4xl">
                    {heroTitle}
                  </h2>
                  {heroArtist ? <p className="mt-2 text-lg text-muted-foreground">{heroArtist}</p> : null}
                  {heroPlayCount > 0 ? (
                    <p className="mt-4 text-sm text-secondary">
                      {formatCount(heroPlayCount)} {topAlbum ? 'scrobble’i na Last.fm' : 'odsłuchów w Twojej bibliotece'}
                    </p>
                  ) : null}
                  <div className="mt-7 flex flex-wrap gap-2">
                    <Link
                      href="/roulette"
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Dices aria-hidden="true" className="size-4" />
                      Wylosuj album
                    </Link>
                    <Link
                      href="/discover?view=catalog"
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border/80 px-4 text-sm font-medium transition-colors hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Odkrywaj katalog
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                  </div>
                </div>
                <div className="mx-auto w-full max-w-[230px] sm:max-w-none">
                  <AlbumCover
                    src={heroCover}
                    alt={heroTitle}
                    className="aspect-square w-full rounded-lg shadow-2xl shadow-black/35"
                    iconClassName="size-10"
                  />
                </div>
              </div>
            ) : (
              <div className="mt-7 max-w-xl">
                <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                  Każdy album zaczyna się od odsłuchu.
                </h2>
                <p className="mt-3 max-w-[55ch] text-sm leading-6 text-muted-foreground">
                  Zsynchronizuj Last.fm, aby zobaczyć swoją historię. Możesz też od razu poszukać albumu w katalogu SONORA.
                </p>
                <Link
                  href="/discover?view=catalog"
                  className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  <Compass aria-hidden="true" className="size-4" />
                  Otwórz katalog
                </Link>
              </div>
            )}
          </section>

          <aside className="flex flex-col justify-between rounded-[1.75rem] border border-border/70 bg-card/55 p-5 sm:p-7">
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-xl font-semibold tracking-tight">Twoja biblioteka</h2>
                <Library aria-hidden="true" className="size-5 text-primary" />
              </div>
              <dl className="mt-5 divide-y divide-border/70 border-y border-border/70">
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-sm text-muted-foreground">Albumy</dt>
                  <dd className="font-display text-xl font-semibold tabular-nums">{formatCount(stats?.totalAlbums ?? 0)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-sm text-muted-foreground">Odsłuchane lub oznaczone</dt>
                  <dd className="font-display text-xl font-semibold tabular-nums">{formatCount(stats?.listenedAlbums ?? 0)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-sm text-muted-foreground">Ulubione</dt>
                  <dd className="font-display text-xl font-semibold tabular-nums">{formatCount(stats?.favoriteAlbums ?? 0)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="flex items-center gap-1.5 text-sm text-muted-foreground"><Star aria-hidden="true" className="size-3.5" />Średnia ocena</dt>
                  <dd className="font-display text-xl font-semibold tabular-nums">{stats?.averageRating ? stats.averageRating.toFixed(2) : '—'}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                Scrobble oznacza zarejestrowany utwór, nie zawsze cały album.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              <Link href="/library?played=any" className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Odsłuchane <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
              <Link href="/library?status=want_to_listen" className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-secondary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Kolejka <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </aside>
        </div>

        {!databaseError ? (
          <DashboardBoard
            scrobbles={recentScrobbles}
            queue={awaiting}
            recentlyAdded={recentlyAdded}
            recentlyRated={recentlyRated}
          />
        ) : null}
      </main>
    </>
  )
}
