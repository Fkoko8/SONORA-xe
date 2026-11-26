/**
 * Coalesces overlapping Last.fm syncs in one Node.js process.
 * Use a database/distributed lease before adding multiple app replicas.
 */
const inFlight = new Map<string, Promise<unknown>>()

export async function singleFlight<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key)
  if (existing) return existing as Promise<T>
  const pending = Promise.resolve().then(operation)
  inFlight.set(key, pending)
  try {
    return await pending
  } finally {
    if (inFlight.get(key) === pending) inFlight.delete(key)
  }
}
