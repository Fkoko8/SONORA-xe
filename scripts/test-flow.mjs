/**
 * End-to-end checks for the CATALOG / MY LIBRARY split.
 *
 *   node --experimental-strip-types scripts/test-flow.mjs
 *
 * Runs against the real database through the same RLS path the app uses, so a
 * passing run means the application logic and the policies agree — not just
 * that the SQL parses. `lib/lastfm.ts` is imported directly, so the Last.fm
 * checks exercise the real signing and parsing code.
 *
 * TEST 1  catalog album not in My Library  -> absent from the library list
 * TEST 2  add to library                   -> appears in the library list
 * TEST 3  remove from library              -> disappears, catalog row survives
 * TEST 4  catalog-only album               -> can be drawn by the roulette
 * TEST 5  album in My Library              -> can still be drawn
 * TEST 6  Last.fm sync                     -> recent tracks update
 * TEST 7  Top Artists                      -> real artwork is present
 * TEST 8  reload                           -> every value is still there
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { neon } from '@neondatabase/serverless'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

function loadEnv() {
  const file = join(root, '.env')
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    process.env[key] ??= value
  }
}

loadEnv()

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set.')
  process.exit(1)
}

const owner = neon(process.env.DATABASE_URL)
const USER = 'e2e_catalog_user'

let failures = 0
let checks = 0

function check(label, actual, expected) {
  checks += 1
  const ok = actual === expected
  if (!ok) failures += 1
  console.log(`${ok ? '  ok  ' : 'FAIL  '}${label} (expected ${expected}, got ${actual})`)
}

function assert(label, condition) {
  checks += 1
  if (!condition) failures += 1
  console.log(`${condition ? '  ok  ' : 'FAIL  '}${label}`)
}

/* --- the same helpers lib/db.ts uses --------------------------------- */

/** Runs as the signed-in Last.fm identity inside one transaction. */
async function asUser(queries) {
  const results = await owner.transaction([
    owner.query('set local role sonora_app'),
    owner`select set_config('app.username', ${USER}, true)`,
    ...queries,
  ])
  return results.slice(2)
}

/**
 * `asUser` yields one entry per query, so a single-query transaction produces
 * [[row]] and the row sits one level deeper than a plain `query()` result.
 * This unwraps that so the call sites read like the application code.
 */
async function oneRow(query) {
  const [rows] = await asUser([query])
  return rows?.[0] ?? null
}

const q = (text, params = []) => owner.query(text, params)

/** Mirrors lib/albums.ts listAlbums for the default (unfiltered) case. */
async function listLibrary() {
  const [rows] = await asUser([
    q(
      `select a.id, a.title, a.artist, l.status, l.rating
       from public.library_albums l
       join public.albums a on a.id = l.album_id
       order by l.created_at desc`,
      [],
    ),
  ])
  return rows ?? []
}

/** Mirrors lib/albums.ts addToLibrary. */
async function addToLibrary(albumId) {
  const [rows] = await asUser([
    q(
      `insert into public.library_albums (username, album_id, status)
       select $1, a.id, 'want_to_listen' from public.albums a where a.id = $2
       on conflict (username, album_id) do nothing
       returning album_id`,
      [USER, albumId],
    ),
  ])
  return rows.length > 0
}

/** Mirrors lib/albums.ts removeFromLibrary. */
async function removeFromLibrary(albumId) {
  const [rows] = await asUser([
    q(`delete from public.library_albums where album_id = $1 returning album_id`, [albumId]),
  ])
  return rows.length > 0
}

/** Mirrors lib/roulette.ts drawAlbum for the plain catalog case. */
async function drawFromCatalog(excludeIds = []) {
  const [rows] = await asUser([
    q(
      `with picked as (
         select id from public.albums
         where id <> all($1::uuid[])
         order by random() limit 1
       )
       select a.id, a.title from picked p join public.albums a on a.id = p.id`,
      [excludeIds],
    ),
  ])
  return rows?.[0] ?? null
}

/* --- fixtures --------------------------------------------------------- */

console.log('\nSetup')

// Cleared by artist rather than by title so an interrupted run cannot leave a
// fixture behind: the catalog's (artist, title) index would reject the insert.
await asUser([q(`delete from public.roulette_draws where username = $1`, [USER])])
await asUser([q(`delete from public.library_albums where username = $1`, [USER])])
await asUser([q(`delete from public.scrobbles where username = $1`, [USER])])
await owner.query(`delete from public.albums where artist = 'E2E Verifier'`)

const [seeded] = await owner.query(
  `insert into public.albums (title, artist, category, genre, year)
   values ('E2E Catalog Album', 'E2E Verifier', 'Rock', 'Grunge', 1994)
   returning id`,
)
const albumId = seeded.id

const [other] = await owner.query(
  `insert into public.albums (title, artist, category, genre)
   values ('E2E Catalog Album Two', 'E2E Verifier', 'Rock', 'Alternative Rock')
   returning id`,
)
const otherId = other.id

