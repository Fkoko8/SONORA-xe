import { Database, Dices, History, Link2, Music4, Settings as SettingsIcon, Sliders, RefreshCw } from 'lucide-react'

import { disconnectAction, syncNowAction } from '@/app/actions'
import { SyncButton } from '@/app/dashboard/sync-button'
import {
  CataloguePanel,
  DataTransferPanel,
  DisconnectForm,
  LibraryPreferencesForm,
  MatchPanel,
  ScrobbledAlbumImportPanel,
  RoulettePreferencesForm,
} from '@/app/settings/settings-client'
import { AppNav } from '@/components/app-nav'
import { countAlbums, getLibraryStats } from '@/lib/albums'
import { getCatalogSize } from '@/lib/catalog'
import { requireSession } from '@/lib/auth'
import { pickLargestImage, getUserInfo } from '@/lib/lastfm'
import { countUnmatched, countUnmatchedScrobbledAlbums } from '@/lib/album-match'
import { getPreferences, DEFAULT_PREFERENCES } from '@/lib/preferences'
import {
  ROCK_CATALOGUE_SIZE,
  ROCK_CATEGORY,
  ROCK_GENRE_COUNT,
} from '@/lib/rock-catalogue'
import { getSyncHistory, getSyncState } from '@/lib/scrobbles'
import { hasDatabase } from '@/lib/db'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function formatDateTime(iso: string | null) {
  if (!iso) return 'nigdy'
  return new Date(iso).toLocaleString('pl-PL')
}

export default async function SettingsPage() {
  const session = await requireSession()

  const [user, sync, preferences, stats, catalogSize, rockCount, unmatched, unmatchedScrobbles, syncHistory] =
    await Promise.all([
      getUserInfo(session).catch(() => null),
      getSyncState(session.name).catch(() => null),
      getPreferences(session.name).catch(() => DEFAULT_PREFERENCES),
      getLibraryStats(session.name).catch(() => null),
      // The catalog is global: this is not a per-user number.
      getCatalogSize(session.name).catch(() => 0),
      // How many of the catalog's Rock albums this user has actually added.
      countAlbums(session.name, { category: ROCK_CATEGORY }).catch(() => 0),
      countUnmatched(session.name).catch(() => 0),
      countUnmatchedScrobbledAlbums(session.name).catch(() => 0),
      getSyncHistory(session.name, 8).catch(() => []),
    ])

  const syncForm = syncNowAction.bind(null, {})
  const connected = Boolean(user)

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-5xl px-6 py-8">
        <header>
          <h1 className="font-display flex items-center gap-2 text-3xl font-semibold tracking-tight">
            <SettingsIcon className="size-7 text-primary" />
            Ustawienia
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Konto, ręczna i automatyczna synchronizacja, katalog SONORA i preferencje.
          </p>
        </header>

        <section className="mt-8 rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
          <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Music4 className="size-4 text-primary" />
            Połączenie z Last.fm
          </h2>

          <div className="mt-4 flex flex-wrap items-center gap-5">
            {user && pickLargestImage(user.image) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={pickLargestImage(user.image) as string}
                alt={session.name}
                className="size-16 rounded-full border border-border object-cover"
              />
            ) : (
              <div className="flex size-16 items-center justify-center rounded-full bg-muted">
                <Music4 className="size-6 text-muted-foreground" />
              </div>
            )}

            <div className="min-w-[220px] flex-1">
              <p className="font-display text-lg font-semibold tracking-tight">
                {user?.realname ?? session.name}
              </p>
              <p className="text-sm text-muted-foreground">@{session.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {stats ? `${stats.totalScrobbles.toLocaleString('pl-PL')} scrobble'i w bazie` : ''}
              </p>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                connected
                  ? 'border-cyan-400/40 bg-cyan-400/10 text-cyan-300'
                  : 'border-secondary/40 bg-secondary/10 text-secondary'
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${connected ? 'bg-cyan-300' : 'bg-secondary'}`}
              />
              {connected ? 'Połączono' : 'Brak odpowiedzi Last.fm'}
            </span>
          </div>

          <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <RefreshCw className="size-3.5" />
                Ostatnia synchronizacja
              </dt>
              <dd className="mt-0.5">{formatDateTime(sync?.lastSyncedAt ?? null)}</dd>
            </div>
            <div className="rounded-xl border border-border/60 bg-background/40 px-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Database className="size-3.5" />
                Stan bazy danych
              </dt>
              <dd className="mt-0.5">{hasDatabase() ? 'Połączona (Neon Postgres)' : 'Brak DATABASE_URL'}</dd>
            </div>
          </dl>

          {sync?.lastError ? (
            <p className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              Ostatni błąd synchronizacji: {sync.lastError}
            </p>
          ) : null}

          {syncHistory.length > 0 ? (
            <div className="mt-4 rounded-xl border border-border/60 bg-background/40 px-4 py-3">
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <History className="size-3.5" />
                Historia synchronizacji
              </p>
              <ul className="mt-2 space-y-1.5">
                {syncHistory.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-muted-foreground">
                      {formatDateTime(entry.createdAt)}
                    </span>
                    {entry.error ? (
                      <span className="text-destructive">Błąd: {entry.error}</span>
                    ) : (
                      <span className="text-cyan-300">
                        +{entry.inserted} nowych scrobble'i
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-start gap-3">
            <SyncButton action={syncForm} />
            <DisconnectForm action={disconnectAction} />
          </div>
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Sliders className="size-4 text-primary" />
              Preferencje biblioteki
            </h2>
            <div className="mt-4">
              <LibraryPreferencesForm preferences={preferences} />
            </div>
          </section>

          <section className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
            <h2 className="font-display text-lg font-semibold tracking-tight">Preferencje ruletki</h2>
            <div className="mt-4">
              <RoulettePreferencesForm preferences={preferences} />
            </div>
          </section>
        </div>

        <section className="mt-6 rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
          <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Dices className="size-4 text-primary" />
            Katalog SONORA
          </h2>
          <div className="mt-4">
            <CataloguePanel
              category={ROCK_CATEGORY}
              // The shared pool, not the user's library.
              size={catalogSize || ROCK_CATALOGUE_SIZE}
              inLibrary={rockCount}
              genreCount={ROCK_GENRE_COUNT}
            />
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
          <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Link2 className="size-4 text-primary" />
            Dopasowanie z Last.fm
          </h2>
          <div className="mt-4">
            <MatchPanel unmatched={unmatched} />
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
          <h2 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Music4 className="size-4 text-primary" />
            Albumy z historii Last.fm
          </h2>
          <div className="mt-4">
            <ScrobbledAlbumImportPanel pendingAlbums={unmatchedScrobbles} />
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur">
          <h2 className="font-display text-lg font-semibold tracking-tight">Import i eksport</h2>
          <div className="mt-4">
            <DataTransferPanel username={session.name} />
          </div>
        </section>
      </main>
    </>
  )
}
