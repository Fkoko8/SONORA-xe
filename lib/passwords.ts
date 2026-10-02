import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

/**
 * Password hashing for local SONORA accounts.
 *
 * scrypt comes from `node:crypto`, so there is no dependency to keep current,
 * and it is the memory-hard function Node ships with. The parameters below are
 * the standard interactive-login profile (roughly 16 MB and ~16 bytes of salted
 * output per hash).
 */
const N = 16384
const R = 8
const P = 1
const KEY_LENGTH = 64
const SALT_LENGTH = 16

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, { N, r: R, p: P }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

/** Returns `scrypt$N$r$p$salt$digest`, with the parameters kept alongside. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH)
  const digest = await derive(password, salt)
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${digest.toString('base64')}`
}

/**
 * Constant-time comparison, and `false` for anything that is not a digest this
 * module produced — a malformed row must never authenticate.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false

  const [, nRaw, rRaw, pRaw, saltRaw, digestRaw] = parts
  const N = Number(nRaw)
  const R = Number(rRaw)
  const P = Number(pRaw)
  if (!Number.isInteger(N) || !Number.isInteger(R) || !Number.isInteger(P)) return false

  let salt: Buffer
  let expected: Buffer
  try {
    salt = Buffer.from(saltRaw, 'base64')
    expected = Buffer.from(digestRaw, 'base64')
  } catch {
    return false
  }
  if (salt.length === 0 || expected.length === 0) return false

  const digest = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, expected.length, { N, r: R, p: P }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })

  return digest.length === expected.length && timingSafeEqual(digest, expected)
}
