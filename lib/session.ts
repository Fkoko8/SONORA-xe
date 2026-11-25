import { cookies } from 'next/headers'

import { decryptSecret, encryptSecret } from '@/lib/crypto'
import type { LastfmCredentials } from '@/lib/lastfm'

const COOKIE_NAME = 'scrobble_session'
const PENDING_COOKIE_NAME = 'scrobble_pending'
const PENDING_MAX_AGE = 60 * 60
const PENDING_PURPOSE = 'lastfm-pending-credentials'

/**
 * Last.fm session keys are stored encrypted against the local SONORA account.
 * The temporary auth handoff also uses authenticated encryption: a signed
 * Base64 payload would protect integrity but expose the Shared Secret.
 */
export async function clearSession() {
  const store = await cookies()
  store.delete(COOKIE_NAME)
  store.delete(PENDING_COOKIE_NAME)
}

/** Remove only the legacy direct-session cookie, without touching auth handoff. */
export async function clearLegacySessionCookie() {
  const store = await cookies()
  store.delete(COOKIE_NAME)
}

export async function setPendingCredentials(credentials: LastfmCredentials) {
  const store = await cookies()
  const encrypted = encryptSecret(JSON.stringify(credentials), PENDING_PURPOSE)
  store.set(PENDING_COOKIE_NAME, encrypted, {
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

  const decoded = decryptSecret(raw, PENDING_PURPOSE)
  if (!decoded) return null

  try {
    const value = JSON.parse(decoded) as Partial<LastfmCredentials>
    if (
      typeof value.apiKey !== 'string' ||
      typeof value.apiSecret !== 'string' ||
      !value.apiKey ||
      !value.apiSecret
    ) {
      return null
    }
    return { apiKey: value.apiKey, apiSecret: value.apiSecret }
  } catch {
    return null
  }
}

export function credentialsFromEnv(): LastfmCredentials | null {
  const apiKey = process.env.LASTFM_API_KEY
  const apiSecret = process.env.LASTFM_API_SECRET
  if (!apiKey || !apiSecret) return null
  return { apiKey, apiSecret }
}
