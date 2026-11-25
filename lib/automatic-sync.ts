import { getLastfmLink, linkToSession, type LastfmLink } from '@/lib/accounts'
import { importScrobbledAlbums } from '@/lib/album-match'
import { sql } from '@/lib/db'
import { syncMissingListeningDurations } from '@/lib/listening-time-sync'
import { getSyncState, recordSyncError, syncScrobbles } from '@/lib/scrobbles'

const SYNC_INTERVAL_MS = 55 * 60 * 1000
const EXECUTION_BUDGET_MS = 50 * 1000

type LinkedAccountRow = { account_id: string }

export type AutomaticSyncReport = {
  accountsFound: number
  processed: number
  skipped: number
  failed: number
  scrobblesAdded: number
  albumsImported: number
  durationTracksChecked: number
  durationTracksSaved: number
  durationTracksRemaining: number
  remainingAccounts: number
  durationMs: number
}

/**
 * Runs incremental scrobble sync and one bounded duration-metadata batch for
 * every linked account. Duration backfill is independent of the 55-minute
 * scrobble sync interval, so it continues on scheduled invocations even when
 * no new plays have arrived or the user never opens Statistics.
 */
export async function syncLinkedLastfmAccounts(): Promise<AutomaticSyncReport> {
  const startedAt = Date.now()
  const accounts = (await sql().query(
    'select account_id from public.lastfm_links order by updated_at asc',
    [],
  )) as unknown as LinkedAccountRow[]

  const report: AutomaticSyncReport = {
    accountsFound: accounts.length,
    processed: 0,
    skipped: 0,
    failed: 0,
    scrobblesAdded: 0,
    albumsImported: 0,
    durationTracksChecked: 0,
    durationTracksSaved: 0,
    durationTracksRemaining: 0,
    remainingAccounts: 0,
    durationMs: 0,
  }

  for (let index = 0; index < accounts.length; index += 1) {
    if (Date.now() - startedAt >= EXECUTION_BUDGET_MS) {
      report.remainingAccounts = accounts.length - index
      break
    }

    const accountId = String(accounts[index]?.account_id ?? '')
    if (!accountId) {
      report.skipped += 1
      continue
    }

    let link: LastfmLink | null
    try {
      link = await getLastfmLink(accountId)
    } catch (error) {
      console.error('[lastfm-cron] Could not resolve a linked account.', error)
      report.failed += 1
      continue
    }

    if (!link) {
      report.skipped += 1
      continue
    }

    const session = linkToSession(link)

    // This job must run before the recent-scrobble early return: duration
    // metadata is a one-time historical backfill, not an hourly sync task.
    try {
      const duration = await syncMissingListeningDurations(session, 30)
      report.durationTracksChecked += duration.checked
      report.durationTracksSaved += duration.saved
      report.durationTracksRemaining += duration.remaining
    } catch (error) {
      console.error('[lastfm-cron] Listening-time metadata backfill failed.', error)
      report.failed += 1
    }

    try {
      const state = await getSyncState(link.lastfmUsername)
      const lastSyncedAt = state.lastSyncedAt ? Date.parse(state.lastSyncedAt) : Number.NaN
      if (Number.isFinite(lastSyncedAt) && Date.now() - lastSyncedAt < SYNC_INTERVAL_MS) {
        report.skipped += 1
        report.processed += 1
        continue
      }

      const sync = await syncScrobbles(session)
      report.scrobblesAdded += sync.inserted

      try {
        const imported = await importScrobbledAlbums(link.lastfmUsername, session, {
          limit: 3,
        })
        report.albumsImported += imported.libraryAdded
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Nieznany błąd importu albumów.'
        console.error('[lastfm-cron] Album import failed.', error)
        await recordSyncError(link.lastfmUsername, 'Import albumów: ' + message).catch(() => {})
        report.failed += 1
      }

      report.processed += 1
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Nieznany błąd synchronizacji.'
      console.error('[lastfm-cron] Account sync failed.', error)
      await recordSyncError(link.lastfmUsername, message).catch(() => {})
      report.failed += 1
    }
  }

  report.durationMs = Date.now() - startedAt
  return report
}
