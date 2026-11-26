import assert from 'node:assert/strict'

import { buildListeningPunchcard } from '../lib/analytics/builders/punchcard.ts'
import { buildListeningAnomalies } from '../lib/analytics/builders/anomaly.ts'

const uts = (date) => Math.floor(new Date(date).getTime() / 1000)
const punchcard = buildListeningPunchcard([
  { artist: 'A', album: null, track: '1', uts: uts('2026-01-05T22:30:00Z') },
  { artist: 'A', album: null, track: '2', uts: uts('2026-01-05T22:40:00Z') },
  { artist: 'B', album: null, track: '3', uts: uts('2026-01-06T10:00:00Z') },
])
assert.equal(punchcard.totalScrobbles, 3)
assert.equal(punchcard.cells.length, 168)
assert.equal(punchcard.cells.find((cell) => cell.weekday === 0 && cell.hour === 23).scrobbles, 2)
assert.equal(punchcard.peak.weekday, 0)
assert.equal(punchcard.peak.hour, 23)
assert.equal(buildListeningPunchcard([]).peak, null)

const anomalyHistory = []
const add = (artist, month, count) => {
  for (let i = 0; i < count; i += 1) {
    anomalyHistory.push({
      artist,
      album: null,
      track: `${artist}-${month}-${i}`,
      uts: uts(`${month}-15T12:00:00Z`) + i,
    })
  }
}
add('Artist A', '2026-01', 2)
add('Artist A', '2026-02', 2)
add('Artist A', '2026-03', 20)
add('Artist B', '2026-01', 3)
add('Artist B', '2026-02', 3)
add('Artist B', '2026-03', 3)

const anomalies = buildListeningAnomalies(anomalyHistory, { minimumMonthlyAverage: 1 })
assert.equal(anomalies.length, 1)
assert.equal(anomalies[0].month, '2026-03')
assert.equal(anomalies[0].artist, 'Artist A')
assert.ok(anomalies[0].zScore > 0)
assert.deepEqual(buildListeningAnomalies([]), [])

console.log('Punchcard and anomaly tests passed.')
