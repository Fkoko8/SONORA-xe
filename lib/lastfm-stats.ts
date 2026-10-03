import {
  getRecentTracks,
  getTopAlbums,
  getTopArtists,
  getTopTracks,
  getUserInfo,
  lfArtistName,
  pickLargestImage,
  type LastfmSession,
  type LfImage,
  type LfTrack,
} from '@/lib/lastfm'
import { getArtistImages, portraitFor } from '@/lib/artist-image'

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
 * Picks the biggest artwork Last.fm actually returned.
 *
 * Matching one exact size meant an artist whose entry only carried `extralarge`
 * and `mega` — or only `medium` — came back with no image at all, and the
 * homepage showed a placeholder instead of their photo. Walking the size list
 * means a real picture is used whenever one exists, and the placeholder only
 * appears for artists who genuinely have none.
 */
function pickArtwork(images: LfImage[] | undefined) {
  return pickLargestImage(images)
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
    artist: lfArtistName(entry.artist) ?? fallbackArtist,
    url: entry.url,
    image: pickArtwork(entry.image),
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

  // Last.fm has no artist photos of its own, so the cover of one of the
  // artist's albums stands in — resolved once and cached, not per render.
  const artistImages = await getArtistImages(
    artists.map((artist) => artist.name),
    session,
  )

  const recentTracks: LastfmHomeTrack[] = recent.track.map((track: LfTrack) => ({
    name: track.name,
    artist: lfArtistName(track.artist) ?? 'Nieznany wykonawca',
    url: track.url,
    image: pickArtwork(track.image),
    playedAt: track.date?.['#text'] ?? null,
  }))

  return {
    username: user.name,
    realname: user.realname ?? null,
    avatar: pickArtwork(user.image),
    profileUrl: user.url,
    playcount: Number(user.playcount ?? 0),
    country: user.country ?? null,
    joinedYear: user.registered?.unixtime
      ? new Date(Number(user.registered.unixtime) * 1000).getFullYear()
      : null,
    topArtists: artists.map((artist) => ({ ...toItem(artist), image: portraitFor(artist, artistImages) })),
    topAlbums: albums.map((album) => toItem(album)),
    topTracks: tracks.map((track) => toItem(track, lfArtistName(track.artist))),
    recent: recentTracks,
    recentTotal: Number(recent['@attr']?.total ?? 0),
  }
}