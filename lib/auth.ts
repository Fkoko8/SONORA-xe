import { redirect } from 'next/navigation'

import { getSession } from '@/lib/session'
import type { LastfmSession } from '@/lib/lastfm'

/**
 * The Last.fm session is the only identity in SONORA, so every library query is
 * scoped by its username. There is deliberately no second auth system.
 */
export async function requireSession(): Promise<LastfmSession> {
  const session = await getSession()
  if (!session) redirect('/connect')
  return session
}

export async function optionalSession(): Promise<LastfmSession | null> {
  return getSession()
}
