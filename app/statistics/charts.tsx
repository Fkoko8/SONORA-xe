'use client'

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts'
import { useState } from 'react'

const ACCENT = 'var(--chart-1)'
const BLUE = 'var(--chart-2)'
const VIOLET = 'var(--chart-3)'
const GRID = 'var(--border)'
const MUTED = 'var(--muted-foreground)'
const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']

const tooltipStyle = {
  background: 'var(--popover)',
  border: `1px solid ${GRID}`,
  borderRadius: '0.75rem',
  fontSize: '0.75rem',
  color: 'var(--popover-foreground)',
}

type ChartRange = 'week' | 'month' | 'year' | 'max'

const RANGE_LABELS: Array<{ value: ChartRange; label: string }> = [
  { value: 'week', label: 'Tydzień' },
  { value: 'month', label: 'Miesiąc' },
  { value: 'year', label: 'Rok' },
  { value: 'max', label: 'Max' },
]

/** Activity chart with real date buckets at each requested time scale. */
export function ListeningRangeChart({
  daily,
  monthly,
  yearly,
}: {
  daily: Array<{ day: string; scrobbles: number }>
  monthly: Array<{ month: string; scrobbles: number }>
  yearly: Array<{ year: string; scrobbles: number }>
}) {
  const [range, setRange] = useState<ChartRange>('year')
  const chartData =
    range === 'week' || range === 'month'
      ? daily
          .slice(range === 'week' ? -7 : -30)
          .map(({ day, scrobbles }) => ({ label: day, value: scrobbles }))
      : range === 'year'
        ? monthly.map(({ month, scrobbles }) => ({ label: month, value: scrobbles }))
        : yearly.map(({ year, scrobbles }) => ({ label: year, value: scrobbles }))

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1" role="group" aria-label="Zakres aktywności">
        {RANGE_LABELS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={range === value}
            onClick={() => setRange(value)}
            className={`rounded-md px-3 py-1.5 text-xs transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              range === value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <TrendBarChart
        data={chartData}
        dataKey="value"
        name="Scrobble'e"
        emptyMessage="Brak scrobble'i w wybranym okresie."
      />
    </div>
  )
}

export function ActivityChart({
  data,
}: {
  data: Array<{ month: string; scrobbles: number }>
}) {
  if (data.length === 0) {
    return <EmptyChart message="Brak scrobble'i w ostatnich 12 miesiącach." />
  }

  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="month" tick={{ fontSize: 11, fill: MUTED }} stroke={GRID} />
        <YAxis tick={{ fontSize: 11, fill: MUTED }} stroke={GRID} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: MUTED }} />
        <Bar dataKey="scrobbles" name="Scrobble'e" fill={ACCENT} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function RatingDistributionChart({
  data,
}: {
  data: Array<{ bucket: number; count: number }>
}) {
  if (data.length === 0) {
    return <EmptyChart message="Żaden album nie ma jeszcze oceny." />
  }

  const filled = data.map((entry) => ({
    label: `${entry.bucket}–${entry.bucket + 1}`,
    count: entry.count,
  }))

  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={filled} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: MUTED }} stroke={GRID} />
        <YAxis tick={{ fontSize: 11, fill: MUTED }} stroke={GRID} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: MUTED }} />
        <Bar dataKey="count" name="Albumy" radius={[4, 4, 0, 0]}>
          {filled.map((entry, index) => (
            <Cell
              key={entry.label}
              // Darker bars towards the top of the scale make the spread readable.
              fill={CHART_COLORS[index % CHART_COLORS.length]}
              fillOpacity={0.72 + (index / Math.max(filled.length - 1, 1)) * 0.28}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

export function GenreChart({
  data,
}: {
  data: Array<{ genre: string; plays: number; albums: number }>
}) {
  if (data.length === 0) {
    return <EmptyChart message="Brak albumów z gatunkiem." />
  }

  return (
    <ResponsiveContainer width="100%" height={Math.max(240, data.length * 34)}>
      <BarChart data={data} layout="vertical" margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
        <XAxis type="number" tick={{ fontSize: 11, fill: MUTED }} stroke={GRID} allowDecimals={false} />
        <YAxis
          type="category"
          dataKey="genre"
          width={110}
          tick={{ fontSize: 11, fill: MUTED }}
          stroke={GRID}
        />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: MUTED }} />
        <Bar dataKey="plays" name="Odsłuchy" fill={BLUE} radius={[0, 4, 4, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function RatingVsPlaysChart({
  data,
}: {
  data: Array<{ title: string; artist: string; rating: number; plays: number }>
}) {
  if (data.length === 0) {
    return <EmptyChart message="Potrzebne są albumy z oceną i co najmniej jednym odsłuchem." />
  }

  return (
    <ResponsiveContainer width="100%" height={280}>
      <ScatterChart margin={{ top: 8, right: 16, bottom: 8, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
        <XAxis
          type="number"
          dataKey="rating"
          name="Ocena"
          domain={[1, 10]}
          tick={{ fontSize: 11, fill: MUTED }}
          stroke={GRID}
        />
        <YAxis
          type="number"
          dataKey="plays"
          name="Odsłuchy"
          tick={{ fontSize: 11, fill: MUTED }}
          stroke={GRID}
          allowDecimals={false}
        />
        <ZAxis range={[60, 60]} />
        <Tooltip
          contentStyle={tooltipStyle}
          labelStyle={{ color: MUTED }}
          cursor={{ strokeDasharray: '3 3', stroke: GRID }}
        />
        <Scatter data={data} fill={VIOLET} fillOpacity={0.82} />
      </ScatterChart>
    </ResponsiveContainer>
  )
}

/**
 * Generic bar trend used for daily / weekly / yearly activity: the caller
 * passes already-labelled buckets, so one chart serves every period.
 */
export function TrendBarChart({
  data,
  dataKey,
  name,
  emptyMessage,
}: {
  data: Array<{ label: string; value: number }>
  dataKey: string
  name: string
  emptyMessage: string
}) {
  if (data.length === 0 || data.every((entry) => entry.value === 0)) {
    return <EmptyChart message={emptyMessage} />
  }

  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fontSize: 10, fill: MUTED }}
          stroke={GRID}
          interval="preserveStartEnd"
        />
        <YAxis tick={{ fontSize: 11, fill: MUTED }} stroke={GRID} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: MUTED }} />
        <Bar dataKey={dataKey} name={name} fill={ACCENT} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Average rating given per month, straight from the rating events. */
export function RatingTrendChart({
  data,
}: {
  data: Array<{ month: string; average: number; count: number }>
}) {
  if (data.length === 0) {
    return (
      <EmptyChart message="Brak historii ocen — pojawi się tutaj po pierwszej wystawionej ocenie." />
    )
  }

  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="month" tick={{ fontSize: 10, fill: MUTED }} stroke={GRID} />
        <YAxis domain={[0, 10]} tick={{ fontSize: 11, fill: MUTED }} stroke={GRID} />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: MUTED }} />
        <Bar dataKey="average" name="Średnia ocena" fill={VIOLET} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function ActivityHeatmap({
  days,
  maxCount,
}: {
  days: Array<{ date: string; count: number }>
  maxCount: number
}) {
  if (days.length === 0) return <EmptyChart message="Brak historii aktywności." />

  const firstDate = days[0]?.date
  const leading = firstDate
    ? (new Date(`${firstDate}T12:00:00.000Z`).getUTCDay() + 6) % 7
    : 0
  const cells: Array<{ date: string; count: number } | null> = [
    ...Array.from({ length: leading }, () => null),
    ...days,
  ]

  return (
    <div>
      <div
        className="grid w-full gap-1 overflow-x-auto pb-2"
        style={{
          gridAutoFlow: 'column',
          gridTemplateRows: 'repeat(7, 10px)',
          gridAutoColumns: '10px',
        }}
        aria-label="Kalendarz aktywności z ostatnich 365 dni"
      >
        {cells.map((day, index) => {
          if (!day) {
            return <span key={`empty-${index}`} className="size-[10px]" aria-hidden="true" />
          }
          const intensity = maxCount > 0 ? day.count / maxCount : 0
          return (
            <span
              key={day.date}
              title={`${day.date}: ${day.count} scrobble'i`}
              aria-label={`${day.date}: ${day.count} scrobble'i`}
              className="size-[10px] rounded-[3px] bg-primary"
              style={{ opacity: day.count === 0 ? 0.12 : 0.28 + intensity * 0.72 }}
            />
          )
        })}
      </div>
      <div className="mt-2 flex items-center justify-end gap-2 text-[10px] text-muted-foreground">
        <span>Mniej</span>
        {[0.12, 0.3, 0.55, 0.8, 1].map((opacity) => (
          <span
            key={opacity}
            className="size-[10px] rounded-[3px] bg-primary"
            style={{ opacity }}
            aria-hidden="true"
          />
        ))}
        <span>Więcej</span>
      </div>
    </div>
  )
}

