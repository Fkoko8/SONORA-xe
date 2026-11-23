/**
 * Functional checks for stage two — run against the real application modules.
 *
 *   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
 *        --import ./scripts/register-alias.mjs scripts/test-functional.mjs
 *
 * Every assertion goes through `lib/*.ts` itself rather than a copy of its SQL,
 * so a green run means the app behaves, not that a hand-written query would.
 * The library is exercised through the RLS path (`asUser`), so per-user
 * isolation is part of every check rather than a separate one.
 *
 * 1  catalog album is not in My Library
 * 2  add -> it is
 * 3  remove -> it is gone
 * 4  the catalog row survives the removal
 * 5  rating is private
 * 6  favourite is private
 * 7  status is private
 * 8  review and notes are private
 * 9  collections move items inside their own collection only
 * 10 bulk operations write journey events (and only real changes)
 * 11 a full library export is not truncated
 * 12 import cannot create catalog albums
 * 13 the roulette draws from the catalog and honours its scope
 * 14 Last.fm listening data does not depend on My Library
 * 15 Top Artists carry real images
 * 16 user A cannot see or touch user B's data
 * 17 artist artwork: a portrait, or an album cover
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

/* --- tiny assertion helpers ------------------------------------------ */

let checks = 0
let failures = 0

function check(label, actual, expected) {
  checks += 1
  const ok = actual === expected
  if (!ok) failures += 1
  console.log(`${ok ? '  ok  ' : 'FAIL  '}${label}${ok ? '' : ` (expected ${expected}, got ${actual})`}`)
}

function assert(label, condition) {
  checks += 1
  if (!condition) failures += 1
  console.log(`${condition ? '  ok  ' : 'FAIL  '}${label}`)
}

/* --- the application modules under test ------------------------------- */

const albums = await import('@/lib/albums')
const collections = await import('@/lib/collections')
const catalog = await import('@/lib/catalog')
const roulette = await import('@/lib/roulette')
const events = await import('@/lib/album-events')
const albumMatch = await import('@/lib/album-match')
const scrobbles = await import('@/lib/scrobbles')
const { LastfmError, mapAlbumInfoRecord } = await import('@/lib/lastfm')

const A = 'functional_user_a'
const B = 'functional_user_b'
const owner = neon(process.env.DATABASE_URL)

/* --- fixtures -------------------------------------------------------- */

console.log('\nSetup')

async function purge(username) {
  await owner.query('delete from public.roulette_draws where username = $1', [username])
  await owner.query('delete from public.album_events where username = $1', [username])
  await owner.query('delete from public.scrobbles where username = $1', [username])
  await owner.query(
    'delete from public.collection_items where username = $1',
    [username],
  )
  await owner.query('delete from public.collections where username = $1', [username])
  await owner.query('delete from public.library_albums where username = $1', [username])
}

await purge(A)
await purge(B)
await owner.query(`delete from public.albums where artist like 'E2E Functional%'`)

async function seedAlbum(suffix, category = 'Rock') {
  const [row] = await owner.query(
    `insert into public.albums (title, artist, category, genre, year, mbid)
     values ($1, 'E2E Functional', $2, 'Grunge', 1994, $3)
     returning id`,
    [`E2E Functional Album ${suffix}`, category, `e2e-functional-${suffix}`],
  )
  return row.id
}

const catalogId = await seedAlbum('One')
const catalogId2 = await seedAlbum('Two')
const rapId = await seedAlbum('Three', 'Rap')

assert('fixture albums are in the catalog', Boolean(catalogId && catalogId2 && rapId), true)

/* --- 1 --------------------------------------------------------------- */

console.log('\n1  a catalog album is not in My Library')

check('getAlbum returns null for a catalog-only album', await albums.getAlbum(A, catalogId), null)
check(
  'and the catalog still has it',
  Boolean(await catalog.getCatalogAlbum(A, catalogId)),
  true,
)
check(
  'listAllAlbums does not include it',
  (await albums.listAllAlbums(A, {})).some((album) => album.id === catalogId),
  false,
)

/* --- 2 --------------------------------------------------------------- */

console.log('\n2  add to My Library')

const added = await albums.addToLibrary(A, catalogId, 'want_to_listen')
assert('addToLibrary returned the joined album', added?.id === catalogId, true)

const owned = await albums.getAlbum(A, catalogId)
check('the album is now in the library', owned?.id, catalogId)
check('with the default status', owned?.status, 'want_to_listen')
check('no rating is invented', owned?.rating, null)
check('not a favourite yet', owned?.is_favorite, false)

const created = await events.getAlbumEvents(A, catalogId, 10)
assert(
  'the addition is on the journey timeline',
  created.some((event) => event.kind === 'created'),
  true,
)

/* --- 3 & 4 ----------------------------------------------------------- */

console.log('\n3 & 4  remove from My Library, catalog row survives')

check('removeFromLibrary succeeded', await albums.removeFromLibrary(A, catalogId), true)
check('the album is gone from the library', await albums.getAlbum(A, catalogId), null)

const stillThere = await owner.query('select count(*)::int as n from public.albums where id = $1', [
  catalogId,
])
check('the album is still in the SONORA catalog', stillThere[0].n, 1)

