import { getLastfmLink, linkToSession, type LastfmLink } from '@/lib/accounts'
import { importScrobbledAlbums } from '@/lib/album-match'
import { sql } from '@/lib/db'
import { getSyncState, recordSyncError, syncScrobbles } from '@/lib/scrobbles'
import { syncMissingListeningDurations } from '@/lib/listening-time-sync'
import { singleFlight } from '@/lib/sync-lock'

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
 * Runs the same incremental sync used by the dashboard for every connected
 * Last.fm account. Only account IDs are read with the owner connection; each
 * encrypted session is then resolved through that account's normal RLS path.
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

    // A revoked, unreadable or disconnected link is not a failed sync.
    if (!link) {
      report.skipped += 1
      continue
    }

    await singleFlight(`lastfm-sync:${link.lastfmUsername}`, async () => {
    try {
      const session = linkToSession(link)
      const state = await getSyncState(link.lastfmUsername)
      const lastSyncedAt = state.lastSyncedAt ? Date.parse(state.lastSyncedAt) : Number.NaN
      const shouldSyncScrobbles =
        !Number.isFinite(lastSyncedAt) || Date.now() - lastSyncedAt >= SYNC_INTERVAL_MS

      if (shouldSyncScrobbles) {
        try {
          const sync = await syncScrobbles(session)
          report.scrobblesAdded += sync.inserted
        } catch (error) {
          const message =
            error instanceof Error ? error.message : 'Nieznany błąd synchronizacji scrobble\'i.'
          console.error('[lastfm-cron] Scrobble sync failed.', error)
          await recordSyncError(link.lastfmUsername, message).catch(() => {})
          report.failed += 1
        }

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
      } else {
        report.skipped += 1
      }

      // Duration metadata backfill is independent of the scrobble-sync
      // interval. Every scheduled run advances this resumable queue even when
      // the recent listening history itself is already up to date.
      try {
        const durationSync = await syncMissingListeningDurations(session, 20)
        report.durationTracksChecked += durationSync.checked
        report.durationTracksSaved += durationSync.saved
        report.durationTracksRemaining += durationSync.remaining
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Nieznany błąd uzupełniania długości utworów.'
        console.error('[lastfm-cron] Listening-time metadata backfill failed.', error)
        await recordSyncError(link.lastfmUsername, 'Czas słuchania: ' + message).catch(() => {})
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
    })
  }

  report.durationMs = Date.now() - startedAt
  return report
}
