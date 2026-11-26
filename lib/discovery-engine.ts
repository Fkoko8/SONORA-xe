import { asUser, q } from '@/lib/db'

export type DiscoverySeedTrack = {
  artist: string
  track: string
  playcount: number
  lastPlayedAt: number
  weight: number
}

/**
 * Keeps long-term favourites relevant while allowing recent listening to move
 * the profile. The 55% floor prevents older eras from disappearing entirely.
 */
export function discoveryRecencyWeight(lastPlayedAt: number, nowSeconds: number): number {
  const ageDays = Math.max(0, (nowSeconds - lastPlayedAt) / 86_400)
  return 0.55 + 0.45 * Math.exp(-ageDays / 180)
}

export function scoreDiscoverySeed(
  playcount: number,
  lastPlayedAt: number,
  nowSeconds: number,
): number {
  return Math.log2(Math.max(1, playcount) + 1) *
    discoveryRecencyWeight(lastPlayedAt, nowSeconds)
}

/** Read the user's complete local scrobble mirror; no Last.fm top-list window. */
export async function getDiscoverySeedTracks(username: string, limit = 80) {
  const boundedLimit = Math.min(Math.max(Math.trunc(limit), 1), 200)
  const [rows] = await asUser(username, [
    q(
      `select artist, track, count(*)::int as playcount, max(uts)::bigint as last_played_uts
       from public.scrobbles
       where username = $1
       group by artist, track
       order by count(*) desc, max(uts) desc
       limit $2`,
      [username, boundedLimit],
    ),
  ])

  const nowSeconds = Math.floor(Date.now() / 1000)
  return (rows as Record<string, unknown>[])
    .map((row): DiscoverySeedTrack => {
      const lastPlayedAt = Number(row.last_played_uts)
      const playcount = Number(row.playcount)
      return {
        artist: String(row.artist),
        track: String(row.track),
        playcount,
        lastPlayedAt,
        weight: scoreDiscoverySeed(playcount, lastPlayedAt, nowSeconds),
      }
    })
    .filter((seed) =>
      seed.artist.trim().length > 0 &&
      seed.track.trim().length > 0 &&
      Number.isSafeInteger(seed.lastPlayedAt) &&
      seed.lastPlayedAt > 0 &&
      Number.isFinite(seed.weight),
    )
    .sort((a, b) => b.weight - a.weight || b.lastPlayedAt - a.lastPlayedAt)
}
