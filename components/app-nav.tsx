'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BarChart3,
  Compass,
  Dices,
  Heart,
  History,
  LayoutDashboard,
  Library,
  ListChecks,
  ListMusic,
  Music4,
  Settings,
  Trophy,
  UserRound,
} from 'lucide-react'

import { cn } from '@/lib/utils'

const LINKS = [
  { href: '/dashboard', label: 'Pulpit', icon: LayoutDashboard },
  // Katalog is the shared pool; Biblioteka is only what this user owns.
  { href: '/catalog', label: 'Katalog', icon: Library },
  { href: '/library', label: 'Moja biblioteka', icon: ListMusic },
  { href: '/rankings', label: 'Rankingi', icon: Trophy },
  { href: '/roulette', label: 'Ruletka', icon: Dices },
  { href: '/discover', label: 'Odkrywaj', icon: Compass },
  { href: '/favorites', label: 'Ulubione', icon: Heart },
  { href: '/collections', label: 'Kolekcje', icon: ListChecks },
  { href: '/journey', label: 'Podróż', icon: History },
  { href: '/statistics', label: 'Statystyki', icon: BarChart3 },
  { href: '/settings', label: 'Ustawienia', icon: Settings },
  { href: '/profile', label: 'Profil', icon: UserRound },
] as const

export function AppNav({ username }: { username?: string }) {
  const pathname = usePathname()

  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-3">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
            <Music4 className="size-4 text-primary" />
          </span>
          <span className="font-display text-base font-semibold tracking-tight">SONORA</span>
        </Link>

        <nav className="order-3 -mx-1 flex w-full items-center gap-1 overflow-x-auto pb-0.5 md:order-none md:w-auto md:flex-1 md:overflow-visible">
          {LINKS.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`)
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm whitespace-nowrap transition',
                  active
                    ? 'bg-primary/15 text-primary ring-1 ring-primary/30'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                <link.icon className="size-3.5" />
                {link.label}
              </Link>
            )
          })}
        </nav>

        {username ? (
          <Link
            href="/profile"
            className="ml-auto hidden text-xs text-muted-foreground transition hover:text-foreground sm:block"
          >
            @{username}
          </Link>
        ) : null}
      </div>
    </header>
  )
}
