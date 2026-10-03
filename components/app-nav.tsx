'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BarChart3,
  Compass,
  Dices,
  Heart,
  History,
  BookOpen,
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
  /*
   * The two panels the app leads with. Katalog is the shared pool every album
   * lives in; Odsłuchane is what the user has heard and Do odsłuchania is what
   * is left — which is also the pool the roulette draws from. My Library stays
   * reachable from the dashboard as the full, unnarrowed list.
   */
  { href: '/catalog', label: 'Katalog', icon: BookOpen },
  { href: '/played', label: 'Odsłuchane', icon: ListMusic },
  { href: '/unplayed', label: 'Do odsłuchania', icon: Library },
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

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

/**
 * The navigation bar, in two shapes for one list of destinations.
 *
 * From `md` up it is the horizontal bar in the header, as before. On a phone it
 * becomes a floating island pinned to the bottom of the viewport: the thumb
 * already rests there, so the most-travelled screens stay reachable without a
 * scrolling row of links under the logo, and it keeps clear of the notch thanks
 * to the safe-area inset. The list itself, the order and the active state are
 * identical in both.
 */
export function AppNav({ username }: { username?: string }) {
  const pathname = usePathname()

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-3">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
              <Music4 className="size-4 text-primary" />
            </span>
            <span className="font-display text-base font-semibold tracking-tight">SONORA</span>
          </Link>

          {/* The island takes over below `md`, so the row is not rendered twice. */}
          <nav className="order-3 hidden w-full items-center gap-1 md:order-none md:flex md:flex-1">
            {LINKS.map((link) => {
              const active = isActive(pathname, link.href)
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

      {/*
        Phones: a floating island above the home indicator. `pb-[env(safe-area
        -inset-bottom)]` keeps it off the notch and the gesture bar, and the
        body reserves the matching space so it never covers content.
      */}
      <nav
        aria-label="Nawigacja główna"
        data-app-nav=""
        className="fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden"
      >
        <div className="mx-auto flex max-w-lg items-center gap-0.5 overflow-x-auto overscroll-x-contain rounded-2xl border border-border/60 bg-card/90 p-1.5 shadow-lg shadow-black/30 backdrop-blur-xl">
          {LINKS.map((link) => {
            const active = isActive(pathname, link.href)
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex shrink-0 flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-[0.65rem] whitespace-nowrap transition',
                  active
                    ? 'bg-primary/15 text-primary ring-1 ring-primary/30'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                <link.icon className="size-4" />
                {link.label}
              </Link>
            )
          })}
        </div>
      </nav>
    </>
  )
}