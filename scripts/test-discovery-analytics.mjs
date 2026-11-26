import assert from 'node:assert/strict'

import { buildDiscoveryAnalytics } from '../lib/analytics/builders/discovery.ts'

const uts = (date) => Math.floor(new Date(date).getTime() / 1000)
const history = [
  { artist: 'Artist A', album: null, track: 'First', uts: uts('2026-01-01T12:00:00Z') },
  { artist: 'artist a', album: null, track: 'Again same day', uts: uts('2026-01-01T15:00:00Z') },
  { artist: 'Artist A', album: null, track: 'Returned', uts: uts('2026-01-10T12:00:00Z') },
  { artist: 'Artist B', album: null, track: 'One-off', uts: uts('2026-01-02T12:00:00Z') },
  { artist: 'Artist C', album: null, track: 'Recent', uts: uts('2026-02-20T12:00:00Z') },
  { artist: 'Artist C', album: null, track: 'Recent again', uts: uts('2026-02-21T12:00:00Z') },
]

const result = buildDiscoveryAnalytics(history, {
  now: new Date('2026-03-01T12:00:00Z'),
})

assert.equal(result.totalDiscoveredArtists, 3)
assert.equal(result.eligibleArtists, 2)
assert.equal(result.returnedArtists, 1)
assert.equal(result.conversionRate, 50)
assert.equal(result.returnWindowDays, 30)

const artistA = result.artists.find((artist) => artist.artist === 'Artist A')
const artistB = result.artists.find((artist) => artist.artist === 'Artist B')
const artistC = result.artists.find((artist) => artist.artist === 'Artist C')
assert.equal(artistA.totalScrobbles, 3)
assert.equal(artistA.activeDays, 2)
assert.equal(artistA.returnedWithin30Days, true)
assert.equal(artistB.returnedWithin30Days, false)
assert.equal(artistC.returnedWithin30Days, null)

assert.deepEqual(result.timeline.map((month) => month.month), ['2026-01', '2026-02', '2026-03'])
assert.equal(result.timeline[0].newArtists, 2)
assert.equal(result.timeline[0].conversionRate, 50)
assert.equal(result.timeline[1].newArtists, 1)
assert.equal(result.timeline[1].conversionRate, null)

const empty = buildDiscoveryAnalytics([], { now: new Date('2026-03-01T12:00:00Z') })
assert.equal(empty.totalDiscoveredArtists, 0)
assert.deepEqual(empty.timeline, [])
assert.equal(empty.conversionRate, null)

console.log('Discovery analytics tests passed.')
