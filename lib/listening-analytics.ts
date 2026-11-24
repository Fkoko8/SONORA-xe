export type AnalyticsScrobble = {
  artist: string
  album: string | null
  track: string
  uts: number
}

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

const DAY_MS = 86_400_000
const SESSION_GAP_SECONDS = 30 * 60
const TIME_ZONE = 'Europe/Warsaw'
const WEEKDAYS = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Ndz']
const WARSAW_DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
})

function normalize(value: string | null | undefined) {
  return (value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/\s+/g, ' ')
    .trim()
}

function dateParts(timestampMs: number) {
  const parts = WARSAW_DATE_FORMATTER.formatToParts(new Date(timestampMs))
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    hour: Number(values.hour),
  }
}

function dayOrdinal(day: string) {
  return Math.floor(Date.parse(`${day}T00:00:00.000Z`) / DAY_MS)
}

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
    const artist = normalize(item.artist)
    const album = normalize(item.album)
    const track = normalize(item.track)
    if (artist) artists.add(artist)
    if (artist && album) albums.add(`${artist}::${album}`)
    if (artist && track) tracks.add(`${artist}::${track}`)

    const parts = dateParts(item.uts * 1000)
    dayCounts.set(parts.date, (dayCounts.get(parts.date) ?? 0) + 1)
    if (parts.hour >= 0 && parts.hour < 24) hours[parts.hour].scrobbles += 1

    const weekday = (new Date(`${parts.date}T12:00:00.000Z`).getUTCDay() + 6) % 7
    weekdays[weekday].scrobbles += 1
  }

  const activeDates = [...dayCounts.keys()].sort()
  const activeDays = activeDates.length
  const activeDayOrdinals = activeDates.map(dayOrdinal)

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

  const today = dateParts(now.getTime()).date
  const todayOrdinal = dayOrdinal(today)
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

  const nowDate = dateParts(now.getTime()).date
  const heatmapStart = dayOrdinal(nowDate) - 364
  const heatmap = Array.from({ length: 365 }, (_, index) => {
    const date = new Date((heatmapStart + index) * DAY_MS).toISOString().slice(0, 10)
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
