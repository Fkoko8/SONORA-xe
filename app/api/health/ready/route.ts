import { NextResponse } from 'next/server'

import { hasDatabase, sql } from '@/lib/db'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET() {
  if (!hasDatabase()) {
    return NextResponse.json(
      { status: 'not_ready', service: 'sonora', dependency: 'database' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  try {
    const rows = await sql().query(
      `select
         to_regclass('public.albums') is not null as catalog_ready,
         to_regclass('public.scrobbles') is not null as scrobbles_ready,
         to_regclass('public.library_albums') is not null as library_ready`,
      [],
    ) as unknown as Array<Record<string, boolean>>

    const row = rows[0]
    const ready = Boolean(row?.catalog_ready && row?.scrobbles_ready && row?.library_ready)
    return NextResponse.json(
      {
        status: ready ? 'ready' : 'not_ready',
        service: 'sonora',
        dependencies: {
          database: true,
          catalog: Boolean(row?.catalog_ready),
          scrobbles: Boolean(row?.scrobbles_ready),
          library: Boolean(row?.library_ready),
        },
        timestamp: new Date().toISOString(),
      },
      { status: ready ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
    )
  } catch {
    console.error('[health] readiness check failed')
    return NextResponse.json(
      { status: 'not_ready', service: 'sonora', dependency: 'database' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
