import { decryptSecret, encryptSecret } from '@/lib/crypto'
import { asInstanceOne, asUser, asUserOne, q } from '@/lib/db'
import type { LastfmCredentials } from '@/lib/lastfm'

const ROW_ID = 'lastfm'

/** Own key derivation domain, so app credentials and session keys differ. */
const PURPOSE = 'lastfm-app-credentials'

export type CredentialSource = 'env' | 'database' | 'none'

export type StoredCredentials = {
  apiKey: string | null
  updatedAt: string | null
  updatedBy: string | null
}

/**
 * The shared secret is stored encrypted rather than in plain text, so a
 * database dump alone does not expose the key that can sign Last.fm calls.
 * See `lib/crypto.ts` for the derivation.
 */
function encrypt(plain: string) {
  return encryptSecret(plain, PURPOSE)
}

function decrypt(payload: string): string | null {
  return decryptSecret(payload, PURPOSE)
}

export async function getStoredCredentials(username?: string): Promise<StoredCredentials> {
  const query = q(`select api_key, updated_at, updated_by from public.app_settings where id = $1`, [ROW_ID])
  const row = username
    ? await asUserOne<Record<string, unknown>>(username, [query])
    : await asInstanceOne<Record<string, unknown>>([query])

  return {
    apiKey: (row?.api_key as string) ?? null,
    updatedAt: (row?.updated_at as string) ?? null,
    updatedBy: (row?.updated_by as string) ?? null,
  }
}

export async function saveCredentials(
  credentials: LastfmCredentials,
  updatedBy: string,
): Promise<void> {
  if (!updatedBy.trim()) throw new Error('A Last.fm username is required to own API credentials.')
  await asUser(updatedBy, [
    q(
      `insert into public.app_settings as current_settings (id, api_key, api_secret_encrypted, updated_by)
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

export async function clearCredentials(username: string): Promise<void> {
  await asUser(username, [q(`delete from public.app_settings where id = $1`, [ROW_ID])])
}

export async function credentialsFromDatabase(username?: string): Promise<LastfmCredentials | null> {
  const query = q(`select api_key, api_secret_encrypted from public.app_settings where id = $1`, [ROW_ID])
  const row = username
    ? await asUserOne<Record<string, unknown>>(username, [query])
    : await asInstanceOne<Record<string, unknown>>([query])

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
export async function resolveCredentials(username?: string): Promise<{
  credentials: LastfmCredentials | null
  source: CredentialSource
}> {
  const fromEnv = envCredentials()
  if (fromEnv) return { credentials: fromEnv, source: 'env' }

  try {
    const fromDb = await credentialsFromDatabase(username)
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
