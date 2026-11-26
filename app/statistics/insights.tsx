import Link from 'next/link'
import { Fragment } from 'react'

import type {
  DiscoveryAnalytics,
  EddingtonNumber,
  ListeningAnomaly,
  ListeningPunchcard,
  MusicalDiversity,
} from '@/lib/analytics/builders'

function number(value: number) {
  return new Intl.NumberFormat('pl-PL').format(value)
}

function Panel({ title, description, children }: {
  title: string
  description?: string
  children: React.ReactNode
}) {
  return (
    <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
      <h2 className="font-display text-lg font-semibold tracking-tight">{title}</h2>
      {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function ListeningInsights({
  discovery,
  diversity,
  eddington,
  punchcard,
  anomalies,
}: {
  discovery: DiscoveryAnalytics
  diversity: MusicalDiversity
  eddington: EddingtonNumber
  punchcard: ListeningPunchcard
  anomalies: ListeningAnomaly[]
}) {
  const weekdayLabels = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Ndz']
  const maxCell = Math.max(1, ...punchcard.cells.map((cell) => cell.scrobbles))
  const maxDiscovery = Math.max(1, ...discovery.timeline.map((month) => month.newArtists))
  const maxDiversity = Math.max(1, ...diversity.monthly.map((month) => month.normalizedDiversity))

  return (
    <section className="mt-8 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs tracking-[0.14em] text-primary uppercase">Listening insights</p>
          <h2 className="font-display mt-1 text-2xl font-semibold tracking-tight">Co mówi Twoja historia?</h2>
          <p className="mt-1 text-sm text-muted-foreground">Metryki wyliczone z pełnej historii scrobble&apos;i dostępnej w cache Last.fm.</p>
        </div>
        <Link href={`/recap/${new Date().getFullYear()}`} className="rounded-xl border border-border px-4 py-2 text-sm font-medium transition hover:bg-muted">
          Otwórz roczne podsumowanie
        </Link>
      </header>

      {discovery.historyCoverage && !discovery.historyCoverage.complete ? (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-200">
          Historia jest niekompletna: analizuję {number(discovery.historyCoverage.fetchedScrobbles)} z {number(discovery.historyCoverage.totalScrobbles)} scrobble&apos;i. Wskaźniki lifetime i odkryć mogą być zaniżone.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Nowi wykonawcy</p>
          <p className="font-display mt-2 text-3xl font-semibold">{number(discovery.totalDiscoveredArtists)}</p>
          <p className="mt-1 text-xs text-muted-foreground">Pierwszy scrobble w dostępnej historii</p>
        </div>
        <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Powroty do odkryć</p>
          <p className="font-display mt-2 text-3xl font-semibold">{discovery.conversionRate === null ? '—' : `${discovery.conversionRate.toLocaleString('pl-PL')}%`}</p>
          <p className="mt-1 text-xs text-muted-foreground">{number(discovery.returnedArtists)} / {number(discovery.eligibleArtists)} dojrzałych odkryć · 30 dni</p>
        </div>
        <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Różnorodność</p>
          <p className="font-display mt-2 text-3xl font-semibold">{diversity.normalizedDiversity.toLocaleString('pl-PL')}%</p>
          <p className="mt-1 text-xs text-muted-foreground">Znormalizowana entropia artystów</p>
        </div>
        <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Eddington</p>
          <p className="font-display mt-2 text-3xl font-semibold">{number(eddington.value)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{number(eddington.qualifyingDays)} dni z minimum {number(eddington.value)} scrobble&apos;ami</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Odkrywanie wykonawców" description="Liczba artystów, których pierwszy scrobble pojawił się w danym miesiącu.">
          {discovery.timeline.length ? (
            <div className="space-y-2">
              {discovery.timeline.slice(-12).map((month) => (
                <div key={month.month} className="grid grid-cols-[4.5rem_1fr_2rem] items-center gap-3 text-xs">
                  <span className="text-muted-foreground">{month.month}</span>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${(month.newArtists / maxDiscovery) * 100}%` }} />
                  </div>
                  <span className="text-right tabular-nums">{month.newArtists}</span>
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-muted-foreground">Brak danych o odkryciach.</p>}
        </Panel>

        <Panel title="Różnorodność muzyczna" description="Entropia Shannona liczona na podstawie udziału artystów w scrobble'ach.">
          {diversity.monthly.length ? (
            <div className="flex h-36 items-end gap-1">
              {diversity.monthly.slice(-24).map((month) => (
                <div key={month.month} className="group flex h-full min-w-0 flex-1 flex-col justify-end" title={`${month.month}: ${month.normalizedDiversity}% · ${month.uniqueArtists} wykonawców`}>
                  <div className="w-full rounded-t-sm bg-primary/80" style={{ height: `${Math.max(2, (month.normalizedDiversity / maxDiversity) * 100)}%` }} />
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-muted-foreground">Brak danych o różnorodności.</p>}
          <div className="mt-3 flex justify-between text-xs text-muted-foreground">
            <span>Ostatnie 24 miesiące</span>
            <span>TOP 5: {diversity.topFiveShare.toLocaleString('pl-PL')}% odsłuchów</span>
          </div>
        </Panel>

        <Panel title="Listening punchcard" description="Rozkład aktywności według lokalnego dnia tygodnia i godziny.">
          <div className="grid grid-cols-[2rem_repeat(24,minmax(0,1fr))] gap-1">
            <span />
            {Array.from({ length: 24 }, (_, hour) => (
              <span key={hour} className="text-center text-[9px] text-muted-foreground">{hour % 3 === 0 ? hour : ''}</span>
            ))}
            {weekdayLabels.map((day, weekday) => (
              <Fragment key={day}>
                <span className="flex items-center text-[10px] text-muted-foreground">{day}</span>
                {punchcard.cells.filter((cell) => cell.weekday === weekday).map((cell) => (
                  <span
                    key={`${cell.weekday}-${cell.hour}`}
                    title={`${day}, ${String(cell.hour).padStart(2, '0')}:00 — ${cell.scrobbles} scrobble'i`}
                    className="aspect-square rounded-[3px] bg-primary"
                    style={{ opacity: cell.scrobbles ? 0.12 + (cell.scrobbles / maxCell) * 0.88 : 0.06 }}
                  />
                ))}
              </Fragment>
            ))}
          </div>
        </Panel>

        <Panel title="Nietypowe miesiące" description="Wykonawca z największym dodatnim odchyleniem od własnej średniej miesięcznej.">
          {anomalies.length ? (
            <ol className="space-y-3">
              {anomalies.slice(-8).reverse().map((item) => (
                <li key={item.month} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{item.artist}</p>
                    <p className="text-xs text-muted-foreground">{item.month} · {number(item.scrobbles)} scrobble&apos;i · średnia {item.mean}</p>
                  </div>
                  <span className="shrink-0 rounded-lg bg-primary/10 px-2 py-1 text-sm font-semibold text-primary">z {item.zScore.toFixed(2)}</span>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-muted-foreground">Za mało danych do wykrycia anomalii.</p>}
        </Panel>
      </div>
    </section>
  )
}
