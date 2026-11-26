import { dateToOrdinal, getZonedDateParts } from '../core/date-utils.ts'
import { normalizeMetadata } from '../core/normalize.ts'
import type { AnalyticsScrobble, HistoryCoverage } from '../core/types.ts'

const SESSION_GAP_SECONDS = 30 * 60

type RankedItem = { name: string; artist?: string; scrobbles: number; rank: number }

export type AnnualRecap = {
  year: number
  totalScrobbles: number
  uniqueArtists: number
  uniqueAlbums: number
  uniqueTracks: number
  activeDays: number
  averageScrobblesPerActiveDay: number
  topArtists: RankedItem[]
  topAlbums: RankedItem[]
  topTracks: RankedItem[]
  newArtists: Array<{ artist: string; firstScrobbleAt: number; scrobblesInYear: number }>
  artistRankClimbers: Array<{ artist: string; previousRank: number; currentRank: number; positionsGained: number }>
  newArtistEntries: Array<{ artist: string; currentRank: number; scrobbles: number }>
  monthlyActivity: Array<{ month: string; scrobbles: number }>
  mostActiveMonth: string | null
  mostActiveHour: number | null
  mostActiveWeekday: string | null
  longestStreak: { days: number; start: string | null; end: string | null }
  longestSession: { scrobbles: number; durationSeconds: number; start: number | null; end: number | null }
  historyCoverage: HistoryCoverage | null
}

type RecapOptions = {
  timeZone?: string
  topLimit?: number
  historyCoverage?: HistoryCoverage
}

const WEEKDAYS = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Ndz']

