/**
 * Creates a local SONORA account session for authenticated HTTP development
 * checks and prints the cookie pair to pass to scripts/call-action.mjs.
 *
 *   COOKIE="$(node scripts/dev-session.mjs <sonora-login>)" \
 *     node scripts/call-action.mjs <actionId> <path> '<jsonFields>'
 *
 * This uses DATABASE_URL and writes one short-lived token to local_sessions.
 */
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { neon } from '@neondatabase/serverless'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

// Next.js loads .env automatically; a standalone Node process does not.
const envFile = join(root, '.env')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 0) continue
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

const login = process.argv[2]?.trim()
if (!login) {
  console.error('Usage: node scripts/dev-session.mjs <sonora-login>')
  process.exit(1)
}

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set.')
  process.exit(1)
}

const sql = neon(process.env.DATABASE_URL)
const [account] = await sql.query(
  'select id from public.accounts where login_key = lower($1) limit 1',
  [login],
)

if (!account?.id) {
  console.error(`SONORA account "${login}" was not found.`)
  process.exit(1)
}

const token = randomBytes(32).toString('base64url')
const tokenHash = createHash('sha256').update(token).digest('base64url')
const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()

await sql.query(
  `insert into public.local_sessions (account_id, token_hash, expires_at)
   values ($1, $2, $3)`,
  [account.id, tokenHash, expiresAt],
)

console.log(`sonora_account=${token}`)
