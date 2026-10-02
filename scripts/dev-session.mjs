/**
 * Prints a signed `scrobble_session` cookie so authenticated pages can be
 * exercised over HTTP during development.
 *
 *   node scripts/dev-session.mjs <lastfm-username>
 *
 * It only signs a cookie; no Last.fm call is made, so read-only library pages
 * work while calls that need a session key will fail gracefully.
 */
import { createHmac } from 'node:crypto'

const username = process.argv[2]
if (!username) {
  console.error('Usage: node scripts/dev-session.mjs <lastfm-username>')
  process.exit(1)
}

const secret = process.env.SESSION_SECRET
if (!secret) {
  console.error('SESSION_SECRET is not set.')
  process.exit(1)
}

const session = {
  apiKey: process.env.LASTFM_API_KEY ?? '',
  apiSecret: process.env.LASTFM_API_SECRET ?? '',
  sk: 'dev-session-key',
  name: username,
}

const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url')
const signature = createHmac('sha256', secret).update(payload).digest('base64url')

console.log(`${payload}.${signature}`)
