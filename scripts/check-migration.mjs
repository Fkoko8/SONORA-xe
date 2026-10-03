/**
 * Post-migration sanity check.
 *
 *   node scripts/check-migration.mjs
 *
 * Verifies that the catalog/library split left no orphaned references and that
 * RLS still isolates users after `albums` lost its `username` column.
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

const sql = neon(process.env.DATABASE_URL)

let failures = 0
function check(label, actual, expected) {
  const ok = actual === expected
  if (!ok) failures += 1
  console.log(`${ok ? '  ok  ' : 'FAIL  '}${label} (expected ${expected}, got ${actual})`)
}

/** Mirrors lib/db.ts: drop into the non-BYPASSRLS role, then publish identity. */
async function asUser(username, queries) {
  const results = await sql.transaction([
    sql.query('set local role sonora_app'),
    sql`select set_config('app.username', ${username}, true)`,
    ...queries,
  ])
  return results.slice(2)
}

/** Counts returned by a single-query `asUser` transaction. */
const scalar = (rows) => rows[0]?.n ?? 0

/**
 * `asUser` returns one entry per query, so a single-query transaction yields
 * [[{n}]] and the row lives one level deeper than a plain `query()` result.
 */
const countFrom = (results) => scalar(results[0] ?? [])

/* --- referential integrity ------------------------------------------- */
console.log('\nReferential integrity')

const orphanTables = [
  'album_tracks',
  'album_events',
  'collection_items',
  'roulette_draws',
  'scrobbles',
]

for (const table of orphanTables) {
  const rows = await sql.query(
    `select count(*)::int as n
     from public.${table} t
     left join public.albums a on a.id = t.album_id
     where t.album_id is not null and a.id is null`,
  )
  check(`${table} -> albums`, scalar(rows), 0)
}

const orphanLibrary = await sql.query(
  `select count(*)::int as n from public.library_albums l
   left join public.albums a on a.id = l.album_id
   where a.id is null`,
)
check('library_albums -> albums', scalar(orphanLibrary), 0)

const usersWithoutCatalog = await sql.query(
  `select count(*)::int as n from public.library_albums l
   left join public.albums a on a.id = l.album_id
   where a.id is null`,
)
check('no library row without catalog row', scalar(usersWithoutCatalog), 0)

/* --- catalog is global ----------------------------------------------- */
console.log('\nCatalog shape')

const columns = await sql.query(
  `select column_name from information_schema.columns
   where table_schema = 'public' and table_name = 'albums'`,
)
const names = columns.map((row) => row.column_name)
for (const gone of ['username', 'rating', 'status', 'is_favorite', 'review']) {
  check(`albums.${gone} removed`, names.includes(gone), false)
}
for (const kept of ['title', 'artist', 'category', 'genre', 'cover_url']) {
  check(`albums.${kept} kept`, names.includes(kept), true)
}

const duplicates = await sql.query(
  `select count(*)::int as n from (
     select lower(artist), lower(title) from public.albums
     group by lower(artist), lower(title) having count(*) > 1
   ) t`,
)
check('no duplicate artist+title in catalog', scalar(duplicates), 0)

/* --- RLS still isolates ----------------------------------------------- */
console.log('\nRLS isolation')

const A = 'rls_check_catalog_a'
const B = 'rls_check_catalog_b'

// Clean up any leftovers from an interrupted run. The catalog row is deleted
// as the owner: `sonora_app` has no DELETE grant on `albums` by design.
await asUser(A, [
  sql`delete from public.library_albums where username in (${A}, ${B})`,
])
await sql.query(`delete from public.albums where title = 'Migration Check'`)

// The catalog is global, so this insert runs as the owner, not as a user.
// A leftover row from an interrupted run is cleared first, so the unique
// index on (artist, title) does not abort the check.
await sql.query(`delete from public.albums where title = 'Migration Check'`)
await sql.query(
  `insert into public.albums (title, artist, category, genre)
   values ('Migration Check', 'Verifier', 'Rock', 'Grunge')`,
)
const [seeded] = await sql.query(`select id from public.albums where title = 'Migration Check'`)
const albumId = seeded.id

