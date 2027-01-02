import { isListenBrainz } from '@/lib/listenbrainz'
import { createHash, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'

import { resolveCredentials } from '@/lib/app-settings'
import { decryptSecret, encryptSecret } from '@/lib/crypto'
import { asAccount, asAccountOne, asAnonymous, asSessionTokenOne, hasDatabase, q } from '@/lib/db'
import type { LastfmSession } from '@/lib/lastfm'
import { hashPassword, verifyPassword } from '@/lib/passwords'

const COOKIE_NAME = 'sonora_account'
/** A month without typing a password, then it rolls over on every visit. */
const SESSION_DAYS = 30
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000
/** Below this, the session is extended instead of expiring mid-use. */
const RENEW_BELOW_MS = 15 * 24 * 60 * 60 * 1000

const LINK_PURPOSE = 'lastfm-session-key'

export type LocalAccount = {
  id: string
  login: string
  createdAt: string
  lastLoginAt: string | null
}

/** The Last.fm identity attached to a local account, with the credentials to use it. */
export type LastfmLink = {
  lastfmUsername: string
  sk: string
  apiKey: string
  apiSecret: string
  linkedAt: string | null
}

export const MIN_PASSWORD_LENGTH = 8

export class AuthError extends Error {
  constructor(
    message: string,
    readonly code: 'login_taken' | 'invalid_credentials' | 'weak_password',
  ) {
    super(message)
  }
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('base64url')
}

/* ------------------------------------------------------------------ */
/* Registration and sign-in                                            */
/* ------------------------------------------------------------------ */

/**
 * A shared minimum is the one thing the server can enforce for every account,
 * so it is checked before any digest is computed.
 */
export function assertPasswordStrength(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new AuthError(
      `Hasło musi mieć co najmniej ${MIN_PASSWORD_LENGTH} znaków.`,
      'weak_password',
    )
  }
  if (password.length > 200) {
    throw new AuthError('Hasło jest zbyt długie (maksymalnie 200 znaków).', 'weak_password')
  }
}

/** A digest that cannot match, used only to keep the timing of a miss constant. */
const DECOY_DIGEST =
  'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'

/**
 * Creating an account and reading its digest both go through SECURITY DEFINER
 * functions: a caller signing up or signing in has no identity to be filtered
 * by yet, so no policy could match them.
 */
export async function registerAccount(login: string, password: string): Promise<LocalAccount> {
  const trimmed = login.trim()
  if (trimmed.length < 3) {
    throw new AuthError('Login musi mieć co najmniej 3 znaki.', 'weak_password')
  }
  assertPasswordStrength(password)

  const passwordHash = await hashPassword(password)

  let rows: Record<string, unknown>[]
  try {
    const results = await asAnonymous([
      q(`select public.register_account($1, $2) as id`, [trimmed, passwordHash]),
    ])
    rows = results[0]
  } catch (error) {
    // The function raises on a duplicate rather than revealing which logins
    // exist; 23505 is the unique index on `login_key` doing exactly that.
    if ((error as { code?: string }).code === '23505') {
      throw new AuthError('Ten login jest już zajęty.', 'login_taken')
    }
    throw error
  }

  const id = (rows[0]?.id as string | undefined) ?? null
  if (!id) throw new AuthError('Ten login jest już zajęty.', 'login_taken')

  return { id, login: trimmed, createdAt: new Date().toISOString(), lastLoginAt: null }
}

export async function authenticate(login: string, password: string): Promise<LocalAccount> {
  const [rows] = await asAnonymous([
    q(`select account_id, login, password_hash from public.account_credentials($1)`, [
      login.trim(),
    ]),
  ])
  const row = rows[0] as Record<string, unknown> | undefined

  if (!row) {
    // Hash anyway, so a missing login and a wrong password cost the same.
    await verifyPassword(password, DECOY_DIGEST)
    throw new AuthError('Nieprawidłowy login lub hasło.', 'invalid_credentials')
  }

  const valid = await verifyPassword(password, String(row.password_hash))
  if (!valid) {
    throw new AuthError('Nieprawidłowy login lub hasło.', 'invalid_credentials')
  }

  const accountId = String(row.account_id)
  await asAccount(accountId, null, [
    q(`update public.accounts set last_login_at = now() where id = $1`, [accountId]),
  ])

  const account = await getAccount(accountId)
  return account ?? { id: accountId, login: String(row.login), createdAt: '', lastLoginAt: null }
}

