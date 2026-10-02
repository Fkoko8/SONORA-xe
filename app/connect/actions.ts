'use server'

import { redirect } from 'next/navigation'

import { removeLastfmLink } from '@/lib/accounts'
import { requireAccount } from '@/lib/auth'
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