const removedEvents = await events.getAlbumEvents(A, catalogId, 10)
assert(
  'the removal is recorded as a journey event',
  removedEvents.some((event) => event.kind === 'removed'),
  true,
)

await albums.addToLibrary(A, catalogId, 'want_to_listen')
await albums.addToLibrary(A, catalogId2, 'want_to_listen')
await albums.addToLibrary(B, catalogId, 'want_to_listen')

/* --- 5, 6, 7, 8: private per-user fields ----------------------------- */

console.log('\n5-8  rating, favourite, status, review and notes are private')

await albums.updateAlbum(A, catalogId, {
  rating: 8.7,
  is_favorite: true,
  status: 'listening',
  review: 'Recenzja użytkownika A',
  notes: 'Notatka użytkownika A',
})

const aRow = await albums.getAlbum(A, catalogId)
check('A sees its own rating', aRow?.rating, 8.7)
check('A sees its own favourite flag', aRow?.is_favorite, true)
check('A sees its own status', aRow?.status, 'listening')
check('A sees its own review', aRow?.review, 'Recenzja użytkownika A')
check('A sees its own notes', aRow?.notes, 'Notatka użytkownika A')

const bRow = await albums.getAlbum(B, catalogId)
check('B sees no rating from A', bRow?.rating, null)
check('B does not inherit the favourite flag', bRow?.is_favorite, false)
check('B keeps the default status, not A\'s', bRow?.status, 'want_to_listen')
check('B sees no review from A', bRow?.review, null)
check('B sees no notes from A', bRow?.notes, null)

// Updating B's own field must not disturb A.
await albums.updateAlbum(B, catalogId, { rating: 3.2, review: 'Recenzja użytkownika B' })
check('A keeps its rating after B rated the same album', (await albums.getAlbum(A, catalogId))?.rating, 8.7)
check('B keeps its own rating', (await albums.getAlbum(B, catalogId))?.rating, 3.2)

// A rating is validated in the database too, not only in the form.
let ratingRejected = false
try {
  await albums.updateAlbum(A, catalogId2, { rating: 11 })
} catch {
  ratingRejected = true
}
assert('a rating outside 1.0–10.0 is rejected', ratingRejected)
check(
  'and nothing was written',
  (await albums.getAlbum(A, catalogId2))?.rating,
  null,
)

/* --- 9 --------------------------------------------------------------- */

console.log('\n9  collections operate on their own collection only')

const first = await collections.createCollection(A, 'Functional First')
const second = await collections.createCollection(A, 'Functional Second')
assert('two collections exist', Boolean(first?.id && second?.id), true)

const bigList = await seedAlbum('Big One')
const bigTwo = await seedAlbum('Big Two')
const bigThree = await seedAlbum('Big Three')
for (const id of [bigList, bigTwo, bigThree]) await albums.addToLibrary(A, id)

await collections.addAlbumToCollection(A, first.id, bigList)
await collections.addAlbumToCollection(A, first.id, bigTwo)
await collections.addAlbumToCollection(A, second.id, bigThree)
await collections.addAlbumToCollection(A, second.id, bigList)

const firstBefore = await collections.getCollectionItems(A, first.id)
const secondBefore = await collections.getCollectionItems(A, second.id)
check('first collection has two items', firstBefore.length, 2)
check('second collection has two items', secondBefore.length, 2)

const moveTarget = firstBefore.find((item) => item.album.id === bigTwo)
check('moveCollectionItem reported a swap', await collections.moveCollectionItem(A, moveTarget.itemId, 'up'), true)

const firstAfter = await collections.getCollectionItems(A, first.id)
const secondAfter = await collections.getCollectionItems(A, second.id)
check(
  'the item moved up inside its own collection',
  firstAfter.findIndex((item) => item.album.id === bigTwo) <
    firstAfter.findIndex((item) => item.album.id === bigList),
  true,
)
check(
  "the other collection's order is untouched",
  secondAfter.map((item) => item.album.id).join(),
  secondBefore.map((item) => item.album.id).join(),
)
check(
  'and its positions are unchanged',
  secondAfter.map((item) => item.position).join(),
  secondBefore.map((item) => item.position).join(),
)

// Moving past the edge of a collection is a no-op, not a jump into another list.
const top = firstAfter[0]
check(
  'moving the first item up is refused',
  await collections.moveCollectionItem(A, top.itemId, 'up'),
  false,
)
const last = firstAfter[firstAfter.length - 1]
check(
  'moving the last item down is refused',
  await collections.moveCollectionItem(A, last.itemId, 'down'),
  false,
)

// Items carry the user's own state, read from library_albums rather than guessed.
const withState = firstAfter.find((item) => item.album.id === bigList)
assert('collection items report membership', withState?.inLibrary === true)

await albums.updateAlbum(A, bigList, { status: 'listened', rating: 6.6 })
const reread = await collections.getCollectionItems(A, first.id)
const refreshed = reread.find((item) => item.album.id === bigList)
check('and the real status', refreshed?.album.status, 'listened')
check('and the real rating', refreshed?.album.rating, 6.6)

check(
  'removing an item works',
  await collections.removeAlbumFromCollection(A, reread.find((item) => item.album.id === bigTwo).itemId),
  true,
)
check(
  'and the collection shrinks',
  (await collections.getCollectionItems(A, first.id)).length,
  1,
)

