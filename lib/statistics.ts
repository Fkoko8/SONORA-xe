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
  coveredScrobbles: number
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

async function getGenres(username: string): Promise<GenreSlice[]> {
  const [rows] = await asUser(username, [
    q(
      `select genre,
              count(*)::int as albums,
              coalesce(sum(played_count), 0)::int as plays,
              avg(rating)::numeric(4,2) as avg_rating
       from public.albums
       where genre is not null and genre <> ''
       group by genre order by plays desc, albums desc limit 12`,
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
 * Listening time can only be estimated: Last.fm does not expose per-scrobble
 * durations, so this multiplies each album's known duration by its scrobble
 * count and reports how many albums it could actually cover.
 */
async function getListeningTime(username: string): Promise<ListeningTimeEstimate> {
  const [rows] = await asUser(username, [
    q(
      `select coalesce(sum(duration_ms * played_count), 0)::bigint as total_ms,
              count(*) filter (where duration_ms is not null and played_count > 0)::int as covered
       from public.albums`,
      [],
    ),
  ])
  const row = (rows as Record<string, unknown>[])[0] ?? {}
  const totalMs = toNumber(row.total_ms) ?? 0
  const covered = toNumber(row.covered) ?? 0

  return {
    totalMs,
    coveredScrobbles: covered,
    basedOn: totalMs > 0 ? 'album-durations' : 'none',
  }
}

async function getTopAlbumsByPlays(username: string, limit = 10): Promise<MostPlayedAlbum[]> {
  const [rows] = await asUser(username, [
    q(
      `select id, title, artist, played_count, cover_url, rating
       from public.albums where played_count > 0
       order by played_count desc, lower(title) asc limit $1`,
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
      `select id, title, artist, rating, cover_url, year
       from public.albums where rating is not null
       order by rating desc, lower(title) asc limit $1`,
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


