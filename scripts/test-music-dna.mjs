import assert from 'node:assert/strict'
import { buildMusicDna } from '../lib/analytics/builders/music-dna.ts'

const uts = (value) => Math.floor(new Date(value).getTime() / 1000)
const history = [
  { artist: 'Rock Band', album: 'First', track: 'A', uts: uts('2026-01-02T20:00:00Z') },
  { artist: 'Rock Band', album: 'First', track: 'A', uts: uts('2026-01-02T20:04:00Z') },
  { artist: 'Rap Artist', album: 'Mixtape', track: 'B', uts: uts('2026-01-03T21:00:00Z') },
  { artist: 'Jazz Artist', album: 'Blue', track: 'C', uts: uts('2026-01-04T09:00:00Z') },
  { artist: 'Rock Band', album: 'First', track: 'D', uts: uts('2026-01-05T22:00:00Z') },
]
const tags = [
  { artist: 'Rock Band', tags: [{ name: 'alternative rock', count: 100 }, { name: 'indie', count: 40 }] },
  { artist: 'Rap Artist', tags: [{ name: 'hip-hop', count: 90 }, { name: 'rap', count: 70 }] },
  { artist: 'Jazz Artist', tags: [{ name: 'jazz', count: 80 }] },
]
const years = new Map([
  ['rock band::first', 1994],
  ['rap artist::mixtape', 2018],
  ['jazz artist::blue', 1965],
])

const dna = buildMusicDna(history, tags, years, new Date('2026-01-06T12:00:00Z'))
assert.equal(dna.totalScrobbles, 5)
assert.equal(dna.tagCoverage.artistsCovered, 3)
assert.equal(dna.tagCoverage.coveragePercent, 100)
assert.ok(dna.genres.some((item) => item.genre === 'Rock'))
assert.ok(dna.genres.some((item) => item.genre === 'Hip-hop / Rap'))
assert.ok(dna.eras.some((item) => item.decade === '1990s'))
assert.equal(dna.artistConcentration.topArtistShare, 60)
assert.equal(dna.listeningClock.peakHour, 21)
assert.equal(dna.periodComparison.find((item) => item.key === 'all')?.currentScrobbles, 5)
assert.ok(dna.sessionAnalytics.count >= 1)
assert.ok(dna.insights.length > 0)

const empty = buildMusicDna([], [], new Map(), new Date('2026-01-06T12:00:00Z'))
assert.equal(empty.totalScrobbles, 0)
assert.equal(empty.listeningClock.peakHour, null)
assert.equal(empty.periodComparison[0].currentScrobbles, 0)

console.log('Music DNA analytics tests passed.')
