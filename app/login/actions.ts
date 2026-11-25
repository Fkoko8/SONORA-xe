'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'

import {
  authenticate,
  endAccountSession,
  registerAccount,
  startAccountSession,
  AuthError,
  type LocalAccount,
} from '@/lib/accounts'
import { clearSession } from '@/lib/session'

export type LoginState = { error?: string; message?: string }

function messageFor(error: unknown) {
  return error instanceof Error ? error.message : 'Nie udało się zalogować.'
}

export async function registerAction(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const login = String(formData.get('login') ?? '').trim()
  const password = String(formData.get('password') ?? '')
  const confirmation = String(formData.get('passwordConfirmation') ?? '')

  if (password !== confirmation) {
    return { error: 'Hasła nie są takie same.' }
  }

  let account: LocalAccount
  try {
    account = await registerAccount(login, password)
  } catch (error) {
    return { error: messageFor(error) }
  }

  try {
    await startAccountSession(account.id)
    await clearSession()
  } catch (error) {
    console.error('[auth] could not start a session for a new account', error)
    return { error: 'Konto utworzone, ale nie udało się zalogować. Spróbuj zalogować się.' }
  }

  revalidatePath('/', 'layout')
  redirect('/connect')
}

export async function loginAction(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const login = String(formData.get('login') ?? '').trim()
  const password = String(formData.get('password') ?? '')

  let account: LocalAccount
  try {
    account = await authenticate(login, password)
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message }
    return { error: messageFor(error) }
  }

  try {
    await startAccountSession(account.id)
    await clearSession()
  } catch (error) {
    console.error('[auth] could not start a session', error)
    return { error: 'Nie udało się zapisać sesji. Spróbuj ponownie.' }
  }

  revalidatePath('/', 'layout')
  redirect('/dashboard')
}

export async function signOutAction(): Promise<void> {
  await endAccountSession()
  await clearSession()
  redirect('/login')
}
