import { dateToOrdinal, getZonedDateParts } from '../core/date-utils.ts'
import type { AnalyticsScrobble } from '../core/types.ts'

export type EddingtonNumber = {
  value: number
  activeDays: number
  qualifyingDays: number
  dailyScrobbles: Array<{ date: string; scrobbles: number }>
}

/**
 * Music Eddington number: the largest E for which at least E distinct
 * calendar days each contain E or more scrobbles.
 */
export function buildEddingtonNumber(
  input: AnalyticsScrobble[],
  timeZone = 'Europe/Warsaw',
): EddingtonNumber {
  const counts = new Map<string, number>()

  for (const scrobble of input) {
    if (!scrobble || typeof scrobble.artist !== 'string' || !scrobble.artist.trim() || !Number.isFinite(scrobble.uts) || scrobble.uts <= 0) continue
    const date = getZonedDateParts(scrobble.uts * 1000, timeZone).date
    counts.set(date, (counts.get(date) ?? 0) + 1)
  }

  const dailyScrobbles = [...counts.entries()]
    .map(([date, scrobbles]) => ({ date, scrobbles }))
    .sort((a, b) => dateToOrdinal(a.date) - dateToOrdinal(b.date))
  const descendingCounts = dailyScrobbles
    .map((day) => day.scrobbles)
    .sort((a, b) => b - a)

  let value = 0
  for (let index = 0; index < descendingCounts.length; index += 1) {
    const candidate = index + 1
    if (descendingCounts[index] >= candidate) value = candidate
    else break
  }

  return {
    value,
    activeDays: dailyScrobbles.length,
    qualifyingDays: dailyScrobbles.filter((day) => day.scrobbles >= value && value > 0).length,
    dailyScrobbles,
  }
}
