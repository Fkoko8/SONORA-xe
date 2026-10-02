'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { clearCredentials, saveCredentials } from '@/lib/app-settings'
import { requireSession } from '@/lib/auth'

export type ProfileState = { error?: string; message?: string }

const credentialsSchema = z.object({
  apiKey: z.string().trim().length(32, 'API Key ma dokładnie 32 znaki.'),
  apiSecret: z.string().trim().length(32, 'Shared Secret ma dokładnie 32 znaki.'),
})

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
  await requireSession()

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