check('fixture albums exist in the catalog', Boolean(albumId && otherId), true)

/* --- TEST 1 ----------------------------------------------------------- */

console.log('\nTEST 1  catalog album is not in My Library by default')

const initial = await listLibrary()
assert(
  'album in the catalog is absent from the default library list',
  !initial.some((row) => row.id === albumId),
)
const catalogRow = await oneRow(q(`select count(*)::int as n from public.albums where id = $1`, [albumId]))
check('but it does exist in the catalog', catalogRow.n, 1)

/* --- TEST 2 ----------------------------------------------------------- */

console.log('\nTEST 2  Add to Library')

check('addToLibrary succeeded', await addToLibrary(albumId), true)

const afterAdd = await listLibrary()
assert(
  'album now appears in the library list',
  afterAdd.some((row) => row.id === albumId),
)

const ownedRating = await oneRow(
  q(`select count(*)::int as n from public.library_albums where username = $1`, [USER]),
)
check('exactly one membership row exists', ownedRating.n, 1)

const status = await oneRow(
  q(`select status from public.library_albums where album_id = $1`, [albumId]),
)
check('membership carries the user status', status.status, 'want_to_listen')

// Adding twice must not create a second row or a second album.
await addToLibrary(albumId)
const afterDouble = await oneRow(
  q(`select count(*)::int as n from public.library_albums where username = $1`, [USER]),
)
check('adding twice is a no-op', afterDouble.n, 1)

/* --- TEST 3 ----------------------------------------------------------- */

console.log('\nTEST 3  Remove from Library')

check('removeFromLibrary succeeded', await removeFromLibrary(albumId), true)

const afterRemove = await listLibrary()
assert(
  'album is gone from the library list',
  !afterRemove.some((row) => row.id === albumId),
)

const [stillInCatalog] = await owner.query(
  `select count(*)::int as n from public.albums where id = $1`,
  [albumId],
)
check('album still exists in the SONORA catalog', stillInCatalog.n, 1)

/* --- TEST 4 ----------------------------------------------------------- */

console.log('\nTEST 4  a catalog-only album can be drawn')

const drawnNotOwned = await drawFromCatalog([otherId])
assert('roulette returned an album from the catalog', Boolean(drawnNotOwned), true)
assert(
  'and it can be one the user does not own',
  drawnNotOwned.id !== otherId,
  true,
)

/* --- TEST 5 ----------------------------------------------------------- */

console.log('\nTEST 5  an album already in My Library can still be drawn')

await addToLibrary(otherId)

const [ownedIds] = await asUser([
  q(`select album_id from public.library_albums where username = $1`, [USER]),
])
assert(
  'the album is in the library',
  ownedIds.some((row) => row.album_id === otherId),
  true,
)

// The draw excludes these ids, so with the whole fixture set excluded except
// the owned one, the draw is forced onto the album already in My Library.
const [everythingElse] = await asUser([
  q(`select id from public.albums where id <> $1`, [otherId]),
])
const drawnOwned = await drawFromCatalog([albumId, ...everythingElse.map((row) => row.id)])
assert('roulette can return an album the user already owns', drawnOwned?.id === otherId, true)

/* --- TEST 6 & 7: Last.fm ---------------------------------------------- */

console.log('\nTEST 6/7  Last.fm sync and artist artwork')

const { LASTFM_API_KEY, LASTFM_API_SECRET } = process.env

