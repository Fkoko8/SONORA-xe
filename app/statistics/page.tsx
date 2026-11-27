import Link from 'next/link'
import { Suspense } from 'react'
import { Activity, BarChart3, Clock, Music4, Star, TrendingUp, Trophy, Users } from 'lucide-react'

import {
  ActivityHeatmap,
  GenreChart,
  ListeningPatternChart,
  ListeningRangeChart,
  RatingDistributionChart,
  RatingTrendChart,
  RatingVsPlaysChart,
  TrendBarChart,
} from '@/app/statistics/charts'
import { AppNav } from '@/components/app-nav'
import { ListeningTimeSyncOnEntry } from '@/app/statistics/listening-time-sync'
import { ListeningInsights } from '@/app/statistics/insights'
import { MusicDnaSection } from '@/app/statistics/music-dna'
import { StatisticsCacheRefresh } from '@/app/statistics/cache-refresh'
import { AlbumCover } from '@/components/albums/album-cover'
import { requireSession } from '@/lib/auth'
import { getStatistics } from '@/lib/statistics'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function formatNumber(value: number) {
  return new Intl.NumberFormat('pl-PL').format(value)
}

const SCROBBLE_MILESTONES = [
  1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000,
]

function getScrobbleMilestone(total: number) {
  const nextIndex = SCROBBLE_MILESTONES.findIndex((milestone) => milestone > total)
  const next = nextIndex === -1
    ? Math.ceil((total + 1) / 1_000_000) * 1_000_000
    : SCROBBLE_MILESTONES[nextIndex]
  const previous = nextIndex > 0
    ? SCROBBLE_MILESTONES[nextIndex - 1]
    : nextIndex === -1
      ? next - 1_000_000
      : 0
  const progress = Math.min(100, Math.max(0, ((total - previous) / (next - previous)) * 100))

  return { next, previous, progress, remaining: Math.max(0, next - total) }
}

