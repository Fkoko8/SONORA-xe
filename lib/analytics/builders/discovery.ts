import { dateToOrdinal, getZonedDateParts, monthKey, ordinalToDate } from '../core/date-utils.ts'
import { normalizeMetadata } from '../core/normalize.ts'
import type { AnalyticsScrobble, HistoryCoverage } from '../core/types.ts'

const RETURN_WINDOW_DAYS = 30

export type DiscoveredArtist = {
  artist: string
  firstScrobbleAt: number
  firstScrobbleDate: string
  lastScrobbleAt: number
  totalScrobbles: number
  activeDays: number
  returnedWithin30Days: boolean | null
}

export type DiscoveryMonth = {
  month: string
  newArtists: number
  returnedArtists: number
  eligibleArtists: number
  conversionRate: number | null
}

export type DiscoveryAnalytics = {
  artists: DiscoveredArtist[]
  timeline: DiscoveryMonth[]
  totalDiscoveredArtists: number
  eligibleArtists: number
  returnedArtists: number
  conversionRate: number | null
  returnWindowDays: number
  historyCoverage: HistoryCoverage | null
}

type DiscoveryOptions = {
  timeZone?: string
  now?: Date
  historyCoverage?: HistoryCoverage
}

/**
 * Finds each artist's first appearance in the supplied history and measures
 * whether they were played again on a later calendar day within 30 days.
 *
 * Discoveries less than 30 days old are excluded from the conversion-rate
 * denominator (returnedWithin30Days = null), so recent artists are not
 * incorrectly counted as failed discoveries.
 */
export function buildDiscoveryAnalytics(
  input: AnalyticsScrobble[],
  options: DiscoveryOptions = {},
): DiscoveryAnalytics {
  const timeZone = options.timeZone ?? 'Europe/Warsaw'
  const now = options.now ?? new Date()
  const nowDate = getZonedDateParts(now, timeZone).date
  const nowOrdinal = dateToOrdinal(nowDate)

  const grouped = new Map<string, {
    artist: string
    firstScrobbleAt: number
    firstScrobbleDate: string
    lastScrobbleAt: number
    totalScrobbles: number
    activeDates: Set<string>
    returnDate: string | null
  }>()

  const scrobbles = input
    .filter((item) =>
      item &&
      typeof item.artist === 'string' &&
      item.artist.trim().length > 0 &&
      typeof item.track === 'string' &&
      Number.isFinite(item.uts) &&
      item.uts > 0
    )
    .slice()
    .sort((a, b) => a.uts - b.uts)

  for (const scrobble of scrobbles) {
    const key = normalizeMetadata(scrobble.artist)
    if (!key) continue

    const date = getZonedDateParts(scrobble.uts * 1000, timeZone).date
    let artist = grouped.get(key)
    if (!artist) {
      artist = {
        artist: scrobble.artist.trim(),
        firstScrobbleAt: scrobble.uts,
        firstScrobbleDate: date,
        lastScrobbleAt: scrobble.uts,
        totalScrobbles: 0,
        activeDates: new Set<string>(),
        returnDate: null,
      }
      grouped.set(key, artist)
    }

    artist.totalScrobbles += 1
    artist.lastScrobbleAt = scrobble.uts
    artist.activeDates.add(date)

    if (
      artist.returnDate === null &&
      date !== artist.firstScrobbleDate &&
      dateToOrdinal(date) - dateToOrdinal(artist.firstScrobbleDate) <= RETURN_WINDOW_DAYS
    ) {
      artist.returnDate = date
    }
  }

  const artists: DiscoveredArtist[] = [...grouped.values()]
    .map((artist) => {
      const ageInDays = nowOrdinal - dateToOrdinal(artist.firstScrobbleDate)
      const eligible = ageInDays >= RETURN_WINDOW_DAYS
      return {
        artist: artist.artist,
        firstScrobbleAt: artist.firstScrobbleAt,
        firstScrobbleDate: artist.firstScrobbleDate,
        lastScrobbleAt: artist.lastScrobbleAt,
        totalScrobbles: artist.totalScrobbles,
        activeDays: artist.activeDates.size,
        returnedWithin30Days: eligible ? artist.returnDate !== null : null,
      }
    })
    .sort((a, b) => a.firstScrobbleAt - b.firstScrobbleAt)

  const firstMonth = artists.length
    ? monthKey(dateToOrdinal(artists[0].firstScrobbleDate) * 86_400_000, timeZone)
    : null
  const currentMonth = monthKey(now, timeZone)
  const monthKeys: string[] = []

  if (firstMonth) {
    const [startYear, startMonth] = firstMonth.split('-').map(Number)
    const [endYear, endMonth] = currentMonth.split('-').map(Number)
    let year = startYear
    let month = startMonth
    while (year < endYear || (year === endYear && month <= endMonth)) {
      monthKeys.push(`${year}-${String(month).padStart(2, '0')}`)
      month += 1
      if (month > 12) {
        month = 1
        year += 1
      }
    }
  }

  const monthBuckets = new Map<string, DiscoveryMonth>(
    monthKeys.map((month) => [month, {
      month,
      newArtists: 0,
      returnedArtists: 0,
      eligibleArtists: 0,
      conversionRate: null,
    }]),
  )

  for (const artist of artists) {
    const month = artist.firstScrobbleDate.slice(0, 7)
    const bucket = monthBuckets.get(month)
    if (!bucket) continue
    bucket.newArtists += 1
    if (artist.returnedWithin30Days !== null) {
      bucket.eligibleArtists += 1
      if (artist.returnedWithin30Days) bucket.returnedArtists += 1
    }
  }

  const timeline = [...monthBuckets.values()].map((bucket) => ({
    ...bucket,
    conversionRate: bucket.eligibleArtists
      ? Math.round((bucket.returnedArtists / bucket.eligibleArtists) * 1000) / 10
      : null,
  }))

  const eligibleArtists = artists.filter((artist) => artist.returnedWithin30Days !== null)
  const returnedArtists = eligibleArtists.filter((artist) => artist.returnedWithin30Days).length

  return {
    artists,
    timeline,
    totalDiscoveredArtists: artists.length,
    eligibleArtists: eligibleArtists.length,
    returnedArtists,
    conversionRate: eligibleArtists.length
      ? Math.round((returnedArtists / eligibleArtists.length) * 1000) / 10
      : null,
    returnWindowDays: RETURN_WINDOW_DAYS,
    historyCoverage: options.historyCoverage ?? null,
  }
}