export async function getAccount(accountId: string): Promise<LocalAccount | null> {
  const row = await asAccountOne<Record<string, unknown>>(accountId, null, [
    q(`select id, login, created_at, last_login_at from public.accounts where id = $1`, [
      accountId,
    ]),
  ])
  if (!row) return null

  return {
    id: String(row.id),
    login: String(row.login),
    createdAt: String(row.created_at),
    lastLoginAt: (row.last_login_at as string) ?? null,
  }
}

export async function changePassword(accountId: string, current: string, next: string) {
  const row = await asAccountOne<{ password_hash: string }>(accountId, null, [
    q(`select password_hash from public.accounts where id = $1`, [accountId]),
  ])
  if (!row || !(await verifyPassword(current, row.password_hash))) {
    throw new AuthError('Obecne hasło jest nieprawidłowe.', 'invalid_credentials')
  }
  if (current === next) {
    throw new AuthError('Nowe hasło musi różnić się od obecnego.', 'weak_password')
  }

  assertPasswordStrength(next)
  const passwordHash = await hashPassword(next)

  const store = await cookies()
  const currentToken = store.get(COOKIE_NAME)?.value
  const currentTokenHash = currentToken ? hashToken(currentToken) : ''
  await asAccount(accountId, null, [
    q(`update public.accounts set password_hash = $2 where id = $1`, [accountId, passwordHash]),
    q(`delete from public.local_sessions where account_id = $1 and ($2 = '' or token_hash <> $2)`, [accountId, currentTokenHash]),
  ])
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  }
}

/**
 * The cookie carries a random token and the database only ever sees its
 * SHA-256, so neither a dump nor a stolen row can be turned back into a login.
 */
export async function startAccountSession(accountId: string) {
  const token = randomBytes(32).toString('base64url')

  await asAccount(accountId, null, [
    q(`delete from public.local_sessions where expires_at < now()`, []),
    q(`insert into public.local_sessions (account_id, token_hash, expires_at) values ($1, $2, $3)`, [
      accountId,
      hashToken(token),
      new Date(Date.now() + SESSION_MS).toISOString(),
    ]),
  ])

  const store = await cookies()
  store.set(COOKIE_NAME, token, cookieOptions(Math.floor(SESSION_MS / 1000)))
}

/**
 * Resolving the token is necessarily two statements: the session row reveals
 * which account it belongs to, and only then can that account be published as
 * the identity for the rest of the work.
 */
export async function getAccountSession(): Promise<LocalAccount | null> {
  // No database configured means nobody can be signed in. Resolving the
  // cookie would only throw, and every page asks for the account before it
  // decides what to render — so a missing DATABASE_URL would turn the whole
  // site into a 500 instead of simply showing the signed-out view.
  if (!hasDatabase()) return null

  const store = await cookies()
  const token = store.get(COOKIE_NAME)?.value
  if (!token) return null

  const tokenHash = hashToken(token)

  const session = await asSessionTokenOne<Record<string, unknown>>(tokenHash, [
    q(`select account_id, expires_at from public.local_sessions
       where token_hash = $1 and expires_at > now()`, [
      tokenHash,
    ]),
  ])
  if (!session) return null

  const account = await getAccount(String(session.account_id))
  if (!account) return null

  // Sliding expiry, so an account in daily use never gets logged out.
  const expiresAt = new Date(String(session.expires_at)).getTime()
  if (Number.isFinite(expiresAt) && expiresAt - Date.now() < RENEW_BELOW_MS) {
    await asAccount(account.id, null, [
      q(`update public.local_sessions set expires_at = $2 where token_hash = $1`, [
        tokenHash,
        new Date(Date.now() + SESSION_MS).toISOString(),
      ]),
    ])
  }

  return account
}