function formatDuration(ms: number) {
  if (ms < 60_000) return 'mniej niż minuta'
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min`
  const hours = ms / 3_600_000
  if (hours < 24) return `${hours.toFixed(1)} godz.`
  return `${(hours / 24).toFixed(1)} dni`
}

function formatHours(ms: number) {
  const hours = ms / 3_600_000
  if (hours < 1) return `${Math.round(ms / 60000)} min`
  if (hours < 100) return `${hours.toFixed(1)} godz.`
  return `${formatNumber(Math.round(hours))} godz.`
}

function Panel({
  title,
  subtitle,
  children,
  icon: Icon,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
  icon?: typeof BarChart3
}) {
  return (
    <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
      <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
        {Icon ? <Icon className="size-4 text-primary" /> : null}
        {title}
      </h2>
      {subtitle ? <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}

export default async function StatisticsPage() {
  const session = await requireSession()

  return (
    <>
      <AppNav username={session.name} />
      <Suspense fallback={<StatisticsPageSkeleton />}>
        <StatisticsDashboard session={session} />
      </Suspense>
    </>
  )
}

function StatisticsPageSkeleton() {
  return (
    <main className="mx-auto max-w-6xl px-6 py-8" aria-live="polite" aria-busy="true">
      <header>
        <div className="h-9 w-52 animate-pulse rounded-lg bg-muted" />
        <div className="mt-3 h-4 max-w-2xl animate-pulse rounded bg-muted/70" />
      </header>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-28 animate-pulse rounded-2xl border border-border/70 bg-card/50" />
        ))}
      </div>
      <div className="mt-8 grid gap-5 lg:grid-cols-2">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="h-72 animate-pulse rounded-2xl border border-border/70 bg-card/50" />
        ))}
      </div>
    </main>
  )
}

async function StatisticsDashboard({
  session,
}: {
  session: Awaited<ReturnType<typeof requireSession>>
}) {
  let data: Awaited<ReturnType<typeof getStatistics>> | null = null
  let error: string | null = null

  try {
    data = await getStatistics(session)
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'Nie udało się policzyć statystyk.'
  }

  if (error || !data) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-8">
          <h1 className="font-display text-3xl font-semibold tracking-tight">Statystyki</h1>
          <div className="mt-6 rounded-2xl border border-destructive/40 bg-destructive/10 p-5">
            <p className="text-sm text-destructive">{error}</p>
          </div>
        </main>
    )
  }

  const { stats, listeningTime, analytics, topArtistsLibrary, topArtistsScrobbled, topAlbums, topTracks, genres, activity, dailyActivity, yearlyActivity, ratingTrend, listenedTrend, mostReturned, longestPostponed, ratingDistribution, highestRated, ratingVsPlays, discovery, diversity, eddington, punchcard, anomalies, musicDna } = data

  const estimated = listeningTime.basedOn === 'lastfm-track-metadata'
  const milestone = getScrobbleMilestone(stats.totalScrobbles)

  return (
    <>
      <StatisticsCacheRefresh />
      <ListeningTimeSyncOnEntry />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <header>
          <h1 className="font-display flex items-center gap-2 text-3xl font-semibold tracking-tight">
            <BarChart3 className="size-7 text-primary" />
            Statystyki
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Historia scrobble&apos;i, ich liczba, rankingi utworów i aktywność pochodzą bezpośrednio z Last.fm API.
            SONORA przechowuje wyłącznie pomocnicze metadane długości utworów. Czas słuchania jest
            estymacją pełnych długości utworów, a nie rzeczywistym czasem odtwarzania.
          </p>
        </header>

        <MusicDnaSection data={musicDna} />

        <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="flex items-center gap-1.5 text-xs tracking-[0.14em] text-muted-foreground uppercase">
              <Activity className="size-3.5" />
              Scrobble&apos;e
            </p>
            <p className="font-display mt-2 text-2xl font-semibold">
              {formatNumber(stats.totalScrobbles)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">bezpośrednio z Last.fm API</p>
          </div>

          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="flex items-center gap-1.5 text-xs tracking-[0.14em] text-muted-foreground uppercase">
              <Clock className="size-3.5" />
              Czas słuchania
            </p>
            <p className="font-display mt-2 text-2xl font-semibold">
              {estimated ? formatHours(listeningTime.totalMs) : '—'}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {estimated
                ? `${formatNumber(listeningTime.coveredScrobbles)} / ${formatNumber(listeningTime.fetchedScrobbles)} pobranych scrobble'i · ${listeningTime.coveragePercent.toLocaleString('pl-PL')}% pokrycia`
                : listeningTime.totalScrobbles > 0
                  ? `0 / ${formatNumber(listeningTime.fetchedScrobbles)} pobranych scrobble'i z dopasowaną długością`
                  : 'brak scrobble’i w Last.fm'}
              {!listeningTime.durationMetadataAvailable
                ? ' · brak tabeli metadanych długości — uruchom pnpm db:migrate'
                : ''}
              {!listeningTime.historyComplete
                ? ` · pobrano ${formatNumber(listeningTime.fetchedScrobbles)} z ${formatNumber(listeningTime.totalScrobbles)} wpisów Last.fm`
                : ''}
            </p>
          </div>

          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="flex items-center gap-1.5 text-xs tracking-[0.14em] text-muted-foreground uppercase">
              <Star className="size-3.5" />
              Średnia ocena
            </p>
            <p className="font-display mt-2 text-2xl font-semibold">
              {stats.averageRating ? stats.averageRating.toFixed(2) : '—'}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              z {formatNumber(stats.ratedAlbums)} ocenionych albumów
            </p>
          </div>

          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="flex items-center gap-1.5 text-xs tracking-[0.14em] text-muted-foreground uppercase">
              <Music4 className="size-3.5" />
              Albumy przesłuchane
            </p>
            <p className="font-display mt-2 text-2xl font-semibold">
              {formatNumber(stats.listenedAlbums)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              oznaczone jako przesłuchane w bibliotece
            </p>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Trophy className="size-5" />
              </div>
              <div>
                <p className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
                  Następny kamień milowy
                </p>
                <p className="font-display mt-0.5 text-xl font-semibold">
                  {formatNumber(milestone.next)} scrobble&apos;i
                </p>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              {formatNumber(milestone.remaining)} do celu
            </p>
          </div>
          <div
            className="mt-4 h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label={`Postęp do ${formatNumber(milestone.next)} scrobble'i`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(milestone.progress)}
          >
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${milestone.progress}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted-foreground">
            <span>{formatNumber(milestone.previous)}</span>
            <span>{Math.round(milestone.progress)}% ukończone</span>
            <span>{formatNumber(milestone.next)}</span>
          </div>
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <Panel
            title="Aktywność słuchania"
            subtitle="Scrobble'e według wybranego okresu"
            icon={Activity}
          >
            <ListeningRangeChart daily={dailyActivity} monthly={activity} yearly={yearlyActivity} />
          </Panel>

          <Panel
            title="Średnia ocena w czasie"
            subtitle="Średnia z ocen wystawionych w danym miesiącu"
            icon={Star}
          >
            <RatingTrendChart data={ratingTrend} />
          </Panel>

          <Panel
            title="Albumy ze scrobblem w czasie"
            subtitle="Co najmniej jeden scrobble lub ręczne oznaczenie; nie potwierdza pełnego odsłuchu albumu"
            icon={Music4}
          >
            <TrendBarChart
              data={listenedTrend.map((entry) => ({ label: entry.month, value: entry.total }))}
              dataKey="value"
              name="Albumy"
              emptyMessage="Historia statusów pojawi się tu po oznaczeniu pierwszego albumu."
            />
          </Panel>

          <Panel
            title="Rozkład ocen"
            subtitle="Ile albumów trafiło w każdy przedział"
            icon={Star}
          >
            <RatingDistributionChart data={ratingDistribution} />
          </Panel>

          <Panel
            title="Ocena a liczba odsłuchów"
            subtitle="Czy wyżej oceniane albumy faktycznie słuchasz częściej?"
            icon={TrendingUp}
          >
            <RatingVsPlaysChart data={ratingVsPlays} />
          </Panel>

          <Panel title="Najczęściej słuchane gatunki" subtitle="Po liczbie odsłuchów" icon={BarChart3}>
            <GenreChart data={genres} />
          </Panel>
        </div>

        <section className="mt-8 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
          <Panel
            title="Kalendarz słuchania"
            subtitle="Każdy kwadrat to jeden dzień; intensywność odpowiada liczbie scrobble'i"
            icon={Activity}
          >
            <ActivityHeatmap days={analytics.heatmap} maxCount={analytics.heatmapMax} />
            <p className="mt-3 text-xs text-muted-foreground">
              Ostatnie 365 dni · {formatNumber(analytics.activeDays)} aktywnych dni w całej historii
            </p>
          </Panel>

          <Panel
            title="Rytm słuchania"
            subtitle="Rozkład scrobble'i według lokalnego czasu w Polsce"
            icon={Clock}
          >
            <ListeningPatternChart
              hours={analytics.hourlyDistribution}
              weekdays={analytics.weekdayDistribution}
            />
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border/70 pt-4">
              <div>
                <p className="text-xs text-muted-foreground">Najaktywniejsza godzina</p>
                <p className="mt-1 font-display text-xl font-semibold">
                  {analytics.mostActiveHour === null
                    ? '—'
                    : `${String(analytics.mostActiveHour).padStart(2, '0')}:00`}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Najaktywniejszy dzień</p>
                <p className="mt-1 font-display text-xl font-semibold">
                  {analytics.mostActiveWeekday ?? '—'}
                </p>
              </div>
            </div>
          </Panel>
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="text-xs tracking-[0.12em] text-muted-foreground uppercase">Najdłuższa seria</p>
            <p className="font-display mt-2 text-2xl font-semibold">{analytics.longestStreak.days} dni</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {analytics.longestStreak.start && analytics.longestStreak.end
                ? `${analytics.longestStreak.start} — ${analytics.longestStreak.end}`
                : 'Brak danych'}
            </p>
          </div>
          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="text-xs tracking-[0.12em] text-muted-foreground uppercase">Aktualna seria</p>
            <p className="font-display mt-2 text-2xl font-semibold">{analytics.currentStreak.days} dni</p>
            <p className="mt-1 text-xs text-muted-foreground">Kolejne dni z co najmniej jednym scrobblem</p>
          </div>
          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="text-xs tracking-[0.12em] text-muted-foreground uppercase">Sesje słuchania</p>
            <p className="font-display mt-2 text-2xl font-semibold">{formatNumber(analytics.sessions.count)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Najdłuższa: {analytics.sessions.longestScrobbles} scrobble’i · {formatDuration(analytics.sessions.longestDurationMs)} między pierwszym i ostatnim wpisem</p>
          </div>
          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="text-xs tracking-[0.12em] text-muted-foreground uppercase">Średnia aktywnego dnia</p>
            <p className="font-display mt-2 text-2xl font-semibold">
              {analytics.averageScrobblesPerActiveDay.toLocaleString('pl-PL')}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Scrobble'e na dzień, w którym słuchano muzyki</p>
          </div>
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="text-xs tracking-[0.12em] text-muted-foreground uppercase">Unikalni wykonawcy</p>
            <p className="font-display mt-2 text-2xl font-semibold">{formatNumber(analytics.uniqueArtists)}</p>
          </div>
          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="text-xs tracking-[0.12em] text-muted-foreground uppercase">Unikalne albumy</p>
            <p className="font-display mt-2 text-2xl font-semibold">{formatNumber(analytics.uniqueAlbums)}</p>
          </div>
          <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
            <p className="text-xs tracking-[0.12em] text-muted-foreground uppercase">Unikalne utwory</p>
            <p className="font-display mt-2 text-2xl font-semibold">{formatNumber(analytics.uniqueTracks)}</p>
          </div>
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <Panel title="Najwyżej oceniane albumy" icon={Star}>
            {highestRated.length === 0 ? (
              <p className="text-sm text-muted-foreground">Brak ocenionych albumów.</p>
            ) : (
              <ol className="space-y-3">
                {highestRated.map((album, index) => (
                  <li key={album.id} className="flex items-center gap-3">
                    <span className="w-5 shrink-0 text-right text-xs text-muted-foreground">
                      {index + 1}
                    </span>
                    <Link href={`/library/${album.id}`} prefetch={false} className="shrink-0">
                      <AlbumCover
                        src={album.coverUrl}
                        alt={album.title}
                        className="size-10 rounded-lg"
                        iconClassName="size-4"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/library/${album.id}`} prefetch={false}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {album.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {album.artist}
                        {album.year ? ` · ${album.year}` : ''}
                      </p>
                    </div>
                    <span className="font-display shrink-0 text-base font-semibold text-primary">
                      {album.rating.toFixed(1)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel title="Najczęściej odtwarzane albumy" icon={Music4}>
            {topAlbums.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Brak albumów w historii Last.fm.
              </p>
            ) : (
              <ol className="space-y-3">
                {topAlbums.map((album, index) => (
                  <li key={`${album.artist}::${album.title}`} className="flex items-center gap-3">
                    <span className="w-5 shrink-0 text-right text-xs text-muted-foreground">
                      {index + 1}
                    </span>
                    {album.id ? (
                      <Link href={`/library/${album.id}`} prefetch={false} className="shrink-0">
                        <AlbumCover
                          src={album.coverUrl}
                          alt={album.title}
                          className="size-10 rounded-lg"
                          iconClassName="size-4"
                        />
                      </Link>
                    ) : (
                      <AlbumCover
                        src={album.coverUrl}
                        alt={album.title}
                        className="size-10 rounded-lg"
                        iconClassName="size-4"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      {album.id ? (
                        <Link
                          href={`/library/${album.id}`} prefetch={false}
                          className="block truncate text-sm font-medium hover:underline"
                        >
                          {album.title}
                        </Link>
                      ) : (
                        <span className="block truncate text-sm font-medium">{album.title}</span>
                      )}
                      <p className="truncate text-xs text-muted-foreground">{album.artist}</p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatNumber(album.plays)} odsłuchów
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel title="Top wykonawcy z biblioteki" icon={Users}>
            {topArtistsLibrary.length === 0 ? (
              <p className="text-sm text-muted-foreground">Brak wykonawców.</p>
            ) : (
              <ul className="space-y-2">
                {topArtistsLibrary.slice(0, 10).map((artist) => (
                  <li key={artist.artist} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{artist.artist}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {artist.albums} alb. · {artist.plays} odsł.
                      {artist.avgRating ? ` · ${artist.avgRating.toFixed(2)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Top utwory (scrobble'e)" icon={TrendingUp}>
            {topTracks.length === 0 ? (
              <p className="text-sm text-muted-foreground">Brak scrobble&apos;i.</p>
            ) : (
              <ul className="space-y-2">
                {topTracks.map((track) => (
                  <li
                    key={`${track.artist}-${track.track}`}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {track.track}
                      <span className="text-muted-foreground"> — {track.artist}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {track.scrobbles}×
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Top wykonawcy (scrobble'e)" icon={Users}>
            {topArtistsScrobbled.length === 0 ? (
              <p className="text-sm text-muted-foreground">Brak scrobble&apos;i.</p>
            ) : (
              <ul className="space-y-2">
                {topArtistsScrobbled.map((artist) => (
                  <li key={artist.artist} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{artist.artist}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {artist.scrobbles}×
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Najczęściej powracane"
            subtitle="Albumy słuchane w największej liczbie różnych dni"
            icon={TrendingUp}
          >
            {mostReturned.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Brak albumów w historii Last.fm.
              </p>
            ) : (
              <ol className="space-y-3">
                {mostReturned.map((album, index) => (
                  <li key={`${album.artist}::${album.title}`} className="flex items-center gap-3">
                    <span className="w-5 shrink-0 text-right text-xs text-muted-foreground">
                      {index + 1}
                    </span>
                    {album.id ? (
                      <Link href={`/library/${album.id}`} prefetch={false} className="shrink-0">
                        <AlbumCover
                          src={album.coverUrl}
                          alt={album.title}
                          className="size-10 rounded-lg"
                          iconClassName="size-4"
                        />
                      </Link>
                    ) : (
                      <AlbumCover
                        src={album.coverUrl}
                        alt={album.title}
                        className="size-10 rounded-lg"
                        iconClassName="size-4"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      {album.id ? (
                        <Link
                          href={`/library/${album.id}`} prefetch={false}
                          className="block truncate text-sm font-medium hover:underline"
                        >
                          {album.title}
                        </Link>
                      ) : (
                        <span className="block truncate text-sm font-medium">{album.title}</span>
                      )}
                      <p className="truncate text-xs text-muted-foreground">{album.artist}</p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatNumber(album.scrobbles)}×
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel
            title="Najdłużej odkładane"
            subtitle="Nigdy nie słuchane, najdłużej w bibliotece"
            icon={Clock}
          >
            {longestPostponed.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Świetnie — wszystkie albumy z kolejki zostały przesłuchane.
              </p>
            ) : (
              <ol className="space-y-3">
                {longestPostponed.map((album, index) => (
                  <li key={album.id} className="flex items-center gap-3">
                    <span className="w-5 shrink-0 text-right text-xs text-muted-foreground">
                      {index + 1}
                    </span>
                    <Link href={`/library/${album.id}`} prefetch={false} className="shrink-0">
                      <AlbumCover
                        src={album.coverUrl}
                        alt={album.title}
                        className="size-10 rounded-lg"
                        iconClassName="size-4"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/library/${album.id}`} prefetch={false}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {album.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {album.artist}
                        {album.year ? ` · ${album.year}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      od{' '}
                      {new Date(album.addedAt).toLocaleDateString('pl-PL')}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
        <ListeningInsights
          discovery={discovery}
          diversity={diversity}
          eddington={eddington}
          punchcard={punchcard}
          anomalies={anomalies}
        />

      </main>
    </>
  )
}
