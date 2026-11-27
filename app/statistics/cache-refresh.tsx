'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'

export function StatisticsCacheRefresh() {
  const router = useRouter()
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true

    let active = true
    void fetch('/api/statistics/refresh', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
      .then(async (response) => {
        if (!response.ok) return null
        return response.json() as Promise<{ changed?: boolean }>
      })
      .then((result) => {
        if (active && result?.changed) router.refresh()
      })
      .catch((error: unknown) => {
        console.warn('[statistics] Background cache refresh failed', error)
      })

    return () => {
      active = false
    }
  }, [router])

  return null
}
