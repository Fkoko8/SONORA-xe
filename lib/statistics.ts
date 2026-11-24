import { asUser, q } from '@/lib/db'
import {
  getRatingDistribution,
  getLibraryStats,
  listAlbums,
  listArtists,
} from '@/lib/albums'
import {
  getMonthlyActivity,
  getDailyActivity,
  getYearlyActivity,
  getTopScrobbledArtists,
  getTopScrobbledTracks,
  getMostReturnedAlbums,
  getLongestPostponed,
  type DailyActivityPoint,
  type ListeningActivityPoint,
  type YearlyActivityPoint,
} from '@/lib/scrobbles'
import {
  getListenedTrend,
  getRatingTrend,
  type RatingTrendPoint,
} from '@/lib/album-events'

export type ListeningTimeEstimate = {
  totalMs: number
  totalScrobbles: number
  coveredScrobbles: number
  coveragePercent: number
  basedOn: 'album-durations' | 'none'
}

export type GenreSlice = { genre: string; albums: number; plays: number; avgRating: number | null }

export type ScatterPoint = { title: string; artist: string; rating: number; plays: number }

export type HighestRated = {
  id: string
  title: string
  artist: string
  rating: number
  coverUrl: string | null
  year: number | null
}

export type MostPlayedAlbum = {
  id: string
  title: string
  artist: string
  plays: number
  coverUrl: string | null
  rating: number | null
}