function rankItems<T extends { key: string; name: string; artist?: string; scrobbles: number }>(
  counts: Map<string, T>,
  limit: number,
): RankedItem[] {
  return [...counts.values()]
    .sort((a, b) => b.scrobbles - a.scrobbles || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((item, index) => ({
      name: item.name,
      ...(item.artist ? { artist: item.artist } : {}),
      scrobbles: item.scrobbles,
      rank: index + 1,
    }))
}

/** Builds a deterministic year-in-review from the user's complete scrobble history. */
export function buildAnnualRecap(
  input: AnalyticsScrobble[],
  year: number,
  options: RecapOptions = {},
): AnnualRecap {
  if (!Number.isInteger(year) || year < 1970 || year > 9999) {
    throw new RangeError('Recap year must be a four-digit calendar year')
  }
  const timeZone = options.timeZone ?? 'Europe/Warsaw'
  const topLimit = Math.max(1, Math.min(100, Math.floor(options.topLimit ?? 10)))
  const normalized = input
    .filter((item) =>
      item &&
      typeof item.artist === 'string' &&
      typeof item.track === 'string' &&
      Number.isFinite(item.uts) &&
      item.uts > 0
    )
    .slice()
    .sort((a, b) => a.uts - b.uts)

  const artistFirst = new Map<string, { artist: string; uts: number }>()
  const yearly = normalized.filter((item) => {
    const key = normalizeMetadata(item.artist)
    if (!key) return false
    if (!artistFirst.has(key)) artistFirst.set(key, { artist: item.artist, uts: item.uts })
    return getZonedDateParts(item.uts * 1000, timeZone).year === year
  })
  const previousYear = normalized.filter(
    (item) => getZonedDateParts(item.uts * 1000, timeZone).year === year - 1,
  )

  const artistCounts = new Map<string, { key: string; name: string; scrobbles: number }>()
  const previousArtistCounts = new Map<string, { key: string; name: string; scrobbles: number }>()
  const albumCounts = new Map<string, { key: string; name: string; artist: string; scrobbles: number }>()
  const trackCounts = new Map<string, { key: string; name: string; artist: string; scrobbles: number }>()
  const months = new Map<string, number>()
  const days = new Map<string, number>()
  const hours = Array.from({ length: 24 }, () => 0)
  const weekdays = Array.from({ length: 7 }, () => 0)
  const activeArtists = new Set<string>()
  const activeAlbums = new Set<string>()
  const activeTracks = new Set<string>()

  for (const item of yearly) {
    const artist = normalizeMetadata(item.artist)
    const track = normalizeMetadata(item.track)
    if (!artist || !track) continue
    const parts = getZonedDateParts(item.uts * 1000, timeZone)
    const month = `${year}-${String(parts.month).padStart(2, '0')}`
    months.set(month, (months.get(month) ?? 0) + 1)
    days.set(parts.date, (days.get(parts.date) ?? 0) + 1)
    hours[parts.hour] += 1
    weekdays[parts.weekday] += 1
    activeArtists.add(artist)
    activeTracks.add(`${artist}::${track}`)

    const artistItem = artistCounts.get(artist) ?? { key: artist, name: item.artist.trim(), scrobbles: 0 }
    artistItem.scrobbles += 1
    artistCounts.set(artist, artistItem)

    const album = normalizeMetadata(item.album)
    if (album) {
      const key = `${artist}::${album}`
      activeAlbums.add(key)
      const albumItem = albumCounts.get(key) ?? {
        key, name: item.album!.trim(), artist: item.artist.trim(), scrobbles: 0,
      }
      albumItem.scrobbles += 1
      albumCounts.set(key, albumItem)
    }

    const trackKey = `${artist}::${track}`
    const trackItem = trackCounts.get(trackKey) ?? {
      key: trackKey, name: item.track.trim(), artist: item.artist.trim(), scrobbles: 0,
    }
    trackItem.scrobbles += 1
    trackCounts.set(trackKey, trackItem)
  }

  for (const item of previousYear) {
    const key = normalizeMetadata(item.artist)
    if (!key) continue
    const entry = previousArtistCounts.get(key) ?? { key, name: item.artist.trim(), scrobbles: 0 }
    entry.scrobbles += 1
    previousArtistCounts.set(key, entry)
  }

  const currentArtistRanks = [...artistCounts.values()]
    .sort((a, b) => b.scrobbles - a.scrobbles || a.name.localeCompare(b.name))
  const previousArtistRanks = [...previousArtistCounts.values()]
    .sort((a, b) => b.scrobbles - a.scrobbles || a.name.localeCompare(b.name))
  const currentRankByKey = new Map(currentArtistRanks.map((item, index) => [item.key, index + 1]))
  const previousRankByKey = new Map(previousArtistRanks.map((item, index) => [item.key, index + 1]))

  const artistRankClimbers = currentArtistRanks
    .flatMap((item) => {
      const previousRank = previousRankByKey.get(item.key)
      const currentRank = currentRankByKey.get(item.key)!
      return previousRank && previousRank > currentRank
        ? [{ artist: item.name, previousRank, currentRank, positionsGained: previousRank - currentRank }]
        : []
    })
    .sort((a, b) => b.positionsGained - a.positionsGained)
    .slice(0, topLimit)

  const newArtistEntries = currentArtistRanks
    .filter((item) => !previousRankByKey.has(item.key))
    .slice(0, topLimit)
    .map((item) => ({
      artist: item.name,
      currentRank: currentRankByKey.get(item.key)!,
      scrobbles: item.scrobbles,
    }))

  const newArtists = currentArtistRanks
    .flatMap((item) => {
      const first = artistFirst.get(item.key)
      if (!first || getZonedDateParts(first.uts * 1000, timeZone).year !== year) return []
      return [{
        artist: item.name,
        firstScrobbleAt: first.uts,
        scrobblesInYear: item.scrobbles,
      }]
    })
    .sort((a, b) => a.firstScrobbleAt - b.firstScrobbleAt)

  const sortedDays = [...days.keys()].sort()
  let longestStreak = { days: 0, start: null as string | null, end: null as string | null }
  let streakStart = 0
  const ordinals = sortedDays.map(dateToOrdinal)
  for (let index = 0; index < sortedDays.length; index += 1) {
    if (index < sortedDays.length - 1 && ordinals[index + 1] === ordinals[index] + 1) continue
    const length = index - streakStart + 1
    if (length > longestStreak.days) {
      longestStreak = { days: length, start: sortedDays[streakStart], end: sortedDays[index] }
    }
    streakStart = index + 1
  }

  let longestSession = { scrobbles: 0, durationSeconds: 0, start: null as number | null, end: null as number | null }
  let sessionStart = 0
  for (let index = 1; index <= yearly.length; index += 1) {
    if (index < yearly.length && yearly[index].uts - yearly[index - 1].uts <= SESSION_GAP_SECONDS) continue
    const first = yearly[sessionStart]
    const last = yearly[index - 1]
    if (first && last) {
      const count = index - sessionStart
      const durationSeconds = Math.max(0, last.uts - first.uts)
      if (count > longestSession.scrobbles || (count === longestSession.scrobbles && durationSeconds > longestSession.durationSeconds)) {
        longestSession = { scrobbles: count, durationSeconds, start: first.uts, end: last.uts }
      }
    }
    sessionStart = index
  }

  const monthlyActivity = Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${String(index + 1).padStart(2, '0')}`
    return { month, scrobbles: months.get(month) ?? 0 }
  })
  const mostActiveMonth = monthlyActivity.reduce(
    (best, item) => item.scrobbles > best.scrobbles ? item : best,
    { month: '', scrobbles: 0 },
  )
  const maxHour = Math.max(...hours)
  const maxWeekday = Math.max(...weekdays)

  return {
    year,
    totalScrobbles: yearly.length,
    uniqueArtists: activeArtists.size,
    uniqueAlbums: activeAlbums.size,
    uniqueTracks: activeTracks.size,
    activeDays: days.size,
    averageScrobblesPerActiveDay: days.size
      ? Math.round((yearly.length / days.size) * 10) / 10
      : 0,
    topArtists: rankItems(artistCounts, topLimit),
    topAlbums: rankItems(albumCounts, topLimit),
    topTracks: rankItems(trackCounts, topLimit),
    newArtists,
    artistRankClimbers,
    newArtistEntries,
    monthlyActivity,
    mostActiveMonth: mostActiveMonth.scrobbles ? mostActiveMonth.month : null,
    mostActiveHour: yearly.length ? hours.indexOf(maxHour) : null,
    mostActiveWeekday: yearly.length ? WEEKDAYS[weekdays.indexOf(maxWeekday)] : null,
    longestStreak,
    longestSession,
    historyCoverage: options.historyCoverage ?? null,
  }
}
