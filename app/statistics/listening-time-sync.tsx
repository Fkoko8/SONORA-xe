'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'

/** One bounded metadata batch after the statistics page has rendered. */
export function ListeningTimeSyncOnEntry() {
  const router = useRouter()
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true

    void fetch('/api/statistics/listening-time-sync', { method: 'POST' })
      .then(async (response) => {
        if (!response.ok) return null
        return response.json() as Promise<{ saved?: number }>
      })
      .then((result) => {
        if (result && (result.saved ?? 0) > 0) router.refresh()
      })
      .catch((error) => {
        console.error('[listening-time] Background sync request failed.', error)
      })
  }, [router])

  return null
}
