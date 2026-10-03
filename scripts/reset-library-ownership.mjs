/**
 * One-off: treat the whole library as unowned, keeping only what is listened.
 *
 * The catalog was imported as a backlog of records to get to, so every album
 * landed in My Library with the status `want_to_listen` — a status that means
 * "not owned". That left two things wrong: the default roulette scope ("not in
 * your library") pointed at an empty set, and My Library claimed 106 albums
 * when none of them had been marked as owned.
 *
 * Everything except `listened` goes back to `want_to_listen`. Ratings, reviews,
 * notes, favourites and play counts are untouched — this only moves ownership,
 * so nothing the user wrote is lost.
 *
 *   pnpm library:reset-ownership          # show what would change
 *   pnpm library:reset-ownership --apply  # do it
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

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

const { q } = await import(join(root, 'lib', 'db.ts'))

const apply = process.argv.includes('--apply')

const before = await q(
  `select username, status, count(*)::int as n
     from public.library_albums
    group by username, status
    order by username, status`,
)

console.log('Stan przed:')
for (const row of before) {
  console.log(`  ${row.username}: ${row.status} → ${row.n}`)
}

if (!apply) {
  const changed = await q(
    `select count(*)::int as n from public.library_albums where status <> 'listened'`,
  )
  console.log(`\nBez --apply nic nie zostało zmienione. Do zresetowania: ${changed[0].n} wpisów.`)
  process.exit(0)
}

const updated = await q(
  `update public.library_albums
      set status = 'want_to_listen', updated_at = now()
    where status <> 'listened'
    returning album_id`,
)

// The default roulette scope answers "what should I listen to next", which is
// not what a scope saved before this change was asking for.
const preferences = await q(`select username from public.preferences`)
for (const row of preferences) {
  await q(
    `update public.preferences
        set roulette_filters = jsonb_set(roulette_filters, '{scope}', '"unplayed"'::jsonb)
      where username = $1`,
    [row.username],
  )
}
console.log(`\nZaktualizowany zakres ruletki dla ${preferences.length} użytkowników.`)

const after = await q(
  `select username, status, count(*)::int as n
     from public.library_albums
    group by username, status
    order by username, status`,
)

console.log('Stan po:')
for (const row of after) {
  console.log(`  ${row.username}: ${row.status} → ${row.n}`)
}
console.log(`\nZresetowano ${updated.length} wpisów.`)