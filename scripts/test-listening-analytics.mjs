import assert from 'node:assert/strict'

import { buildListeningAnalytics } from '../lib/listening-analytics.ts'

const timestamp = (value) => Math.floor(new Date(value).getTime() / 1000)
const scrobbles = [
  { artist: 'Artist A', album: 'Album 1', track: 'Track 1', uts: timestamp('2025-01-01T22:00:00Z') },
  { artist: 'Artist A', album: 'Album 1', track: 'Track 2', uts: timestamp('2025-01-01T22:05:00Z') },
  { artist: 'Artist B', album: 'Album 2', track: 'Track 3', uts: timestamp('2025-01-02T22:00:00Z') },
  { artist: 'Artist B', album: 'Album 2', track: 'Track 4', uts: timestamp('2025-01-03T22:00:00Z') },
]

const result = buildListeningAnalytics(
  scrobbles,
  new Date('2025-01-04T12:00:00+01:00'),
)

assert.equal(result.uniqueArtists, 2)
assert.equal(result.uniqueAlbums, 2)
assert.equal(result.uniqueTracks, 4)
assert.equal(result.activeDays, 3)
assert.equal(result.averageScrobblesPerActiveDay, 1.3)
assert.equal(result.longestStreak.days, 3)
assert.equal(result.longestStreak.start, '2025-01-01')
assert.equal(result.longestStreak.end, '2025-01-03')
assert.equal(result.currentStreak.days, 3)
assert.equal(result.mostActiveHour, 23)
assert.equal(result.mostActiveWeekday, 'Śr')
assert.equal(result.sessions.count, 3)
assert.equal(result.sessions.longestScrobbles, 2)
assert.equal(result.heatmap.length, 365)
assert.equal(result.heatmapMax, 2)

const empty = buildListeningAnalytics([], new Date('2025-01-04T12:00:00+01:00'))
assert.equal(empty.activeDays, 0)
assert.equal(empty.longestStreak.days, 0)
assert.equal(empty.currentStreak.days, 0)
assert.equal(empty.sessions.count, 0)
assert.equal(empty.mostActiveHour, null)
assert.equal(empty.mostActiveWeekday, null)
assert.equal(empty.heatmap.length, 365)

console.log('Listening analytics tests passed.')