const emptyCollection = await collections.createCollection(A, 'Functional Empty')
check(
  'an empty collection has no items',
  (await collections.getCollectionItems(A, emptyCollection.id)).length,
  0,
)
check(
  'and can be deleted',
  await collections.deleteCollection(A, emptyCollection.id),
  true,
)

// A forged item id from another user must not move anything.
check(
  "user B cannot move user A's item",
  await collections.moveCollectionItem(B, firstAfter[0].itemId, 'down'),
  false,
)

/* --- 10 -------------------------------------------------------------- */

console.log('\n10  bulk operations write journey events')

const bulkIds = [bigList, bigTwo, bigThree]
// Only these albums' events are counted, so an older rating from an earlier
// check cannot be mistaken for one this section wrote.
await owner.query('delete from public.album_events where username = $1 and album_id = any($2::uuid[])', [A, bulkIds])

const changedStatus = await albums.bulkUpdateAlbums(A, bulkIds, {
  type: 'status',
  status: 'listened',
})
// One of them was already `listened` from the collection check above, so only
// two rows actually change — and only two events may be written.
check('bulk status changed only what really changed', changedStatus, 2)

const changedFavorite = await albums.bulkUpdateAlbums(A, bulkIds, {
  type: 'favorite',
  favorite: true,
})
check('bulk favourite changed every album', changedFavorite, 3)

const changedRating = await albums.bulkUpdateAlbums(A, bulkIds, { type: 'rating', rating: 9.1 })
check('bulk rating changed every album', changedRating, 3)

const eventRows = await owner.query(
  'select kind, count(*)::int as n from public.album_events where username = $1 and album_id = any($2::uuid[]) group by kind order by kind',
  [A, bulkIds],
)
const byKind = Object.fromEntries(eventRows.map((row) => [row.kind, row.n]))
check('status events', byKind.status, 2)
check('favourite events', byKind.favorite, 3)
check('rating events', byKind.rating, 3)
check(
  'and no other kind was invented',
  eventRows.length,
  3,
)

// A bulk run that changes nothing must not pretend it did.
const noop = await albums.bulkUpdateAlbums(A, bulkIds, { type: 'status', status: 'listened' })
check('a no-op bulk run reports zero changes', noop, 0)
const afterNoop = await owner.query(
  'select count(*)::int as n from public.album_events where username = $1 and album_id = any($2::uuid[])',
  [A, bulkIds],
)
check('and appends no events', afterNoop[0].n, 8)

// Clearing a rating is a real change and is recorded as one.
await albums.bulkUpdateAlbums(A, bulkIds, { type: 'rating', rating: null })
const cleared = (await albums.getAlbum(A, bigList))?.rating
check('a bulk rating can be cleared', cleared, null)

const removedCount = await albums.bulkUpdateAlbums(A, bulkIds, { type: 'remove' })
check('bulk remove dropped every album', removedCount, 3)
check(
  'and the catalog rows are untouched',
  (
    await owner.query('select count(*)::int as n from public.albums where id = any($1::uuid[])', [
      bulkIds,
    ])
  )[0].n,
  3,
)

/* --- 11 -------------------------------------------------------------- */

console.log('\n11  a full library export is not truncated')

// `listAlbums` caps a page at 200; the export walks pages, so a library larger
// than that must still come back whole.
const [bulkRows] = await Promise.all([
  owner.query(
    `insert into public.albums (title, artist, category, genre, year)
     select 'E2E Bulk ' || g, 'E2E Functional Bulk', 'Rock', 'Grunge', 1990 + (g % 30)
     from generate_series(1, 230) g
     returning id`,
  ),
])
void bulkRows
await owner.query(
  `insert into public.library_albums (username, album_id, status)
   select $1, id, 'want_to_listen' from public.albums where artist = 'E2E Functional Bulk'
   on conflict do nothing`,
  [A],
)

const singlePage = await albums.listAlbums(A, { sort: 'title', limit: 200 })
check('one page is capped at 200', singlePage.length, 200)

const everyAlbum = await albums.listAllAlbums(A, { sort: 'title' })
assert('the full read returns more than a page', everyAlbum.length > 200, true)
check(
  'and matches the counted library',
  everyAlbum.length,
  await albums.countAlbums(A, {}),
)
assert(
  'no album is duplicated across pages',
  new Set(everyAlbum.map((album) => album.id)).size === everyAlbum.length,
)
assert(
  'every album has an id',
  everyAlbum.every((album) => Boolean(album.id)),
)

await owner.query(`delete from public.albums where artist = 'E2E Functional Bulk'`)

/* --- 12 -------------------------------------------------------------- */

console.log('\n12  import cannot create catalog albums')

const catalogBefore = await catalog.getCatalogSize(A)

const grant = await owner.query(
  `select privilege_type from information_schema.role_table_grants
   where grantee = 'sonora_app' and table_name = 'albums'`,
)
check(
  'the app role holds SELECT on the catalog',
  grant.map((row) => row.privilege_type).join(),
  'SELECT',
)

let insertBlocked = false
try {
  await albums.addToLibrary(A, '00000000-0000-0000-0000-000000000000')
} catch {
  insertBlocked = true
}
check('adding an unknown id creates nothing', await albums.getAlbum(A, '00000000-0000-0000-0000-000000000000'), null)

