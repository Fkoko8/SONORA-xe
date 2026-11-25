'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

type SyncResult = {
  ok: boolean
  checked?: number
  saved?: number
  remaining?: number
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

          if (cancelled) return
          setStatus(
            remaining > 0
              ? `Uzupełniono ${checked} utworów, znaleziono ${saved} długości. Pozostało: ${remaining}.`
              : `Gotowe: sprawdzono ${checked} utworów, uzupełniono ${saved} długości.`,
          )

          if (remaining === 0 || (result.checked ?? 0) === 0) break
        }

        if (cancelled) return
        if (remaining !== 0 && remaining !== null) {
          setStatus(`Uzupełnianie w toku: sprawdzono ${checked} utworów. Pozostało około ${remaining}; wznowi się przy kolejnym wejściu w statystyki.`)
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
