import { dateToOrdinal, getZonedDateParts, ordinalToDate } from './analytics/core/date-utils.ts'
import { normalizeMetadata } from './analytics/core/normalize.ts'
import type { AnalyticsScrobble } from './analytics/core/types.ts'

export type { AnalyticsScrobble } from './analytics/core/types.ts'

export type ActivityDay = {
  date: string
  count: number
}

export type ListeningStreak = {
  days: number
  start: string | null
  end: string | null
}

export type ListeningAnalytics = {
  uniqueArtists: number
  uniqueAlbums: number
  uniqueTracks: number
  activeDays: number
  averageScrobblesPerActiveDay: number
  firstScrobbleAt: number | null
  lastScrobbleAt: number | null
  longestStreak: ListeningStreak
  currentStreak: ListeningStreak
  mostActiveHour: number | null
  mostActiveWeekday: string | null
  hourlyDistribution: Array<{ hour: number; scrobbles: number }>
  weekdayDistribution: Array<{ day: string; dayIndex: number; scrobbles: number }>
  heatmap: ActivityDay[]
  heatmapMax: number
  sessions: {
    count: number
    averageScrobbles: number
    longestScrobbles: number
    longestDurationMs: number
    longestStart: number | null
    longestEnd: number | null
  }
}

const SESSION_GAP_SECONDS = 30 * 60
const TIME_ZONE = 'Europe/Warsaw'
const WEEKDAYS = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Ndz']

function emptyStreak(): ListeningStreak {
  return { days: 0, start: null, end: null }
}

/**
 * Calculates Last.fm-style listening insights from timestamped scrobbles.
 * Calendar buckets use Europe/Warsaw so the day and hour views match the
 * primary audience's local listening time instead of the Vercel server's UTC.
 */
export function buildListeningAnalytics(
  input: AnalyticsScrobble[],
  now = new Date(),
): ListeningAnalytics {
  const scrobbles = input
    .filter((item) =>
      item &&
      typeof item.artist === 'string' &&
      typeof item.track === 'string' &&
      Number.isFinite(item.uts) &&
      item.uts > 0
    )
    .slice()
    .sort((a, b) => a.uts - b.uts)

  const artists = new Set<string>()
  const albums = new Set<string>()
  const tracks = new Set<string>()
  const dayCounts = new Map<string, number>()
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, scrobbles: 0 }))
  const weekdays = WEEKDAYS.map((day, dayIndex) => ({ day, dayIndex, scrobbles: 0 }))

  for (const item of scrobbles) {
    const artist = normalizeMetadata(item.artist)
    const album = normalizeMetadata(item.album)
    const track = normalizeMetadata(item.track)
    if (artist) artists.add(artist)
    if (artist && album) albums.add(`${artist}::${album}`)
    if (artist && track) tracks.add(`${artist}::${track}`)

    const parts = getZonedDateParts(item.uts * 1000, TIME_ZONE)
    dayCounts.set(parts.date, (dayCounts.get(parts.date) ?? 0) + 1)
    if (parts.hour >= 0 && parts.hour < 24) hours[parts.hour].scrobbles += 1

    weekdays[parts.weekday].scrobbles += 1
  }

  const activeDates = [...dayCounts.keys()].sort()
  const activeDays = activeDates.length
  const activeDayOrdinals = activeDates.map(dateToOrdinal)

  let longestStreak = emptyStreak()
  let runStart = 0
  for (let index = 0; index < activeDates.length; index += 1) {
    const isRunEnd =
      index === activeDates.length - 1 ||
      activeDayOrdinals[index + 1] !== activeDayOrdinals[index] + 1

    if (isRunEnd) {
      const length = index - runStart + 1
      if (length > longestStreak.days) {
        longestStreak = {
          days: length,
          start: activeDates[runStart],
          end: activeDates[index],
        }
      }
      runStart = index + 1
    }
  }

  const today = getZonedDateParts(now, TIME_ZONE).date
  const todayOrdinal = dateToOrdinal(today)
  const lastOrdinal = activeDayOrdinals.at(-1)
  let currentStreak = emptyStreak()

  if (lastOrdinal !== undefined && todayOrdinal - lastOrdinal <= 1) {
    let startIndex = activeDates.length - 1
    while (
      startIndex > 0 &&
      activeDayOrdinals[startIndex] - activeDayOrdinals[startIndex - 1] === 1
    ) {
      startIndex -= 1
    }
    currentStreak = {
      days: activeDates.length - startIndex,
      start: activeDates[startIndex],
      end: activeDates.at(-1) ?? null,
    }
  }

  const sessionSizes: number[] = []
  let sessionStart = 0
  let longestSession = {
    scrobbles: 0,
    durationMs: 0,
    start: null as number | null,
    end: null as number | null,
  }

  for (let index = 1; index <= scrobbles.length; index += 1) {
    const sessionEnded =
      index === scrobbles.length ||
      scrobbles[index].uts - scrobbles[index - 1].uts > SESSION_GAP_SECONDS

    if (!sessionEnded) continue

    const first = scrobbles[sessionStart]
    const last = scrobbles[index - 1]
    const count = index - sessionStart
    const durationMs = Math.max(0, (last.uts - first.uts) * 1000)
    sessionSizes.push(count)

    if (
      count > longestSession.scrobbles ||
      (count === longestSession.scrobbles && durationMs > longestSession.durationMs)
    ) {
      longestSession = {
        scrobbles: count,
        durationMs,
        start: first.uts,
        end: last.uts,
      }
    }
    sessionStart = index
  }

  const nowDate = getZonedDateParts(now, TIME_ZONE).date
  const heatmapStart = dateToOrdinal(nowDate) - 364
  const heatmap = Array.from({ length: 365 }, (_, index) => {
    const date = ordinalToDate(heatmapStart + index)
    return { date, count: dayCounts.get(date) ?? 0 }
  })

  const mostActiveHour = hours.reduce((best, item) =>
    item.scrobbles > (hours[best]?.scrobbles ?? 0) ? item.hour : best, 0)
  const mostActiveWeekdayIndex = weekdays.reduce((best, item) =>
    item.scrobbles > (weekdays[best]?.scrobbles ?? 0) ? item.dayIndex : best, 0)
  const mostActiveWeekday = weekdays[mostActiveWeekdayIndex]?.day ?? null

  return {
    uniqueArtists: artists.size,
    uniqueAlbums: albums.size,
    uniqueTracks: tracks.size,
    activeDays,
    averageScrobblesPerActiveDay: activeDays
      ? Math.round((scrobbles.length / activeDays) * 10) / 10
      : 0,
    firstScrobbleAt: scrobbles[0]?.uts ?? null,
    lastScrobbleAt: scrobbles.at(-1)?.uts ?? null,
    longestStreak,
    currentStreak,
    mostActiveHour: scrobbles.length ? mostActiveHour : null,
    mostActiveWeekday: scrobbles.length ? mostActiveWeekday : null,
    hourlyDistribution: hours,
    weekdayDistribution: weekdays,
    heatmap,
    heatmapMax: Math.max(0, ...heatmap.map((day) => day.count)),
    sessions: {
      count: sessionSizes.length,
      averageScrobbles: sessionSizes.length
        ? Math.round((scrobbles.length / sessionSizes.length) * 10) / 10
        : 0,
      longestScrobbles: longestSession.scrobbles,
      longestDurationMs: longestSession.durationMs,
      longestStart: longestSession.start,
      longestEnd: longestSession.end,
    },
  }
}
