import Link from 'next/link'
import { ArrowUpRight, History, Star } from 'lucide-react'

import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import {
  getJournalEvents,
  getJourneyRows,
  type AlbumEvent,
} from '@/lib/album-events'
import { requireSession } from '@/lib/auth'
import { STATUS_LABELS, type AlbumStatus } from '@/lib/albums'

export const dynamic = 'force-dynamic'

const EVENT_LABELS: Record<AlbumEvent['kind'], string> = {
  created: 'Dodano do biblioteki',
  removed: 'Usunięto z biblioteki',
  rating: 'Ocena',
  status: 'Status',
  favorite: 'Ulubione',
  review: 'Recenzja',
  notes: 'Notatki',
}

function formatValue(kind: AlbumEvent['kind'], value: string | null) {
  if (value === null) return '—'
  if (kind === 'rating') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed.toFixed(1) : value
  }
  if (kind === 'status') return STATUS_LABELS[value as AlbumStatus] ?? value
  if (kind === 'favorite') return value === 'true' ? 'tak' : 'nie'
  if (kind === 'review' || kind === 'notes') return value === 'written' ? 'zapisano' : 'usunięto'
  return value
}

function formatDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('pl-PL')
}

export default async function JourneyPage() {
  const session = await requireSession()

  const [events, rows] = await Promise.all([
    getJournalEvents(session.name, 60).catch(() => []),
    getJourneyRows(session.name, 60).catch(() => []),
  ])

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <header>
          <h1 className="font-display flex items-center gap-2 text-3xl font-semibold tracking-tight">
            <History className="size-7 text-primary" />
            Listening Journey
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Chronologiczna historia tego, co robiłeś w SONORA: co dodałeś do biblioteki,
            co usunąłeś, kiedy wystawiłeś ocenę albo zmieniłeś status. To nie jest historia
            odsłuchów — tą zajmuje się sekcja „ostatnie odsłuchy” obok. Nic nie jest
            sztucznie generowane.
          </p>
        </header>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1.2fr_1fr]">
          <section>
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Historia albumów
            </h2>
            {rows.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-10 text-center text-sm text-muted-foreground">
                Jeszcze nic się nie wydarzyło. Dodaj album albo wystaw pierwszą ocenę —
                historia zacznie się zapisywać od razu.
              </p>
            ) : (
              <ol className="mt-4 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                {rows.map((row) => (
                  <li key={row.id} className="flex items-center gap-4 px-4 py-3">
                    <Link href={`/library/${row.id}`} prefetch={false} className="shrink-0">
                      <AlbumCover
                        src={row.coverUrl}
                        alt={row.title}
                        className="size-12 rounded-lg"
                        iconClassName="size-4"
                      />
                    </Link>

                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/library/${row.id}`} prefetch={false}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {row.title}
                        {row.isFavorite ? (
                          <Star className="ml-1 inline size-3 fill-current text-primary" />
                        ) : null}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {row.artist} · {STATUS_LABELS[row.status as AlbumStatus] ?? row.status}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        dodano {formatDate(row.addedAt)}
                        {row.firstPlayedAt ? ` · pierwsze słuchanie ${formatDate(row.firstPlayedAt)}` : ''}
                        {row.firstRatedAt ? ` · pierwsza ocena ${formatDate(row.firstRatedAt)}` : ''}
                      </p>
                    </div>

                    <div className="shrink-0 text-right text-xs">
                      {row.rating !== null ? (
                        <span className="font-display text-base font-semibold text-primary">
                          {row.rating.toFixed(1)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                      <p className="text-muted-foreground">
                        {row.playedCount > 0
                          ? `ostatnio ${formatDate(row.lastPlayedAt)}`
                          : 'nie słuchano'}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Oś czasu aktywności
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Każda zmiana z datą — oceny, statusy, ulubione, recenzje.
            </p>

            {events.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-10 text-center text-sm text-muted-foreground">
                Brak zdarzeń. Pierwsza ocena lub zmiana statusu uruchomi tę oś czasu.
              </p>
            ) : (
              <ol className="mt-4 space-y-2">
                {events.map((event) => (
                  <li
                    key={event.id}
                    className="rounded-xl border border-border/60 bg-card/40 px-4 py-2.5"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <Link
                        href={`/library/${event.albumId}`}
                        className="min-w-0 truncate text-sm font-medium hover:underline"
                      >
                        {event.title}
                      </Link>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {new Date(event.createdAt).toLocaleString('pl-PL')}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      <span className="text-foreground">{EVENT_LABELS[event.kind]}</span>
                      {event.kind === 'created' || event.kind === 'removed' ? (
                        <> — {event.artist}</>
                      ) : (
                        <>
                          {' '}
                          {formatValue(event.kind, event.oldValue)} →{' '}
                          <span className="text-foreground">
                            {formatValue(event.kind, event.newValue)}
                          </span>
                        </>
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            )}

            <Link
              href="/statistics"
              className="mt-6 inline-flex items-center gap-1 text-sm text-primary hover:underline"
            >
              Zobacz trendy w statystykach
              <ArrowUpRight className="size-3.5" />
            </Link>
          </section>
        </div>
      </main>
    </>
  )
}
