import {
  getRecentTracks,
  getTopAlbums,
  getTopArtists,
  getTopTracks,
  getUserInfo,
  pickImage,
  type LastfmSession,
  type LfImage,
  type LfTrack,
} from '@/lib/lastfm'

/**
 * Last.fm figures, and nothing else.
 *
 * This module deliberately imports from `@/lib/lastfm` only. It must never
 * reach for `lib/albums`, `lib/scrobbles` or `lib/roulette`: those tables are
 * SONORA's own library, and the numbers on the homepage have to stay exactly
 * what Last.fm says. The library gets its own, separately labelled panel.
 */
export type LastfmHomeTrack = {
  name: string
  artist: string
  url: string
  image: string | null
  playedAt: string | null
}

export type LastfmHomeItem = {
  name: string
  artist: string | null
  url: string
  image: string | null
  playcount: number
}

export type LastfmHomeStats = {
  username: string
  realname: string | null
  avatar: string | null
  profileUrl: string
  /** Last.fm's own lifetime scrobble counter. */
  playcount: number
  /** Present only when Last.fm actually reports it. */
  country: string | null
  joinedYear: number | null
  topArtists: LastfmHomeItem[]
  topAlbums: LastfmHomeItem[]
  topTracks: LastfmHomeItem[]
  recent: LastfmHomeTrack[]
  /** Total scrobbles Last.fm reports for the whole history, not just one page. */
  recentTotal: number
}

/**
 * Last.fm shapes `artist` as a bare string on some endpoints and as an object
 * on others, so both are accepted here.
 */
function artistName(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && 'name' in value) {
    const name = (value as { name?: unknown }).name
    return typeof name === 'string' ? name : null
  }
  return null
}

function toItem(
  entry: {
    name: string
    url: string
    image?: LfImage[]
    playcount?: string
    artist?: unknown
  },
  fallbackArtist: string | null = null,
): LastfmHomeItem {
  return {
    name: entry.name,
    artist: artistName(entry.artist) ?? fallbackArtist,
    url: entry.url,
    image: pickImage(entry.image, 'large') ?? null,
    playcount: Number(entry.playcount ?? 0),
  }
}

/**
 * One round trip's worth of Last.fm calls. Every field is read straight off the
 * API response — nothing is counted locally, so a partially synced database can
 * never change these numbers.
 */
export async function getLastfmHomeStats(session: LastfmSession): Promise<LastfmHomeStats> {
  const [user, artists, albums, tracks, recent] = await Promise.all([
    getUserInfo(session),
    getTopArtists(session, 6),
    getTopAlbums(session, 6),
    getTopTracks(session, 6),
    getRecentTracks(session, 8),
  ])

  const recentTracks: LastfmHomeTrack[] = recent.track.map((track: LfTrack) => ({
    name: track.name,
    artist: track.artist.name,
    url: track.url,
    image: pickImage(track.image, 'small') ?? null,
    playedAt: track.date?.['#text'] ?? null,
  }))

  return {
    username: user.name,
    realname: user.realname ?? null,
    avatar: pickImage(user.image, 'extralarge') ?? null,
    profileUrl: user.url,
    playcount: Number(user.playcount ?? 0),
    country: user.country ?? null,
    joinedYear: user.registered?.unixtime
      ? new Date(Number(user.registered.unixtime) * 1000).getFullYear()
      : null,
    topArtists: artists.map((artist) => toItem(artist)),
    topAlbums: albums.map((album) => toItem(album)),
    topTracks: tracks.map((track) => toItem(track, artistName(track.artist))),
    recent: recentTracks,
    recentTotal: Number(recent['@attr']?.total ?? 0),
  }
}