import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

import { asInstance, asInstanceOne, asUser, q } from '@/lib/db'
import type { LastfmCredentials } from '@/lib/lastfm'

const ROW_ID = 'lastfm'

export type CredentialSource = 'env' | 'database' | 'none'

export type StoredCredentials = {
  apiKey: string | null
  updatedAt: string | null
  updatedBy: string | null
}

/**
 * The shared secret is stored encrypted rather than in plain text, so a
 * database dump alone does not expose the key that can sign Last.fm calls.
 * The encryption key is derived from SESSION_SECRET, which lives only in the
 * server environment.
 */
function encryptionKey() {
  const secret = process.env.SESSION_SECRET
  if (!secret) {
    throw new Error(
      'SESSION_SECRET is not set — cannot encrypt Last.fm credentials. Add it in Settings → Environment.',
    )
  }
  // Fixed salt is fine here: the key is already high-entropy and we need it
  // to be reproducible across restarts.
  return scryptSync(secret, 'sonora-app-settings', 32)
}

function encrypt(plain: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`
}

function decrypt(payload: string): string | null {
  const [version, ivPart, tagPart, dataPart] = payload.split(':')
  if (version !== 'v1' || !ivPart || !tagPart || !dataPart) return null

  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      encryptionKey(),
      Buffer.from(ivPart, 'base64url'),
    )
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'))
    return Buffer.concat([
      decipher.update(Buffer.from(dataPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    // Happens when SESSION_SECRET changed; the stored value is unusable, so we
    // fall back to asking for the credentials again instead of crashing.
    return null
  }
}

export async function getStoredCredentials(): Promise<StoredCredentials> {
  const row = await asInstanceOne<Record<string, unknown>>([
    q(`select api_key, updated_at, updated_by from public.app_settings where id = $1`, [ROW_ID]),
  ])

  return {
    apiKey: (row?.api_key as string) ?? null,
    updatedAt: (row?.updated_at as string) ?? null,
    updatedBy: (row?.updated_by as string) ?? null,
  }
}

export async function saveCredentials(
  credentials: LastfmCredentials,
  updatedBy: string | null = null,
): Promise<void> {
  await asInstance([
    q(
      `insert into public.app_settings (id, api_key, api_secret_encrypted, updated_by)
       values ($1, $2, $3, $4)
       on conflict (id) do update set
         api_key = excluded.api_key,
         api_secret_encrypted = excluded.api_secret_encrypted,
         updated_by = excluded.updated_by,
         updated_at = now()`,
      [ROW_ID, credentials.apiKey, encrypt(credentials.apiSecret), updatedBy],
    ),
  ])
}

/** Records who confirmed the saved credentials once the sign-in succeeds. */
export async function markCredentialsOwner(username: string): Promise<void> {
  await asUser(username, [
    q(
      `update public.app_settings set updated_by = $2
       where id = $1 and updated_by is null`,
      [ROW_ID, username],
    ),
  ])
}

export async function clearCredentials(): Promise<void> {
  await asInstance([q(`delete from public.app_settings where id = $1`, [ROW_ID])])
}

export async function credentialsFromDatabase(): Promise<LastfmCredentials | null> {
  const row = await asInstanceOne<Record<string, unknown>>([
    q(`select api_key, api_secret_encrypted from public.app_settings where id = $1`, [ROW_ID]),
  ])

  const apiKey = (row?.api_key as string) ?? ''
  const encrypted = (row?.api_secret_encrypted as string) ?? ''
  if (!apiKey || !encrypted) return null

  const apiSecret = decrypt(encrypted)
  if (!apiSecret) return null

  return { apiKey, apiSecret }
}

/**
 * Resolution order for the connect screen:
 *   1. environment variables — the operator's explicit configuration,
 *   2. the encrypted row in the database — saved once through the profile,
 *   3. nothing, which means the user has to paste the keys one time.
 *
 * No identity is required, because the credentials are needed *before* anyone
 * is signed in — they are what the sign-in itself depends on.
 */
export async function resolveCredentials(): Promise<{
  credentials: LastfmCredentials | null
  source: CredentialSource
}> {
  const fromEnv = envCredentials()
  if (fromEnv) return { credentials: fromEnv, source: 'env' }

  try {
    const fromDb = await credentialsFromDatabase()
    if (fromDb) return { credentials: fromDb, source: 'database' }
  } catch {
    // A missing or unreachable database must not break the connect screen.
  }

  return { credentials: null, source: 'none' }
}

function envCredentials(): LastfmCredentials | null {
  const apiKey = process.env.LASTFM_API_KEY
  const apiSecret = process.env.LASTFM_API_SECRET
  if (!apiKey || !apiSecret) return null
  return { apiKey, apiSecret }
}
