import { getZonedDateParts } from '../core/date-utils.ts'
import { normalizeMetadata } from '../core/normalize.ts'
import type { AnalyticsScrobble } from '../core/types.ts'

export type DiversitySnapshot = {
  month: string
  uniqueArtists: number
  shannonEntropy: number
  normalizedDiversity: number
  topFiveShare: number
}

export type MusicalDiversity = {
  totalScrobbles: number
  uniqueArtists: number
  shannonEntropy: number
  normalizedDiversity: number
  topFiveShare: number
  monthly: DiversitySnapshot[]
}

type DiversityOptions = {
  timeZone?: string
}

/**
 * Measures artist-level listening diversity. Entropy is reported in nats;
 * normalizedDiversity scales entropy to 0–100 against the maximum possible
 * entropy for the number of distinct artists in that sample.
 */
export function buildMusicalDiversity(
  input: AnalyticsScrobble[],
  options: DiversityOptions = {},
): MusicalDiversity {
  const timeZone = options.timeZone ?? 'Europe/Warsaw'
  const monthlyCounts = new Map<string, Map<string, number>>()
  const totalCounts = new Map<string, number>()
  let totalScrobbles = 0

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
    const month = getZonedDateParts(scrobble.uts * 1000, timeZone)
    const monthKey = `${month.year}-${String(month.month).padStart(2, '0')}`

    totalCounts.set(key, (totalCounts.get(key) ?? 0) + 1)
    const bucket = monthlyCounts.get(monthKey) ?? new Map<string, number>()
    bucket.set(key, (bucket.get(key) ?? 0) + 1)
    monthlyCounts.set(monthKey, bucket)
    totalScrobbles += 1
  }

  const summarize = (counts: Map<string, number>) => {
    const values = [...counts.values()]
    const plays = values.reduce((sum, count) => sum + count, 0)
    const uniqueArtists = values.length
    if (!plays || !uniqueArtists) {
      return { uniqueArtists: 0, shannonEntropy: 0, normalizedDiversity: 0, topFiveShare: 0 }
    }

    const shannonEntropy = values.reduce((entropy, count) => {
      const probability = count / plays
      return entropy - probability * Math.log(probability)
    }, 0)
    const maxEntropy = uniqueArtists > 1 ? Math.log(uniqueArtists) : 0
    const normalizedDiversity = maxEntropy
      ? Math.round((shannonEntropy / maxEntropy) * 1000) / 10
      : 0
    const topFivePlays = values.sort((a, b) => b - a).slice(0, 5).reduce((sum, count) => sum + count, 0)

    return {
      uniqueArtists,
      shannonEntropy: Math.round(shannonEntropy * 1000) / 1000,
      normalizedDiversity,
      topFiveShare: Math.round((topFivePlays / plays) * 1000) / 10,
    }
  }

  const overall = summarize(totalCounts)
  const monthly = [...monthlyCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, counts]) => ({ month, ...summarize(counts) }))

  return {
    totalScrobbles,
    ...overall,
    monthly,
  }
}
