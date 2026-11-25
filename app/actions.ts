'use server'

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { getLibraryStats, listAlbums } from '@/lib/albums'
import { importScrobbledAlbums } from '@/lib/album-match'
import { getRecentlyRated } from '@/lib/album-events'
import { markCredentialsOwner, resolveCredentials, saveCredentials } from '@/lib/app-settings'
import { saveLastfmLink, getAccountSession } from '@/lib/accounts'
import { signOutAction } from '@/app/login/actions'
import { requireSession } from '@/lib/auth'
import { getRecentScrobbles, getSyncState, recordSyncError, syncScrobbles } from '@/lib/scrobbles'
import { getRecentDraws } from '@/lib/roulette'

import {
  LastfmError,
  authUrl,
  getRecentTracks,
  getTopAlbums,
  getUserInfo,
  exchangeTokenForSession,
  lfArtistName,
  pickLargestImage,
  scrobble,
  searchTrack,
  toScrobbleTime,
  setLove,
  updateNowPlaying,
  type LastfmSession,
} from '@/lib/lastfm'
import {
  clearSession,
  credentialsFromEnv,
  getPendingCredentials,
  setPendingCredentials,
  setSession,
} from '@/lib/session'

export type ActionState = { error?: string; message?: string }

function messageFor(error: unknown) {
  if (error instanceof LastfmError) return error.message
  if (error instanceof Error) return error.message
  return 'Something went wrong while talking to Last.fm.'
}

/** Step 1 of the web auth flow: park the credentials and bounce to Last.fm. */
export async function startAuthAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const apiKey = String(formData.get('apiKey') ?? '').trim()
  const apiSecret = String(formData.get('apiSecret') ?? '').trim()

  if (!apiKey || !apiSecret) {
    return { error: 'Podaj zarówno API Key, jak i Shared Secret.' }
  }
  if (apiKey.length !== 32 || apiSecret.length !== 32) {
    return { error: 'Klucze Last.fm mają dokładnie 32 znaki. Sprawdź, czy nie wkleiłeś dodatkowej spacji.' }
  }

  // Remembering the credentials here is what removes the form from every
  // later visit — including on a deployment where no environment variables
  // are configured.
  try {
    await saveCredentials({ apiKey, apiSecret })
  } catch (error) {
    // A missing SESSION_SECRET or database must not block the sign-in itself.
    console.error('[sonora] could not persist Last.fm credentials', error)
  }

  await setPendingCredentials({ apiKey, apiSecret })
  redirect(authUrl(apiKey, `${await appUrl()}/api/lastfm/callback`))
}

/** Falls back to the incoming request origin so local and hosted previews work. */
async function appUrl() {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL
  const store = await headers()
  const host = store.get('x-forwarded-host') ?? store.get('host')
  const protocol = store.get('x-forwarded-proto') ?? (host?.startsWith('localhost') ? 'http' : 'https')
  return host ? `${protocol}://${host}` : 'http://localhost:3000'
}

/** Uses the credentials configured in the environment, so no form is needed. */
export async function connectWithStoredCredentialsAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  const { credentials } = await resolveCredentials()
  if (!credentials) {
    return {
      error:
        'Nie znaleziono zapisanych kluczy API. Wpisz je raz poniżej — zapamiętamy je na stałe.',
    }
  }

  await setPendingCredentials(credentials)
  redirect(authUrl(credentials.apiKey, `${await appUrl()}/api/lastfm/callback`))
}

/** Step 2: Last.fm redirects back with a one-time token. */
export async function completeAuthAction(token: string): Promise<void> {
  // The link belongs to a local account, so there has to be one signed in.
  const account = await getAccountSession()
  if (!account) redirect('/login')

  const credentials = (await getPendingCredentials()) ?? credentialsFromEnv()
  if (!credentials) redirect('/connect?error=missing_credentials')

  let sk: string
  try {
    sk = await exchangeTokenForSession(token, credentials)
  } catch (error) {
    console.error('[lastfm] getSession failed', error)
    redirect(`/connect?error=${encodeURIComponent(messageFor(error))}`)
  }

  const session: LastfmSession = { ...credentials, sk, name: '' }
  const user = await getUserInfo(session).catch(() => null)
  const lastfmUsername = user?.name

  if (!lastfmUsername) {
    redirect('/connect?error=Last.fm nie zwrócił nazwy konta')
  }

  await markCredentialsOwner(lastfmUsername).catch(() => {})

  // Storing the session key is what makes this a one-time step: from here on,
  // signing in to SONORA restores Last.fm access without leaving the app.
  try {
    await saveLastfmLink(account.id, lastfmUsername, sk)
  } catch (error) {
    console.error('[lastfm] could not persist the session key', error)
    redirect('/connect?error=Nie udało się zapisać połączenia z Last.fm')
  }

  await setSession({
    ...session,
    name: lastfmUsername,
    realname: user?.realname,
    url: user?.url,
    playcount: Number(user?.playcount ?? 0),
    registered: Number(user?.registered?.unixtime ?? 0),
    // The largest image Last.fm actually returned, not a fixed array index:
    // index 3 is null whenever the entry lacks that exact size.
    avatar: pickLargestImage(user?.image) ?? undefined,
  })

  redirect('/dashboard')
}