export function ListeningPatternChart({
  hours,
  weekdays,
}: {
  hours: Array<{ hour: number; scrobbles: number }>
  weekdays: Array<{ day: string; dayIndex: number; scrobbles: number }>
}) {
  if (hours.every((item) => item.scrobbles === 0)) {
    return <EmptyChart message="Brak scrobble'i do analizy rytmu słuchania." />
  }

  return (
    <div className="grid gap-5">
      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground">Godzina dnia</p>
        <ResponsiveContainer width="100%" height={150}>
          <BarChart data={hours} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
            <XAxis
              dataKey="hour"
              tickFormatter={(value) => String(value).padStart(2, '0')}
              tick={{ fontSize: 9, fill: MUTED }}
              stroke={GRID}
              interval={3}
            />
            <YAxis tick={{ fontSize: 9, fill: MUTED }} stroke={GRID} allowDecimals={false} />
            <Tooltip
              contentStyle={tooltipStyle}
              labelFormatter={(value) => `${String(value).padStart(2, '0')}:00`}
              formatter={(value) => [value, "Scrobble'e"]}
            />
            <Bar dataKey="scrobbles" name="Scrobble'e" fill={ACCENT} radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground">Dzień tygodnia</p>
        <ResponsiveContainer width="100%" height={130}>
          <BarChart data={weekdays} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
            <XAxis dataKey="day" tick={{ fontSize: 10, fill: MUTED }} stroke={GRID} />
            <YAxis tick={{ fontSize: 9, fill: MUTED }} stroke={GRID} allowDecimals={false} />
            <Tooltip contentStyle={tooltipStyle} />
            <Bar dataKey="scrobbles" name="Scrobble'e" fill={BLUE} radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-[200px] items-center justify-center rounded-xl border border-dashed border-border/70 px-4 text-center text-sm text-muted-foreground">
      {message}
    </div>
  )
}
