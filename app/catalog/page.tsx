import Link from 'next/link'
import { Compass, Disc3, Library as LibraryIcon } from 'lucide-react'

import { AppNav } from '@/components/app-nav'
import { requireSession } from '@/lib/auth'
import { countCatalog, getCatalogSize, listCatalogCategories, listCatalogGenres } from '@/lib/catalog'
import { getLibraryStats } from '@/lib/albums'

export const dynamic = 'force-dynamic'

/**
 * SONORA CATALOG — the shared pool.
 *
 * This is deliberately not My Library: the catalog is one album list for the
 * whole installation, and the counts below say so explicitly. The user's own
 * library is a separate, much smaller number shown next to it for contrast.
 */
export default async function CatalogPage() {
  const session = await requireSession()

  const [total, categories, genres, library] = await Promise.all([
    getCatalogSize(session.name).catch(() => 0),
    listCatalogCategories(session.name).catch(() => []),
    listCatalogGenres(session.name).catch(() => []),
    getLibraryStats(session.name, { includeScrobbles: false }).catch(() => null),
  ])

  const owned = library?.totalAlbums ?? 0

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <header>
          <h1 className="font-display flex items-center gap-2 text-3xl font-semibold tracking-tight">
            <Disc3 className="size-7 text-primary" />
            Katalog SONORA
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Wspólna baza albumów dostępnych w aplikacji. Album jest tutaj niezależnie od
            tego, czy masz go w swojej bibliotece — dodanie przypisuje go do Ciebie,
            ale nie zmienia katalogu.
          </p>
        </header>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-border/70 bg-card/50 p-5">
            <p className="text-xs tracking-[0.18em] text-muted-foreground uppercase">
              Katalog
            </p>
            <p className="font-display mt-2 text-3xl font-semibold tracking-tight">{total}</p>
            <p className="mt-1 text-sm text-muted-foreground">albumów we wspólnej puli</p>
          </div>

          <div className="rounded-2xl border border-border/70 bg-card/50 p-5">
            <p className="text-xs tracking-[0.18em] text-muted-foreground uppercase">
              Moja biblioteka
            </p>
            <p className="font-display mt-2 text-3xl font-semibold tracking-tight">{owned}</p>
            <p className="mt-1 text-sm text-muted-foreground">albumów przypisanych do mnie</p>
          </div>

          <div className="rounded-2xl border border-border/70 bg-card/50 p-5">
            <p className="text-xs tracking-[0.18em] text-muted-foreground uppercase">
              Pule ruletki
            </p>
            <p className="font-display mt-2 text-3xl font-semibold tracking-tight">
              {categories.length}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">kategorii losowania</p>
          </div>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <section>
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Kategorie ruletki
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Kategoria określa pulę losowania. Gatunek jest opisem i nigdy nie tworzy
              osobnej puli.
            </p>
            {categories.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
                Katalog nie zawiera jeszcze żadnej kategorii.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                {categories.map((entry) => (
                  <li
                    key={entry.category}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <span className="font-medium">{entry.category}</span>
                    <span className="text-muted-foreground">{entry.albums} albumów</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Gatunki w katalogu
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Opisowe tagi albumów, takie jak Grunge czy Hip-Hop.
            </p>
            {genres.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
                Brak gatunków w katalogu.
              </p>
            ) : (
              <ul className="mt-3 flex flex-wrap gap-2">
                {genres.map((entry) => (
                  <li
                    key={entry.genre}
                    className="rounded-lg bg-muted px-2.5 py-1 text-xs text-muted-foreground"
                  >
                    {entry.genre}
                    <span className="ml-1.5 text-foreground">{entry.albums}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="mt-10 flex flex-wrap items-center gap-3 rounded-2xl border border-border/70 bg-card/40 px-6 py-5">
          <LibraryIcon className="size-5 shrink-0 text-primary" />
          <p className="flex-1 text-sm text-muted-foreground">
            Przeglądaj pełny katalog i dodawaj wybrane albumy do swojej biblioteki.
          </p>
          <Link
            href="/discover?view=catalog"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
          >
            <Compass className="size-4" />
            Przeglądaj katalog
          </Link>
        </div>
      </main>
    </>
  )
}