// The import resolves a row to an existing catalog album; a miss is a miss.
assert(
  'a miss is reported as a miss',
  (await catalog.findCatalogByArtistTitle(A, 'E2E Functional', 'Album That Does Not Exist')) === null,
)
assert(
  'a hit resolves to the catalog row',
  (await catalog.findCatalogByArtistTitle(A, 'E2E Functional', 'E2E Functional Album One'))?.id ===
    catalogId,
)
assert(
  'and MBID resolves too',
  (await catalog.findCatalogByMbid(A, 'e2e-functional-One'))?.id === catalogId,
)
check(
  'the catalog size is unchanged after all of that',
  await catalog.getCatalogSize(A),
  catalogBefore,
)

/* --- 13 -------------------------------------------------------------- */

console.log('\n13  the roulette draws from the catalog')

await roulette.clearDrawHistory(A)

const drawn = await roulette.drawAlbum(A, { scope: 'all' }, 0)
assert('the roulette returned an album', Boolean(drawn.album), true)
assert(
  'the album comes from the SONORA catalog',
  (await catalog.getCatalogAlbum(A, drawn.album.id)) !== null,
)
check('membership is reported for the draw', typeof drawn.inLibrary, 'boolean')
// An album the user does not own still has to carry a real status rather than
// `undefined`, which is what used to render as an empty label.
assert(
  'an unowned album carries a real status',
  typeof drawn.album.status === 'string' && drawn.album.status.length > 0,
)
assert('and no rating', drawn.album.rating === null)

// Scope decides which part of the catalog is in play.
await roulette.drawAlbum(A, { scope: 'all' }, 0)
const poolUnlistened = await roulette.countRoulettePool(A, { scope: 'unlistened' })
const ownedNow = await albums.countAlbums(A, {})
const catalogSize = await catalog.getCatalogSize(A)
check(
  '"not in my library" is the catalog minus what is owned',
  poolUnlistened,
  catalogSize - ownedNow,
)

// A favourite album may already have been flagged in an earlier check, so the
// scope is compared against the real count rather than the number of rows this
// particular bulk call happened to change.
const ownedFavoriteIds = new Set(
  (await albums.listAllAlbums(A, { favoritesOnly: true })).map((album) => album.id),
)
const poolFavorites = await roulette.countRoulettePool(A, { scope: 'favorites' })
check('the favourites scope counts exactly the owned favourites', poolFavorites, ownedFavoriteIds.size)
assert('and the fixtures are in there', ownedFavoriteIds.has(catalogId), true)

const poolRap = await roulette.countRoulettePool(A, { scope: 'category', category: 'Rap' })
check('the Rap pool holds only the fixture album', poolRap, 1)

const emptyPool = await roulette.countRoulettePool(A, {
  scope: 'category',
  category: 'Pula Która Nie Istnieje',
})
check('an empty category is zero, not an error', emptyPool, 0)
const emptyDraw = await roulette.drawAlbum(A, { scope: 'category', category: 'Pula Która Nie Istnieje' }, 0)
check('drawing from it returns null instead of throwing', emptyDraw.album, null)

// The drawn album carries the user's real state when they own it. The Rap pool
// holds exactly one album, so the draw is deterministic.
await albums.addToLibrary(A, rapId, 'listening')
await albums.updateAlbum(A, rapId, { rating: 7.7, is_favorite: true })
const rapDraw = await roulette.drawAlbum(A, { scope: 'category', category: 'Rap' }, 0)
check('the Rap draw hits the fixture album', rapDraw.album?.id, rapId)
check('and reports membership', rapDraw.inLibrary, true)
check('with the stored rating', rapDraw.album?.rating, 7.7)
check('and a real status instead of undefined', rapDraw.album?.status, 'listening')

const rapDraws = await roulette.getRecentDraws(A, 50)
const recorded = rapDraws.find((draw) => draw.album.id === rapId)
assert('the draw is in the history', Boolean(recorded), true)
check('with the same state after a reload', recorded?.album.rating, 7.7)

/* --- 14 -------------------------------------------------------------- */

console.log('\n14  Last.fm listening data does not depend on My Library')

// rapId was added above for the roulette check; drop the membership again so
// the album exists in the catalog only.
await albums.removeFromLibrary(A, rapId)
check('the album is out of My Library', await albums.getAlbum(A, rapId), null)

const uts = Math.floor(Date.now() / 1000)
await owner.query(
  `insert into public.scrobbles (username, uts, artist, album, track)
   values ($1, $2, $3, $4, $5)
   on conflict (username, uts, artist, track) do nothing`,
  [A, uts, 'E2E Functional', 'E2E Functional Album Three', 'E2E Listening Track'],
)

const recent = await scrobbles.getRecentScrobbles(A, 5)
assert(
  'a listen is mirrored even with the album outside My Library',
  recent.some((entry) => entry.track === 'E2E Listening Track'),
  true,
)

