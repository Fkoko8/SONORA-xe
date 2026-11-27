'use client'

import { useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import type { MusicDna } from '@/lib/analytics/builders/music-dna'

const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
]
const GRID = 'var(--border)'
const MUTED = 'var(--muted-foreground)'
const tooltipStyle = {
  background: 'var(--popover)',
  border: '1px solid var(--border)',
  borderRadius: '0.75rem',
  fontSize: '0.75rem',
  color: 'var(--popover-foreground)',
}
type PeriodKey = '30d' | '90d' | '12m' | 'all'

function number(value: number) {
  return new Intl.NumberFormat('pl-PL').format(value)
}

function percent(value: number) {
  return value.toLocaleString('pl-PL', { maximumFractionDigits: 1 }) + '%'
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-background/45 p-3">
      <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
      <p className="font-display mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function ScoreBar({ label, score, explanation }: { label: string; score: number; explanation: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">{label}</span>
        <span className="font-display text-sm font-semibold tabular-nums">{Math.round(score)}/100</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: Math.max(0, Math.min(100, score)) + '%' }} />
      </div>
      <p className="text-xs leading-5 text-muted-foreground">{explanation}</p>
    </div>
  )
}

function ListeningProfileRadar({ dimensions }: { dimensions: MusicDna['dimensions'] }) {
  const chartData = dimensions.map((dimension) => ({
    label: dimension.label,
    score: Math.max(0, Math.min(100, dimension.score)),
    explanation: dimension.explanation,
  }))

  return (
    <div className="rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/10 via-card to-secondary/10 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-primary">Listening signature</p>
          <h4 className="font-display mt-1 text-lg font-semibold">Twój profil słuchania</h4>
          <p className="mt-1 text-xs text-muted-foreground">Każda oś pokazuje wynik od 0 do 100.</p>
        </div>
        <span className="rounded-full border border-primary/25 px-2.5 py-1 text-[11px] text-muted-foreground">
          4 wymiary
        </span>
      </div>
      <div className="mt-2 h-[290px] min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={chartData} outerRadius="72%">
            <PolarGrid stroke={GRID} />
            <PolarAngleAxis
              dataKey="label"
              tick={{ fill: 'var(--foreground)', fontSize: 11 }}
            />
            <PolarRadiusAxis
              angle={30}
              domain={[0, 100]}
              tickCount={5}
              tick={{ fill: MUTED, fontSize: 9 }}
              axisLine={false}
            />
            <Radar
              name="Twój profil"
              dataKey="score"
              stroke="var(--chart-1)"
              strokeWidth={2.5}
              fill="var(--chart-1)"
              fillOpacity={0.3}
              isAnimationActive={false}
            />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value) => [`${Math.round(Number(value))}/100`, 'Wynik']}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {dimensions.map((dimension) => (
          <div key={dimension.key} className="rounded-lg border border-border/60 bg-background/50 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium">{dimension.label}</span>
              <strong className="font-display text-sm tabular-nums">{Math.round(dimension.score)}</strong>
            </div>
            <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{dimension.explanation}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function ArtistNetwork({ data }: { data: MusicDna['network'] }) {
  const nodes = data.nodes
  if (nodes.length < 2) {
    return <Empty message="Potrzeba co najmniej dwóch wykonawców z rozpoznanym wspólnym stylem." />
  }

  const positioned = nodes.map((node, index) => {
    const angle = (Math.PI * 2 * index) / nodes.length - Math.PI / 2
    return {
      ...node,
      x: 330 + Math.cos(angle) * 230,
      y: 128 + Math.sin(angle) * 82,
      radius: 7 + Math.min(8, Math.sqrt(node.scrobbles) / 5),
    }
  })
  const byId = new Map(positioned.map((node) => [node.id, node]))

  return (
    <div>
      <svg viewBox="0 0 660 256" role="img" aria-label="Sieć wykonawców pogrupowanych według wspólnego stylu" className="w-full overflow-visible">
        {data.edges.map((edge) => {
          const source = byId.get(edge.source)
          const target = byId.get(edge.target)
          if (!source || !target) return null
          return (
            <line
              key={edge.source + '-' + edge.target}
              x1={source.x}
              y1={source.y}
              x2={target.x}
              y2={target.y}
              stroke="var(--chart-2)"
              strokeOpacity="0.24"
              strokeWidth="1.2"
            />
          )
        })}
        {positioned.map((node, index) => (
          <g key={node.id}>
            <circle
              cx={node.x}
              cy={node.y}
              r={node.radius}
              fill={CHART_COLORS[index % CHART_COLORS.length]}
              fillOpacity="0.9"
            />
            <text
              x={node.x}
              y={node.y + node.radius + 14}
              textAnchor="middle"
              fill="currentColor"
              fontSize="10"
            >
              {node.artist.length > 17 ? node.artist.slice(0, 16) + '…' : node.artist}
            </text>
          </g>
        ))}
      </svg>
      <p className="text-xs text-muted-foreground">
        Połączenia oznaczają wspólną kategorię stylu wywnioskowaną z tagów Last.fm, a nie współpracę ani relację między artystami.
      </p>
    </div>
  )
}

function IdentityCard({ data }: { data: MusicDna }) {
  const topArtist = data.topArtists[0]
  const topGenre = data.genres[0]
  const peak = data.listeningClock.peakHour
  const exportSvg = () => {
    const element = document.getElementById('sonora-music-identity')
    if (!element) return
    const source = new XMLSerializer().serializeToString(element)
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'sonora-music-identity.svg'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-3">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        id="sonora-music-identity"
        viewBox="0 0 800 430"
        role="img"
        aria-label="Karta tożsamości muzycznej SONORA"
        className="w-full rounded-xl"
      >
        <defs>
          <linearGradient id="sonoraIdentityGradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#242037" />
            <stop offset="100%" stopColor="#101018" />
          </linearGradient>
        </defs>
        <rect width="800" height="430" rx="28" fill="url(#sonoraIdentityGradient)" />
        <circle cx="710" cy="60" r="160" fill="#9b8af5" opacity="0.09" />
        <circle cx="45" cy="410" r="190" fill="#7dd3fc" opacity="0.06" />
        <text x="48" y="55" fill="#b8acf8" fontSize="16" letterSpacing="5">SONORA / MUSIC IDENTITY</text>
        <text x="48" y="125" fill="#ffffff" fontSize="47" fontWeight="700">{data.archetype.name}</text>
        <text x="48" y="160" fill="#c9c5d5" fontSize="17">{data.archetype.description.slice(0, 78)}</text>
        <line x1="48" y1="196" x2="752" y2="196" stroke="#ffffff" opacity="0.17" />
        <text x="48" y="238" fill="#9b8af5" fontSize="13" letterSpacing="2">DOMINUJĄCY STYL</text>
        <text x="48" y="275" fill="#ffffff" fontSize="31" fontWeight="600">{topGenre?.genre ?? 'Nieznany'}</text>
        <text x="420" y="238" fill="#9b8af5" fontSize="13" letterSpacing="2">ARTYSTA NR 1</text>
        <text x="420" y="275" fill="#ffffff" fontSize="27" fontWeight="600">{(topArtist?.artist ?? 'Brak danych').slice(0, 24)}</text>
        <text x="48" y="340" fill="#c9c5d5" fontSize="13">SCROBBLE’E</text>
        <text x="48" y="386" fill="#ffffff" fontSize="35" fontWeight="700">{number(data.totalScrobbles)}</text>
        <text x="285" y="340" fill="#c9c5d5" fontSize="13">NAJAKTYWNIEJSZA GODZINA</text>
        <text x="285" y="386" fill="#ffffff" fontSize="35" fontWeight="700">{peak === null ? '—' : String(peak).padStart(2, '0') + ':00'}</text>
        <text x="600" y="340" fill="#c9c5d5" fontSize="13">RÓŻNORODNOŚĆ</text>
        <text x="600" y="386" fill="#ffffff" fontSize="35" fontWeight="700">{Math.round(data.dimensions.find((item) => item.key === 'diversity')?.score ?? 0)}/100</text>
        <text x="752" y="412" fill="#aaa5b9" fontSize="10" textAnchor="end">LAST.FM DATA · {percent(data.tagCoverage.coveragePercent)} TAG COVERAGE</text>
      </svg>
      <button
        type="button"
        onClick={exportSvg}
        className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm font-medium transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        Eksportuj kartę jako SVG
      </button>
    </div>
  )
}

function Empty({ children, message }: { children?: React.ReactNode; message?: string }) {
  return (
    <div className="flex min-h-36 items-center justify-center rounded-xl border border-dashed border-border/70 px-4 text-center text-sm text-muted-foreground">
      {children ?? message}
    </div>
  )
}

export function MusicDnaSection({ data }: { data: MusicDna }) {
  const [period, setPeriod] = useState<PeriodKey>('30d')
  const activePeriod = data.periodComparison.find((item) => item.key === period) ?? data.periodComparison[0]
  const evolutionGenres = useMemo(
    () => [...new Set(data.evolution.flatMap((month) => month.genres.map((item) => item.genre)))].slice(0, 5),
    [data.evolution],
  )
  const evolutionData = useMemo(
    () => data.evolution.map((month) => {
      const values: Record<string, string | number> = { month: month.month }
      for (const genre of evolutionGenres) {
        values[genre] = month.genres.find((item) => item.genre === genre)?.share ?? 0
      }
      return values
    }),
    [data.evolution, evolutionGenres],
  )
  const concentration = data.artistConcentration
  const enoughTagCoverage = data.tagCoverage.coveragePercent >= 35

  return (
    <section id="music-dna" className="mt-8 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">SONORA / personal analytics</p>
          <h2 className="font-display mt-1 text-3xl font-semibold tracking-tight">Your Music DNA</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Profil gustu wyliczony z historii Last.fm. Każdy wynik opisuje wzorzec odsłuchów, a nie cechę osobowości.
          </p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card/50 px-3 py-2 text-xs text-muted-foreground">
          Tag coverage <strong className="ml-1 text-foreground">{percent(data.tagCoverage.coveragePercent)}</strong>
          <span className="ml-1">({number(data.tagCoverage.scrobblesCovered)} / {number(data.totalScrobbles)})</span>
        </div>
      </header>

      {!enoughTagCoverage ? (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-200">
          Profil gatunków jest częściowy. Tagi Last.fm obejmują {percent(data.tagCoverage.coveragePercent)} odsłuchów; pozostałe nie są zgadywane.
        </p>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
        <section className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/15 via-card to-secondary/10 p-5 sm:p-7">
          <div className="pointer-events-none absolute -right-12 -top-16 size-64 rounded-full bg-primary/10 blur-3xl" />
          <p className="relative text-xs uppercase tracking-[0.16em] text-primary">Your listening archetype</p>
          <h3 className="font-display relative mt-3 text-4xl font-semibold tracking-tight">{data.archetype.name}</h3>
          <p className="relative mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{data.archetype.description}</p>
          <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Metric label="Scrobble’e" value={number(data.totalScrobbles)} />
            <Metric label="Top 5 artystów" value={percent(concentration.top5Share)} />
            <Metric label="Unikalni artyści" value={number(data.tagCoverage.artistsTotal)} />
            <Metric label="Pokrycie tagami" value={percent(data.tagCoverage.coveragePercent)} />
          </div>
        </section>
        <ListeningProfileRadar dimensions={data.dimensions} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
          <h3 className="font-display text-lg font-semibold">Genre fingerprint</h3>
          <p className="mt-1 text-xs text-muted-foreground">Udział scrobble’i przypisanych do stylów na podstawie tagów artystów Last.fm.</p>
          {data.genres.length ? (
            <div className="mt-4">
              <ResponsiveContainer width="100%" height={Math.max(210, data.genres.length * 38)}>
                <BarChart data={data.genres.slice(0, 10)} layout="vertical" margin={{ top: 5, right: 14, bottom: 0, left: 8 }}>
                  <CartesianGrid stroke={GRID} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={{ fill: MUTED, fontSize: 10 }} stroke={GRID} />
                  <YAxis type="category" dataKey="genre" width={110} tick={{ fill: MUTED, fontSize: 11 }} stroke={GRID} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(value) => [number(Number(value)), 'Scrobble’e']} />
                  <Bar dataKey="plays" name="Scrobble’e" radius={[0, 4, 4, 0]}>
                    {data.genres.slice(0, 10).map((item, index) => (
                      <Cell key={item.genre} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty message="Brak wystarczających tagów gatunkowych." />}
          <div className="mt-3 flex flex-wrap gap-2">
            {data.topTags.slice(0, 12).map((tag) => (
              <span key={tag.tag} className="rounded-full border border-border/70 px-2.5 py-1 text-xs text-muted-foreground">
                {tag.tag} <strong className="ml-1 text-foreground">{percent(tag.share)}</strong>
              </span>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
          <h3 className="font-display text-lg font-semibold">Taste evolution</h3>
          <p className="mt-1 text-xs text-muted-foreground">Jak zmieniał się udział rozpoznanych stylów w ostatnich 36 miesiącach.</p>
          {evolutionData.length && evolutionGenres.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={evolutionData} margin={{ top: 10, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fill: MUTED, fontSize: 9 }} stroke={GRID} minTickGap={24} />
                <YAxis tick={{ fill: MUTED, fontSize: 10 }} stroke={GRID} unit="%" />
                <Tooltip contentStyle={tooltipStyle} />
                {evolutionGenres.map((genre, index) => (
                  <Area key={genre} type="monotone" dataKey={genre} stackId="genres" stroke={CHART_COLORS[index % CHART_COLORS.length]} fill={CHART_COLORS[index % CHART_COLORS.length]} fillOpacity={0.28} />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          ) : <Empty message="Ewolucja gustu pojawi się, gdy historia będzie miała rozpoznane tagi." />}
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold">Listening clock</h3>
              <p className="mt-1 text-xs text-muted-foreground">Aktywność według lokalnego czasu Europe/Warsaw.</p>
            </div>
            <p className="text-sm text-muted-foreground">
              Szczyt: <strong className="text-foreground">{data.listeningClock.peakHour === null ? '—' : String(data.listeningClock.peakHour).padStart(2, '0') + ':00'}</strong>
            </p>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3">
            {data.listeningClock.dayparts.map((item, index) => (
              <div key={item.period} className="rounded-xl border border-border/70 bg-background/40 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{item.period}</span>
                  <strong className="text-sm">{percent(item.share)}</strong>
                </div>
                <div className="mt-2 h-2 rounded-full bg-muted">
                  <div className="h-full rounded-full" style={{ width: item.share + '%', background: CHART_COLORS[index] }} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{number(item.scrobbles)} scrobble’i</p>
              </div>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Metric label="Średnia dzienna · pn–pt" value={data.listeningClock.weekdayAverage.toFixed(1)} hint="Scrobble’e / dzień" />
            <Metric label="Średnia dzienna · weekend" value={data.listeningClock.weekendAverage.toFixed(1)} hint={data.listeningClock.weekendLiftPercent === null ? 'Brak danych' : (data.listeningClock.weekendLiftPercent >= 0 ? '+' : '') + percent(data.listeningClock.weekendLiftPercent) + ' vs dni robocze'} />
          </div>
        </section>

        <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
          <h3 className="font-display text-lg font-semibold">Listening intensity</h3>
          <p className="mt-1 text-xs text-muted-foreground">Porównanie podobnych okien czasowych.</p>
          <div className="mt-4 flex flex-wrap gap-1">
            {data.periodComparison.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setPeriod(item.key)}
                aria-pressed={period === item.key}
                className={'rounded-md px-3 py-1.5 text-xs transition ' + (period === item.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}
              >
                {item.label}
              </button>
            ))}
          </div>
          {activePeriod ? (
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Metric label="Scrobble’e" value={number(activePeriod.currentScrobbles)} />
              <Metric
                label="Zmiana vs poprzedni okres"
                value={activePeriod.changePercent === null ? '—' : (activePeriod.changePercent > 0 ? '+' : '') + percent(activePeriod.changePercent)}
                hint={activePeriod.previousScrobbles === null ? 'Cała dostępna historia' : number(activePeriod.previousScrobbles) + ' poprzednio'}
              />
              <Metric label="Średnia dzienna" value={activePeriod.averagePerDay.toFixed(1)} />
              <Metric label="Top wykonawca" value={activePeriod.topArtist ?? '—'} />
            </div>
          ) : null}
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
          <h3 className="font-display text-lg font-semibold">Artist concentration</h3>
          <p className="mt-1 text-xs text-muted-foreground">Jaki udział całej historii ma Twoja najczęściej słuchana grupa artystów?</p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <Metric label="Top 1" value={percent(concentration.topArtistShare)} />
            <Metric label="Top 3" value={percent(concentration.top3Share)} />
            <Metric label="Top 5" value={percent(concentration.top5Share)} />
            <Metric label="Top 10" value={percent(concentration.top10Share)} />
          </div>
          <ol className="mt-5 space-y-2">
            {data.topArtists.slice(0, 8).map((artist, index) => (
              <li key={artist.artist} className="flex items-center gap-3 text-sm">
                <span className="w-5 text-right text-xs text-muted-foreground">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate">{artist.artist}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{percent(artist.share)}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
          <h3 className="font-display text-lg font-semibold">Musical eras</h3>
          <p className="mt-1 text-xs text-muted-foreground">Dekady na podstawie roku wydania albumów znanego w katalogu SONORA.</p>
          {data.eras.length ? (
            <ResponsiveContainer width="100%" height={225}>
              <BarChart data={data.eras} margin={{ top: 10, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="decade" tick={{ fill: MUTED, fontSize: 10 }} stroke={GRID} />
                <YAxis tick={{ fill: MUTED, fontSize: 10 }} stroke={GRID} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="plays" name="Scrobble’e" radius={[4, 4, 0, 0]}>
                  {data.eras.map((item, index) => <Cell key={item.decade} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty message="Brakuje metadanych roku wydania albumów." />}
          <p className="mt-2 text-xs text-muted-foreground">
            Znany rok dla {number(data.eras.reduce((sum, item) => sum + item.plays, 0))} scrobble’i.
          </p>
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
          <h3 className="font-display text-lg font-semibold">Session analytics</h3>
          <p className="mt-1 text-xs text-muted-foreground">Sesja kończy się po przerwie dłuższej niż 30 minut między scrobblami.</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Metric label="Sesje" value={number(data.sessionAnalytics.count)} />
            <Metric label="Mediana utworów" value={data.sessionAnalytics.medianScrobbles.toFixed(1)} />
            <Metric label="Mediana czasu" value={Math.round(data.sessionAnalytics.medianDurationMinutes) + ' min'} />
            <Metric label="Średnia utworów" value={data.sessionAnalytics.averageScrobbles.toFixed(1)} />
          </div>
          <div className="mt-5">
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={data.sessionAnalytics.buckets} margin={{ top: 6, right: 6, bottom: 0, left: -20 }}>
                <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: MUTED, fontSize: 9 }} stroke={GRID} />
                <YAxis tick={{ fill: MUTED, fontSize: 10 }} stroke={GRID} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="sessions" name="Sesje" fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
          <h3 className="font-display text-lg font-semibold">Discovery network</h3>
          <p className="mt-1 text-xs text-muted-foreground">Powiązania top wykonawców przez wspólne rozpoznane style.</p>
          <div className="mt-3">
            <ArtistNetwork data={data.network} />
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
        <h3 className="font-display text-lg font-semibold">What we discovered</h3>
        <p className="mt-1 text-xs text-muted-foreground">Automatyczne obserwacje z danych, przy zachowaniu minimalnego progu próbek.</p>
        {data.insights.length ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.insights.map((insight) => (
              <article key={insight.title} className="rounded-xl border border-border/70 bg-background/40 p-4">
                <p className="text-sm font-semibold">{insight.title}</p>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{insight.detail}</p>
              </article>
            ))}
          </div>
        ) : <Empty message="Historia potrzebuje więcej scrobble’i, aby wygenerować wiarygodne wnioski." />}
      </section>

      <section className="rounded-2xl border border-border/70 bg-card/50 p-5">
        <div className="mb-4">
          <h3 className="font-display text-lg font-semibold">Music identity card</h3>
          <p className="mt-1 text-xs text-muted-foreground">Wektorowa karta profilu muzycznego gotowa do zapisania i udostępnienia.</p>
        </div>
        <div className="mx-auto max-w-3xl">
          <IdentityCard data={data} />
        </div>
      </section>

      <p className="text-xs leading-5 text-muted-foreground">
        Interpretacja gatunków korzysta z publicznych tagów społeczności Last.fm i obejmuje wyłącznie sklasyfikowaną część historii. Godziny opisują timestamp scrobble’a, nie dokładny moment rozpoczęcia utworu. Czas sesji to odstęp między pierwszym a ostatnim scrobblem, nie czas rzeczywistego odtwarzania.
      </p>
    </section>
  )
}