export type StatisticsBundle = {
  stats: Awaited<ReturnType<typeof getLibraryStats>>
  listeningTime: ListeningTimeEstimate
  topArtistsLibrary: Array<{ artist: string; albums: number; plays: number; avgRating: number | null }>
  topArtistsScrobbled: Array<{ artist: string; scrobbles: number }>
  topAlbums: MostPlayedAlbum[]
  topTracks: Array<{ track: string; artist: string; scrobbles: number }>
  genres: GenreSlice[]
  activity: ListeningActivityPoint[]
  dailyActivity: DailyActivityPoint[]
  yearlyActivity: YearlyActivityPoint[]
  ratingTrend: RatingTrendPoint[]
  listenedTrend: Array<{ month: string; total: number }>
  mostReturned: Array<{
    id: string
    title: string
    artist: string
    coverUrl: string | null
    scrobbles: number
  }>
  longestPostponed: Array<{
    id: string
    title: string
    artist: string
    coverUrl: string | null
    year: number | null
    addedAt: string
  }>
  ratingDistribution: Array<{ bucket: number; count: number }>
  highestRated: HighestRated[]
  ratingVsPlays: ScatterPoint[]
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const FROM = `
  from public.library_albums l
  join public.albums a on a.id = l.album_id
`

async function getGenres(username: string): Promise<GenreSlice[]> {
  const [rows] = await asUser(username, [
    q(
      `select a.genre,
              count(*)::int as albums,
              coalesce(sum(l.played_count), 0)::int as plays,
              avg(l.rating)::numeric(4,2) as avg_rating
       ${FROM}
       where a.genre is not null and a.genre <> ''
       group by a.genre order by plays desc, albums desc limit 12`,
      [],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    genre: String(row.genre),
    albums: toNumber(row.albums) ?? 0,
    plays: toNumber(row.plays) ?? 0,
    avgRating: toNumber(row.avg_rating),
  }))
}

/**
 * Last.fm stores scrobble timestamps, not the actual playback duration.
 * We therefore estimate time from known track lengths. Every scrobble can
 * contribute at most one track duration: ambiguous duplicate track titles
 * are excluded instead of multiplying the result.
 *
 * Tracklists are user-scoped. The fallback album lookup also handles older
 * scrobbles which were not linked to catalog albums during their original sync.
 */
async function getListeningTime(username: string): Promise<ListeningTimeEstimate> {
  const [rows] = await asUser(username, [
    q(
      `with user_scrobbles as (
         select s.id, s.album_id, s.artist, s.album, s.track
         from public.scrobbles s
         where s.username = $1
       ),
       resolved_scrobbles as (
         select
           s.id,
           s.track,
           coalesce(s.album_id, fallback.album_id) as album_id
         from user_scrobbles s
         left join lateral (
           select min(a.id::text)::uuid as album_id
           from public.albums a
           where s.album_id is null
             and s.album is not null
             and lower(btrim(a.artist)) = lower(btrim(s.artist))
             and lower(btrim(a.title)) = lower(btrim(s.album))
           having count(*) = 1
         ) fallback on true
       ),
       per_scrobble as (
         select
           s.id,
           matched.duration_ms
         from resolved_scrobbles s
         left join lateral (
           select min(t.duration_ms)::bigint as duration_ms
           from public.album_tracks t
           where t.username = $1
             and t.album_id = s.album_id
             and lower(regexp_replace(btrim(t.title), '[[:space:]]+', ' ', 'g'))
               = lower(regexp_replace(btrim(s.track), '[[:space:]]+', ' ', 'g'))
           having count(*) = 1 and min(t.duration_ms) is not null
         ) matched on true
       )
       select
         coalesce(sum(duration_ms), 0)::bigint as total_ms,
         count(*)::int as total_scrobbles,
         count(*) filter (where duration_ms is not null)::int as covered_scrobbles
       from per_scrobble`,
      [username],
    ),
  ])

  const row = (rows as Record<string, unknown>[])[0] ?? {}
  const totalMs = toNumber(row.total_ms) ?? 0
  const totalScrobbles = toNumber(row.total_scrobbles) ?? 0
  const coveredScrobbles = toNumber(row.covered_scrobbles) ?? 0

  return {
    totalMs,
    totalScrobbles,
    coveredScrobbles,
    coveragePercent:
      totalScrobbles > 0
        ? Math.round((coveredScrobbles / totalScrobbles) * 1000) / 10
        : 0,
    basedOn: totalMs > 0 ? 'album-durations' : 'none',
  }
}

async function getTopAlbumsByPlays(username: string, limit = 10): Promise<MostPlayedAlbum[]> {
  const [rows] = await asUser(username, [
    q(
      `select a.id, a.title, a.artist, l.played_count, a.cover_url, l.rating
       ${FROM} where l.played_count > 0
       order by l.played_count desc, lower(a.title) asc limit $1`,
      [limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    artist: String(row.artist),
    plays: toNumber(row.played_count) ?? 0,
    coverUrl: (row.cover_url as string) ?? null,
    rating: toNumber(row.rating),
  }))
}

async function getHighestRated(username: string, limit = 10): Promise<HighestRated[]> {
  const [rows] = await asUser(username, [
    q(
      `select a.id, a.title, a.artist, l.rating, a.cover_url, a.year
       ${FROM} where l.rating is not null
       order by l.rating desc, lower(a.title) asc limit $1`,
      [limit],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    artist: String(row.artist),
    rating: toNumber(row.rating) ?? 0,
    coverUrl: (row.cover_url as string) ?? null,
    year: toNumber(row.year),
  }))
}

export async function getStatistics(username: string): Promise<StatisticsBundle> {
  const [
    stats,
    listeningTime,
    topArtistsLibrary,
    topArtistsScrobbled,
    topAlbums,
    topTracks,
    genres,
    activity,
    dailyActivity,
    yearlyActivity,
    ratingTrend,
    listenedTrend,
    mostReturned,
    longestPostponed,
    ratingDistribution,
    highestRated,
  ] = await Promise.all([
    getLibraryStats(username),
    getListeningTime(username),
    listArtists(username),
    getTopScrobbledArtists(username, 10),
    getTopAlbumsByPlays(username, 10),
    getTopScrobbledTracks(username, 10),
    getGenres(username),
    getMonthlyActivity(username, 12),
    getDailyActivity(username, 30),
    getYearlyActivity(username),
    getRatingTrend(username, 12),
    getListenedTrend(username, 12),
    getMostReturnedAlbums(username, 8),
    getLongestPostponed(username, 8),
    getRatingDistribution(username),
    getHighestRated(username, 10),
  ])

  // Rating vs. play count uses only albums that have both values, so the chart
  // never plots an invented point.
  const rated = await listAlbums(username, { sort: 'rating', limit: 200 })

  const ratingVsPlays: ScatterPoint[] = rated
    .filter((album) => album.rating !== null)
    .map((album) => ({
      title: album.title,
      artist: album.artist,
      rating: album.rating as number,
      plays: album.played_count,
    }))

  return {
    stats,
    listeningTime,
    topArtistsLibrary,
    topArtistsScrobbled,
    topAlbums,
    topTracks,
    genres,
    activity,
    dailyActivity,
    yearlyActivity,
    ratingTrend,
    listenedTrend,
    mostReturned,
    longestPostponed,
    ratingDistribution,
    highestRated,
    ratingVsPlays,
  }
}

