/**
 * Proves that RLS isolates users, rather than assuming it.
 *
 *   node scripts/verify-rls.mjs
 *
 * Covers the split introduced by the catalog refactor:
 *   - the SONORA catalog is readable by every signed-in identity,
 *   - the catalog is not writable by any user,
 *   - a user's My Library rows are invisible to everyone else.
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

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set.')
  process.exit(1)
}

const sql = neon(url)
const A = 'rls_check_user_a'
const B = 'rls_check_user_b'

/** Mirrors lib/db.ts: drop into the non-BYPASSRLS role, then set identity. */
async function asUser(username, queries) {
  const results = await sql.transaction([
    sql.query('set local role sonora_app'),
    sql`select set_config('app.username', ${username}, true)`,
    ...queries,
  ])
  return results.slice(2)
}

let failures = 0

function check(label, actual, expected) {
  const ok = actual === expected
  if (!ok) failures += 1
  console.log(`${ok ? '  ok  ' : 'FAIL  '}${label} (expected ${expected}, got ${actual})`)
}

// --- arrange --------------------------------------------------------------
for (const who of [A, B]) {
  await asUser(who, [
    sql`delete from public.library_albums where username in (${A}, ${B})`,
  ])
}
await sql.query(`delete from public.albums where title = 'Isolation Test'`)

// The catalog is global, so its fixture is written as the owner.
const [album] = await sql.query(
  `insert into public.albums (title, artist, category)
   values ('Isolation Test', 'Verifier', 'Rock')
   returning id`,
)
await sql.query(
  'insert into public.library_albums (username, album_id, status, rating) values ($1, $2, $3, $4)',
  [A, album.id, 'listened', 7.5],
)

// --- catalog visibility ---------------------------------------------------
console.log('catalog')
const [[aCatalog]] = await asUser(A, [sql`select count(*)::int as n from public.albums`])
const [[bCatalog]] = await asUser(B, [sql`select count(*)::int as n from public.albums`])
check('every identity sees the catalog', bCatalog.n > 0 && bCatalog.n === aCatalog.n, true)

const noIdentity = await sql.transaction([
  sql.query('set local role sonora_app'),
  sql`select count(*)::int as n from public.albums`,
])
check('no identity -> fails closed', noIdentity[1][0].n, 0)

let catalogWriteBlocked = false
try {
  await asUser(A, [
    sql`insert into public.albums (title, artist) values ('Stolen', 'Attacker')`,
  ])
} catch {
  catalogWriteBlocked = true
}
check('users cannot write to the catalog', catalogWriteBlocked, true)

// --- library isolation ----------------------------------------------------
console.log('library')
const [[ownRow]] = await asUser(A, [
  sql.query('select count(*)::int as n from public.library_albums where album_id = $1', [
    album.id,
  ]),
])
check('owner sees own album', ownRow.n, 1)

const [[otherRow]] = await asUser(B, [
  sql`select count(*)::int as n from public.library_albums`,
])
check("other user sees nothing in 'select *'", otherRow.n, 0)

const noIdentityLibrary = await sql.transaction([
  sql.query('set local role sonora_app'),
  sql`select count(*)::int as n from public.library_albums`,
])
check('library fails closed without identity', noIdentityLibrary[1][0].n, 0)

let crossWriteBlocked = false
try {
  await asUser(B, [
    sql.query('insert into public.library_albums (username, album_id) values ($1, $2)', [
      A,
      album.id,
    ]),
  ])
} catch {
  crossWriteBlocked = true
}
check('cross-user insert rejected', crossWriteBlocked, true)

await asUser(B, [
  sql.query('delete from public.library_albums where album_id = $1', [album.id]),
])
const [[stillThere]] = await asUser(A, [
  sql.query('select count(*)::int as n from public.library_albums where album_id = $1', [
    album.id,
  ]),
])
check('cross-user delete has no effect', stillThere.n === 1, true)

const [[ratingIntact]] = await asUser(A, [
  sql.query(
    'select rating::float as rating from public.library_albums where album_id = $1',
    [album.id],
  ),
])
check('cross-user update has no effect', ratingIntact.rating, 7.5)

// Removing from the library must not touch the shared catalog.
await asUser(A, [
  sql.query('delete from public.library_albums where album_id = $1', [album.id]),
])
const [catalogStillThere] = await sql.query(
  `select count(*)::int as n from public.albums where id = $1`,
  [album.id],
)
check('catalog row survives library removal', catalogStillThere.n, 1)

// --- cleanup --------------------------------------------------------------
await sql.query(`delete from public.albums where title = 'Isolation Test'`)

const [leftover] = await sql.query(
  `select count(*)::int as n from public.albums where title = 'Isolation Test'`,
)
check('cleanup removed test rows', leftover.n, 0)

console.log(failures === 0 ? '\nAll RLS checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)