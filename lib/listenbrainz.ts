import type { LfTrack } from '@/lib/lastfm'

const API = 'https://api.listenbrainz.org/1'
const PREFIX = 'lb:'

/** ListenBrainz accounts share the username column; Last.fm names cannot contain ':'. */
export const isListenBrainz = (username: string) => username.startsWith(PREFIX)
export const toLbUsername = (name: string) => `${PREFIX}${name}`

async function request<T>(path: string, token: string, retry = true): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    headers: { Authorization: `Token ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })
  if (response.status === 429 && retry) {
    const seconds = Math.min(Number(response.headers.get('x-ratelimit-reset-in')) || 2, 10)
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
    return request<T>(path, token, false)
  }
  if (!response.ok) throw new Error(`ListenBrainz: błąd ${response.status}.`)
  return (await response.json()) as T
}

/** The token proves account ownership; returns null when it is not valid. */
export async function validateToken(token: string): Promise<string | null> {
  const data = await request<{ valid: boolean; user_name?: string }>('/validate-token', token)
  return data.valid && data.user_name ? data.user_name : null
}

export async function getListenCount(username: string, token: string): Promise<number> {
  const user = encodeURIComponent(username.slice(PREFIX.length))
  const data = await request<{ payload: { count: number } }>(`/user/${user}/listen-count`, token)
  return data.payload.count
}

type Listen = {
  listened_at: number
  track_metadata: { artist_name: string; track_name: string; release_name?: string | null }
}

/** Newest first, mapped to the Last.fm track shape. `maxTs` is exclusive. */
export async function getListens(username: string, token: string, count: number, maxTs?: number) {
  const user = encodeURIComponent(username.slice(PREFIX.length))
  const query = new URLSearchParams({ count: String(Math.min(count, 1000)) })
  if (maxTs !== undefined) query.set('max_ts', String(maxTs))
  const data = await request<{ payload: { listens: Listen[] } }>(`/user/${user}/listens?${query}`, token)
  return data.payload.listens.map(
    (listen) =>
      ({
        name: listen.track_metadata.track_name,
        artist: { '#text': listen.track_metadata.artist_name, name: listen.track_metadata.artist_name },
        album: { '#text': listen.track_metadata.release_name ?? '' },
        date: { uts: String(listen.listened_at), '#text': '' },
      }) as unknown as LfTrack,
  )
}
