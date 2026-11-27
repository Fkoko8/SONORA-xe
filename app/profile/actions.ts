'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { authenticate, changePassword, endAccountSession, getLastfmLink } from '@/lib/accounts'
import { clearCredentials, saveCredentials } from '@/lib/app-settings'
import { requireAccount, requireSession } from '@/lib/auth'
import { asAccount, q } from '@/lib/db'
import { clearSession } from '@/lib/session'

export type AccountState = { error?: string; message?: string }

/** Backwards-compatible alias: the credentials panel predates local accounts. */
export type ProfileState = AccountState

const credentialsSchema = z.object({
  apiKey: z.string().trim().length(32, 'API Key ma dokładnie 32 znaki.'),
  apiSecret: z.string().trim().length(32, 'Shared Secret ma dokładnie 32 znaki.'),
})

export async function changePasswordAction(
  _prev: AccountState,
  formData: FormData,
): Promise<AccountState> {
  const account = await requireAccount()

  const current = String(formData.get('currentPassword') ?? '')
  const next = String(formData.get('newPassword') ?? '')
  const confirmation = String(formData.get('newPasswordConfirmation') ?? '')

  if (next !== confirmation) {
    return { error: 'Nowe hasła nie są takie same.' }
  }

  try {
    await changePassword(account.id, current, next)
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Nie udało się zmienić hasła.' }
  }

  revalidatePath('/profile')
  return { message: 'Hasło zmienione.' }
}

export async function saveCredentialsAction(
  _prev: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const session = await requireSession()

  const parsed = credentialsSchema.safeParse({
    apiKey: String(formData.get('apiKey') ?? ''),
    apiSecret: String(formData.get('apiSecret') ?? ''),
  })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe klucze.' }
  }

  try {
    await saveCredentials(parsed.data, session.name)
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? `Nie udało się zapisać kluczy: ${error.message}`
          : 'Nie udało się zapisać kluczy.',
    }
  }

  revalidatePath('/profile')
  revalidatePath('/connect')
  return { message: 'Klucze zapisane — nie będziesz musieć ich wpisywać ponownie.' }
}

export async function clearCredentialsAction(
  _prev: ProfileState,
  _formData: FormData,
): Promise<ProfileState> {
  const session = await requireSession()

  try {
    await clearCredentials(session.name)
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Nie udało się usunąć kluczy.' }
  }

  revalidatePath('/profile')
  revalidatePath('/connect')
  return {
    message:
      'Zapisane klucze usunięte. Przy następnym logowaniu użyte zostaną zmienne środowiskowe, a jeśli ich nie ma — formularz.',
  }
}

/* ------------------------------------------------------------------ */
/* Account deletion                                                    */
/* ------------------------------------------------------------------ */

/**
 * Deletes the SONORA account together with its sessions, its Last.fm link and
 * the whole library keyed by the linked Last.fm login. Guarded by the password
 * *and* by typing the login back, because nothing here can be undone.
 */
export async function deleteAccountAction(
  _prev: AccountState,
  formData: FormData,
): Promise<AccountState> {
  const account = await requireAccount()

  const password = String(formData.get('password') ?? '')
  const confirmation = String(formData.get('confirmation') ?? '')

  if (confirmation.trim().toLowerCase() !== account.login.toLowerCase()) {
    return { error: `Wpisz dokładnie „${account.login}”, żeby potwierdzić.` }
  }

  try {
    // Verifies the password against the stored scrypt digest.
    await authenticate(account.login, password)
  } catch {
    return { error: 'Nieprawidłowe hasło.' }
  }

  try {
    const link = await getLastfmLink(account.id).catch(() => null)
    const username = link?.lastfmUsername ?? null

    if (username) {
      // Both identities in one transaction: RLS on the library tables sees
      // `app.username`, the account tables see `app.account_id`.
      await asAccount(account.id, username, [
        q(`delete from public.album_events where username = $1`, [username]),
        q(`delete from public.library_albums where username = $1`, [username]),
        q(`delete from public.collection_items where username = $1`, [username]),
        q(`delete from public.collections where username = $1`, [username]),
        q(`delete from public.roulette_draws where username = $1`, [username]),
        q(`delete from public.scrobbles where username = $1`, [username]),
        q(`delete from public.lastfm_history_cache where username = $1`, [username]),
        q(`delete from public.lastfm_artist_tags where username = $1`, [username]),
        q(`delete from public.lastfm_track_durations where username = $1`, [username]),
        q(`delete from public.album_tracks where username = $1`, [username]),
        q(`delete from public.sync_history where username = $1`, [username]),
        q(`delete from public.sync_state where username = $1`, [username]),
        q(`delete from public.preferences where username = $1`, [username]),
        q(`delete from public.local_sessions where account_id = $1`, [account.id]),
        q(`delete from public.lastfm_links where account_id = $1`, [account.id]),
        q(`delete from public.accounts where id = $1`, [account.id]),
      ])
    } else {
      await asAccount(account.id, null, [
        q(`delete from public.local_sessions where account_id = $1`, [account.id]),
        q(`delete from public.lastfm_links where account_id = $1`, [account.id]),
        q(`delete from public.accounts where id = $1`, [account.id]),
      ])
    }
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Nie udało się usunąć konta.',
    }
  }

  await clearSession().catch(() => {})
  await endAccountSession().catch(() => {})

  redirect('/')
}
