import { asUser, asUserOne, q } from '@/lib/db'
import { dateToOrdinal, getZonedDateParts, ordinalToDate } from '@/lib/analytics/core/date-utils'
import { buildMusicDna, type ArtistTagProfile, type MusicDna } from '@/lib/analytics/builders/music-dna'
import { buildListeningAnalytics, type ListeningAnalytics } from '@/lib/listening-analytics'
import {
  buildAnnualRecap,
  buildDiscoveryAnalytics,
  buildEddingtonNumber,
  buildListeningAnomalies,
  buildListeningPunchcard,
  buildMusicalDiversity,
  type AnnualRecap,
  type DiscoveryAnalytics,
  type EddingtonNumber,
  type ListeningAnomaly,
  type ListeningPunchcard,
  type MusicalDiversity,
} from '@/lib/analytics/builders'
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
  getArtistTopTags,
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
  durationMetadataAvailable: boolean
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
  analytics: ListeningAnalytics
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
  discovery: DiscoveryAnalytics
  diversity: MusicalDiversity
  eddington: EddingtonNumber
  punchcard: ListeningPunchcard
  anomalies: ListeningAnomaly[]
  musicDna: MusicDna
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

const LASTFM_HISTORY_CACHE_TTL_MS = 5 * 60 * 1000

type CachedLastfmHistory = {
  history: Awaited<ReturnType<typeof getAllScrobblesFromLastfm>>
  fetchedAt: number
}

async function readLastfmHistoryCache(username: string): Promise<CachedLastfmHistory | null> {
  try {
    const row = await asUserOne<Record<string, unknown>>(username, [
      q(
        `select total_scrobbles, fetched_scrobbles, is_complete, scrobbles, fetched_at
         from public.lastfm_history_cache
         where username = $1
         limit 1`,
        [username],
      ),
    ])
    if (!row) return null

    const payload =
      typeof row.scrobbles === 'string' ? JSON.parse(row.scrobbles) : row.scrobbles
    if (!Array.isArray(payload)) return null

    const scrobbles = payload.filter((item): item is LastfmScrobble => {
      if (!item || typeof item !== 'object') return false
      const value = item as Record<string, unknown>
      return (
        typeof value.artist === 'string' &&
        typeof value.track === 'string' &&
        Number.isFinite(Number(value.uts))
      )
    })

    const fetchedAt = new Date(String(row.fetched_at)).getTime()
    if (!Number.isFinite(fetchedAt)) return null

    return {
      history: {
        totalScrobbles: toNumber(row.total_scrobbles) ?? 0,
        scrobbles,
        fetchedScrobbles: toNumber(row.fetched_scrobbles) ?? scrobbles.length,
        complete: Boolean(row.is_complete),
      },
      fetchedAt,
    }
  } catch (error) {
    // A missing migration must not take down the whole Statistics page. The
    // live API remains the source of truth; persistence is only an optimization.
    console.warn('[statistics] Last.fm history cache unavailable', error)
    return null
  }
}

async function writeLastfmHistoryCache(
  username: string,
  history: Awaited<ReturnType<typeof getAllScrobblesFromLastfm>>,
) {
  try {
    await asUser(username, [
      q(
        `insert into public.lastfm_history_cache
           (username, total_scrobbles, fetched_scrobbles, is_complete, scrobbles, fetched_at)
         values ($1, $2, $3, $4, $5::jsonb, now())
         on conflict (username) do update set
           total_scrobbles = excluded.total_scrobbles,
           fetched_scrobbles = excluded.fetched_scrobbles,
           is_complete = excluded.is_complete,
           scrobbles = excluded.scrobbles,
           fetched_at = now()`,
        [
          username,
          history.totalScrobbles,
          history.fetchedScrobbles,
          history.complete,
          JSON.stringify(history.scrobbles),
        ],
      ),
    ])
  } catch (error) {
    console.warn('[statistics] Could not persist Last.fm history cache', error)
  }
}

