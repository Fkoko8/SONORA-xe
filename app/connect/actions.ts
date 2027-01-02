'use server'

import { redirect } from 'next/navigation'

import { removeLastfmLink, saveLastfmLink } from '@/lib/accounts'
import { requireAccount } from '@/lib/auth'
import { toLbUsername, validateToken } from '@/lib/listenbrainz'
import { clearSession } from '@/lib/session'

/**
 * Detaching only removes the link. The local SONORA account stays signed in —
 * it is a different credential with a different lifetime, and unlinking Last.fm
 * should not log the user out of their own library.
 */
export async function removeLastfmLinkAction(): Promise<void> {
  const account = await requireAccount()
  await removeLastfmLink(account.id)
  await clearSession()
  redirect('/connect')
}

export async function connectListenBrainzAction(formData: FormData): Promise<void> {
  const account = await requireAccount()
  const token = String(formData.get('token') ?? '').trim()
  const name = /^[0-9a-f-]{36}$/i.test(token) ? await validateToken(token).catch(() => null) : null
  if (!name) redirect('/connect?error=Nie udało się zweryfikować tokenu ListenBrainz')

  // The link table stores any provider: the prefixed username marks ListenBrainz.
  await saveLastfmLink(account.id, toLbUsername(name), token)
  await clearSession()
  redirect('/dashboard')
}
