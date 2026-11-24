import { asUser, q } from '@/lib/db'
import {
  getRatingDistribution,
  getLibraryStats,
  listArtists,
} from '@/lib/albums'
import {
  getLongestPostponed,
  type DailyActivityPoint,
  type ListeningActivityPoint,
  type YearlyActivityPoint,
} from '@/lib/scrobbles'
import {
  getAllScrobblesFromLastfm,
  type LastfmScrobble,
  type LastfmSession,
} from '@/lib/lastfm'
import {
  getListenedTrend,
  getRatingTrend,
  type RatingTrendPoint,
} from '@/lib/album-events'

export type ListeningTimeEstimate = {
  totalMs: number
  totalScrobbles: number
  fetchedScrobbles: number
  coveredScrobbles: number
  coveragePercent: number
  historyComplete: boolean
  basedOn: 'lastfm-track-metadata' | 'none'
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
  id: string | null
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
    id: string | null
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

function normalizeMetadataKey(value: string | null | undefined) {
  return (value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/\s+/g, ' ')
    .trim()
}

function scrobbleArtistKey(scrobble: LastfmScrobble) {
  return normalizeMetadataKey(scrobble.artist)
}

function scrobbleAlbumKey(scrobble: LastfmScrobble) {
  return normalizeMetadataKey(scrobble.album)
}

function scrobbleTrackKey(scrobble: LastfmScrobble) {
  return normalizeMetadataKey(scrobble.track)
}

/**
 * The scrobbles are passed in from user.getRecentTracks. The database is used
 * only for cached track durations returned by Last.fm album.getInfo, never for
 * the history, counts, timestamps, or identities of plays.
 */
async function getListeningTime(
  username: string,
  history: Awaited<ReturnType<typeof getAllScrobblesFromLastfm>>,
): Promise<ListeningTimeEstimate> {
  const [rows] = await asUser(username, [
    q(
      `select artist_key, album_key, track_key, duration_ms
       from public.lastfm_track_durations
       where username = $1 and duration_ms > 0`,
      [username],
    ),
  ])

  const exactDurations = new Map<string, number>()
  const albumlessDurations = new Map<string, number>()

  for (const row of rows as Record<string, unknown>[]) {
    const artistKey = String(row.artist_key ?? '')
    const albumKey = String(row.album_key ?? '')
    const trackKey = String(row.track_key ?? '')
    const duration = toNumber(row.duration_ms)
    if (!duration || duration <= 0) continue

    if (albumKey) {
      exactDurations.set(`${artistKey}::${albumKey}::${trackKey}`, duration)
    } else {
      albumlessDurations.set(`${artistKey}::${trackKey}`, duration)
    }
  }

  let totalMs = 0
  let coveredScrobbles = 0

  for (const scrobble of history.scrobbles) {
    const artistKey = scrobbleArtistKey(scrobble)
    const albumKey = scrobbleAlbumKey(scrobble)
    const trackKey = scrobbleTrackKey(scrobble)
    const duration =
      exactDurations.get(`${artistKey}::${albumKey}::${trackKey}`) ??
      albumlessDurations.get(`${artistKey}::${trackKey}`)

    if (!duration) continue
    totalMs += duration
    coveredScrobbles += 1
  }

  const coverageDenominator = history.fetchedScrobbles
  return {
    totalMs,
    totalScrobbles: history.totalScrobbles,
    fetchedScrobbles: history.fetchedScrobbles,
    coveredScrobbles,
    coveragePercent:
      coverageDenominator > 0
        ? Math.round((coveredScrobbles / coverageDenominator) * 1000) / 10
        : 0,
    historyComplete: history.complete,
    basedOn: totalMs > 0 ? 'lastfm-track-metadata' : 'none',
  }
}

type AlbumScrobbleGroup = {
  artist: string
  album: string
  scrobbles: number
  days: number
}

function groupScrobblesByAlbum(scrobbles: LastfmScrobble[]): AlbumScrobbleGroup[] {
  const groups = new Map<string, AlbumScrobbleGroup & { dayKeys: Set<string> }>()
  for (const scrobble of scrobbles) {
    if (!scrobble.album) continue
    const artistKey = normalizeMetadataKey(scrobble.artist)
    const albumKey = normalizeMetadataKey(scrobble.album)
    if (!artistKey || !albumKey) continue

    const key = `${artistKey}::${albumKey}`
    let group = groups.get(key)
    if (!group) {
      group = { artist: scrobble.artist, album: scrobble.album, scrobbles: 0, days: 0, dayKeys: new Set() }
      groups.set(key, group)
    }
    group.scrobbles += 1
    group.dayKeys.add(new Date(scrobble.uts * 1000).toISOString().slice(0, 10))
  }

  return [...groups.values()].map(({ dayKeys, ...group }) => ({
    ...group,
    days: dayKeys.size,
  }))
}

async function getGenresFromHistory(
  username: string,
  scrobbles: LastfmScrobble[],
): Promise<GenreSlice[]> {
  const groups = groupScrobblesByAlbum(scrobbles)
  if (groups.length === 0) return []

  const [rows] = await asUser(username, [
    q(
      `with requested as (
         select *
         from jsonb_to_recordset($1::jsonb) as item(
           artist text,
           album text,
           scrobbles integer
         )
       )
       select
         a.genre,
         count(*)::int as albums,
         coalesce(sum(requested.scrobbles), 0)::int as plays,
         avg(l.rating)::numeric(4,2) as avg_rating
       from requested
       join public.albums a
         on lower(btrim(a.artist)) = lower(btrim(requested.artist))
        and lower(btrim(a.title)) = lower(btrim(requested.album))
       left join public.library_albums l
         on l.album_id = a.id and l.username = $2
       where a.genre is not null and a.genre <> ''
       group by a.genre
       order by plays desc, albums desc
       limit 12`,
      [
        JSON.stringify(groups.map(({ artist, album, scrobbles: plays }) => ({
          artist,
          album,
          scrobbles: plays,
        }))),
        username,
      ],
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => ({
    genre: String(row.genre),
    albums: toNumber(row.albums) ?? 0,
    plays: toNumber(row.plays) ?? 0,
    avgRating: toNumber(row.avg_rating),
  }))
}

async function resolveAlbumMetadata(
  username: string,
  groups: AlbumScrobbleGroup[],
) {
  if (groups.length === 0) return new Map<string, { id: string | null; coverUrl: string | null; rating: number | null; genre: string | null }>()

  const [rows] = await asUser(username, [
    q(
      `with requested as (
         select *
         from jsonb_to_recordset($1::jsonb) as item(artist text, album text)
       )
       select
         requested.artist,
         requested.album,
         a.id,
         a.cover_url,
         a.genre,
         l.rating
       from requested
       left join public.albums a
         on lower(btrim(a.artist)) = lower(btrim(requested.artist))
        and lower(btrim(a.title)) = lower(btrim(requested.album))
       left join public.library_albums l
         on l.album_id = a.id and l.username = $2`,
      [JSON.stringify(groups.map(({ artist, album }) => ({ artist, album }))), username],
    ),
  ])

  const result = new Map<string, { id: string | null; coverUrl: string | null; rating: number | null; genre: string | null }>()
  for (const row of rows as Record<string, unknown>[]) {
    result.set(
      `${normalizeMetadataKey(String(row.artist))}::${normalizeMetadataKey(String(row.album))}`,
      {
        id: row.id ? String(row.id) : null,
        coverUrl: (row.cover_url as string | null) ?? null,
        rating: toNumber(row.rating),
        genre: (row.genre as string | null) ?? null,
      },
    )
  }
  return result
}

function getTopScrobbledArtistsFromHistory(scrobbles: LastfmScrobble[], limit = 10) {
  const counts = new Map<string, { artist: string; scrobbles: number }>()
  for (const scrobble of scrobbles) {
    const key = normalizeMetadataKey(scrobble.artist)
    const current = counts.get(key)
    if (current) current.scrobbles += 1
    else counts.set(key, { artist: scrobble.artist, scrobbles: 1 })
  }
  return [...counts.values()]
    .sort((a, b) => b.scrobbles - a.scrobbles || a.artist.localeCompare(b.artist))
    .slice(0, limit)
}

function getTopScrobbledTracksFromHistory(scrobbles: LastfmScrobble[], limit = 10) {
  const counts = new Map<string, { track: string; artist: string; scrobbles: number }>()
  for (const scrobble of scrobbles) {
    const key = `${normalizeMetadataKey(scrobble.artist)}::${normalizeMetadataKey(scrobble.track)}`
    const current = counts.get(key)
    if (current) current.scrobbles += 1
    else counts.set(key, { track: scrobble.track, artist: scrobble.artist, scrobbles: 1 })
  }
  return [...counts.values()]
    .sort((a, b) => b.scrobbles - a.scrobbles || a.track.localeCompare(b.track))
    .slice(0, limit)
}

function getActivityFromHistory(scrobbles: LastfmScrobble[]) {
  const monthlyCounts = new Map<string, number>()
  const dailyCounts = new Map<string, number>()
  const yearlyCounts = new Map<string, number>()

  for (const scrobble of scrobbles) {
    const date = new Date(scrobble.uts * 1000)
    const month = date.toISOString().slice(0, 7)
    const day = date.toISOString().slice(0, 10)
    const year = date.toISOString().slice(0, 4)
    monthlyCounts.set(month, (monthlyCounts.get(month) ?? 0) + 1)
    dailyCounts.set(day, (dailyCounts.get(day) ?? 0) + 1)
    yearlyCounts.set(year, (yearlyCounts.get(year) ?? 0) + 1)
  }

  const now = new Date()
  const currentMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const firstMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1))
  const activity = [...monthlyCounts.entries()]
    .filter(([month]) => {
      const date = new Date(`${month}-01T00:00:00.000Z`)
      return date >= firstMonth && date <= currentMonth
    })
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, scrobbles]) => ({ month, scrobbles }))

  const dailyActivity: DailyActivityPoint[] = []
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  for (let offset = 29; offset >= 0; offset -= 1) {
    const date = new Date(today.getTime() - offset * 86_400_000)
    const key = date.toISOString().slice(0, 10)
    dailyActivity.push({
      day: key.slice(5),
      scrobbles: dailyCounts.get(key) ?? 0,
    })
  }

  const yearlyActivity: YearlyActivityPoint[] = [...yearlyCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, scrobbles]) => ({ year, scrobbles }))

  return { activity, dailyActivity, yearlyActivity }
}