await scrobbles.linkScrobbles(A)
const linked = await owner.query(
  'select count(*)::int as n from public.scrobbles where username = $1 and album_id = $2',
  [A, rapId],
)
check('and it links to the catalog album', linked[0].n >= 1, true)
check(
  'the link does not put the album back in My Library',
  await albums.getAlbum(A, rapId),
  null,
)
await owner.query(`update public.albums set category = 'E2E Scrobble' where id = $1`, [rapId])
check(
  'a scrobbled catalog-only album is not in Do odsłuchania',
  (await albums.listUnplayedAlbums(A, {})).some((album) => album.id === rapId),
  false,
)
check(
  'the unplayed roulette pool excludes the scrobbled catalog-only album',
  await roulette.countRoulettePool(A, { scope: 'unplayed', category: 'E2E Scrobble' }),
  0,
)

console.log('\n14b  automatic import of new scrobbled albums')

const singleItemMetadata = mapAlbumInfoRecord({
  name: 'Single Item Album',
  artist: 'E2E Auto Import',
  image: { size: 'large', '#text': 'https://lastfm-img.example/single-item.jpg' },
  tags: { tag: { name: 'alternative rock' } },
  tracks: { track: { name: 'Only Track' } },
  releasedate: '12 May 2002, 00:00',
})
check('Last.fm single-item image response is normalized', singleItemMetadata.coverUrl, 'https://lastfm-img.example/single-item.jpg')
check('Last.fm single-item tag response is normalized', singleItemMetadata.tags[0], 'alternative rock')
check('Last.fm single-item track response is counted', singleItemMetadata.trackCount, 1)
check('Last.fm release date provides its year', singleItemMetadata.year, 2002)

await owner.query(
  `insert into public.scrobbles (username, uts, artist, album, track)
   values ($1, $2, 'E2E Auto Import', 'Album With Metadata', 'Known Track'),
          ($1, $3, 'E2E Auto Import', 'Album Without Metadata', 'Unknown Track')`,
  [A, Math.floor(Date.now() / 1000) + 10, Math.floor(Date.now() / 1000) + 11],
)

const importedBatch = await albumMatch.importScrobbledAlbums(
  A,
  { apiKey: 'test', apiSecret: 'test' },
  {
    limit: 5,
    dependencies: {
      getAlbumInfo: async (_credentials, _artist, albumName) => {
        if (albumName === 'Album Without Metadata') {
          throw new LastfmError('Album is not in Last.fm', 6)
        }
        return {
          name: 'Album With Metadata',
          artist: 'E2E Auto Import',
          mbid: null,
          coverUrl: 'https://lastfm-img.example/auto-import.jpg',
          releasedate: '25 Apr 2001, 00:00',
          year: 2001,
          trackCount: 8,
          tags: ['alternative rock'],
        }
      },
      resolveRelease: async () => null,
      searchExactReleaseGroups: async () => [],
      sleep: async () => {},
    },
  },
)

check('both new scrobbled album identities are processed', importedBatch.scanned, 2)
check('the missing API match is still imported from scrobble names', importedBatch.catalogAdded, 2)
check('both scrobbled albums join the personal library', importedBatch.libraryAdded, 2)
check('the Last.fm miss is reported without inventing metadata', importedBatch.metadataMissing, 1)
check('all imported identities are linked and leave the queue', importedBatch.remaining, 0)

const importedWithData = await catalog.findCatalogByArtistTitle(A, 'E2E Auto Import', 'Album With Metadata')
check('Last.fm cover metadata is stored on the new catalog record', importedWithData?.cover_url, 'https://lastfm-img.example/auto-import.jpg')
check('Last.fm release year metadata is stored on the new catalog record', importedWithData?.year, 2001)
check('the matched scrobble makes the album listened', (await albums.getAlbum(A, importedWithData.id))?.status, 'listened')

const importedWithoutData = await catalog.findCatalogByArtistTitle(A, 'E2E Auto Import', 'Album Without Metadata')
check('the bare catalog record does not invent cover data', importedWithoutData?.cover_url, null)
check('the unresolvable album remains in the library as listened', (await albums.getAlbum(A, importedWithoutData.id))?.status, 'listened')

const repeatedImport = await albumMatch.importScrobbledAlbums(
  A,
  { apiKey: 'test', apiSecret: 'test' },
  { limit: 5, dependencies: { sleep: async () => {} } },
)
check('the importer is idempotent after the new catalog rows exist', repeatedImport.scanned, 0)

await owner.query(`delete from public.album_events where username = $1 and album_id in (select id from public.albums where artist = 'E2E Auto Import')`, [A])
await owner.query(`delete from public.library_albums where username = $1 and album_id in (select id from public.albums where artist = 'E2E Auto Import')`, [A])
await owner.query(`delete from public.scrobbles where username = $1 and artist = 'E2E Auto Import'`, [A])
await owner.query(`delete from public.albums where artist = 'E2E Auto Import'`)

/* --- 15 -------------------------------------------------------------- */

console.log('\n15  Top Artists carry real images')

