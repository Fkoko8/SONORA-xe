/**
 * Proves that RLS isolates users, rather than assuming it.
 *
 *   node scripts/verify-rls.mjs
 */
import { neon } from '@neondatabase/serverless'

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

// --- arrange ---------------------------------------------------------------
await asUser(A, [sql`delete from public.albums where username in (${A}, ${B})`])
await asUser(B, [sql`delete from public.albums where username in (${A}, ${B})`])
await asUser(A, [
  sql`insert into public.albums (username, title, artist, status, rating)
      values (${A}, 'Isolation Test', 'Verifier', 'listened', 7.5)`,
])

// --- assert ----------------------------------------------------------------
const [[ownRow]] = await asUser(A, [
  sql`select count(*)::int as n from public.albums where username = ${A}`,
])
check('owner sees own album', ownRow.n, 1)

const [[otherRow]] = await asUser(B, [
  sql`select count(*)::int as n from public.albums`,
])
check("other user sees nothing in 'select *'", otherRow.n, 0)

const noIdentity = await sql.transaction([
  sql.query('set local role sonora_app'),
  sql`select count(*)::int as n from public.albums`,
])
check('role without app.username -> fails closed', noIdentity[1][0].n, 0)

let crossWriteBlocked = false
try {
  await asUser(B, [
    sql`insert into public.albums (username, title, artist) values (${A}, 'Stolen', 'Attacker')`,
  ])
} catch {
  crossWriteBlocked = true
}
check('cross-user insert rejected', crossWriteBlocked, true)

await asUser(B, [sql`delete from public.albums where username = ${A}`])
const [[stillThere]] = await asUser(A, [
  sql`select count(*)::int as n from public.albums where username = ${A}`,
])
check('cross-user delete has no effect', stillThere.n === 1, true)

// --- cleanup ---------------------------------------------------------------
await asUser(A, [sql`delete from public.albums where username in (${A}, ${B})`])
await asUser(B, [sql`delete from public.albums where username in (${A}, ${B})`])

const [[leftover]] = await asUser(A, [
  sql`select count(*)::int as n from public.albums where username in (${A}, ${B})`,
])
check('cleanup removed test rows', leftover.n, 0)

console.log(failures === 0 ? '\nAll RLS checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
