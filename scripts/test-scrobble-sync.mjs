import { collectRecentScrobbleBatch } from '../lib/scrobbles.ts'

let failures = 0
let checks = 0

function check(label, actual, expected) {
  checks += 1
  const ok = actual === expected
  if (!ok) failures += 1
  console.log(`${ok ? '  ok  ' : 'FAIL  '}${label} (expected ${expected}, got ${actual})`)
}

function track(uts) {
  return {
    name: `Track ${uts}`,
    artist: { name: 'Test Artist' },
    album: { name: 'Test Album' },
    date: { uts: String(uts) },
  }
}

function page(from, count) {
  return Array.from({ length: count }, (_, index) => track(from - index))
}

console.log('\n1  bounded initial import')
const initialPages = [
  page(1000, 200),
  page(800, 200),
  page(600, 200),
  page(400, 200),
  page(200, 200),
]
const initial = await collectRecentScrobbleBatch(
  async (number) => ({ track: initialPages[number - 1] ?? [] }),
  { pageSize: 200, maxPages: 5, knownAfterUts: 0 },
)
check('one batch collects exactly five pages', initial.scrobbles.length, 1000)
check('the page ceiling leaves the scan resumable', initial.exhausted, false)
check('the oldest fetched timestamp is retained as the next cursor anchor', initial.minUts, 1)
check('the newest fetched timestamp is retained', initial.maxUts, 1000)

const withNowPlaying = [
  ...page(500, 199),
  { ...track(501), '@attr': { nowplaying: 'true' } },
]
const nowPlayingBatch = await collectRecentScrobbleBatch(
  async () => ({ track: withNowPlaying }),
  { pageSize: 200, maxPages: 1, knownAfterUts: 0 },
)
check('now-playing is excluded from scrobble data', nowPlayingBatch.scrobbles.length, 199)
check('now-playing does not make a full API page look exhausted', nowPlayingBatch.exhausted, false)

console.log('\n2  incremental scan stops at the previously stored point')
const incrementalPages = [
  page(1000, 200),
  page(800, 200),
  page(600, 200),
]
const incremental = await collectRecentScrobbleBatch(
  async (number) => ({ track: incrementalPages[number - 1] ?? [] }),
  { pageSize: 200, maxPages: 5, knownAfterUts: 650 },
)
check('the stored boundary is detected', incremental.reachedKnownPoint, true)
check('newer rows on the boundary page are retained', incremental.scrobbles.some((row) => row.uts === 651), true)
check('known and older rows are not re-collected', incremental.scrobbles.some((row) => row.uts <= 650), false)

console.log('\n3  historical scan respects its exclusive cursor')
const historicalPages = [page(200, 200), []]
const historical = await collectRecentScrobbleBatch(
  async (number) => ({ track: historicalPages[number - 1] ?? [] }),
  { pageSize: 200, maxPages: 5, beforeUts: 201 },
)
check('historical scan excludes the cursor timestamp', historical.scrobbles.some((row) => row.uts >= 201), false)
check('a short final page marks history complete', historical.exhausted, true)
check('the older timestamp range is retained', historical.minUts, 1)

console.log('\n4  empty API history')
const empty = await collectRecentScrobbleBatch(
  async () => ({ track: [] }),
  { pageSize: 200, maxPages: 5, beforeUts: 1 },
)
check('empty history is considered exhausted', empty.exhausted, true)
check('empty history has no cursor anchor', empty.minUts, null)

console.log(
  failures === 0
    ? `\nAll ${checks} scrobble pagination checks passed.`
    : `\n${failures} of ${checks} scrobble pagination checks failed.`,
)
process.exit(failures === 0 ? 0 : 1)
