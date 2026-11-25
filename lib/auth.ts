import { redirect } from 'next/navigation'

import { getAccountSession, getLastfmLink, linkToSession, type LocalAccount } from '@/lib/accounts'
import type { LastfmSession } from '@/lib/lastfm'

/**
 * Two identities, one login.
 *
 * A local SONORA account (login + password) is the identity everything belongs
 * to. The Last.fm account is attached to it as a revocable link, so signing in
 * restores Last.fm access from the stored session key instead of sending the
 * user back to Last.fm on every visit.
 *
 * Library rows stay keyed by the Last.fm login — that is what the RLS policies
 * on `albums`, `scrobbles` and friends already compare against — so nothing
 * below this file had to change when local accounts were introduced.
 */

export async function getAccount(): Promise<LocalAccount | null> {
  return getAccountSession()
}

export async function requireAccount(): Promise<LocalAccount> {
  const account = await getAccountSession()
  if (!account) redirect('/login')
  return account
}

/**
 * The Last.fm session is always restored from the encrypted account link.
 * Shared secrets and session keys are never read from a browser cookie.
 */
export async function requireSession(): Promise<LastfmSession> {
  const account = await getAccountSession()
  if (!account) redirect('/login')

  const link = await getLastfmLink(account.id)
  if (!link) redirect('/connect')

  return linkToSession(link)
}

export async function optionalSession(): Promise<LastfmSession | null> {
  const account = await getAccountSession()
  if (!account) return null

  const link = await getLastfmLink(account.id)
  return link ? linkToSession(link) : null
}

/**
 * Whether the signed-in account already has a usable Last.fm link. The connect
 * screen uses it to explain *why* it is being shown instead of redirecting
 * without a word.
 */
export async function hasLastfmLink(accountId: string): Promise<boolean> {
  return (await getLastfmLink(accountId)) !== null
}
