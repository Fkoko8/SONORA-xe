import { requireSession } from '@/lib/auth'
import { syncMissingListeningDurations } from '@/lib/listening-time-sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 30

export async function POST() {
  try {
    const session = await requireSession()
    const result = await syncMissingListeningDurations(session, 30)
    return Response.json({ ok: true, ...result })
  } catch (error) {
    console.error('[listening-time] Automatic metadata sync failed.', error)
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : 'Duration sync failed.' },
      { status: 500 },
    )
  }
}
