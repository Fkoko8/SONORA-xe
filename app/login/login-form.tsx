'use client'

import { useActionState, useState } from 'react'
import { Check, KeyRound, LoaderCircle, LogIn, UserPlus } from 'lucide-react'

import { loginAction, registerAction, type LoginState } from '@/app/login/actions'

const initial: LoginState = {}

export function LoginForm({ minPasswordLength }: { minPasswordLength: number }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [loginState, loginForm, loggingIn] = useActionState(loginAction, initial)
  const [registerState, registerForm, registering] = useActionState(registerAction, initial)

  const registering_ = mode === 'register'

  return (
    <div className="w-full max-w-md rounded-3xl border border-border/80 bg-card/70 p-8 shadow-2xl shadow-black/30 backdrop-blur-xl">
      <div className="flex gap-1 rounded-xl border border-border/70 bg-background/40 p-1">
        {(
          [
            { id: 'login', label: 'Logowanie', icon: LogIn },
            { id: 'register', label: 'Rejestracja', icon: UserPlus },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMode(tab.id)}
            aria-pressed={mode === tab.id}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
              mode === tab.id
                ? 'bg-primary/15 text-primary ring-1 ring-primary/30'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <tab.icon className="size-4" />
            {tab.label}
          </button>
        ))}
      </div>

      <h1 className="font-display mt-6 text-2xl font-semibold tracking-tight">
        {registering_ ? 'Załóż konto w SONORA' : 'Zaloguj się do SONORA'}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {registering_
          ? 'Konto SONORA jest Twoim loginem. Konto Last.fm podepnijesz raz, zaraz po rejestracji.'
          : 'Jedno hasło, a biblioteka, ruletka i statystyki czekają.'}
      </p>

      {registering_ ? (
        <form action={registerForm} className="mt-6 space-y-4">
          <div className="space-y-2">
            <label htmlFor="register-login" className="text-sm font-medium">
              Login
            </label>
            <input
              id="register-login"
              name="login"
              required
              minLength={3}
              maxLength={60}
              autoComplete="username"
              placeholder="np. fkoko"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="register-password" className="text-sm font-medium">
              Hasło
            </label>
            <input
              id="register-password"
              name="password"
              type="password"
              required
              minLength={minPasswordLength}
              maxLength={200}
              autoComplete="new-password"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="register-password-2" className="text-sm font-medium">
              Powtórz hasło
            </label>
            <input
              id="register-password-2"
              name="passwordConfirmation"
              type="password"
              required
              minLength={minPasswordLength}
              maxLength={200}
              autoComplete="new-password"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
            />
            <p className="text-xs text-muted-foreground">
              Minimum {minPasswordLength} znaków. Hasło jest hashowane scrypt i nigdy nie
              zapisujemy go w bazie.
            </p>
          </div>

          {registerState.error ? (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {registerState.error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={registering}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
          >
            {registering ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <UserPlus className="size-4" />
            )}
            Załóż konto
          </button>
        </form>
      ) : (
        <form action={loginForm} className="mt-6 space-y-4">
          <div className="space-y-2">
            <label htmlFor="login" className="text-sm font-medium">
              Login
            </label>
            <input
              id="login"
              name="login"
              required
              autoComplete="username"
              placeholder="np. fkoko"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="password" className="text-sm font-medium">
              Hasło
            </label>
            <input
              id="password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className="h-10 w-full rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
            />
          </div>

          {loginState.error ? (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {loginState.error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={loggingIn}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
          >
            {loggingIn ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <KeyRound className="size-4" />
            )}
            Zaloguj się
          </button>
        </form>
      )}

      <p className="mt-6 flex items-start gap-2 border-t border-border/70 pt-5 text-xs text-muted-foreground">
        <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />
        Sesja jest zapisywana na serwerze jako skrót tokenu, więc w bazie nie ma nic, co
        dałoby się odtworzyć jako sesję.
      </p>
    </div>
  )
}
