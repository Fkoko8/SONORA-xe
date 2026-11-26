import { getZonedDateParts } from '../core/date-utils.ts'
import type { AnalyticsScrobble } from '../core/types.ts'

export type PunchcardCell = {
  weekday: number
  hour: number
  scrobbles: number
}

export type ListeningPunchcard = {
  totalScrobbles: number
  cells: PunchcardCell[]
  peak: PunchcardCell | null
}

/** Counts listening activity by local weekday (Monday=0) and hour (0–23). */
export function buildListeningPunchcard(
  input: AnalyticsScrobble[],
  timeZone = 'Europe/Warsaw',
): ListeningPunchcard {
  const counts = new Map<string, number>()
  let totalScrobbles = 0

  for (const scrobble of input) {
    if (!scrobble || !Number.isFinite(scrobble.uts) || scrobble.uts <= 0) continue
    const parts = getZonedDateParts(scrobble.uts * 1000, timeZone)
    const key = `${parts.weekday}:${parts.hour}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
    totalScrobbles += 1
  }

  const cells = Array.from({ length: 7 * 24 }, (_, index) => {
    const weekday = Math.floor(index / 24)
    const hour = index % 24
    return { weekday, hour, scrobbles: counts.get(`${weekday}:${hour}`) ?? 0 }
  })
  const peak = totalScrobbles
    ? cells.reduce((best, cell) => cell.scrobbles > best.scrobbles ? cell : best, cells[0])
    : null

  return { totalScrobbles, cells, peak }
}