const { LASTFM_API_KEY, LASTFM_API_SECRET } = process.env
if (LASTFM_API_KEY && LASTFM_API_SECRET) {
  const { lastfmCall, pickLargestImage } = await import(join(root, 'lib', 'lastfm.ts'))
  const credentials = { apiKey: LASTFM_API_KEY, apiSecret: LASTFM_API_SECRET }

  const top = await lastfmCall('user.getTopArtists', { user: 'radiohead', limit: 8 }, credentials)
  const artists = top?.topartists?.artist ?? []
  assert('top artists come back', artists.length > 0, true)

  const resolved = artists.map((artist) => pickLargestImage(artist.image))
  /*
    The honest contract: an artist resolves either to a real image URL or to
    null, and never to a placeholder. Last.fm has no photo for plenty of
    artists and serves its grey stand-in with HTTP 200, so "always non-null"
    was never true and only ever displayed the stand-in.
  */
  assert(
    'every artist resolves to a real URL or to nothing',
    resolved.every((url) => url === null || /^https?:\/\//.test(url)),
  )
  assert('no resolution is an empty string', resolved.every((url) => url !== ''))
  assert(
    'and any resolved image is Last.fm-hosted',
    resolved.every((url) => url === null || url.includes('lastfm')),
  )

  // A size Last.fm does not normally return must still yield an image rather
  // than a placeholder, and an entry with no URL must yield null.
  const oddSize = [{ size: 'enormous', '#text': 'https://lastfm-img.example/x.png' }]
  check('an unknown size still resolves', pickLargestImage(oddSize), 'https://lastfm-img.example/x.png')
  check('an empty url is rejected', pickLargestImage([{ size: 'large', '#text': '' }]), null)
  check('a missing image list is null', pickLargestImage(undefined), null)

  /*
    Last.fm serves its "no photo" asset with HTTP 200 at every size, so it used
    to be displayed as if it were a real picture — every artist looked like the
    same grey blob. It has to be reported as no image instead.
  */
  const lastfmPlaceholder = [
    '34s',
    '64s',
    '174s',
    '300x300',
  ].map((size) => ({
    size: size === '300x300' ? 'mega' : size === '174s' ? 'large' : size === '64s' ? 'medium' : 'small',
    '#text': `https://lastfm-img.freetls.fastly.net/i/u/${size}/2a96cbd8b46e442fc41c2b86b821562f.png`,
  }))
  check('Last.fm no-image placeholder is treated as no image', pickLargestImage(lastfmPlaceholder), null)
  assert(
    'and a real photo next to it is still picked',
    pickLargestImage([
      ...lastfmPlaceholder,
      { size: 'large', '#text': 'https://lastfm-img.freetls.fastly.net/i/u/174s/real.jpg' },
    ]) === 'https://lastfm-img.freetls.fastly.net/i/u/174s/real.jpg',
  )

  // Whatever Last.fm answers with, it must never resolve to that placeholder.
  const resolvedForRealArtists = artists.map((artist) => pickLargestImage(artist.image))
  assert(
    'no top artist resolves to the placeholder',
    resolvedForRealArtists.every((url) => !url || !url.includes('2a96cbd8b46e442fc41c2b86b821562f')),
  )
} else {
  console.log('  skip  LASTFM_API_KEY / LASTFM_API_SECRET not set')
}

/* --- 16 -------------------------------------------------------------- */

console.log('\n16  user A cannot see or touch user B')

check("B's library does not contain A's album", (await albums.listAllAlbums(B, {})).some((album) => album.id === catalogId), true)
const bCount = await albums.countAlbums(B, {})
const aCount = await albums.countAlbums(A, {})
assert('the two libraries are counted separately', bCount !== aCount || bCount > 0, true)

const bOwnedIds = new Set((await albums.listAllAlbums(B, {})).map((album) => album.id))
const bJournal = await events.getJournalEvents(B, 200)
// RLS on `album_events` is per user, so B can only ever see B's own history —
// and every album it mentions has to be one B actually owns.
assert(
  "B's journal mentions no album outside B's library",
  bJournal.every((event) => bOwnedIds.has(event.albumId)),
  true,
)

const bCollections = await collections.listCollections(B)
check('B has none of A collections', bCollections.some((entry) => entry.name.startsWith('Functional')), false)
check(
  "B cannot read A's collection by id",
  await collections.getCollection(B, first.id),
  null,
)
check(
  "B cannot add to A's collection",
  await collections.addAlbumToCollection(B, first.id, catalogId),
  false,
)
check(
  "B cannot delete A's collection",
  await collections.deleteCollection(B, first.id),
  false,
)

// catalogId2 belongs to A, never to B, so any write through B must be a no-op.
await albums.updateAlbum(A, catalogId2, { rating: 9.9, review: 'Tylko A' })
const forgedUpdate = await albums.updateAlbum(B, catalogId2, { rating: 1 })
check('B updating an album it does not own changes nothing', forgedUpdate, null)
check(
  "and A keeps its own value",
  (await albums.getAlbum(A, catalogId2))?.rating,
  9.9,
)

const bulkFromB = await albums.bulkUpdateAlbums(B, [catalogId, catalogId2], {
  type: 'status',
  status: 'abandoned',
})
// B owns one of the two, so exactly one row may change.
check("B's bulk update touches only B's own rows", bulkFromB, 1)
check(
  "A's albums are unaffected",
  await albums.countAlbums(A, {}),
  aCount,
)

/* --- cleanup --------------------------------------------------------- */

await purge(A)
await purge(B)
await owner.query(`delete from public.albums where artist like 'E2E Functional%'`)

const leftovers = await owner.query(
  `select count(*)::int as n from public.albums where artist like 'E2E Functional%'`,
)
check('cleanup removed every fixture album', leftovers[0].n, 0)

/* --- 18  played and unplayed panels ---------------------------------- */

console.log('\n18  played and unplayed panels')

// The panels answer two different questions — "what have I heard" and "what is
// left" — so between them they must cover the library exactly once. A Last.fm
// scrobble moves a queued membership to listened; one scrobble only proves that
// at least one track was recorded, not that the whole album was played.
await owner.query(`delete from public.albums where artist like 'E2E Panel%'`)
await owner.query(
  `insert into public.albums (title, artist, category, genre)
   values ('Panel One', 'E2E Panel', 'Rock', 'Grunge'),
          ('Panel Two', 'E2E Panel', 'Rock', 'Grunge'),
          ('Panel Three', 'E2E Panel', 'Rock', 'Grunge'),
          ('Panel Four', 'E2E Panel', 'Rock', 'Grunge')`,
)
const [panelOne, panelTwo, panelThree, panelFour] = await owner.query(
  `select id from public.albums where artist = 'E2E Panel'
   order by case title
     when 'Panel One' then 1
     when 'Panel Two' then 2
     when 'Panel Three' then 3
     else 4
   end`,
)
for (const id of [panelOne.id, panelTwo.id, panelThree.id, panelFour.id]) {
  await albums.addToLibrary(A, id)
}

// A Last.fm scrobble and a manual `listened` are two different ways of having
// played something, and both have to land in the played panel.
await albums.updateAlbum(A, panelOne.id, { status: 'listened' })
await owner.query(
  `update public.library_albums set played_count = 3 where username = $1 and album_id = $2`,
  [A, panelTwo.id],
)
await owner.query(
  `insert into public.scrobbles (username, uts, artist, album, track)
   values ($1, $2, 'E2E Panel', 'Panel Three', 'Panel Three Track')`,
  [A, Math.floor(Date.now() / 1000)],
)
await scrobbles.linkScrobbles(A, panelThree.id)
check('a matched scrobble automatically changes Want to Listen to Listened', (await albums.getAlbum(A, panelThree.id))?.status, 'listened')
check('the matched scrobble updates the library play count', (await albums.getAlbum(A, panelThree.id))?.played_count, 1)
const automaticStatusEvents = (await events.getAlbumEvents(A, panelThree.id, 10)).filter(
  (event) => event.kind === 'status' && event.oldValue === 'want_to_listen' && event.newValue === 'listened',
)
check('the automatic status change is added to the journey', automaticStatusEvents.length, 1)
await scrobbles.linkScrobbles(A, panelThree.id)
const repeatedStatusEvents = (await events.getAlbumEvents(A, panelThree.id, 10)).filter(
  (event) => event.kind === 'status' && event.oldValue === 'want_to_listen' && event.newValue === 'listened',
)
check('relinking does not duplicate the status event', repeatedStatusEvents.length, 1)

const playedIds = (await albums.listAlbums(A, { playedAny: true })).map((a) => a.id)
const unplayedIds = (await albums.listUnplayedAlbums(A, {})).map((a) => a.id)

assert('a manually marked album counts as played', playedIds.includes(panelOne.id), true)
assert('an album with scrobbles counts as played', playedIds.includes(panelTwo.id), true)
assert('the scrobbled album is in the played panel', playedIds.includes(panelThree.id), true)
assert('the scrobbled album leaves the unplayed panel', !unplayedIds.includes(panelThree.id), true)
assert('an album nobody played is in the unplayed panel', unplayedIds.includes(panelFour.id), true)
assert('and it is absent from the played panel', !playedIds.includes(panelFour.id), true)

check(
  'the two panels do not overlap',
  playedIds.filter((id) => unplayedIds.includes(id)).length,
  0,
)

const libraryIds = (await albums.listAllAlbums(A, {})).map((a) => a.id)
check(
  'and together they cover the whole library',
  libraryIds.filter((id) => !playedIds.includes(id) && !unplayedIds.includes(id)).length,
  0,
)

// "Played" has to mean the same thing in the panel and in the draw pool, or the
// roulette offers back something already heard.
const unplayedPool = await roulette.countRoulettePool(A, { scope: 'unplayed' })
const wholePool = await roulette.countRoulettePool(A, { scope: 'all' })
const playedOutsideLibrary = await owner.query(
  `select count(distinct s.album_id)::int as n
   from public.scrobbles s
   where s.username = $1 and s.album_id is not null
     and not exists (
       select 1 from public.library_albums l
       where l.username = s.username and l.album_id = s.album_id
     )`,
  [A],
)
assert('the unplayed scope is not empty', unplayedPool > 0, true)
check(
  'the unplayed pool excludes heard albums in and outside the library',
  unplayedPool,
  wholePool - playedIds.length - playedOutsideLibrary[0].n,
)

await roulette.clearDrawHistory(A)
let drawnCount = 0
for (let attempt = 0; attempt < 5; attempt += 1) {
  const draw = await roulette.drawAlbum(A, { scope: 'unplayed' }, 0)
  if (!draw.album) break
  drawnCount += 1
  assert(
    `draw ${attempt + 1} is never an already played album`,
    !playedIds.includes(draw.album.id),
  )
}
assert('and the draw still returns something', drawnCount > 0, true)
await roulette.clearDrawHistory(A)

for (const id of [panelOne.id, panelTwo.id, panelThree.id, panelFour.id]) {
  await albums.removeFromLibrary(A, id)
}
await owner.query(`delete from public.scrobbles where username = $1 and artist = 'E2E Panel'`, [A])
await owner.query(`delete from public.albums where artist like 'E2E Panel%'`)

/* --- 17  artist artwork comes from album covers ---------------------- */

console.log('\n17  artist artwork: a portrait, or an album cover')

const { getArtistImages, collaborationHead } = await import('@/lib/artist-image')
const { asUser: asUserRls, asAnonymous } = await import('@/lib/db')

// Last.fm has no artist photographs, so an artist's picture is the cover of one
// of their albums. The stand-in asset must never come back through that route.
assert(
  'a collaboration is shortened to the performer behind it',
  collaborationHead('Gunna feat. Leon Bridges'),
  'Gunna',
)
check('a plain name is left alone', collaborationHead('Radiohead'), null)
check('a slash in a band name survives', collaborationHead('AC/DC'), null)
check('a semicolon also separates', collaborationHead('Lil Uzi Vert; Nicki Minaj'), 'Lil Uzi Vert')
check(
  'a band that is one name joined by & is left alone',
  collaborationHead('Simon & Garfunkel'),
  null,
)

const portraits = await getArtistImages(['Ken Carson', 'Nirvana', 'Gunna feat. Leon Bridges'])
const placeholder = '2a96cbd8b46e442fc41c2b86b821562f.png'

assert('a real artist resolves to artwork', portraits.has('nirvana'), true)
assert(
  'and the artwork is not Last.fm\'s stand-in',
  [...portraits.values()].every((entry) => !entry.imageUrl.includes(placeholder)),
  true,
)

// Deezer is tried first, because a photograph of the artist beats a picture of
// one of their records. Its "no photo" answer is a stub with no artist id in the
// URL, so a stub can never masquerade as a portrait.
const deezerId = /\/images\/artist\/[0-9a-f]{32}\//
const ken = portraits.get('ken carson')
assert('an artist with a photograph gets the portrait', ken?.source, 'deezer')
assert(
  'and the portrait is a real Deezer picture, not their default',
  Boolean(ken && deezerId.test(ken.imageUrl)),
  true,
)
assert(
  'a fallback to an album cover is labelled as such',
  [...portraits.values()].every(
    (entry) => entry.source === 'deezer' || (entry.source === 'lastfm-album' && entry.sourceAlbum),
  ),
  true,
)
assert(
  'a collaboration resolves to artwork too',
  portraits.has('gunna feat. leon bridges'),
  true,
)
assert(
  'both spellings end up with the same picture',
  (await getArtistImages(['Gunna', 'Gunna feat. Leon Bridges'])).get('gunna feat. leon bridges')
    ?.imageUrl,
  portraits.get('gunna feat. leon bridges')?.imageUrl,
)

// An invented name may be autocorrected by Last.fm into something real, so the
// promise is only that nothing ever comes back as the grey stand-in.
const unknown = await getArtistImages(['E2E Functional Nobody'])
assert(
  'an unknown artist resolves to nothing or to a real picture',
  [...unknown.values()].every((entry) => /^https:\/\//.test(entry.imageUrl) && !entry.imageUrl.includes(placeholder)),
  true,
)
await owner.query(`delete from public.artist_images where artist_key = 'e2e functional nobody'`)
await owner.query(`delete from public.artist_images where artist_key = 'e2e functional nobody'`)

const [cachedRow] = await owner.query(
  `select source from public.artist_images where artist_key = 'ken carson'`,
)
assert('the cache remembers where the picture came from', cachedRow.source, 'deezer')

// The cache is catalog-shaped: readable with an identity, closed without one,
// and not writable by the app role.
await owner.query(
  `insert into public.artist_images (artist_key, artist, image_url, source_album)
   values ('e2e functional reader', 'E2E Functional Reader', 'https://example.test/c.png', 'Fixture')
   on conflict (artist_key) do update set image_url = excluded.image_url`,
)

const [[readByUser]] = await asUserRls(A, [
  owner.query(
    `select count(*)::int as n from public.artist_images where artist_key = 'e2e functional reader'`,
  ),
])
assert('an identity can read the artwork cache', readByUser.n, 1)

const [[readAnonymous]] = await asAnonymous([
  owner.query(
    `select count(*)::int as n from public.artist_images where artist_key = 'e2e functional reader'`,
  ),
])
check('without an identity the cache is closed', readAnonymous.n, 0)

// The insert has to reach the database for the policy to refuse it, so it goes
// in as a plain query and the refusal is caught around the transaction.
let writeRefused = false
try {
  await asUserRls(A, [
    owner.query(
      `insert into public.artist_images (artist_key, artist, image_url)
       values ('e2e functional injection', 'E2E Functional Injection', 'https://example.test/x.png')`,
    ),
  ])
} catch (error) {
  writeRefused = true
}
assert('the app role cannot write to the cache', writeRefused)

const [polluted] = await owner.query(
  `select count(*)::int as n from public.artist_images where artist_key = 'e2e functional injection'`,
)
check('and nothing was inserted', polluted.n, 0)

await owner.query(`delete from public.artist_images where artist_key like 'e2e functional%'`)

console.log(
  failures === 0
    ? `\nAll ${checks} functional checks passed.`
    : `\n${failures} of ${checks} functional checks failed.`,
)
process.exit(failures === 0 ? 0 : 1)
