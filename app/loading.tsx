export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-label="Ładowanie SONORA"
      className="mx-auto min-h-[65vh] max-w-7xl px-5 py-8 sm:px-8 lg:px-10"
    >
      <span className="sr-only">Ładowanie strony SONORA…</span>
      <div className="h-7 w-48 animate-pulse rounded-lg bg-muted" />
      <div className="mt-3 h-4 max-w-md animate-pulse rounded bg-muted/70" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-28 animate-pulse rounded-2xl border border-border/70 bg-card/50" />
        ))}
      </div>
      <div className="mt-8 grid gap-5 lg:grid-cols-2">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-64 animate-pulse rounded-2xl border border-border/70 bg-card/50" />
        ))}
      </div>
    </main>
  )
}
