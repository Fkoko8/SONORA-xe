'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

type SyncResult = {
  ok: boolean
  checked?: number
  saved?: number
  remaining?: number
  retryable?: number
  totalUniqueTracks?: number
  resolvedUniqueTracks?: number
  error?: string
}

/** Keeps a foreground fallback while the server cron performs the durable backfill. */
export function ListeningTimeSyncOnEntry() {
  const router = useRouter()
  const started = useRef(false)
  const [status, setStatus] = useState('Sprawdzanie długości utworów…')

  useEffect(() => {
    if (started.current) return
    started.current = true
    let cancelled = false

    async function runBackfill() {
      let checked = 0
      let saved = 0
      let remaining: number | null = null
      let retryable = 0
      let totalUniqueTracks = 0
      let resolvedUniqueTracks = 0
      const maxBatchesPerVisit = 50

      try {
        for (let batch = 0; batch < maxBatchesPerVisit; batch += 1) {
          const response = await fetch('/api/statistics/listening-time-sync', { method: 'POST' })
          const result = await response.json() as SyncResult
          if (!response.ok || !result.ok) {
            throw new Error(result.error || 'Nie udało się pobrać długości utworów.')
          }

          checked += result.checked ?? 0
          saved += result.saved ?? 0
          remaining = result.remaining ?? 0
          retryable = result.retryable ?? 0
          totalUniqueTracks = result.totalUniqueTracks ?? totalUniqueTracks
          resolvedUniqueTracks = result.resolvedUniqueTracks ?? resolvedUniqueTracks

          if (cancelled) return
          setStatus(
            remaining > 0
              ? \`Rozpoznano długości dla ${resolvedUniqueTracks} / ${totalUniqueTracks} unikalnych utworów. Pozostało bez długości: ${remaining}.\`
              : \`Gotowe: rozpoznano długości dla ${resolvedUniqueTracks} / ${totalUniqueTracks} unikalnych utworów.\`,
          )

          if (remaining === 0 || (result.checked ?? 0) === 0 || retryable === 0) break
        }

        if (cancelled) return
        if (remaining !== 0 && remaining !== null) {
          setStatus(
            retryable > 0
              ? \`Uzupełnianie trwa dalej. Rozpoznano ${resolvedUniqueTracks} / ${totalUniqueTracks} utworów; następne partie wykona automatycznie serwer.\`
              : \`Pozostało ${remaining} utworów bez dostępnej długości z Last.fm. SONORA ponowi próbę później.\`,
          )
        }
        if (saved > 0) router.refresh()
      } catch (error) {
        if (!cancelled) {
          setStatus(error instanceof Error ? error.message : 'Nie udało się uzupełnić czasu słuchania.')
        }
        console.error('[listening-time] Backfill request failed.', error)
      }
    }

    void runBackfill()
    return () => {
      cancelled = true
    }
  }, [router])

  return (
    <p className="mx-auto max-w-6xl px-6 pt-3 text-xs text-muted-foreground" role="status" aria-live="polite">
      {status}
    </p>
  )
}
