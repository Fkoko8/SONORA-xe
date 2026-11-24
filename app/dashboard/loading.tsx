import { AppNav } from '@/components/app-nav'

export default function DashboardLoading() {
  return (
    <>
      <AppNav />
      <main
        role="status"
        aria-live="polite"
        aria-label="Ładowanie pulpitu SONORA"
        className="mx-auto min-h-[70vh] max-w-7xl px-5 py-7 sm:px-8 lg:px-10"
      >
        <span className="sr-only">Ładowanie pulpitu i danych Last.fm…</span>
        <div className="h-8 w-64 animate-pulse rounded-lg bg-muted" />
        <div className="mt-3 h-4 w-80 max-w-full animate-pulse rounded bg-muted/70" />
        <div className="mt-8 grid gap-5 lg:grid-cols-[1.4fr_0.72fr]">
          <div className="h-[26rem] animate-pulse rounded-[1.75rem] border border-border/70 bg-card/50" />
          <div className="h-[26rem] animate-pulse rounded-[1.75rem] border border-border/70 bg-card/50" />
        </div>
        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-64 animate-pulse rounded-2xl border border-border/70 bg-card/50" />
          ))}
        </div>
      </main>
    </>
  )
}
