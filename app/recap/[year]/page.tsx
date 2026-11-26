import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, CalendarDays, Music2, TrendingUp, Users } from 'lucide-react'

import { AppNav } from '@/components/app-nav'
import { requireSession } from '@/lib/auth'
import { getAnnualRecap } from '@/lib/statistics'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function number(value: number) {
  return new Intl.NumberFormat('pl-PL').format(value)
}

function Card({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-2xl border border-border/70 bg-card/50 p-5">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="font-display mt-2 text-3xl font-semibold">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  )
}

export default async function AnnualRecapPage({ params }: { params: Promise<{ year: string }> }) {
  const { year: yearParam } = await params
  if (!/^\\d{4}$/.test(yearParam)) notFound()
  const year = Number(yearParam)
  if (year < 1970 || year > 9999) notFound()

  const session = await requireSession()
  const recap = await getAnnualRecap(session, year)

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-6xl px-6 py-8 pb-24">
        <Link href="/statistics" className="inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground">
          <ArrowLeft className="size-4" /> Wróć do statystyk
        </Link>
        <header className="mt-6">
          <p className="text-xs tracking-[0.16em] text-primary uppercase">SONORA · Annual listening recap</p>
          <h1 className="font-display mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">Twój muzyczny rok {year}.</h1>
          <p className="mt-3 max-w-2xl text-sm text-muted-foreground">Roczne podsumowanie zbudowane na podstawie scrobble&apos;i Last.fm. Ranking wykonawców porównuje {year} z {year - 1}.</p>
        </header>

        {recap.historyCoverage && !recap.historyCoverage.complete ? (
          <p className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-200">
            Niepełna historia Last.fm: podsumowanie obejmuje {number(recap.historyCoverage.fetchedScrobbles)} z {number(recap.historyCoverage.totalScrobbles)} scrobble&apos;i.
          </p>
        ) : null}

        <section className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card label="Scrobble'e" value={number(recap.totalScrobbles)} detail="Odsłuchy w wybranym roku" />
          <Card label="Wykonawcy" value={number(recap.uniqueArtists)} detail="Unikalni artyści" />
          <Card label="Albumy" value={number(recap.uniqueAlbums)} detail="Albumy z co najmniej jednym scrobblem" />
          <Card label="Utwory" value={number(recap.uniqueTracks)} detail="Unikalne pary wykonawca–utwór" />
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-2xl border border-border/70 bg-card/50 p-5">
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold"><CalendarDays className="size-4 text-primary" /> Aktywność w ciągu roku</h2>
            <div className="mt-6 grid h-48 grid-cols-12 items-end gap-2">
              {recap.monthlyActivity.map((month) => {
                const max = Math.max(1, ...recap.monthlyActivity.map((item) => item.scrobbles))
                return (
                  <div key={month.month} className="flex h-full flex-col items-center justify-end gap-2">
                    <div className="flex w-full flex-1 items-end">
                      <div className="w-full rounded-t-md bg-primary/80" style={{ height: `${month.scrobbles ? Math.max(3, (month.scrobbles / max) * 100) : 0}%` }} title={`${month.month}: ${month.scrobbles}`} />
                    </div>
                    <span className="text-[10px] text-muted-foreground">{month.month.slice(5)}</span>
                  </div>
                )
              })}
            </div>
            <p className="mt-4 text-sm text-muted-foreground">Najaktywniejszy miesiąc: <strong className="text-foreground">{recap.mostActiveMonth ?? '—'}</strong> · {number(recap.activeDays)} aktywnych dni · średnio {recap.averageScrobblesPerActiveDay.toLocaleString('pl-PL')} scrobble&apos;i na aktywny dzień</p>
          </div>

          <div className="rounded-2xl border border-border/70 bg-card/50 p-5">
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold"><Music2 className="size-4 text-primary" /> Twój rytm</h2>
            <div className="mt-5 space-y-4">
              <div><p className="text-xs text-muted-foreground">Najaktywniejsza godzina</p><p className="font-display mt-1 text-2xl font-semibold">{recap.mostActiveHour === null ? '—' : `${String(recap.mostActiveHour).padStart(2, '0')}:00`}</p></div>
              <div><p className="text-xs text-muted-foreground">Najaktywniejszy dzień tygodnia</p><p className="font-display mt-1 text-2xl font-semibold">{recap.mostActiveWeekday ?? '—'}</p></div>
              <div><p className="text-xs text-muted-foreground">Najdłuższa seria</p><p className="font-display mt-1 text-2xl font-semibold">{number(recap.longestStreak.days)} dni</p><p className="text-xs text-muted-foreground">{recap.longestStreak.start ?? '—'} {recap.longestStreak.end ? `— ${recap.longestStreak.end}` : ''}</p></div>
              <div><p className="text-xs text-muted-foreground">Najdłuższa sesja</p><p className="font-display mt-1 text-2xl font-semibold">{number(recap.longestSession.scrobbles)} scrobble&apos;i</p><p className="text-xs text-muted-foreground">{Math.round(recap.longestSession.durationSeconds / 60)} min między pierwszym i ostatnim wpisem</p></div>
            </div>
          </div>
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-3">
          {[
            { title: 'Top wykonawcy', items: recap.topArtists },
            { title: 'Top albumy', items: recap.topAlbums },
            { title: 'Top utwory', items: recap.topTracks },
          ].map((list) => (
            <div key={list.title} className="rounded-2xl border border-border/70 bg-card/50 p-5">
              <h2 className="font-display text-lg font-semibold">{list.title}</h2>
              <ol className="mt-4 space-y-3">
                {list.items.map((item) => (
                  <li key={`${item.rank}-${item.name}-${item.artist ?? ''}`} className="flex items-center gap-3 text-sm">
                    <span className="w-5 text-right text-xs text-muted-foreground">{item.rank}</span>
                    <span className="min-w-0 flex-1 truncate">{item.name}{item.artist ? <span className="text-muted-foreground"> · {item.artist}</span> : null}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{number(item.scrobbles)}×</span>
                  </li>
                ))}
              </ol>
              {list.items.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Brak danych.</p> : null}
            </div>
          ))}
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-border/70 bg-card/50 p-5">
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold"><Users className="size-4 text-primary" /> Nowi wykonawcy</h2>
            <p className="mt-1 text-sm text-muted-foreground">Pierwszy scrobble w Twojej dostępnej historii przypada na {year}.</p>
            <ol className="mt-4 space-y-2">
              {recap.newArtists.slice(0, 10).map((artist) => <li key={artist.artist} className="flex justify-between gap-3 text-sm"><span className="truncate">{artist.artist}</span><span className="text-xs text-muted-foreground">{number(artist.scrobblesInYear)}×</span></li>)}
            </ol>
            {recap.newArtists.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Brak nowych wykonawców w tym roku.</p> : null}
          </div>
          <div className="rounded-2xl border border-border/70 bg-card/50 p-5">
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold"><TrendingUp className="size-4 text-primary" /> Największe awanse</h2>
            <p className="mt-1 text-sm text-muted-foreground">Zmiana pozycji w rankingu względem {year - 1}.</p>
            <ol className="mt-4 space-y-2">
              {recap.artistRankClimbers.slice(0, 10).map((artist) => <li key={artist.artist} className="flex justify-between gap-3 text-sm"><span className="min-w-0 truncate">{artist.artist}</span><span className="shrink-0 text-xs text-primary">#{artist.previousRank} → #{artist.currentRank}</span></li>)}
            </ol>
            {recap.artistRankClimbers.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Brak awansów do pokazania.</p> : null}
          </div>
        </section>

        <div className="mt-8 flex justify-center">
          <Link href={`/recap/${year - 1}`} className="rounded-xl border border-border px-4 py-2 text-sm transition hover:bg-muted">Zobacz {year - 1}</Link>
        </div>
      </main>
    </>
  )
}
