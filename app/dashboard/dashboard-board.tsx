'use client'

import Link from 'next/link'
import { useState } from 'react'

import type { Album } from '@/lib/albums'
import { AlbumCover } from '@/components/albums/album-cover'

type DashboardScrobble = {
  id: string
  uts: number
  artist: string
  track: string
  album: string | null
  albumId: string | null
  coverUrl: string | null
}

type DashboardRatedAlbum = {
  id: string
  title: string
  artist: string
  coverUrl: string | null
  rating: number | null
  ratedAt: string
}

const TABS = [
  { id: 'listening', label: 'Odsłuchy' },
  { id: 'queue', label: 'Kolejka' },
  { id: 'archive', label: 'Archiwum' },
] as const

type BoardTab = (typeof TABS)[number]['id']

export function DashboardBoard({
  scrobbles,
  queue,
  recentlyAdded,
  recentlyRated,
}: {
  scrobbles: DashboardScrobble[]
  queue: Album[]
  recentlyAdded: Album[]
  recentlyRated: DashboardRatedAlbum[]
}) {
  const [activeTab, setActiveTab] = useState<BoardTab>('listening')

  return (
    <section className="mt-10 overflow-hidden rounded-3xl border border-border/70 bg-card/45">
      <header className="flex flex-col gap-5 border-b border-border/70 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-7">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
            Twój muzyczny zapis
          </h2>
          <p className="mt-2 max-w-[58ch] text-sm leading-6 text-muted-foreground">
            Przełączaj się między tym, czego słuchasz, albumami czekającymi na odsłuch i tym,
            co ostatnio zapisałeś.
          </p>
        </div>
        <div aria-label="Wybierz widok planszy" className="flex w-full gap-1 overflow-x-auto rounded-xl border border-border/70 bg-background/65 p-1 sm:w-auto">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-11 shrink-0 rounded-lg px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                activeTab === tab.id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {activeTab === 'listening' ? (
        <div className="dashboard-panel-enter p-5 sm:p-7">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-display text-lg font-semibold tracking-tight">Ostatnie scrobble’e</h3>
            <Link href="/journey" className="min-h-10 text-sm text-primary underline-offset-4 hover:underline">
              Cała podróż
            </Link>
          </div>
          {scrobbles.length === 0 ? (
            <p className="mt-5 rounded-xl border border-dashed border-border/70 px-4 py-7 text-sm text-muted-foreground">
              Jeszcze nie ma scrobble’i w bazie. Uruchom synchronizację Last.fm przyciskiem u góry.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border/70">
              {scrobbles.slice(0, 7).map((item) => {
                const row = (
                  <>
                    <AlbumCover src={item.coverUrl} alt={item.album ?? item.track} className="size-11 shrink-0 rounded-md" iconClassName="size-4" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.track}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {item.artist}{item.album ? ` · ${item.album}` : ''}
                      </span>
                    </span>
                    <time className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {new Date(item.uts * 1000).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}
                    </time>
                  </>
                )

                return (
                  <li key={item.id} className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0">
                    {item.albumId ? (
                      <Link href={`/album/${item.albumId}`} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {row}
                      </Link>
                    ) : (
                      <div className="flex min-w-0 flex-1 items-center gap-3">{row}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : null}

      {activeTab === 'queue' ? (
        <div className="dashboard-panel-enter p-5 sm:p-7">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-display text-lg font-semibold tracking-tight">Chcę odsłuchać</h3>
            <Link href="/library?status=want_to_listen" className="min-h-10 text-sm text-primary underline-offset-4 hover:underline">
              Cała kolejka
            </Link>
          </div>
          {queue.length === 0 ? (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed border-border/70 px-4 py-5">
              <p className="max-w-[50ch] text-sm text-muted-foreground">
                Nie ma albumów w kolejce. Dodaj coś z katalogu albo wylosuj następny album.
              </p>
              <div className="flex gap-2">
                <Link href="/discover?view=catalog" className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  Otwórz katalog
                </Link>
                <Link href="/roulette" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  Losuj album
                </Link>
              </div>
            </div>
          ) : (
            <ul className="mt-4 grid gap-x-6 sm:grid-cols-2">
              {queue.slice(0, 6).map((album) => (
                <li key={album.id} className="flex min-w-0 items-center gap-3 border-b border-border/60 py-3">
                  <Link href={`/album/${album.id}`} prefetch={false} className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <AlbumCover src={album.cover_url} alt={album.title} className="size-12 rounded-md" iconClassName="size-4" />
                  </Link>
                  <span className="min-w-0 flex-1">
                    <Link href={`/album/${album.id}`} prefetch={false} className="block truncate text-sm font-medium underline-offset-4 hover:underline">
                      {album.title}
                    </Link>
                    <span className="block truncate text-xs text-muted-foreground">{album.artist}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {activeTab === 'archive' ? (
        <div className="dashboard-panel-enter grid gap-8 p-5 sm:grid-cols-2 sm:p-7">
          <section>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-display text-lg font-semibold tracking-tight">Ostatnio dodane</h3>
              <Link href="/library?status=all" className="min-h-10 text-sm text-primary underline-offset-4 hover:underline">
                Biblioteka
              </Link>
            </div>
            {recentlyAdded.length ? (
              <ul className="mt-4 divide-y divide-border/70">
                {recentlyAdded.slice(0, 4).map((album) => (
                  <li key={album.id} className="flex min-w-0 items-center gap-3 py-3 first:pt-0">
                    <Link href={`/album/${album.id}`} prefetch={false} className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <AlbumCover src={album.cover_url} alt={album.title} className="size-11 rounded-md" iconClassName="size-4" />
                    </Link>
                    <span className="min-w-0 flex-1">
                      <Link href={`/album/${album.id}`} prefetch={false} className="block truncate text-sm font-medium underline-offset-4 hover:underline">{album.title}</Link>
                      <span className="block truncate text-xs text-muted-foreground">{album.artist}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">Twoja kolekcja czeka na pierwszy album.</p>
            )}
          </section>
          <section>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-display text-lg font-semibold tracking-tight">Ostatnio ocenione</h3>
              <Link href="/rankings" className="min-h-10 text-sm text-primary underline-offset-4 hover:underline">
                Rankingi
              </Link>
            </div>
            {recentlyRated.length ? (
              <ul className="mt-4 divide-y divide-border/70">
                {recentlyRated.slice(0, 4).map((album) => (
                  <li key={album.id} className="flex min-w-0 items-center gap-3 py-3 first:pt-0">
                    <Link href={`/album/${album.id}`} prefetch={false} className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <AlbumCover src={album.coverUrl} alt={album.title} className="size-11 rounded-md" iconClassName="size-4" />
                    </Link>
                    <span className="min-w-0 flex-1">
                      <Link href={`/album/${album.id}`} prefetch={false} className="block truncate text-sm font-medium underline-offset-4 hover:underline">{album.title}</Link>
                      <span className="block truncate text-xs text-muted-foreground">{album.artist}</span>
                    </span>
                    {album.rating !== null ? <span className="shrink-0 text-sm font-semibold text-primary">{album.rating.toFixed(1)}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">Twoje oceny pojawią się tu po pierwszej recenzji.</p>
            )}
          </section>
        </div>
      ) : null}
    </section>
  )
}
