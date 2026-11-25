import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

/**
 * Secrets at rest in Postgres are encrypted rather than stored in plain text,
 * so a database dump alone does not expose anything usable. The key is derived
 * from SESSION_SECRET, which lives only in the server environment.
 *
 * `purpose` gives every secret its own derived key, so a ciphertext for one
 * purpose can never be decrypted as another.
 */
function encryptionKey(purpose: string) {
  const secret =
    process.env.SESSION_SECRET ??
    (process.env.NODE_ENV === 'production' ? null : 'scrobble-dev-secret-change-me')
  if (!secret) {
    throw new Error(
      'SESSION_SECRET is not set — cannot encrypt stored secrets. Add it in Settings → Environment.',
    )
  }
  // A fixed salt is fine: SESSION_SECRET is already high-entropy and the key
  // has to survive restarts and redeploys.
  return scryptSync(secret, `sonora:${purpose}`, 32)
}

export function encryptSecret(plain: string, purpose: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(purpose), iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`
}

export function decryptSecret(payload: string, purpose: string): string | null {
  const [version, ivPart, tagPart, dataPart] = payload.split(':')
  if (version !== 'v1' || !ivPart || !tagPart || !dataPart) return null

  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      encryptionKey(purpose),
      Buffer.from(ivPart, 'base64url'),
    )
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'))
    return Buffer.concat([
      decipher.update(Buffer.from(dataPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    // Happens when SESSION_SECRET changed, so the stored value is unusable.
    // Callers fall back to asking again rather than crashing.
    return null
  }
}
