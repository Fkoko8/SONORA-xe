import assert from 'node:assert/strict'

import { buildAnnualRecap } from '../lib/analytics/builders/recap.ts'

const uts = (date) => Math.floor(new Date(date).getTime() / 1000)
const history = [
  { artist: 'Artist A', album: 'Album A', track: 'Track A1', uts: uts('2025-01-02T12:00:00Z') },
  { artist: 'Artist B', album: 'Album B', track: 'Track B1', uts: uts('2025-01-03T12:00:00Z') },
  { artist: 'Artist B', album: 'Album B', track: 'Track B2', uts: uts('2025-01-03T12:05:00Z') },
  { artist: 'Artist A', album: 'Album A', track: 'Track A1', uts: uts('2026-01-02T12:00:00Z') },
  { artist: 'Artist A', album: 'Album A', track: 'Track A2', uts: uts('2026-01-02T12:05:00Z') },
  { artist: 'Artist A', album: 'Album A', track: 'Track A3', uts: uts('2026-01-03T12:00:00Z') },
  { artist: 'Artist C', album: null, track: 'Track C1', uts: uts('2026-02-01T12:00:00Z') },
]

const recap = buildAnnualRecap(history, 2026)
assert.equal(recap.year, 2026)
assert.equal(recap.totalScrobbles, 4)
assert.equal(recap.uniqueArtists, 2)
assert.equal(recap.uniqueAlbums, 1)
assert.equal(recap.uniqueTracks, 4)
assert.equal(recap.activeDays, 3)
assert.equal(recap.topArtists[0].name, 'Artist A')
assert.equal(recap.topArtists[0].scrobbles, 3)
assert.equal(recap.newArtists.length, 1)
assert.equal(recap.newArtists[0].artist, 'Artist C')
assert.equal(recap.artistRankClimbers[0].artist, 'Artist A')
assert.equal(recap.artistRankClimbers[0].positionsGained, 1)
assert.equal(recap.newArtistEntries[0].artist, 'Artist C')
assert.equal(recap.monthlyActivity.length, 12)
assert.equal(recap.monthlyActivity[0].scrobbles, 3)
assert.equal(recap.monthlyActivity[1].scrobbles, 1)
assert.equal(recap.longestStreak.days, 2)
assert.equal(recap.longestSession.scrobbles, 2)

const empty = buildAnnualRecap([], 2026)
assert.equal(empty.totalScrobbles, 0)
assert.equal(empty.mostActiveMonth, null)
assert.equal(empty.mostActiveHour, null)
assert.equal(empty.longestStreak.days, 0)
assert.throws(() => buildAnnualRecap([], 12000), RangeError)

console.log('Annual recap tests passed.')
