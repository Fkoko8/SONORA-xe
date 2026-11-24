import { AppNav } from '@/components/app-nav'

export default function StatisticsLoading() {
  return (
    <>
      <AppNav />
      <main
        role="status"
        aria-live="polite"
        aria-label="Ładowanie statystyk Last.fm"
        className="mx-auto min-h-[70vh] max-w-6xl px-6 py-8"
      >
        <span className="sr-only">Pobieranie historii Last.fm i przygotowywanie statystyk…</span>
        <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
        <div className="mt-3 h-4 max-w-2xl animate-pulse rounded bg-muted/70" />
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-28 animate-pulse rounded-2xl border border-border/70 bg-card/50" />
          ))}
        </div>
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="h-72 animate-pulse rounded-2xl border border-border/70 bg-card/50" />
          ))}
        </div>
      </main>
    </>
  )
}