async function getTopAlbumsFromHistory(
  username: string,
  scrobbles: LastfmScrobble[],
  limit = 10,
): Promise<MostPlayedAlbum[]> {
  const groups = groupScrobblesByAlbum(scrobbles)
    .sort((a, b) => b.scrobbles - a.scrobbles || a.album.localeCompare(b.album))
    .slice(0, limit)
  const metadata = await resolveAlbumMetadata(username, groups)

  return groups.map((group) => {
    const entry = metadata.get(`${normalizeMetadataKey(group.artist)}::${normalizeMetadataKey(group.album)}`)
    return {
      id: entry?.id ?? null,
      title: group.album,
      artist: group.artist,
      plays: group.scrobbles,
      coverUrl: entry?.coverUrl ?? null,
      rating: entry?.rating ?? null,
    }
  })
}

async function getMostReturnedFromHistory(
  username: string,
  scrobbles: LastfmScrobble[],
  limit = 8,
) {
  const groups = groupScrobblesByAlbum(scrobbles)
    .sort((a, b) => b.days - a.days || b.scrobbles - a.scrobbles)
    .slice(0, limit)
  const metadata = await resolveAlbumMetadata(username, groups)

  return groups.map((group) => {
    const entry = metadata.get(`${normalizeMetadataKey(group.artist)}::${normalizeMetadataKey(group.album)}`)
    return {
      id: entry?.id ?? null,
      title: group.album,
      artist: group.artist,
      coverUrl: entry?.coverUrl ?? null,
      scrobbles: group.scrobbles,
    }
  })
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

export async function getStatistics(session: LastfmSession): Promise<StatisticsBundle> {
  const username = session.name

  const [
    stats,
    history,
    topArtistsLibrary,
    ratingTrend,
    listenedTrend,
    longestPostponed,
    ratingDistribution,
    highestRated,
  ] = await Promise.all([
    getLibraryStats(username, { includeScrobbles: false }),
    getAllScrobblesFromLastfm(session),
    listArtists(username),
    getRatingTrend(username, 12),
    getListenedTrend(username, 12),
    getLongestPostponed(username, 8),
    getRatingDistribution(username),
    getHighestRated(username, 10),
  ])

  // All listening-history metrics below come from Last.fm's live API response.
  // Only album ratings, genres, artwork, and track-duration metadata are read
  // from SONORA's database.
  stats.totalScrobbles = history.totalScrobbles
  const listeningTime = await getListeningTime(username, history)
  const activityData = getActivityFromHistory(history.scrobbles)
  const topArtistsScrobbled = getTopScrobbledArtistsFromHistory(history.scrobbles, 10)
  const topTracks = getTopScrobbledTracksFromHistory(history.scrobbles, 10)

  const [topAlbums, mostReturned, genres] = await Promise.all([
    getTopAlbumsFromHistory(username, history.scrobbles, 10),
    getMostReturnedFromHistory(username, history.scrobbles, 8),
    getGenresFromHistory(username, history.scrobbles),
  ])

  // Rating-vs-plays joins user ratings to counts from the live Last.fm history.
  const historyAlbumCounts = groupScrobblesByAlbum(history.scrobbles)
  const historyAlbumMeta = await resolveAlbumMetadata(username, historyAlbumCounts)
  const ratingVsPlays: ScatterPoint[] = historyAlbumCounts.flatMap((group) => {
    const entry = historyAlbumMeta.get(
      `${normalizeMetadataKey(group.artist)}::${normalizeMetadataKey(group.album)}`,
    )
    return entry?.rating === null || entry?.rating === undefined
      ? []
      : [{
          title: group.album,
          artist: group.artist,
          rating: entry.rating,
          plays: group.scrobbles,
        }]
  })

  return {
    stats,
    listeningTime,
    topArtistsLibrary,
    topArtistsScrobbled,
    topAlbums,
    topTracks,
    genres,
    activity: activityData.activity,
    dailyActivity: activityData.dailyActivity,
    yearlyActivity: activityData.yearlyActivity,
    ratingTrend,
    listenedTrend,
    mostReturned,
    longestPostponed,
    ratingDistribution,
    highestRated,
    ratingVsPlays,
  }
}
