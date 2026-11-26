import assert from 'node:assert/strict'

import { buildMusicalDiversity } from '../lib/analytics/builders/diversity.ts'
import { buildEddingtonNumber } from '../lib/analytics/builders/eddington.ts'

const uts = (date) => Math.floor(new Date(date).getTime() / 1000)
const history = [
  { artist: 'A', album: null, track: '1', uts: uts('2026-01-01T12:00:00Z') },
  { artist: 'A', album: null, track: '2', uts: uts('2026-01-01T13:00:00Z') },
  { artist: 'B', album: null, track: '3', uts: uts('2026-01-02T12:00:00Z') },
  { artist: 'C', album: null, track: '4', uts: uts('2026-01-03T12:00:00Z') },
  { artist: 'D', album: null, track: '5', uts: uts('2026-02-01T12:00:00Z') },
]

const diversity = buildMusicalDiversity(history)
assert.equal(diversity.totalScrobbles, 5)
assert.equal(diversity.uniqueArtists, 4)
assert.ok(diversity.shannonEntropy > 0)
assert.ok(diversity.normalizedDiversity > 0 && diversity.normalizedDiversity <= 100)
assert.equal(diversity.topFiveShare, 100)
assert.deepEqual(diversity.monthly.map((item) => item.month), ['2026-01', '2026-02'])
assert.equal(buildMusicalDiversity([]).normalizedDiversity, 0)

const daily = []
for (let day = 1; day <= 5; day += 1) {
  const plays = 6 - day
  for (let play = 0; play < plays; play += 1) {
    daily.push({
      artist: 'Artist',
      album: null,
      track: `Track ${day}-${play}`,
      uts: uts(`2026-01-${String(day).padStart(2, '0')}T12:00:00Z`) + play,
    })
  }
}
const eddington = buildEddingtonNumber(daily)
assert.equal(eddington.value, 3)
assert.equal(eddington.activeDays, 5)
assert.equal(eddington.qualifyingDays, 3)
assert.equal(buildEddingtonNumber([]).value, 0)

console.log('Diversity and Eddington tests passed.')
