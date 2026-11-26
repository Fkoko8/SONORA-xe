'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'

import {
  authenticate,
  endAccountSession,
  registerAccount,
  startAccountSession,
  AuthError,
  type LocalAccount,
} from '@/lib/accounts'
import { clearSession } from '@/lib/session'
import { loginFailureLimiter, registrationLimiter } from '@/lib/rate-limit'

export type LoginState = { error?: string; message?: string }

function messageFor(error: unknown) {
  return error instanceof Error ? error.message : 'Nie udało się zalogować.'
}

async function requestIp() {
  const requestHeaders = await headers()
  return requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim()
    || requestHeaders.get('x-real-ip')
    || 'unknown'
}

export async function registerAction(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const login = String(formData.get('login') ?? '').trim()
  const password = String(formData.get('password') ?? '')
  const confirmation = String(formData.get('passwordConfirmation') ?? '')
  const ip = await requestIp()
  if (!registrationLimiter.check(ip).allowed) {
    return { error: 'Zbyt wiele prób rejestracji z tego adresu. Spróbuj ponownie za godzinę.' }
  }
  registrationLimiter.record(ip)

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
  const rateLimitKey = `${await requestIp()}:${login.toLocaleLowerCase()}`
  if (!loginFailureLimiter.check(rateLimitKey).allowed) {
    return { error: 'Zbyt wiele nieudanych logowań. Spróbuj ponownie za 15 minut.' }
  }

  let account: LocalAccount
  try {
    account = await authenticate(login, password)
    loginFailureLimiter.reset(rateLimitKey)
  } catch (error) {
    loginFailureLimiter.record(rateLimitKey)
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
