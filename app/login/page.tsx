import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Music4 } from 'lucide-react'

import { LoginForm } from '@/app/login/login-form'
import { MIN_PASSWORD_LENGTH } from '@/lib/accounts'
import { getAccount } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function LoginPage() {
  const account = await getAccount()
  if (account) redirect('/dashboard')

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-16">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%at_50%_0%,oklch(0.72_0.16_45/0.22),transparent_70%)]" />

      <div className="flex w-full max-w-md flex-col items-center gap-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
            <Music4 className="size-4 text-primary" />
          </span>
          <span className="font-display text-lg font-semibold tracking-tight">SONORA</span>
        </Link>

        <LoginForm minPasswordLength={MIN_PASSWORD_LENGTH} />

        <Link href="/" className="text-xs text-muted-foreground transition hover:text-foreground">
          ← Wróć na stronę główną
        </Link>
      </div>
    </main>
  )
}
