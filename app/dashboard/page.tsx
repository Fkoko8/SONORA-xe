import Link from 'next/link'
import { redirect } from 'next/navigation'
import {
  Disc3,
  Heart,
  LogOut,
  Music4,
  Radio,
  Sparkles,
  TrendingUp,
  Waves,
} from 'lucide-react'

import { disconnectAction, loadDashboard } from '@/app/actions'
import { LoveButton, ScrobblePanel } from '@/app/dashboard/scrobble-panel'
import { pickImage, type LfTrack, type TopItem } from '@/lib/lastfm'
import { getSession } from '@/lib/session'

function formatCount(value: number) {
  return new Intl.NumberFormat('pl-PL').format(value)
}

function SectionHeading({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Music4
  title: string
  children?: React.ReactNode
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
        <Icon className="size-4 text-primary" />
        {title}
      </h2>
      {children}
    </div>
  )
}

function CoverTile({
  image,
  name,
  meta,
  href,
}: {
  image?: string
  name: string
  meta?: string
  href: string
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="group block space-y-2"
    >
      <div className="aspect-square overflow-hidden rounded-xl border border-border/60 bg-muted">
        {image ? (
          // Last.fm artwork is hot-linked straight from their CDN.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image.replace('/_/', '/300x300/')}
            alt={name}
            loading="lazy"
            className="size-full object-cover transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <Music4 className="size-6" />
          </div>
        )}
      </div>
      <p className="truncate text-sm font-medium">{name}</p>
      {meta ? (
        <p className="truncate text-xs text-muted-foreground">{meta}</p>
      ) : null}
    </a>
  )
}

export default async function DashboardPage() {
  const session = await getSession()
  if (!session) redirect('/connect')

  const data = await loadDashboard(session)
  const { user, recent, artists, albums, tracks, loved, nowPlaying, recentTotal } = data

  return (
    <main className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(70%_45%_at_50%_-10%,oklch(0.72_0.16_45/0.18),transparent_70%)]" />

      <div className="mx-auto max-w-6xl px-6 py-10">
        <header className="flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="relative">
              {user && pickImage(user.image, 'extralarge') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={pickImage(user.image, 'extralarge')}
                  alt={user.name}
                  className="size-14 rounded-full border border-border object-cover"
                />
              ) : (
                <div className="flex size-14 items-center justify-center rounded-full bg-muted">
                  <Music4 className="size-6 text-muted-foreground" />
                </div>
              )}
              <span className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-background bg-emerald-500" />
            </div>
            <div>
              <p className="text-xs tracking-[0.2em] text-muted-foreground uppercase">
                Ostatnio odtworzone
              </p>
              <h1 className="font-display text-2xl font-semibold tracking-tight">
                {user?.realname ?? session.name}
              </h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {formatCount(Number(user?.playcount ?? session.playcount ?? 0))} odsłuchów
                {user?.registered?.['#text']
                  ? ` · na Last.fm od ${new Date(Number(user.registered.unixtime) * 1000).getFullYear()}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="https://www.last.fm/user/{user?.name ?? session.name}"
              target="_blank"
              className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-sm transition hover:bg-muted"
            >
              Profil Last.fm
            </Link>
            <form action={disconnectAction}>
              <button
                type="submit"
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                <LogOut className="size-4" />
                Rozłącz
              </button>
            </form>
          </div>
        </header>

        {nowPlaying ? (
          <section className="mt-8 flex flex-wrap items-center gap-5 rounded-2xl border border-primary/40 bg-primary/8 p-5">
            <Waves className="size-6 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="text-xs tracking-[0.2em] text-primary uppercase">
                Teraz grany
              </p>
              <p className="truncate font-display text-xl font-semibold tracking-tight">
                {nowPlaying.name}
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {nowPlaying.artist.name}
                {nowPlaying.album ? ` · ${nowPlaying.album.name}` : ''}
              </p>
            </div>
          </section>
        ) : null}

        <div className="mt-8">
          <ScrobblePanel />
        </div>

        <section className="mt-10">
          <SectionHeading icon={Disc3} title="Ostatnie odsłuchy">
            <span className="text-xs text-muted-foreground">
              {formatCount(recentTotal)} zapisanych
            </span>
          </SectionHeading>

          <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40 backdrop-blur">
            {recent.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-muted-foreground">
                Brak historii odsłuchów.
              </li>
            ) : (
              recent.map((track: LfTrack, index: number) => (
                <li
                  key={`${track.name}-${index}`}
                  className="flex items-center gap-4 px-4 py-3 transition hover:bg-muted/40"
                >
                  <div className="relative size-11 shrink-0 overflow-hidden rounded-lg border border-border/60 bg-muted">
                    {pickImage(track.image, 'small') ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={pickImage(track.image, 'small')}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center">
                        <Music4 className="size-4 text-muted-foreground" />
                      </div>
                    )}
                    {track['@attr']?.nowplaying === 'true' ? (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/60">
                        <Radio className="size-4 text-emerald-400" />
                      </span>
                    ) : null}
                  </div>

                  <div className="min-w-0 flex-1">
                    <a
                      href={track.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {track.name}
                    </a>
                    <p className="truncate text-xs text-muted-foreground">
                      {track.artist.name}
                      {track.album ? ` · ${track.album.name}` : ''}
                    </p>
                  </div>

                  <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                    {track.date?.['#text'] ?? ''}
                  </span>

                  <LoveButton artist={track.artist.name} track={track.name} />
                </li>
              ))
            )}
          </ul>
        </section>

        <div className="mt-10 grid gap-10 lg:grid-cols-2">
          <section>
            <SectionHeading icon={TrendingUp} title="Najczęściej grani artyści" />
            <div className="grid grid-cols-3 gap-4 sm:grid-cols-4">
              {artists.map((artist: TopItem<unknown>) => (
                <CoverTile
                  key={artist.name}
                  image={pickImage(artist.image, 'large')}
                  name={artist.name}
                  meta={`${formatCount(Number(artist.playcount ?? 0))} odsłuchów`}
                  href={artist.url}
                />
              ))}
            </div>
          </section>

          <section>
            <SectionHeading icon={Music4} title="Najczęściej grane albumy" />
            <div className="grid grid-cols-3 gap-4 sm:grid-cols-4">
              {albums.map((album: TopItem<unknown>) => (
                <CoverTile
                  key={album.name}
                  image={pickImage(album.image, 'large')}
                  name={album.name}
                  meta={String((album as { artist?: string }).artist ?? '')}
                  href={album.url}
                />
              ))}
            </div>
          </section>
        </div>

        <div className="mt-10 grid gap-10 lg:grid-cols-2">
          <section>
            <SectionHeading icon={Sparkles} title="Najczęściej grane utwory" />
            <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
              {tracks.map((track: TopItem<unknown>) => (
                <li
                  key={track.name}
                  className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm"
                >
                  <a
                    href={track.url}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 truncate hover:underline"
                  >
                    {track.name}
                  </a>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatCount(Number(track.playcount ?? 0))}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <SectionHeading icon={Heart} title="Ulubione utwory" />
            <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
              {loved.length === 0 ? (
                <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                  Brak ulubionych utworów.
                </li>
              ) : (
                loved.map((track: LfTrack, index: number) => (
                  <li key={`${track.name}-${index}`} className="px-4 py-2.5 text-sm">
                    <a
                      href={track.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate hover:underline"
                    >
                      {track.name}
                    </a>
                    <p className="truncate text-xs text-muted-foreground">
                      {track.artist.name}
                    </p>
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>
      </div>
    </main>
  )
}