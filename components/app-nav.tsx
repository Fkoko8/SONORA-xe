'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BarChart3,
  BookOpen,
  ChevronDown,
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
import type { LucideIcon } from 'lucide-react'

import { autoSyncOnVisitAction } from '@/app/actions'
import { cn } from '@/lib/utils'

type NavLink = { href: string; label: string; icon: LucideIcon }
type NavGroup = { label: string; icon: LucideIcon; links: NavLink[] }

const HOME: NavLink = { href: '/dashboard', label: 'Pulpit', icon: LayoutDashboard }

const GROUPS: NavGroup[] = [
  {
    label: 'Odkrywaj',
    icon: Compass,
    links: [
      { href: '/discover', label: 'Odkrywaj', icon: Compass },
      { href: '/catalog', label: 'Katalog', icon: BookOpen },
      { href: '/roulette', label: 'Ruletka', icon: Dices },
    ],
  },
  {
    label: 'Kolekcja',
    icon: Library,
    links: [
      { href: '/library', label: 'Moja biblioteka', icon: Library },
      { href: '/played', label: 'Odsłuchane', icon: ListMusic },
      { href: '/unplayed', label: 'Do odsłuchania', icon: BookOpen },
      { href: '/favorites', label: 'Ulubione', icon: Heart },
      { href: '/collections', label: 'Kolekcje', icon: ListChecks },
    ],
  },
  {
    label: 'Rozumiej',
    icon: BarChart3,
    links: [
      { href: '/statistics', label: 'Statystyki', icon: BarChart3 },
      { href: '/rankings', label: 'Rankingi', icon: Trophy },
      { href: '/journey', label: 'Podróż', icon: History },
    ],
  },
  {
    label: 'Konto',
    icon: UserRound,
    links: [
      { href: '/profile', label: 'Profil', icon: UserRound },
      { href: '/settings', label: 'Ustawienia', icon: Settings },
    ],
  },
]

const MOBILE_LINKS = [HOME, GROUPS[0].links[1], GROUPS[1].links[0], GROUPS[0].links[0]]
const SECONDARY_LINKS = GROUPS.flatMap((group) => group.links).filter(
  (link) => !MOBILE_LINKS.some((primary) => primary.href === link.href),
)

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

function linkClass(active: boolean) {
  return cn(
    'flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    active
      ? 'bg-primary/12 text-primary'
      : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
  )
}

export function AppNav({ username }: { username?: string }) {
  const pathname = usePathname()

  useEffect(() => {
    if (!username) return
    void autoSyncOnVisitAction().catch((error) => {
      console.error('[lastfm-auto-sync] Could not start visit sync.', error)
    })
  }, [pathname, username])

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/95 supports-[backdrop-filter]:bg-background/85 supports-[backdrop-filter]:backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-3 sm:px-6">
          <Link href="/dashboard" prefetch={false} className="flex shrink-0 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/12">
              <Music4 aria-hidden="true" className="size-4 text-primary" />
            </span>
            <span className="font-display text-base font-semibold tracking-tight">SONORA</span>
          </Link>

          <nav aria-label="Nawigacja główna" className="hidden min-w-0 flex-1 items-center gap-1 md:flex">
            <Link href={HOME.href} prefetch={false} aria-current={isActive(pathname, HOME.href) ? 'page' : undefined} className={linkClass(isActive(pathname, HOME.href))}>
              <HOME.icon aria-hidden="true" className="size-4" />
              {HOME.label}
            </Link>
            {GROUPS.map((group) => {
              const active = group.links.some((link) => isActive(pathname, link.href))
              return (
                <details key={group.label} name="desktop-nav-group" className="group relative">
                  <summary className={cn(linkClass(active), 'list-none cursor-pointer [&::-webkit-details-marker]:hidden')}>
                    <group.icon aria-hidden="true" className="size-4" />
                    {group.label}
                    <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="absolute left-0 top-full z-50 mt-2 w-56 rounded-xl border border-border bg-popover p-1.5 shadow-xl shadow-black/25">
                    {group.links.map((link) => {
                      const selected = isActive(pathname, link.href)
                      return (
                        <Link key={link.href} href={link.href} prefetch={false} aria-current={selected ? 'page' : undefined} className={linkClass(selected)}>
                          <link.icon aria-hidden="true" className="size-4" />
                          {link.label}
                        </Link>
                      )
                    })}
                  </div>
                </details>
              )
            })}
          </nav>

          {username ? (
            <Link href="/profile" prefetch={false} className="ml-auto hidden max-w-40 truncate rounded-md text-xs text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:block">
              @{username}
            </Link>
          ) : null}
        </div>
      </header>

      <nav
        aria-label="Nawigacja mobilna"
        data-app-nav=""
        className="fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden"
      >
        <div className="mx-auto flex max-w-lg items-stretch justify-around gap-1 rounded-2xl border border-border bg-card p-1.5 shadow-lg shadow-black/30">
          {MOBILE_LINKS.map((link) => {
            const active = isActive(pathname, link.href)
            return (
              <Link
                key={link.href}
                href={link.href}
                prefetch={false}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[0.68rem] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                )}
              >
                <link.icon aria-hidden="true" className="size-4 shrink-0" />
                <span className="max-w-full truncate">{link.label}</span>
              </Link>
            )
          })}
          <details className="group relative flex min-w-0 flex-1">
            <summary
              className={cn(
                'flex min-h-12 w-full cursor-pointer list-none flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[0.68rem] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden',
                SECONDARY_LINKS.some((link) => isActive(pathname, link.href)) ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
              )}
            >
              <ListChecks aria-hidden="true" className="size-4" />
              <span>Więcej</span>
            </summary>
            <div className="absolute right-0 bottom-full mb-3 grid w-[min(19rem,calc(100vw-1.5rem))] grid-cols-2 gap-1 rounded-2xl border border-border bg-popover p-2 shadow-xl shadow-black/30">
              {SECONDARY_LINKS.map((link) => {
                const active = isActive(pathname, link.href)
                return (
                  <Link key={link.href} href={link.href} prefetch={false} aria-current={active ? 'page' : undefined} className={cn(linkClass(active), 'min-h-11 px-2 text-xs')}>
                    <link.icon aria-hidden="true" className="size-4 shrink-0" />
                    <span className="truncate">{link.label}</span>
                  </Link>
                )
              })}
            </div>
          </details>
        </div>
      </nav>
    </>
  )
}