/**
 * Detaching Last.fm, then dropping the local session as well: this is the
 * "log out" button, and leaving someone signed in to SONORA after they asked to
 * leave would be surprising.
 */
export async function disconnectAction() {
  await signOutAction()
}

/* ------------------------------------------------------------------ */
/* Dashboard data                                                       */
/* ------------------------------------------------------------------ */

export async function loadDashboard(session: LastfmSession) {
  // The dashboard only renders the account identity, current track and one
  // top album. The old implementation also fetched top artists, top tracks,
  // loved tracks and resolved portraits for 12 artists — none were displayed.
  const [user, recent, albums] = await Promise.all([
    getUserInfo(session).catch(() => null),
    getRecentTracks(session, 2).catch(() => null),
    getTopAlbums(session, 1).catch(() => []),
  ])

  const nowPlaying = recent?.track.find((track) => track['@attr']?.nowplaying === 'true')

  return {
    user,
    albums,
    nowPlaying,
  }
}

/* ------------------------------------------------------------------ */
/* Library-side dashboard data                                         */
/* ------------------------------------------------------------------ */

export type LibraryDashboard = {
  stats: Awaited<ReturnType<typeof getLibraryStats>> | null
  recentlyAdded: Awaited<ReturnType<typeof listAlbums>>
  recentlyPlayed: Awaited<ReturnType<typeof listAlbums>>
  recentlyRated: Awaited<ReturnType<typeof getRecentlyRated>>
  awaiting: Awaited<ReturnType<typeof listAlbums>>
  recentScrobbles: Awaited<ReturnType<typeof getRecentScrobbles>>
  draws: Awaited<ReturnType<typeof getRecentDraws>>
  sync: Awaited<ReturnType<typeof getSyncState>>
  databaseError: string | null
}

/**
 * The library half of the dashboard. A missing or unreachable database is
 * reported instead of crashing the page, because the Last.fm panel above it
 * still works without one.
 */
export async function loadLibraryDashboard(session: LastfmSession): Promise<LibraryDashboard> {
  try {
    const [stats, recentlyAdded, recentlyPlayed, recentlyRated, awaiting, recentScrobbles, draws, sync] =
      await Promise.all([
        getLibraryStats(session.name, { includeScrobbles: false }),
        listAlbums(session.name, { sort: 'recent', limit: 6 }),
        listAlbums(session.name, { sort: 'plays', limit: 6 }),
        getRecentlyRated(session.name, 6),
        listAlbums(session.name, {
          statuses: ['want_to_listen'],
          sort: 'last_played',
          limit: 6,
        }),
        getRecentScrobbles(session.name, 8),
        getRecentDraws(session.name, 5),
        getSyncState(session.name),
      ])

    return {
      stats,
      recentlyAdded,
      recentlyPlayed,
      recentlyRated,
      awaiting,
      recentScrobbles,
      draws,
      sync,
      databaseError: null,
    }
  } catch (error) {
    return {
      stats: null,
      recentlyAdded: [],
      recentlyPlayed: [],
      recentlyRated: [],
      awaiting: [],
      recentScrobbles: [],
      draws: [],
      sync: { lastSyncedAt: null, lastScrobbleUts: null, totalPlaycount: null, lastError: null },
      databaseError: messageFor(error),
    }
  }
}

/* ------------------------------------------------------------------ */
/* Last.fm sync                                                        */
/* ------------------------------------------------------------------ */

export type SyncActionState = { error?: string; message?: string }

/** Manual, incremental sync triggered from the dashboard or settings. */
export async function syncNowAction(
  _prev: SyncActionState,
  _formData: FormData,
): Promise<SyncActionState> {
  const session = await requireSession()

  try {
    const user = await getUserInfo(session).catch(() => null)
    const result = await syncScrobbles(session, Number(user?.playcount ?? 0) || undefined)
    let albumImport: Awaited<ReturnType<typeof importScrobbledAlbums>> | null = null
    let albumImportError: string | null = null
    try {
      // Keep the interactive sync bounded; Settings can drain older history in
      // larger batches while new scrobbles continue to import automatically.
      albumImport = await importScrobbledAlbums(session.name, session, { limit: 3 })
    } catch (error) {
      albumImportError = messageFor(error)
      console.error('[lastfm] scrobbled album import failed', error)
    }

    revalidatePath('/dashboard')
    revalidatePath('/statistics')
    revalidatePath('/library')
    revalidatePath('/played')
    revalidatePath('/unplayed')
    revalidatePath('/roulette')
    revalidatePath('/journey')
    revalidatePath('/settings')

    const messages = [
      result.inserted === 0
        ? 'Brak nowych scrobble\'i.'
        : `Zsynchronizowano ${result.inserted} nowych scrobble\'i (powiązano ${result.linked} albumów).`,
    ]
    if (albumImport && albumImport.scanned > 0) {
      messages.push(
        `Dodano ${albumImport.catalogAdded} albumów do katalogu i ${albumImport.libraryAdded} do biblioteki.`,
      )
      if (albumImport.metadataMissing > 0) {
        messages.push(`${albumImport.metadataMissing} albumów dodano bez metadanych Last.fm.`)
      }
      if (albumImport.failed > 0) {
        messages.push(`${albumImport.failed} albumów zostawiono do ponowienia.`)
      }
    }
    if (albumImport && albumImport.remaining > 0) {
      messages.push(`W historii czeka jeszcze ${albumImport.remaining} albumów — synchronizuj ponownie, aby kontynuować.`)
    }
    if (albumImportError) messages.push(`Import albumów nie powiódł się: ${albumImportError}`)
    return { message: messages.join(' ') }
  } catch (error) {
    const message = messageFor(error)
    try {
      await recordSyncError(session.name, message)
    } catch {
      // Reporting the sync failure must not itself throw.
    }
    return { error: `Synchronizacja nie powiodła się: ${message}` }
  }
}

