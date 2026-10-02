'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { changePassword } from '@/lib/accounts'
import { clearCredentials, saveCredentials } from '@/lib/app-settings'
import { requireAccount } from '@/lib/auth'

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
  await requireAccount()

  const parsed = credentialsSchema.safeParse({
    apiKey: String(formData.get('apiKey') ?? ''),
    apiSecret: String(formData.get('apiSecret') ?? ''),
  })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe klucze.' }
  }

  try {
    await saveCredentials(parsed.data)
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
  await requireAccount()

  try {
    await clearCredentials()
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