// The catalog is global: both identities must see the same number of rows.
const [aSees, bSees] = await Promise.all([
  asUser(A, [sql`select count(*)::int as n from public.albums`]).then(countFrom),
  asUser(B, [sql`select count(*)::int as n from public.albums`]).then(countFrom),
])
check('catalog visible to user A', aSees > 0, true)
check('catalog visible to user B', bSees, aSees)

const noIdentity = await sql.transaction([
  sql.query('set local role sonora_app'),
  sql`select count(*)::int as n from public.albums`,
])
check('catalog fails closed without identity', scalar(noIdentity[1]), 0)

let catalogWriteBlocked = false
try {
  await asUser(A, [
    sql`insert into public.albums (title, artist) values ('Pollution', 'Attacker')`,
  ])
} catch {
  catalogWriteBlocked = true
}
check('user cannot write to the catalog', catalogWriteBlocked, true)

let catalogUpdateBlocked = false
try {
  await asUser(A, [
    sql`update public.albums set genre = 'Tampered' where id = ${albumId}::uuid`,
  ])
} catch {
  catalogUpdateBlocked = true
}
check('user cannot edit the catalog', catalogUpdateBlocked, true)

// Before the split the app role held full CRUD on `albums` (it was a per-user
// table then) and those grants survived the rewrite. RLS blocks the writes
// today, but a table that looks writable is one stray policy away from a catalog
// any user can edit, so the grants themselves are asserted.
const catalogGrants = await sql.query(
  `select privilege_type from information_schema.role_table_grants
   where grantee = 'sonora_app' and table_name = 'albums'`,
)
check(
  'the app role holds SELECT on the catalog and nothing else',
  catalogGrants.map((row) => row.privilege_type).sort().join(),
  'SELECT',
)

// Membership is per-user.
await asUser(A, [
  sql`insert into public.library_albums (username, album_id, rating, status)
      values (${A}, ${albumId}::uuid, 8.5, 'listened')`,
])

const [aOwn, bOwn] = await Promise.all([
  asUser(A, [
    sql`select count(*)::int as n from public.library_albums where album_id = ${albumId}::uuid`,
  ]).then(countFrom),
  asUser(B, [
    sql`select count(*)::int as n from public.library_albums where album_id = ${albumId}::uuid`,
  ]).then(countFrom),
])
check('membership visible to its owner', aOwn, 1)
check('membership hidden from others', bOwn, 0)

// A user cannot even see the row, so an update from B matches nothing and
// changes nothing. It does not raise — which is exactly why this is asserted
// by reading the rating back rather than by expecting an error.
await asUser(B, [
  sql`update public.library_albums set rating = 1 where album_id = ${albumId}::uuid`,
])
const crossUntouched = await asUser(A, [
  sql`select rating::float as rating from public.library_albums where album_id = ${albumId}::uuid`,
]).then(([rows]) => rows?.[0]?.rating)
check('other user cannot change a rating', crossUntouched, 8.5)

// Removing from a library must not remove the album from the catalog.
await await asUser(A, [sql`delete from public.library_albums where album_id = ${albumId}::uuid`])
const [stillThere] = await sql.query(`select count(*)::int as n from public.albums where id = $1`, [albumId])
check('removing from library keeps the catalog row', stillThere.n, 1)

/* --- cleanup ---------------------------------------------------------- */
await asUser(B, [sql`delete from public.library_albums where album_id = ${albumId}::uuid`])
await sql.query(`delete from public.albums where title = 'Migration Check'`)

const [leftover] = await sql.query(
  `select count(*)::int as n from public.albums where title = 'Migration Check'`,
)
check('cleanup removed the test row', leftover.n, 0)

console.log(failures === 0 ? '\nAll migration checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)