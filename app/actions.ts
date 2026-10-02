'use server'

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import {
  LastfmError,
  authUrl,
  getLovedTracks,
  getRecentTracks,
  getTopAlbums,
  getTopArtists,
  getTopTracks,
  getUserInfo,
  exchangeTokenForSession,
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
  getSession,
  setPendingCredentials,
  setSession,
} from '@/lib/session'

export type ActionState = { error?: string; message?: string }

async function requireSession(): Promise<LastfmSession> {
  const session = await getSession()
  if (!session) redirect('/connect')
  return session
}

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
export async function connectWithEnvAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  const credentials = credentialsFromEnv()
  if (!credentials) {
    return { error: 'Brak LASTFM_API_KEY / LASTFM_API_SECRET w środowisku.' }
  }

  await setPendingCredentials(credentials)
  redirect(authUrl(credentials.apiKey, `${await appUrl()}/api/lastfm/callback`))
}

/** Step 2: Last.fm redirects back with a one-time token. */
export async function completeAuthAction(token: string): Promise<void> {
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

  await setSession({
    ...session,
    name: user?.name ?? 'unknown',
    realname: user?.realname,
    url: user?.url,
    playcount: Number(user?.playcount ?? 0),
    registered: Number(user?.registered?.unixtime ?? 0),
    avatar: user?.image?.[3]?.['#text'],
  })

  redirect('/dashboard')
}

export async function disconnectAction() {
  await clearSession()
  redirect('/')
}

/* ------------------------------------------------------------------ */
/* Dashboard data                                                       */
/* ------------------------------------------------------------------ */

export async function loadDashboard(session: LastfmSession) {
  const [user, recent, artists, albums, tracks, loved] = await Promise.all([
    getUserInfo(session).catch(() => null),
    getRecentTracks(session, 18).catch(() => null),
    getTopArtists(session, 12).catch(() => []),
    getTopAlbums(session, 12).catch(() => []),
    getTopTracks(session, 12).catch(() => []),
    getLovedTracks(session, 12).catch(() => []),
  ])

  const live = recent?.track.find((track) => track['@attr']?.nowplaying === 'true')

  return {
    user,
    recent: recent?.track ?? [],
    recentTotal: Number(recent?.['@attr']?.total ?? 0),
    artists,
    albums,
    tracks,
    loved,
    nowPlaying: live,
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
    return { message: matches.map((match) => `${match.artist.name} — ${match.name}`).join(' | ') }
  } catch (error) {
    return { error: messageFor(error) }
  }
}