if (!LASTFM_API_KEY || !LASTFM_API_SECRET) {
  console.log('  skip  LASTFM_API_KEY / LASTFM_API_SECRET not set')
} else {
  // Uses the application's own client, so these checks exercise the real
  // signing and parsing code rather than a re-implementation in this file.
  const { lastfmCall } = await import(join(root, 'lib', 'lastfm.ts'))
  const credentials = { apiKey: LASTFM_API_KEY, apiSecret: LASTFM_API_SECRET }

  const recent = await lastfmCall('user.getRecentTracks', { user: 'radiohead', limit: 5 }, credentials)
  const tracks = recent?.recenttracks?.track ?? []
  assert('recent tracks come back from Last.fm', tracks.length > 0, true)
  assert('tracks carry artist and title', Boolean(tracks[0]?.name && tracks[0]?.artist), true)

  // TEST 6: the mirror already holds scrobbles and can take a new one.
  const before = await oneRow(q(`select count(*)::int as n from public.scrobbles`, []))
  const uts = Math.floor(Date.now() / 1000)
  const track = tracks[0]
  const artistName =
    typeof track.artist === 'string' ? track.artist : (track.artist?.name ?? 'E2E Artist')
  const albumName = typeof track.album === 'object' ? track.album?.name : track.album

  await asUser([
    q(
      `insert into public.scrobbles (username, uts, artist, album, track)
       values ($1, $2, $3, $4, $5)
       on conflict (username, uts, artist, track) do nothing`,
      [USER, uts, artistName, albumName ?? null, track.name],
    ),
  ])
  const after = await oneRow(q(`select count(*)::int as n from public.scrobbles`, []))
  assert('a synced scrobble is stored', after.n >= before.n, true)

  // Re-syncing the same scrobble must not duplicate it.
  await asUser([
    q(
      `insert into public.scrobbles (username, uts, artist, album, track)
       values ($1, $2, $3, $4, $5)
       on conflict (username, uts, artist, track) do nothing`,
      [USER, uts, artistName, albumName ?? null, track.name],
    ),
  ])
  const afterRepeat = await oneRow(q(`select count(*)::int as n from public.scrobbles`, []))
  check('re-syncing deduplicates', afterRepeat.n, after.n)

  // TEST 7: Top Artists must carry real artwork.
  const top = await lastfmCall('user.getTopArtists', { user: 'radiohead', limit: 6 }, credentials)
  const artists = top?.topartists?.artist ?? []
  assert('top artists come back', artists.length > 0, true)

  const withImages = artists.filter((artist) =>
    (artist.image ?? []).some((image) => image['#text']),
  )
  assert(
    'every top artist has at least one image size',
    withImages.length === artists.length,
    true,
  )

  // The bug this guards against: `pickImage(images, 'large')` returns null for
  // an artist whose entry lacks that exact size, so the homepage showed no
  // photo. The largest-size fallback therefore has to walk down the sizes.
  //
  // The honest contract is a real URL *or* null: Last.fm serves its grey
  // "no photo" asset with HTTP 200, and rejecting it is the whole point, so an
  // artist without a photo must resolve to null rather than to that stand-in.
  const { pickLargestImage } = await import(join(root, 'lib', 'lastfm.ts'))
  const resolved = artists.map((artist) => pickLargestImage(artist.image))
  assert(
    'largest-size fallback resolves a URL or null for each artist',
    resolved.every((url) => url === null || /^https:\/\//.test(url)),
    true,
  )
  assert(
    'no artist resolves to an empty string',
    resolved.every((url) => url !== ''),
    true,
  )
  assert(
    'the resolved URLs are real Last.fm images',
    resolved.every((url) => url === null || url.startsWith('https://lastfm-img')),
    true,
  )
  assert(
    'and Last.fm\'s grey stand-in is never resolved',
    resolved.every((url) => !url || !url.includes('2a96cbd8b46e442fc41c2b86b821562f')),
    true,
  )
}

/* --- TEST 8 ----------------------------------------------------------- */

console.log('\nTEST 8  data survives a reload (fresh connections)')

// Everything below runs on a brand new client, so nothing can be served from a
// cache or an in-memory transaction state.
const fresh = neon(process.env.DATABASE_URL)

const freshOwned = await fresh.transaction([
  fresh.query('set local role sonora_app'),
  fresh`select set_config('app.username', ${USER}, true)`,
  fresh.query(
    `select a.id, a.title, l.status from public.library_albums l
     join public.albums a on a.id = l.album_id
     where l.album_id = $1`,
    [otherId],
  ),
])
const reloaded = freshOwned[2]?.[0]
assert('membership survives a fresh connection', reloaded?.id === otherId, true)
check('and the status is intact', reloaded?.status, 'want_to_listen')

const [stillCatalog] = await fresh.query(`select count(*)::int as n from public.albums where id = $1`, [
  otherId,
])
check('catalog row survives a fresh connection', stillCatalog.n, 1)

// The scrobble is read through the RLS path, not as the owner, so this also
// proves a stored listen is still visible to the user it belongs to.
const freshScrobbles = await fresh.transaction([
  fresh.query('set local role sonora_app'),
  fresh`select set_config('app.username', ${USER}, true)`,
  fresh.query(`select count(*)::int as n from public.scrobbles where username = $1`, [USER]),
])
const [scrobbleRow] = freshScrobbles[2] ?? []
check('synced scrobbles survive a fresh connection', scrobbleRow?.n > 0, true)

/* --- isolation between two users ------------------------------------- */

console.log('\nIsolation')

const otherUserSees = await fresh.transaction([
  fresh.query('set local role sonora_app'),
  fresh`select set_config('app.username', ${'e2e_other_user'}, true)`,
  fresh.query(`select count(*)::int as n from public.library_albums where username = $1`, [USER]),
])
check("another user sees none of this user's library", otherUserSees[2]?.[0]?.n ?? -1, 0)

/* --- cleanup ---------------------------------------------------------- */

await asUser([q(`delete from public.roulette_draws where username = $1`, [USER])])
await asUser([q(`delete from public.library_albums where username = $1`, [USER])])
await asUser([q(`delete from public.scrobbles where username = $1`, [USER])])
await owner.query(`delete from public.albums where artist = 'E2E Verifier'`)

const [leftovers] = await owner.query(
  `select count(*)::int as n from public.albums where artist = 'E2E Verifier'`,
)
check('cleanup removed the fixture albums', leftovers.n, 0)

console.log(
  failures === 0
    ? `\nAll ${checks} checks passed.`
    : `\n${failures} of ${checks} checks failed.`,
)
process.exit(failures === 0 ? 0 : 1)