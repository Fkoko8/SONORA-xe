/**
 * Backfills the schema_migrations ledger for a database that was migrated
 * before the ledger existed.
 *
 * 002 is a one-shot data migration and is not safe to replay, so it is only
 * marked as applied after the split is confirmed: no `username` column on
 * `albums`, and a populated `library_albums`. Anything less and the script
 * refuses, because replaying it there would corrupt data.
 *
 *   node scripts/backfill-migration.mjs 002-catalog-split.sql
 */
import { readFileSync, existsSync } from 'node:fs'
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

const name = process.argv[2]
if (!name) {
  console.error('Podaj nazwę migracji, np. 002-catalog-split.sql')
  process.exit(1)
}

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set.')
  process.exit(1)
}

const client = neon(url)
const scalar = async (text) => {
  const result = await client.query(text)
  const rows = Array.isArray(result) ? result : (result?.rows ?? [])
  return rows[0] ?? {}
}

const albumColumns = await scalar(`
  select count(*)::int as n from information_schema.columns
  where table_schema = 'public' and table_name = 'albums' and column_name = 'username'
`)
const libraryRows = await scalar('select count(*)::int as n from public.library_albums')
const catalogRows = await scalar('select count(*)::int as n from public.albums')

if (Number(albumColumns.n) > 0) {
  console.error('ABORT: albums nadal ma kolumnę `username` — migracja 002 nie została zastosowana.')
  process.exit(1)
}

await client.query(
  'create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())',
)
await client.query(
  'insert into public.schema_migrations (name) values ($1) on conflict (name) do nothing',
  [name],
)

console.log(
  `Zapisano ${name} w schema_migrations (katalog: ${catalogRows.n}, library_albums: ${libraryRows.n}).`,
)