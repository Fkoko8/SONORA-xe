import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'

import type { LastfmCredentials, LastfmSession } from '@/lib/lastfm'

const COOKIE_NAME = 'scrobble_session'
const PENDING_COOKIE_NAME = 'scrobble_pending'
const MAX_AGE = 60 * 60 * 24 * 365
const PENDING_MAX_AGE = 60 * 60

/**
 * The key that signs session cookies.
 *
 * In development a fixed fallback keeps `next dev` usable with no setup. In
 * production that same fallback would be a hardcoded secret everyone has, which
 * would let anyone mint a session cookie for any Last.fm user, so a missing
 * SESSION_SECRET is a hard failure instead.
 */
function signingSecret() {
  const secret = process.env.SESSION_SECRET
  if (secret) return secret
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'SESSION_SECRET is not set — session cookies cannot be signed safely. Add it in Settings → Environment.',
    )
  }
  return 'scrobble-dev-secret-change-me'
}

function sign(payload: string) {
  return createHmac('sha256', signingSecret()).update(payload).digest('base64url')
}

function encode(session: LastfmSession) {
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url')
  return `${payload}.${sign(payload)}`
}

function decode(raw: string): LastfmSession | null {
  const separator = raw.lastIndexOf('.')
  if (separator <= 0) return null

  const payload = raw.slice(0, separator)
  const signature = raw.slice(separator + 1)
  const expected = sign(payload)

  const given = Buffer.from(signature)
  const want = Buffer.from(expected)
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null

  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as LastfmSession
  } catch {
    return null
  }
}

export async function getSession(): Promise<LastfmSession | null> {
  const store = await cookies()
  const raw = store.get(COOKIE_NAME)?.value
  const session = raw ? decode(raw) : null
  if (!session?.sk || !session?.apiKey || !session?.name) return null
  return session
}

export async function setSession(session: LastfmSession) {
  const store = await cookies()
  store.set(COOKIE_NAME, encode(session), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE,
  })
}

export async function clearSession() {
  const store = await cookies()
  store.delete(COOKIE_NAME)
  store.delete(PENDING_COOKIE_NAME)
}

/**
 * Credentials collected on the connect screen have to survive the round trip
 * to Last.fm and back, so they are parked in a short-lived cookie.
 */
export async function setPendingCredentials(credentials: LastfmCredentials) {
  const store = await cookies()
  store.set(PENDING_COOKIE_NAME, encode({ ...credentials, sk: '', name: '' }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: PENDING_MAX_AGE,
  })
}

export async function getPendingCredentials(): Promise<LastfmCredentials | null> {
  const store = await cookies()
  const raw = store.get(PENDING_COOKIE_NAME)?.value
  if (!raw) return null
  const session = decode(raw)
  if (!session?.apiKey || !session.apiSecret) return null
  return { apiKey: session.apiKey, apiSecret: session.apiSecret }
}

export function credentialsFromEnv(): { apiKey: string; apiSecret: string } | null {
  const apiKey = process.env.LASTFM_API_KEY
  const apiSecret = process.env.LASTFM_API_SECRET
  if (!apiKey || !apiSecret) return null
  return { apiKey, apiSecret }
}