/* ------------------------------------------------------------------ */
/* Mutations                                                            */
/* ------------------------------------------------------------------ */

export type TrackInput = {
  artist: string
  track: string
  album?: string
}

export async function scrobbleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSession()

  const artist = String(formData.get('artist') ?? '').trim()
  const track = String(formData.get('track') ?? '').trim()
  const album = String(formData.get('album') ?? '').trim()
  const timestampRaw = String(formData.get('timestamp') ?? '').trim()

  if (!artist || !track) return { error: 'Artysta i tytuł utworu są wymagane.' }

  try {
    await scrobble(session, {
      artist,
      track,
      album: album || undefined,
      timestamp: timestampRaw ? toScrobbleTime(timestampRaw) : undefined,
    })
  } catch (error) {
    return { error: messageFor(error) }
  }

  revalidatePath('/dashboard')
  return { message: `Zapisano: ${artist} — ${track}` }
}

export async function nowPlayingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSession()

  const artist = String(formData.get('artist') ?? '').trim()
  const track = String(formData.get('track') ?? '').trim()
  const album = String(formData.get('album') ?? '').trim()
  const durationRaw = String(formData.get('duration') ?? '').trim()

  if (!artist || !track) return { error: 'Artysta i tytuł utworu są wymagane.' }

  try {
    await updateNowPlaying(session, {
      artist,
      track,
      album: album || undefined,
      duration: durationRaw ? Number(durationRaw) : undefined,
    })
  } catch (error) {
    return { error: messageFor(error) }
  }

  revalidatePath('/dashboard')
  return { message: `Teraz grany: ${artist} — ${track}` }
}

export async function loveAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireSession()

  const artist = String(formData.get('artist') ?? '').trim()
  const track = String(formData.get('track') ?? '').trim()
  const loved = formData.get('loved') === 'true'

  if (!artist || !track) return { error: 'Brak danych utworu.' }

  try {
    await setLove(session, { artist, track, loved })
  } catch (error) {
    return { error: messageFor(error) }
  }

  revalidatePath('/dashboard')
  return { message: loved ? 'Dodano do ulubionych.' : 'Usunięto z ulubionych.' }
}

export async function searchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireSession()

  const query = String(formData.get('query') ?? '').trim()
  if (!query) return {}

  try {
    const matches = await searchTrack(session, query, 5)
    // `track.search` returns `artist` as a bare string, unlike the top-* calls.
    return {
      message: matches
        .map((match) => `${lfArtistName(match.artist) ?? 'Nieznany wykonawca'} — ${match.name}`)
        .join(' | '),
    }
  } catch (error) {
    return { error: messageFor(error) }
  }
}


/**
 * Lightweight visit-triggered sync. It runs throughout the authenticated app,
 * but only contacts Last.fm once per 55 minutes for each account.
 */
export async function autoSyncOnVisitAction(): Promise<void> {
  const session = await requireSession()
  const state = await getSyncState(session.name)
  const lastSyncedAt = state.lastSyncedAt ? Date.parse(state.lastSyncedAt) : Number.NaN

  if (Number.isFinite(lastSyncedAt) && Date.now() - lastSyncedAt < 55 * 60 * 1000) {
    return
  }

  try {
    const user = await getUserInfo(session).catch(() => null)
    await syncScrobbles(session, Number(user?.playcount ?? 0) || undefined)

    try {
      await importScrobbledAlbums(session.name, session, { limit: 3 })
    } catch (error) {
      console.error('[lastfm-auto-sync] Album import failed.', error)
    }

    for (const path of [
      '/dashboard', '/statistics', '/library', '/played', '/unplayed',
      '/roulette', '/journey', '/settings',
    ]) revalidatePath(path)
  } catch (error) {
    const message = messageFor(error)
    await recordSyncError(session.name, message).catch(() => {})
    console.error('[lastfm-auto-sync] Visit-triggered sync failed.', error)
  }
}
