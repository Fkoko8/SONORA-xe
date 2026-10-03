/**
 * Diagnoses Last.fm search calls the way lib/lastfm.ts makes them: signed
 * POST, optionally carrying the session key. Prints only counts and error
 * codes — never the key, secret or session.
 *
 *   node scripts/debug-lastfm-search.mjs [query]
 */
import { createHash } from 'node:crypto'

const apiKey = process.env.LASTFM_API_KEY
const apiSecret = process.env.LASTFM_API_SECRET ?? ''
const query = process.argv[2] ?? 'radiohead'

if (!apiKey) {
  console.error('LASTFM_API_KEY is not set.')
  process.exit(1)
}

// Mirrors signCall() in lib/lastfm.ts: sort keys, drop format/callback.
function signCall(params) {
  const base = Object.entries(params)
    .filter(([key, value]) => value !== undefined && value !== '' && key !== 'format' && key !== 'callback')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => key + value)
    .join('')
  return createHash('md5').update(base + apiSecret).digest('hex')
}

async function call(method, field, { withSession }) {
  const params = {
    method,
    api_key: apiKey,
    format: 'json',
    [field]: query,
    limit: 6,
    autocorrect: 1,
    ...(withSession ? { sk: 'dev-session-key' } : {}),
  }
  const body = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) body.append(key, String(value))
  body.append('api_sig', signCall(params))

  const res = await fetch('https://ws.audioscrobbler.com/2.0/', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
  const payload = await res.json()
  if (typeof payload.error === 'number') {
    return { error: `${payload.error} ${payload.message}` }
  }
  const list =
    payload?.results?.trackmatches?.track ??
    payload?.results?.artistmatches?.artist ??
    payload?.results?.albummatches?.album ??
    []
  return { count: Array.isArray(list) ? list.length : 'shape?' }
}

for (const [method, field] of [
  ['artist.search', 'artist'],
  ['album.search', 'album'],
  ['track.search', 'track'],
]) {
  const without = await call(method, field, { withSession: false })
  const withSess = await call(method, field, { withSession: true })
  console.log(
    `${method}: without sk -> ${without.error ?? without.count} | with sk -> ${withSess.error ?? withSess.count}`,
  )
}