/**
 * Serve a recent API snapshot for five minutes. This avoids paginating the
 * complete Last.fm account history on every page visit. If the cache is stale,
 * refresh it from Last.fm; if the API is temporarily unavailable, use the last
 * successful API snapshot rather than rendering a broken statistics page.
 */
async function getLastfmHistory(
  session: LastfmSession,
  allowStaleCache = false,
): Promise<Awaited<ReturnType<typeof getAllScrobblesFromLastfm>>> {
  const cached = await readLastfmHistoryCache(session.name)
  if (
    cached &&
    (allowStaleCache || Date.now() - cached.fetchedAt < LASTFM_HISTORY_CACHE_TTL_MS)
  ) {
    return cached.history
  }

  try {
    const history = await getAllScrobblesFromLastfm(session)
    await writeLastfmHistoryCache(session.name, history)
    return history
  } catch (error) {
    if (cached) {
      console.warn('[statistics] Last.fm is unavailable; serving last successful API snapshot', error)
      return cached.history
    }
    throw error
  }
}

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
  let rows: Record<string, unknown>[] = []
  let durationMetadataAvailable = true

  try {
    const result = await asUser(username, [
      q(
        `select artist_key, album_key, track_key, duration_ms
         from public.lastfm_track_durations
         where username = $1 and duration_ms > 0`,
        [username],
      ),
    ])
    rows = result[0] as Record<string, unknown>[]
  } catch (error) {
    durationMetadataAvailable = false
    console.warn('[statistics] Track-duration metadata is unavailable; apply migration 005', error)
  }

  const exactDurations = new Map<string, number>()
  const albumlessDurations = new Map<string, number>()

  for (const row of rows) {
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
    durationMetadataAvailable,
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
    group.dayKeys.add(getZonedDateParts(scrobble.uts * 1000, 'Europe/Warsaw').date)
  }

  return [...groups.values()].map(({ dayKeys, ...group }) => ({
    ...group,
    days: dayKeys.size,
  }))
}


