import { syncLinkedLastfmAccounts } from '@/lib/automatic-sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return Response.json({ error: 'CRON_SECRET is not configured.' }, { status: 503 })
  }

  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  try {
    const report = await syncLinkedLastfmAccounts()
    return Response.json({ ok: report.failed === 0, ...report })
  } catch (error) {
    console.error('[lastfm-cron] Scheduled sync failed.', error)
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : 'Sync failed.' },
      { status: 500 },
    )
  }
}
