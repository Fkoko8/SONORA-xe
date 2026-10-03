/**
 * Applies db/schema.sql to the Neon database.
 *
 * Reads DATABASE_URL from the environment, so the connection string never has
 * to be copied into a shell command or a chat message.
 *
 *   node scripts/migrate.mjs
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { neon } from '@neondatabase/serverless'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

/**
 * Loads .env into process.env without overwriting anything already exported,
 * so an explicit `DATABASE_URL=… node scripts/migrate.mjs` still wins. Next.js
 * loads this file for the app itself; a bare `node` process does not.
 */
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

/**
 * The migration order matters: 002 rewrites `albums` into the catalog and moves
 * user data out, and schema.sql then re-applies grants and RLS policies for the
 * new shape. Running schema.sql first would just create empty new tables and
 * leave the old columns in place.
 *
 * Files under db/migrations are one-shot and are recorded in
 * `schema_migrations`, so re-running the script does not replay a data migration
 * against a database it already reshaped. `schema.sql` is idempotent by design
 * (every statement is `if not exists` / `create or replace`) and therefore runs
 * every time — that is how grants and policies stay in sync with the file.
 */
const MIGRATIONS = existsSync(join(root, 'db', 'migrations'))
  ? readdirSync(join(root, 'db', 'migrations'))
      .filter((name) => name.endsWith('.sql'))
      .sort()
  : []

const TRACKING_TABLE = `create table if not exists public.schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
)`

/**
 * Splits a SQL script on statement boundaries while leaving dollar-quoted
 * blocks (DO $$ ... $$) and string literals intact.
 */
function splitStatements(script) {
  const statements = []
  let current = ''
  let dollarTag = null
  let inSingleQuote = false
  let blockCommentDepth = 0

  for (let i = 0; i < script.length; i += 1) {
    const char = script[i]
    const rest = script.slice(i)

    if (blockCommentDepth > 0) {
      if (rest.startsWith('/*')) {
        blockCommentDepth += 1
        i += 1
      } else if (rest.startsWith('*/')) {
        blockCommentDepth -= 1
        i += 1
      }
      continue
    }

    if (dollarTag) {
      if (rest.startsWith(dollarTag)) {
        current += dollarTag
        i += dollarTag.length - 1
        dollarTag = null
        continue
      }
    } else if (inSingleQuote) {
      if (char === "'") inSingleQuote = false
    } else if (char === "'") {
      inSingleQuote = true
    } else if (char === '$') {
      const match = rest.match(/^\$[A-Za-z_]*\$/)
      if (match) {
        dollarTag = match[0]
        current += dollarTag
        i += dollarTag.length - 1
        continue
      }
    } else if (rest.startsWith('/*')) {
      // Postgres block comments nest, so track the depth.
      blockCommentDepth = 1
      i += 1
      continue
    } else if (char === '-' && rest.startsWith('--')) {
      const newline = script.indexOf('\n', i)
      i = newline === -1 ? script.length : newline
      continue
    } else if (char === ';') {
      statements.push(current.trim())
      current = ''
      continue
    }

    current += char
  }

  if (current.trim()) statements.push(current.trim())
  return statements.filter((statement) => statement.length > 0)
}

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Add it in Settings → Environment first.')
  process.exit(1)
}

const client = neon(url)

await client.query(TRACKING_TABLE)

// The HTTP driver returns rows either as an array of objects or wrapped in
// `{ rows }` depending on version, so both shapes are accepted here.
const result = await client.query('select name from public.schema_migrations')
const appliedRows = Array.isArray(result) ? result : (result?.rows ?? [])
const appliedMigrations = new Set(appliedRows.map((row) => row.name))

let applied = 0
for (const name of MIGRATIONS) {
  if (appliedMigrations.has(name)) {
    console.log(`\ndb/migrations/${name}\n  -- already applied, skipped`)
    continue
  }

  const file = join(root, 'db', 'migrations', name)
  console.log(`\ndb/migrations/${name}`)

  for (const statement of splitStatements(readFileSync(file, 'utf8'))) {
    const label = statement.split('\n')[0].slice(0, 72)
    try {
      await client.query(statement)
      applied += 1
      console.log(`  ok  ${label}`)
    } catch (error) {
      console.error(`FAIL  ${label}`)
      console.error(`      ${error.message}`)
      process.exit(1)
    }
  }

  // Recorded only after every statement succeeded, so a failed run is retried
  // in full instead of being silently treated as done.
  await client.query('insert into public.schema_migrations (name) values ($1)', [name])
  console.log(`  -- recorded in schema_migrations`)
}

console.log('\ndb/schema.sql')
for (const statement of splitStatements(readFileSync(join(root, 'db', 'schema.sql'), 'utf8'))) {
  const label = statement.split('\n')[0].slice(0, 72)
  try {
    await client.query(statement)
    applied += 1
    console.log(`  ok  ${label}`)
  } catch (error) {
    console.error(`FAIL  ${label}`)
    console.error(`      ${error.message}`)
    process.exit(1)
  }
}

console.log(`\nApplied ${applied} statements.`)
