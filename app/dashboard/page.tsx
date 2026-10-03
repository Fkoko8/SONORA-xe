import Link from 'next/link'
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Compass,
  Disc3,
  Dices,
  Heart,
  Library,
  Music4,
  Plus,
  Radio,
  RefreshCw,
  Star,
} from 'lucide-react'

import { loadDashboard, loadLibraryDashboard, syncNowAction } from '@/app/actions'
import { SyncButton } from '@/app/dashboard/sync-button'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { requireSession } from '@/lib/auth'
import {
  lfArtistName,
  pickLargestImage,
  type LfAlbum,
  type LfTrack,
  type TopItem,
} from '@/lib/lastfm'
import { STATUS_LABELS, type Album } from '@/lib/albums'

export const dynamic = 'force-dynamic'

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

function StatTile({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string
  value: string
  hint?: string
  icon: typeof Music4
}) {
  return (
    <div className="rounded-2xl border border-border/70 bg-card/50 p-4 backdrop-blur">
      <div className="flex items-center justify-between">
        <p className="text-xs tracking-[0.14em] text-muted-foreground uppercase">{label}</p>
        <Icon className="size-4 text-primary" />
      </div>
      <p className="font-display mt-2 text-2xl font-semibold tracking-tight">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function AlbumRow({ album }: { album: Album }) {
  return (
    <li className="flex items-center gap-3">
      <Link href={`/library/${album.id}`} className="shrink-0">
        <AlbumCover src={album.cover_url} alt={album.title} className="size-11 rounded-lg" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={`/library/${album.id}`} className="block truncate text-sm font-medium hover:underline">
          {album.title}
        </Link>
        <p className="truncate text-xs text-muted-foreground">{album.artist}</p>
      </div>
      {album.rating !== null ? (
        <span className="flex shrink-0 items-center gap-1 text-xs text-primary">
          <Star className="size-3" />
          {album.rating.toFixed(1)}
        </span>
      ) : (
        <span className="shrink-0 text-xs text-muted-foreground">
          {STATUS_LABELS[album.status]}
        </span>
      )}
    </li>
  )
}

/** Row for "recently rated" entries, which carry the rating timestamp too. */
function RatedRow({
  album,
}: {
  album: {
    id: string
    title: string
    artist: string
    coverUrl: string | null
    rating: number | null
    ratedAt: string
  }
}) {
  return (
    <li className="flex items-center gap-3">
      <Link href={`/library/${album.id}`} className="shrink-0">
        <AlbumCover src={album.coverUrl} alt={album.title} className="size-11 rounded-lg" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={`/library/${album.id}`} className="block truncate text-sm font-medium hover:underline">
          {album.title}
        </Link>
        <p className="truncate text-xs text-muted-foreground">{album.artist}</p>
      </div>
      <div className="shrink-0 text-right">
        {album.rating !== null ? (
          <span className="flex items-center justify-end gap-1 text-xs text-primary">
            <Star className="size-3" />
            {album.rating.toFixed(1)}
          </span>
        ) : null}
        <span className="block text-[11px] text-muted-foreground">
          {new Date(album.ratedAt).toLocaleDateString('pl-PL')}
        </span>
      </div>
    </li>
  )
}

export default async function DashboardPage() {
  const session = await requireSession()

  const [lastfm, library] = await Promise.all([
    loadDashboard(session),
    loadLibraryDashboard(session),
  ])

  const { stats, recentlyAdded, recentlyPlayed, recentlyRated, awaiting, recentScrobbles, draws, sync, databaseError } =
    library
  const { user, recent, artists, recentTotal, nowPlaying, loved, albums, tracks } = lastfm

  const syncForm = syncNowAction.bind(null, {})

  return (
    <>
      <AppNav username={session.name} />

      <main className="mx-auto max-w-7xl px-6 py-8">
        <header className="flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            {user && pickLargestImage(user.image) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={pickLargestImage(user.image) as string}
                alt={user.name}
                className="size-14 rounded-full border border-border object-cover"
              />
            ) : (
              <div className="flex size-14 items-center justify-center rounded-full bg-muted">
                <Music4 className="size-6 text-muted-foreground" />
              </div>
            )}
            <div>
              <p className="text-xs tracking-[0.2em] text-muted-foreground uppercase">
                Zalogowany przez Last.fm
              </p>
              <h1 className="font-display text-2xl font-semibold tracking-tight">
                {user?.realname ?? session.name}
              </h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                @{session.name} · {formatCount(Number(user?.playcount ?? 0))} scrobble&apos;i
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-400">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              Połączono
            </span>
            <span className="text-xs text-muted-foreground">
              Ostatnia synchronizacja: {formatRelative(sync.lastSyncedAt)}
            </span>
            <SyncButton action={syncForm} />
            <Link
              href="/discover?view=catalog"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
            >
              <Plus className="size-4" />
              Dodaj z katalogu
            </Link>
          </div>
        </header>

        {sync.lastError ? (
          <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-400">
            Ostatnia synchronizacja zgłosiła błąd: {sync.lastError}
          </p>
        ) : null}

        {databaseError ? (
          <div className="mt-6 rounded-2xl border border-destructive/40 bg-destructive/10 p-5">
            <h2 className="font-display text-lg font-semibold">Biblioteka niedostępna</h2>
            <p className="mt-1 text-sm text-destructive">{databaseError}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Panel Last.fm poniżej działa dalej. Sprawdź <code>DATABASE_URL</code>.
            </p>
          </div>
        ) : null}

        {nowPlaying ? (
          <section className="mt-6 flex flex-wrap items-center gap-5 rounded-2xl border border-primary/40 bg-primary/8 p-5">
            <Radio className="size-6 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="text-xs tracking-[0.2em] text-primary uppercase">Teraz grany</p>
              <p className="truncate font-display text-xl font-semibold tracking-tight">
                {nowPlaying.name}
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {lfArtistName(nowPlaying.artist) ?? 'Nieznany wykonawca'}
              </p>
            </div>
          </section>
        ) : null}

        <section className="mt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Statystyki Last.fm
            </h2>
            <p className="text-xs text-muted-foreground">
              Liczone wyłącznie z API Last.fm — ani biblioteka, ani katalog SONORA nie mają
              na nie wpływu.
            </p>
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <StatTile
              label="Scrobble'e"
              value={formatCount(Number(user?.playcount ?? 0))}
              hint="od początku konta"
              icon={Activity}
            />
            <StatTile
              label="Top artysta"
              value={artists[0]?.name ?? '—'}
              hint={artists[0] ? `${formatCount(Number(artists[0].playcount ?? 0))} odsłuchów` : undefined}
              icon={Music4}
            />
            <StatTile
              label="Top album"
              value={albums[0]?.name ?? '—'}
              hint={lfArtistName(albums[0]?.artist) ?? undefined}
              icon={Disc3}
            />
            <StatTile
              label="Top utwór"
              value={tracks[0]?.name ?? '—'}
              hint={lfArtistName(tracks[0]?.artist) ?? undefined}
              icon={Music4}
            />
            <StatTile
              label="Ulubione"
              value={formatCount(loved.length)}
              hint="z ostatnich"
              icon={Heart}
            />
            <StatTile
              label="Historia"
              value={formatCount(recentTotal)}
              hint="odtworzeń na Last.fm"
              icon={Activity}
            />
          </div>
        </section>

        {/*
          The library is a SONORA-side fact, not a listening statistic, so it
          stays one compact strip with a link to /library instead of a second
          wall of tiles competing with the Last.fm dashboard above it.
        */}
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/70 bg-card/40 px-5 py-4">
          <h2 className="font-display flex items-center gap-2 text-sm font-semibold tracking-tight">
            <Library className="size-4 text-primary" />
            Twoja biblioteka SONORA
          </h2>

          <dl className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
            {[
              { label: 'albumów', value: formatCount(stats?.totalAlbums ?? 0) },
              { label: 'przesłuchanych', value: formatCount(stats?.listenedAlbums ?? 0) },
              { label: 'ocenionych', value: formatCount(stats?.ratedAlbums ?? 0) },
              {
                label: 'średnia ocena',
                value: stats?.averageRating ? stats.averageRating.toFixed(2) : '—',
              },
              { label: 'wykonawców', value: formatCount(stats?.uniqueArtists ?? 0) },
            ].map((entry) => (
              <div key={entry.label} className="flex items-baseline gap-1.5">
                <dt className="text-xs text-muted-foreground">{entry.label}</dt>
                <dd className="font-display font-semibold">{entry.value}</dd>
              </div>
            ))}
          </dl>

          <Link
            href="/library"
            className="inline-flex items-center gap-1 text-sm text-primary transition hover:underline"
          >
            Otwórz bibliotekę
            <ArrowUpRight className="size-3.5" />
          </Link>
        </section>

        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/30 bg-primary/8 p-5">
          <div className="flex items-center gap-3">
            <Dices className="size-6 text-primary" />
            <div>
              <p className="font-display text-lg font-semibold tracking-tight">Album Roulette</p>
              <p className="text-sm text-muted-foreground">
                Nie wiesz, czego posłuchać? Wylosuj album z katalogu SONORA — także taki,
                którego jeszcze nie masz w bibliotece.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Link
              href="/roulette"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
            >
              <Dices className="size-4" />
              Losuj album
            </Link>
            <Link
              href="/discover"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-border px-4 text-sm transition hover:bg-muted"
            >
              <Compass className="size-4" />
              Odkrywaj
            </Link>
          </div>
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display text-lg font-semibold tracking-tight">Ostatnio dodane</h2>
            {recentlyAdded.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Jeszcze nic tu nie ma.{' '}
                <Link href="/discover?view=catalog" className="text-primary hover:underline">
                  Wybierz album z katalogu
                </Link>
                .
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {recentlyAdded.map((album) => (
                  <AlbumRow key={album.id} album={album} />
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Najczęściej słuchane
            </h2>
            {recentlyPlayed.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Brak odtworzeń — zsynchronizuj Last.fm albo dodaj albumy z historią.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {recentlyPlayed.map((album) => (
                  <AlbumRow key={album.id} album={album} />
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display text-lg font-semibold tracking-tight">Ostatnio ocenione</h2>
            {recentlyRated.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Jeszcze nic nie oceniłeś.{' '}
                <Link href="/library?unrated=1" className="text-primary hover:underline">
                  Zacznij od bezocenowych
                </Link>
                .
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {recentlyRated.map((album) => (
                  <RatedRow key={album.id} album={album} />
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Oczekujące na przesłuchanie
            </h2>
            {awaiting.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Nic nie czeka w kolejce —{' '}
                <Link href="/discover?view=catalog" className="text-primary hover:underline">
                  dodaj albumy z katalogu
                </Link>{' '}
                albo{' '}
                <Link href="/roulette" className="text-primary hover:underline">
                  wylosuj coś
                </Link>
                .
              </p>
            ) : (
              <>
                <ul className="mt-4 space-y-3">
                  {awaiting.map((album) => (
                    <AlbumRow key={album.id} album={album} />
                  ))}
                </ul>
                <Link
                  href="/library?status=want_to_listen"
                  className="mt-4 inline-flex items-center gap-1 text-sm text-primary hover:underline"
                >
                  Cała kolejka
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </>
            )}
          </section>

          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Ostatnia aktywność
            </h2>
            {recentScrobbles.length === 0 && draws.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Brak zapisanej aktywności. Uruchom synchronizację Last.fm.
              </p>
            ) : (
              <ul className="mt-4 space-y-2 text-sm">
                {recentScrobbles.slice(0, 5).map((scrobble) => (
                  <li key={scrobble.id} className="flex items-center gap-2">
                    <Music4 className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">
                      {scrobble.artist} — {scrobble.track}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {new Date(scrobble.uts * 1000).toLocaleDateString('pl-PL')}
                    </span>
                  </li>
                ))}
                {draws.map((draw) => (
                  <li key={draw.id} className="flex items-center gap-2">
                    <Dices className="size-3.5 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate">
                      Wylosowano: {draw.album.title}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {new Date(draw.createdAt).toLocaleDateString('pl-PL')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Odsłuchy w bibliotece
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Liczniki SONORA, nie Last.fm: odtworzenia przypisane do albumów, które masz
              u siebie.
            </p>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Odtworzenia przypisane do albumów</dt>
                <dd>{formatCount(stats?.totalPlays ?? 0)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Ulubione albumy</dt>
                <dd>{formatCount(stats?.favoriteAlbums ?? 0)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Ostatnia synchronizacja bazy</dt>
                <dd>{formatRelative(sync.lastSyncedAt)}</dd>
              </div>
            </dl>
            <Link
              href="/statistics"
              className="mt-4 inline-flex items-center gap-1 text-sm text-primary hover:underline"
            >
              Pełna analityka
              <RefreshCw className="size-3" />
            </Link>
          </section>
        </div>

        <section className="mt-8">
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Top albumy (Last.fm)
              </h2>
              {albums.length === 0 ? (
                <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
                  Last.fm nie zwrócił jeszcze albumów — potrzebne są odsłuchy.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                  {albums.slice(0, 6).map((album: TopItem<LfAlbum>, index: number) => (
                    <li key={`${album.name}-${index}`} className="flex items-center gap-3 px-4 py-2">
                      <span className="w-4 shrink-0 text-right text-xs text-muted-foreground">
                        {index + 1}
                      </span>
                      <AlbumCover
                        src={pickLargestImage(album.image)}
                        alt={album.name}
                        className="size-9 shrink-0 rounded-md"
                        iconClassName="size-3.5"
                      />
                      <a
                        href={album.url}
                        target="_blank"
                        rel="noreferrer"
                        className="min-w-0 flex-1 truncate text-sm hover:underline"
                      >
                        {album.name}
                      </a>
                      <span className="hidden shrink-0 truncate text-xs text-muted-foreground sm:block">
                        {lfArtistName(album.artist) ?? '—'}
                      </span>
                      <span className="shrink-0 text-xs text-primary">
                        {formatCount(Number(album.playcount ?? 0))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Najczęściej słuchane utwory (Last.fm)
              </h2>
              {tracks.length === 0 ? (
                <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
                  Brak danych o utworach.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                  {tracks.slice(0, 6).map((track: TopItem<LfTrack>, index: number) => (
                    <li key={`${track.name}-${index}`} className="flex items-center gap-3 px-4 py-2">
                      <span className="w-4 shrink-0 text-right text-xs text-muted-foreground">
                        {index + 1}
                      </span>
                      <a
                        href={track.url}
                        target="_blank"
                        rel="noreferrer"
                        className="min-w-0 flex-1 truncate text-sm hover:underline"
                      >
                        {track.name}
                      </a>
                      <span className="hidden shrink-0 truncate text-xs text-muted-foreground sm:block">
                        {lfArtistName(track.artist) ?? '—'}
                      </span>
                      <span className="shrink-0 text-xs text-primary">
                        {formatCount(Number(track.playcount ?? 0))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        <section className="mt-8">
          <h2 className="font-display text-lg font-semibold tracking-tight">Top artyści (Last.fm)</h2>
          <div className="mt-4 grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-6">
            {artists.slice(0, 6).map((artist) => (
              <a
                key={artist.name}
                href={artist.url}
                target="_blank"
                rel="noreferrer"
                className="group space-y-2"
              >
                <div className="aspect-square overflow-hidden rounded-xl border border-border/60 bg-muted">
                  {/* Last.fm has no artist photos, so `portrait` is the cover
                      of one of the artist's albums — resolved and cached in
                      `loadDashboard`. The placeholder is for artists whose
                      albums have no artwork at all. */}
                  {artist.portrait ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={artist.portrait}
                      alt={artist.name}
                      loading="lazy"
                      className="size-full object-cover transition duration-500 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-muted-foreground">
                      <Music4 className="size-6" />
                    </div>
                  )}
                </div>
                <p className="truncate text-sm font-medium">{artist.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatCount(Number(artist.playcount ?? 0))} odsłuchów
                </p>
              </a>
            ))}
          </div>
        </section>

        <section className="mt-8">
          <h2 className="font-display text-lg font-semibold tracking-tight">
            Ostatnie odsłuchy (Last.fm)
          </h2>
          <ul className="mt-4 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
            {recent.slice(0, 8).map((track: LfTrack, index: number) => (
              <li key={`${track.name}-${index}`} className="flex items-center gap-4 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <a
                    href={track.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block truncate text-sm hover:underline"
                  >
                    {track.name}
                  </a>
                  <p className="truncate text-xs text-muted-foreground">
                    {lfArtistName(track.artist) ?? 'Nieznany wykonawca'}
                  </p>
                </div>
                <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                  {track.date?.['#text'] ?? ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </>
  )
}
