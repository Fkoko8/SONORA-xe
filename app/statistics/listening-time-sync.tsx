'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

type SyncResult = {
  ok: boolean
  checked?: number
  saved?: number
  remaining?: number
  totalTracks?: number
  resolvedTracks?: number
  waitingForRetry?: boolean
  error?: string
}

/** Completes the duration backfill in resumable batches while Statistics stays open. */
export function ListeningTimeSyncOnEntry() {
  const router = useRouter()
  const started = useRef(false)
  const [status, setStatus] = useState('Przygotowywanie uzupełniania czasu słuchania…')

  useEffect(() => {
    if (started.current) return
    started.current = true
    let cancelled = false

    async function runBackfill() {
      let checked = 0
      let saved = 0
      let remaining: number | null = null
      let totalTracks = 0
      let resolvedTracks = 0
      let waitingForRetry = false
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
          totalTracks = result.totalTracks ?? totalTracks
          resolvedTracks = result.resolvedTracks ?? resolvedTracks
          waitingForRetry = result.waitingForRetry ?? false

          if (cancelled) return
          const percent = totalTracks > 0 ? Math.round((resolvedTracks / totalTracks) * 100) : 0
          setStatus(
            remaining > 0
              ? `Długości utworów: ${resolvedTracks} / ${totalTracks} (${percent}%). W tej sesji sprawdzono ${checked}, znaleziono ${saved}. Pozostało: ${remaining}.`
              : totalTracks > 0
                ? `Gotowe: wszystkie ${totalTracks} unikalne utwory mają długość. Pokrycie katalogu: 100%.`
                : 'Oczekiwanie na pełną historię Last.fm…',
          )

          if (remaining === 0 || (result.checked ?? 0) === 0) break
        }

        if (cancelled) return
        if (remaining !== 0 && remaining !== null) {
          setStatus(
            waitingForRetry
              ? `Znaleziono ${resolvedTracks} / ${totalTracks} długości. ${remaining} utworów nadal nie ma metadanych; ponowna próba nastąpi automatycznie po okresie karencji.`
              : `Uzupełnianie w toku: ${resolvedTracks} / ${totalTracks} utworów. Pozostało ${remaining}; import wznowi się przy kolejnym wejściu w statystyki lub zadaniu serwerowym.`,
          )
        }
        if (saved > 0) router.refresh()
      } catch (error) {
        if (!cancelled) {
          setStatus(error instanceof Error ? error.message : 'Nie udało się uzupełnić czasu słuchania.')
        }
        console.error('[listening-time] Background sync request failed.', error)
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
