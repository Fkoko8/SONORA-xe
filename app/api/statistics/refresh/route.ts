import { NextResponse } from 'next/server'

import { optionalSession } from '@/lib/auth'
import { refreshStatisticsCaches } from '@/lib/statistics'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST() {
  const session = await optionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const changed = await refreshStatisticsCaches(session)
    return NextResponse.json({ changed })
  } catch (error) {
    console.error('[statistics] Background cache refresh failed', error)
    return NextResponse.json(
      { error: 'Nie udało się odświeżyć danych statystyk.' },
      { status: 503 },
    )
  }
}