export async function endAccountSession() {
  const store = await cookies()
  const token = store.get(COOKIE_NAME)?.value

  if (token) {
    const tokenHash = hashToken(token)
    const session = await asSessionTokenOne<{ account_id: string }>(tokenHash, [
      q(`select account_id from public.local_sessions where token_hash = $1`, [tokenHash]),
    ]).catch(() => null)

    if (session?.account_id) {
      await asAccount(String(session.account_id), null, [
        q(`delete from public.local_sessions where token_hash = $1`, [tokenHash]),
      ]).catch(() => {})
    }
  }

  store.delete(COOKIE_NAME)
}

/* ------------------------------------------------------------------ */
/* Last.fm link                                                        */
/* ------------------------------------------------------------------ */

/**
 * The session key is stored encrypted, so signing in to SONORA restores Last.fm
 * access without another trip to Last.fm — and revoking it is a single delete.
 */
export async function saveLastfmLink(accountId: string, lastfmUsername: string, sk: string) {
  await asAccount(accountId, null, [
    q(
      `insert into public.lastfm_links
         (account_id, lastfm_username, lastfm_username_key, session_key_encrypted)
       values ($1, $2, $3, $4)
       on conflict (account_id) do update set
         lastfm_username = excluded.lastfm_username,
         lastfm_username_key = excluded.lastfm_username_key,
         session_key_encrypted = excluded.session_key_encrypted,
         updated_at = now()`,
      [accountId, lastfmUsername, lastfmUsername.toLowerCase(), encryptSecret(sk, LINK_PURPOSE)],
    ),
  ])
}

export async function removeLastfmLink(accountId: string) {
  await asAccount(accountId, null, [
    q(`delete from public.lastfm_links where account_id = $1`, [accountId]),
  ])
}

/** Null when nothing is linked, or when the stored key cannot be decrypted. */
export async function getLastfmLink(accountId: string): Promise<LastfmLink | null> {
  const state = await getLastfmLinkState(accountId)
  if (state.state !== 'ready') return null

  // ListenBrainz needs only its own token; Last.fm keys are optional metadata access.
  const resolved = (await resolveCredentials()).credentials
  const credentials = isListenBrainz(state.lastfmUsername)
    ? (resolved ?? { apiKey: '', apiSecret: '' })
    : resolved
  if (!credentials) return null

  const sk = decryptSecret(state.cipher, LINK_PURPOSE)
  if (!sk) return null

  return {
    lastfmUsername: state.lastfmUsername,
    sk,
    apiKey: credentials.apiKey,
    apiSecret: credentials.apiSecret,
    linkedAt: state.linkedAt,
  }
}

export type LastfmLinkState =
  | { state: 'none' }
  /** A row exists but its key cannot be read — SESSION_SECRET has changed. */
  | { state: 'unreadable'; lastfmUsername: string }
  | {
      state: 'ready'
      lastfmUsername: string
      linkedAt: string | null
      /** Kept private: callers must go through `getLastfmLink`. */
      cipher: string
    }

/**
 * Reports *why* a link is unusable, which a bare null cannot: "never linked"
 * and "linked, but SESSION_SECRET changed" need very different responses from
 * the user, and silently treating them the same sends them in circles.
 */
export async function getLastfmLinkState(accountId: string): Promise<LastfmLinkState> {
  const row = await asAccountOne<Record<string, unknown>>(accountId, null, [
    q(
      `select lastfm_username, session_key_encrypted, linked_at
       from public.lastfm_links where account_id = $1`,
      [accountId],
    ),
  ])
  if (!row) return { state: 'none' }

  const lastfmUsername = String(row.lastfm_username)
  const cipher = (row.session_key_encrypted as string) ?? ''

  if (!cipher || !decryptSecret(cipher, LINK_PURPOSE)) {
    return { state: 'unreadable', lastfmUsername }
  }

  return { state: 'ready', lastfmUsername, linkedAt: (row.linked_at as string) ?? null, cipher }
}

/** Turns a stored link into the session shape every page already expects. */
export function linkToSession(link: LastfmLink): LastfmSession {
  return {
    apiKey: link.apiKey,
    apiSecret: link.apiSecret,
    sk: link.sk,
    name: link.lastfmUsername,
  }
}

export { SESSION_DAYS }
