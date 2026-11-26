/** Canonical input shape shared by all listening analytics builders. */
export type AnalyticsScrobble = {
  artist: string
  album: string | null
  track: string
  uts: number
}

/** Describes how much of the user's Last.fm history is available to analytics. */
export type HistoryCoverage = {
  totalScrobbles: number
  fetchedScrobbles: number
  complete: boolean
}

export type AnalyticsDateRange = {
  from: string
  to: string
}

export type AnalyticsContext = {
  timeZone: string
  now: Date
  coverage: HistoryCoverage
}

export type ZonedDateParts = {
  date: string
  year: number
  month: number
  day: number
  hour: number
  weekday: number
}
