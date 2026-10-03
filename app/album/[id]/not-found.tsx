import Link from 'next/link'
import { Disc3 } from 'lucide-react'

/**
 * The album id is not in the SONORA catalog at all.
 *
 * Shown when /album/[id] is opened for an id that was never added to the pool —
 * an old bookmark, or a link from a backup. It says which pool to look in
 * instead of showing a bare "404", because "not in my library" and "not in the
 * catalog" are different problems.
 */
export default function AlbumNotFound() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col items-center justify-center px-6 py-24 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/12 ring-1 ring-primary/30">
        <Disc3 className="size-6 text-primary" />
      </span>

      <h1 className="font-display mt-6 text-2xl font-semibold tracking-tight">
        Tego albumu nie ma w katalogu SONORA
      </h1>

      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        Album o tym identyfikatorze nie istnieje we wspólnej puli. Nie ma go też w Twojej
        bibliotece — jeśli usunąłeś go wcześniej, katalog nadal by go zawierał, więc
        najpewniej link pochodzi z innej instalacji albo z usuniętego wpisu.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Link
          href="/discover?view=catalog"
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground transition hover:bg-primary/85"
        >
          Przeglądaj katalog
        </Link>
        <Link
          href="/library"
          className="inline-flex h-10 items-center rounded-xl border border-border px-5 text-sm transition hover:bg-muted"
        >
          Moja biblioteka
        </Link>
      </div>
    </main>
  )
}