async function resolveAlbumMetadata(
  username: string,
  groups: AlbumScrobbleGroup[],
) {
  if (groups.length === 0) return new Map<string, { id: string | null; coverUrl: string | null; rating: number | null; genre: string | null; year: number | null }>()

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
         a.year,
         l.rating
       from requested
       left join public.albums a
         on lower(a.artist) = lower(btrim(requested.artist))
        and lower(a.title) = lower(btrim(requested.album))
       left join public.library_albums l
         on l.album_id = a.id and l.username = $2`,
      [JSON.stringify(groups.map(({ artist, album }) => ({ artist, album }))), username],
    ),
  ])

  const result = new Map<string, { id: string | null; coverUrl: string | null; rating: number | null; genre: string | null; year: number | null }>()
  for (const row of rows as Record<string, unknown>[]) {
    result.set(
      `${normalizeMetadataKey(String(row.artist))}::${normalizeMetadataKey(String(row.album))}`,
      {
        id: row.id ? String(row.id) : null,
        coverUrl: (row.cover_url as string | null) ?? null,
        rating: toNumber(row.rating),
        genre: (row.genre as string | null) ?? null,
        year: toNumber(row.year),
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
    const parts = getZonedDateParts(scrobble.uts * 1000, 'Europe/Warsaw')
    const month = `${parts.year}-${String(parts.month).padStart(2, '0')}`
    monthlyCounts.set(month, (monthlyCounts.get(month) ?? 0) + 1)
    dailyCounts.set(parts.date, (dailyCounts.get(parts.date) ?? 0) + 1)
    const year = String(parts.year)
    yearlyCounts.set(year, (yearlyCounts.get(year) ?? 0) + 1)
  }

  const nowParts = getZonedDateParts(Date.now(), 'Europe/Warsaw')
  const currentMonth = `${nowParts.year}-${String(nowParts.month).padStart(2, '0')}`
  const firstMonthDate = new Date(Date.UTC(nowParts.year, nowParts.month - 12, 1))
  const firstMonth = `${firstMonthDate.getUTCFullYear()}-${String(firstMonthDate.getUTCMonth() + 1).padStart(2, '0')}`
  const activity = [...monthlyCounts.entries()]
    .filter(([month]) => month >= firstMonth && month <= currentMonth)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, scrobbles]) => ({ month, scrobbles }))

  const dailyActivity: DailyActivityPoint[] = []
  const todayOrdinal = dateToOrdinal(nowParts.date)
  for (let offset = 29; offset >= 0; offset -= 1) {
    const key = ordinalToDate(todayOrdinal - offset)
    dailyActivity.push({ day: key.slice(5), scrobbles: dailyCounts.get(key) ?? 0 })
  }

  const yearlyActivity: YearlyActivityPoint[] = [...yearlyCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, scrobbles]) => ({ year, scrobbles }))

  return { activity, dailyActivity, yearlyActivity }
}

function getTopAlbumsFromHistory(
  groups: AlbumScrobbleGroup[],
  metadata: Map<string, { id: string | null; coverUrl: string | null; rating: number | null; genre: string | null; year: number | null }>,
  limit = 10,
): MostPlayedAlbum[] {
  return [...groups]
    .sort((a, b) => b.scrobbles - a.scrobbles || a.album.localeCompare(b.album))
    .slice(0, limit)
    .map((group) => {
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

function getMostReturnedFromHistory(
  groups: AlbumScrobbleGroup[],
  metadata: Map<string, { id: string | null; coverUrl: string | null; rating: number | null; genre: string | null; year: number | null }>,
  limit = 8,
) {
  return [...groups]
    .sort((a, b) => b.days - a.days || b.scrobbles - a.scrobbles)
    .slice(0, limit)
    .map((group) => {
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

function getGenresFromHistory(
  groups: AlbumScrobbleGroup[],
  metadata: Map<string, { id: string | null; coverUrl: string | null; rating: number | null; genre: string | null; year: number | null }>,
): GenreSlice[] {
  const totals = new Map<string, { albums: number; plays: number; ratings: number[] }>()

  for (const group of groups) {
    const entry = metadata.get(`${normalizeMetadataKey(group.artist)}::${normalizeMetadataKey(group.album)}`)
    const genre = entry?.genre
    if (!genre) continue

    const current = totals.get(genre) ?? { albums: 0, plays: 0, ratings: [] }
    current.albums += 1
    current.plays += group.scrobbles
    if (entry.rating !== null) current.ratings.push(entry.rating)
    totals.set(genre, current)
  }

  return [...totals.entries()]
    .map(([genre, value]) => ({
      genre,
      albums: value.albums,
      plays: value.plays,
      avgRating:
        value.ratings.length > 0
          ? value.ratings.reduce((sum, rating) => sum + rating, 0) / value.ratings.length
          : null,
    }))
    .sort((a, b) => b.plays - a.plays || b.albums - a.albums)
    .slice(0, 12)
}


const ARTIST_TAG_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000
const ARTIST_TAG_FETCH_LIMIT = 30

function parseCachedTags(value: unknown): Array<{ name: string; count: number }> {
  let parsed = value
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed) } catch { return [] }
  }
  if (!Array.isArray(parsed)) return []
  return parsed.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const tag = item as Record<string, unknown>
    return typeof tag.name === 'string' && tag.name.trim()
      ? [{ name: tag.name.trim(), count: Math.max(0, Number(tag.count ?? 0) || 0) }]
      : []
  }).slice(0, 20)
}

/**
 * Cache Last.fm artist tags per account. Only the 30 most-played artists are
 * queried, in small batches; cached responses expire after 30 days. A missing
 * migration or a temporary Last.fm failure degrades to an unclassified profile.
 */
async function getArtistTagProfiles(
  username: string,
  session: LastfmSession,
  artists: Array<{ artist: string; scrobbles: number }>,
  refreshStale = true,
): Promise<{ profiles: ArtistTagProfile[]; changed: boolean }> {
  const selected = artists.slice(0, ARTIST_TAG_FETCH_LIMIT)
  if (!selected.length) return { profiles: [], changed: false }

  const artistKeys = selected.map((item) => normalizeMetadataKey(item.artist))
  let cachedRows: Record<string, unknown>[] = []
  try {
    const [rows] = await asUser(username, [
      q(
        `select artist_key, artist, tags, fetched_at
         from public.lastfm_artist_tags
         where username = $1 and artist_key = any($2::text[])`,
        [username, artistKeys],
      ),
    ])
    cachedRows = rows as Record<string, unknown>[]
  } catch (error) {
    console.warn('[statistics] Artist-tag cache is unavailable; fetching tags without persistence', error)
  }

  const cache = new Map<string, { artist: string; tags: Array<{ name: string; count: number }>; fetchedAt: number }>()
  for (const row of cachedRows) {
    const key = String(row.artist_key ?? '')
    const fetchedAt = new Date(String(row.fetched_at)).getTime()
    cache.set(key, {
      artist: String(row.artist ?? ''),
      tags: parseCachedTags(row.tags),
      fetchedAt: Number.isFinite(fetchedAt) ? fetchedAt : 0,
    })
  }

  const stale = refreshStale
    ? selected.filter((item) => {
        const entry = cache.get(normalizeMetadataKey(item.artist))
        return !entry || Date.now() - entry.fetchedAt >= ARTIST_TAG_CACHE_TTL_MS
      })
    : []
  const fresh: Array<{ artist_key: string; artist: string; tags: Array<{ name: string; count: number }> }> = []

  for (let offset = 0; offset < stale.length; offset += 4) {
    const batch = stale.slice(offset, offset + 4)
    const results = await Promise.all(batch.map(async (item) => {
      try {
        const tags = await getArtistTopTags(item.artist, {
          apiKey: session.apiKey,
          apiSecret: session.apiSecret,
        })
        return {
          artist_key: normalizeMetadataKey(item.artist),
          artist: item.artist,
          tags,
        }
      } catch (error) {
        console.warn('[statistics] Could not fetch Last.fm tags for artist', item.artist, error)
        return null
      }
    }))
    fresh.push(...results.filter((item): item is NonNullable<typeof item> => item !== null))
  }

  if (fresh.length) {
    try {
      await asUser(username, [
        q(
          `insert into public.lastfm_artist_tags (username, artist_key, artist, tags, fetched_at)
           select $1, item.artist_key, item.artist, item.tags, now()
           from jsonb_to_recordset($2::jsonb) as item(
             artist_key text, artist text, tags jsonb
           )
           on conflict (username, artist_key) do update set
             artist = excluded.artist,
             tags = excluded.tags,
             fetched_at = now()`,
          [username, JSON.stringify(fresh)],
        ),
      ])
    } catch (error) {
      console.warn('[statistics] Could not persist Last.fm artist tags', error)
    }
    for (const item of fresh) {
      cache.set(item.artist_key, {
        artist: item.artist,
        tags: item.tags,
        fetchedAt: Date.now(),
      })
    }
  }

  return {
    profiles: selected.flatMap((item) => {
      const entry = cache.get(normalizeMetadataKey(item.artist))
      return entry ? [{ artist: item.artist, tags: entry.tags }] : []
    }),
    changed: fresh.length > 0,
  }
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

/**
 * Refresh stale Last.fm snapshots away from the initial page render.
 * Returns true when a cache changed and the client should request fresh props.
 */
export async function refreshStatisticsCaches(session: LastfmSession): Promise<boolean> {
  let changed = false
  let history: Awaited<ReturnType<typeof getAllScrobblesFromLastfm>>
  const cached = await readLastfmHistoryCache(session.name)

  if (!cached || Date.now() - cached.fetchedAt >= LASTFM_HISTORY_CACHE_TTL_MS) {
    try {
      history = await getAllScrobblesFromLastfm(session)
      await writeLastfmHistoryCache(session.name, history)
      changed = true
    } catch (error) {
      if (!cached) throw error
      console.warn('[statistics] Background Last.fm refresh failed; keeping cached history', error)
      history = cached.history
    }
  } else {
    history = cached.history
  }

  const tagResult = await getArtistTagProfiles(
    session.name,
    session,
    getTopScrobbledArtistsFromHistory(history.scrobbles, ARTIST_TAG_FETCH_LIMIT),
    true,
  )
  return changed || tagResult.changed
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
    getLastfmHistory(session, true),
    listArtists(username),
    getRatingTrend(username, 12),
    getListenedTrend(username, 12),
    getLongestPostponed(username, 8),
    getRatingDistribution(username),
    getHighestRated(username, 10),
  ])

  // Listening facts come from the Last.fm API snapshot. SONORA's database is
  // consulted only for duration metadata, genres, ratings and artwork.
  stats.totalScrobbles = history.totalScrobbles
  const listeningTime = await getListeningTime(username, history)
  const analytics = buildListeningAnalytics(history.scrobbles)
  const historyCoverage = {
    totalScrobbles: history.totalScrobbles,
    fetchedScrobbles: history.fetchedScrobbles,
    complete: history.complete,
  }
  const discovery = buildDiscoveryAnalytics(history.scrobbles, { historyCoverage })
  const diversity = buildMusicalDiversity(history.scrobbles)
  const eddington = buildEddingtonNumber(history.scrobbles)
  const punchcard = buildListeningPunchcard(history.scrobbles)
  const anomalies = buildListeningAnomalies(history.scrobbles)
  const activityData = getActivityFromHistory(history.scrobbles)
  const topArtistsScrobbled = getTopScrobbledArtistsFromHistory(history.scrobbles, 10)
  const topTracks = getTopScrobbledTracksFromHistory(history.scrobbles, 10)

  // Resolve every unique album once; top albums, genres, most-returned and
  // rating-vs-plays all reuse this single metadata lookup.
  const historyAlbumGroups = groupScrobblesByAlbum(history.scrobbles)
  const historyAlbumMeta = await resolveAlbumMetadata(username, historyAlbumGroups)
  const topAlbums = getTopAlbumsFromHistory(historyAlbumGroups, historyAlbumMeta, 10)
  const mostReturned = getMostReturnedFromHistory(historyAlbumGroups, historyAlbumMeta, 8)
  const genres = getGenresFromHistory(historyAlbumGroups, historyAlbumMeta)
  // Use the local tag snapshot for the first render. Missing/stale Last.fm
  // metadata is refreshed by /api/statistics/refresh after the page has painted.
  const artistTagCache = await getArtistTagProfiles(
    username,
    session,
    getTopScrobbledArtistsFromHistory(history.scrobbles, ARTIST_TAG_FETCH_LIMIT),
    false,
  )
  const artistTags = artistTagCache.profiles
  const albumYears = new Map<string, number>()
  for (const group of historyAlbumGroups) {
    const metadata = historyAlbumMeta.get(
      normalizeMetadataKey(group.artist) + '::' + normalizeMetadataKey(group.album),
    )
    if (metadata?.year) {
      albumYears.set(
        normalizeMetadataKey(group.artist) + '::' + normalizeMetadataKey(group.album),
        metadata.year,
      )
    }
  }
  const musicDna = buildMusicDna(history.scrobbles, artistTags, albumYears)

  const ratingVsPlays: ScatterPoint[] = historyAlbumGroups.flatMap((group) => {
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
    analytics,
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
    discovery,
    diversity,
    eddington,
    punchcard,
    anomalies,
    musicDna,
  }
}

/** Reuses the same cached Last.fm history as the statistics dashboard. */
export async function getAnnualRecap(
  session: LastfmSession,
  year: number,
): Promise<AnnualRecap> {
  const history = await getLastfmHistory(session)
  return buildAnnualRecap(history.scrobbles, year, {
    historyCoverage: {
      totalScrobbles: history.totalScrobbles,
      fetchedScrobbles: history.fetchedScrobbles,
      complete: history.complete,
    },
  })
}
