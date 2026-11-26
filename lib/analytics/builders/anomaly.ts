import { monthKey } from '../core/date-utils.ts'
import { normalizeMetadata } from '../core/normalize.ts'
import type { AnalyticsScrobble } from '../core/types.ts'

export type ListeningAnomaly = {
  month: string
  artist: string
  scrobbles: number
  mean: number
  standardDeviation: number
  zScore: number
}

type AnomalyOptions = {
  timeZone?: string
  minimumMonthlyAverage?: number
}

/**
 * Finds the most unusually high artist count in each month, relative to that
 * artist's own monthly baseline. Missing months between the first and last
 * scrobble are treated as zero-play months.
 */
export function buildListeningAnomalies(
  input: AnalyticsScrobble[],
  options: AnomalyOptions = {},
): ListeningAnomaly[] {
  const timeZone = options.timeZone ?? 'Europe/Warsaw'
  const minimumMonthlyAverage = options.minimumMonthlyAverage ?? 1
  const artists = new Map<string, { artist: string; months: Map<string, number> }>()
  const allMonths = new Set<string>()

  for (const scrobble of input) {
    if (
      !scrobble ||
      typeof scrobble.artist !== 'string' ||
      !scrobble.artist.trim() ||
      !Number.isFinite(scrobble.uts) ||
      scrobble.uts <= 0
    ) continue

    const key = normalizeMetadata(scrobble.artist)
    if (!key) continue
    const month = monthKey(scrobble.uts * 1000, timeZone)
    allMonths.add(month)
    const entry = artists.get(key) ?? { artist: scrobble.artist.trim(), months: new Map<string, number>() }
    entry.months.set(month, (entry.months.get(month) ?? 0) + 1)
    artists.set(key, entry)
  }

  const months = [...allMonths].sort()
  if (months.length < 2) return []

  const baselines = [...artists.values()].flatMap((entry) => {
    const values = months.map((key) => entry.months.get(key) ?? 0)
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    if (mean < minimumMonthlyAverage) return []

    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
    const standardDeviation = Math.sqrt(variance)
    if (standardDeviation === 0) return []

    return [{
      artist: entry.artist,
      counts: entry.months,
      mean,
      standardDeviation,
    }]
  })

  const results: ListeningAnomaly[] = []
  for (const month of months) {
    let best: ListeningAnomaly | null = null

    for (const baseline of baselines) {
      const scrobbles = baseline.counts.get(month) ?? 0
      const zScore = (scrobbles - baseline.mean) / baseline.standardDeviation
      if (zScore <= 0 || (best && zScore <= best.zScore)) continue

      best = {
        month,
        artist: baseline.artist,
        scrobbles,
        mean: Math.round(baseline.mean * 100) / 100,
        standardDeviation: Math.round(baseline.standardDeviation * 100) / 100,
        zScore: Math.round(zScore * 100) / 100,
      }
    }

    if (best) results.push(best)
  }

  return results
}
