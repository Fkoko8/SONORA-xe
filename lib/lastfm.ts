import { getListenCount, getListens, isListenBrainz } from '@/lib/listenbrainz'
import { createHash } from 'node:crypto'

const ENDPOINT = 'https://ws.audioscrobbler.com/2.0/'
const AUTH_ENDPOINT = 'https://www.last.fm/api/auth/'

export type LastfmCredentials = {
  apiKey: string
  apiSecret: string
}

export type LastfmSession = LastfmCredentials & {
  sk: string
  name: string
  realname?: string
  url?: string
  playcount?: number
  registered?: number
  avatar?: string
}

export class LastfmError extends Error {
  code: number
  constructor(message: string, code = 0) {
    super(message)
    this.name = 'LastfmError'
    this.code = code
  }
}

/**
 * Last.fm signs calls with an MD5 of every parameter (except `format` and
 * `callback`) sorted alphabetically and concatenated as `name + value`, with
 * the shared secret appended.
 */
export function signCall(
  params: Record<string, string | number | undefined>,
  secret: string,
): string {
  const base = Object.entries(params)
    .filter(
      ([key, value]) =>
        value !== undefined &&
        value !== '' &&
        key !== 'format' &&
        key !== 'callback',
    )
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => `${key}${value}`)
    .join('')

  return createHash('md5').update(`${base}${secret}`, 'utf8').digest('hex')
}

/**
 * Performs one signed Last.fm call and unwraps the payload.
 *
 * Signing is handled here rather than at each call site because every method
 * needs it, including the write methods that only run during an auth flow.
 */
export async function lastfmCall<T>(
  method: string,
  params: Record<string, string | number | undefined>,
  credentials: LastfmCredentials,
): Promise<T> {
  // `api_key` and `format` travel with the request but are excluded from the
  // signature by `signCall`, so passing them through it is correct.
  const fields: Record<string, string> = {
    method,
    api_key: credentials.apiKey,
    format: 'json',
    ...params,
  }
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) fields[key] = String(value)
  }

  const body = { ...fields, api_sig: signCall(fields, credentials.apiSecret) }

  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
    cache: 'no-store',
  })

  const text = await response.text()
  let payload: Record<string, unknown>
  try {
    payload = JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new LastfmError(`Last.fm zwrócił odpowiedź inną niż JSON (${response.status}).`)
  }

  if (typeof payload.error === 'number') {
    throw new LastfmError(String(payload.message ?? 'Błąd Last.fm'), payload.error)
  }

  return payload as T
}

type CallOptions = LastfmCredentials & {
  sk?: string
}

/**
 * Methods that are meaningless without a valid session key. For everything
 * else a stale `sk` is only a liability: Last.fm answers error 9 to any call
 * that carries an invalid session key, even public reads like search.
 */
const SK_REQUIRED_METHODS = new Set([
  'auth.getSession',
  'track.scrobble',
  'track.love',
  'track.unlove',
  'track.updateNowPlaying',
  'user.getLovedTracks',
])

export async function lastfmRequest<T>(
  method: string,
  params: Record<string, string | number | undefined>,
  options: CallOptions,
): Promise<T> {
  const fields: Record<string, string> = {
    method,
    api_key: options.apiKey,
    format: 'json',
  }

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') fields[key] = String(value)
  }

  if (options.sk) fields.sk = options.sk

  const send = async (bodyFields: Record<string, string>) => {
    const body = { ...bodyFields, api_sig: signCall(bodyFields, options.apiSecret) }
    const encoded = new URLSearchParams(body).toString()

    /*
     * Retries cover only what can succeed on a second try: a dropped connection,
     * a 5xx, and Last.fm's own "rate limit exceeded" (error 8). An invalid key
     * or a bad parameter is not retried — repeating it would just triple the
     * latency of a request that is going to fail anyway.
     */
    let lastError: LastfmError | null = null

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 300 * attempt * attempt))

      try {
        const response = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: encoded,
          cache: 'no-store',
        })

        const text = await response.text()
        let payload: Record<string, unknown>
        try {
          payload = JSON.parse(text) as Record<string, unknown>
        } catch {
          if (response.status >= 500 && attempt < 2) {
            lastError = new LastfmError(
              `Last.fm zwrócił odpowiedź inną niż JSON (${response.status}).`,
            )
            continue
          }
          throw new LastfmError(`Last.fm zwrócił odpowiedź inną niż JSON (${response.status}).`)
        }

        if ([8, 11, 16, 29].includes(Number(payload.error)) && attempt < 2) {
          lastError = new LastfmError('Last.fm chwilowo ograniczył lub odrzucił zapytanie — ponawiam.')
          continue
        }

        return payload
      } catch (error) {
        if (error instanceof LastfmError) throw error
        if (attempt < 2) {
          lastError = new LastfmError(
            error instanceof Error ? error.message : 'Nie udało się połączyć z Last.fm.',
          )
          continue
        }
        throw new LastfmError(
          lastError?.message ??
            (error instanceof Error ? error.message : 'Nie udało się połączyć z Last.fm.'),
        )
      }
    }

    throw lastError ?? new LastfmError('Nie udało się połączyć z Last.fm.')
  }

  let payload = await send(fields)

  // A revoked or stale session key must not break the public reads that power
  // discovery, search and recommendations: retry once without `sk`.
  if (payload.error === 9 && fields.sk && !SK_REQUIRED_METHODS.has(method)) {
    const publicFields = { ...fields }
    delete publicFields.sk
    payload = await send(publicFields)
  }

  if (typeof payload.error === 'number') {
    throw new LastfmError(String(payload.message ?? 'Last.fm error'), payload.error)
  }

  return payload as T
}

/** URL the user is sent to in order to grant the app access to their account. */
export function authUrl(apiKey: string, callbackUrl: string) {
  return `${AUTH_ENDPOINT}?api_key=${encodeURIComponent(apiKey)}&cb=${encodeURIComponent(callbackUrl)}`
}

type SessionResponse = { session: { key: string; name: string } }

export async function exchangeTokenForSession(
  token: string,
  credentials: LastfmCredentials,
) {
  const data = await lastfmRequest<SessionResponse>(
    'auth.getSession',
    { token },
    { ...credentials},
  )
  return data.session.key
}

/* ------------------------------------------------------------------ */
/* Data shapes                                                          */
/* ------------------------------------------------------------------ */

export type LfImage = {
  '#text': string
  /** Last.fm also serves `mega`, which the typed docs omit but the API returns. */
  size: 'small' | 'medium' | 'large' | 'extralarge' | 'mega'
}

export type LfArtist = { name: string; mbid?: string; url: string; image?: LfImage[] }
export type LfAlbum = { name: string; artist: string; url: string; image?: LfImage[] }

export type LfTrack = {
  name: string
  mbid?: string
  url: string
  image?: LfImage[]
  artist: LfArtist
  album?: LfAlbum
  '@attr'?: { nowplaying?: string; played?: string }
  date?: { uts: string; '#text'?: string }
}

export type RecentTracks = {
  recenttracks: {
    track: LfTrack[]
    '@attr': {
      user: string
      total: string
      page: string
      perPage: string
      totalPages?: string
    }
  }
}

export type TopItem<T> = { [K in keyof T]?: T[K] } & {
  name: string
  playcount?: string
  url: string
  image?: LfImage[]
}

export type UserInfo = {
  user: {
    name: string
    realname?: string
    url: string
    image?: LfImage[]
    playcount?: string
    /**
     * Note: `user.getInfo` does not return a listener count in JSON format,
     * only an `age`-style block in some responses — nothing here is invented.
     */
    country?: string
    registered?: { unixtime: string; '#text': string }
  }
}

export type ScrobbleResult = {
  scrobbles: { '@attr'?: { accepted: string; ignored: string }; scrobble: unknown[] }
}

export type NowPlayingResult = {
  nowplaying: { track: LfTrack; '@attr'?: { nowplaying?: string } }
}

export function pickImage(
  images: LfImage[] | undefined,
  size: LfImage['size'] = 'large',
) {
  return images?.find((image) => image.size === size)?.['#text']
}

/**
 * Last.fm ships the artist under whichever key the endpoint happens to use:
 * `name` on the top-* endpoints, `#text` on recent tracks, and a bare string
 * on album search. Rendering the raw value either crashes React ("Objects are
 * not valid as a React child") or silently writes "Nieznany wykonawca" into
 * the database, so every read goes through here.
 */
export function lfArtistName(value: unknown): string | null {
  return firstText(value, ['name', '#text'])
}

/**
 * Recent tracks carry the album title under `#text` while the top-* endpoints
 * use `name`; a null here would leave every synced scrobble without an album.
 */
export function lfAlbumName(value: unknown): string | null {
  return firstText(value, ['#text', 'name'])
}

function firstText(value: unknown, keys: string[]): string | null {
  if (typeof value === 'string') return value.trim() || null
  if (!value || typeof value !== 'object') return null

  const record = value as Record<string, unknown>
  for (const key of keys) {
    const candidate = record[key]
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return null
}

const IMAGE_SIZES: LfImage['size'][] = ['mega', 'extralarge', 'large', 'medium', 'small']

/**
 * Last.fm's stand-in image, served when an artist has no photo uploaded.
 *
 * It is delivered like a real picture — HTTP 200, a `.png`, present at every
 * size — so the UI happily displayed it and every artist looked like the same
 * grey blob instead of showing a proper placeholder. Treating it as "no image"
 * is what puts the distinction back: a real photo whenever one exists, our own
 * neutral artwork only when the artist genuinely has none.
 */
const LASTFM_PLACEHOLDER_FILES = new Set(['2a96cbd8b46e442fc41c2b86b821562f.png'])

/** The file name at the end of a Last.fm image URL, lowercased. */
function imageFileName(url: string) {
  const file = url.split('/').pop() ?? ''
  return decodeURIComponent(file).toLowerCase()
}

/** Anything the API might hand back as an image entry, not just the typed one. */
type LooseImage = { size?: string; '#text'?: string } | null | undefined

/**
 * A usable artwork URL, or null.
 *
 * Last.fm marks "no image" with an empty string as often as with a missing
 * entry, and an occasional entry arrives with an unexpected size label. Both
 * used to leak into the UI as `<img src="">`, which renders as a broken image
 * instead of the placeholder, so a candidate has to be a real http(s) URL to be
 * accepted.
 */
function usableImageUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const url = value.trim()
  if (!url) return null
  if (!/^https?:\/\//i.test(url)) return null
  if (LASTFM_PLACEHOLDER_FILES.has(imageFileName(url))) return null
  return url
}

/**
 * The biggest cover Last.fm actually has, falling back down the list.
 *
 * Matching one exact size meant an artist whose entry only carried
 * `extralarge`, or only `medium`, came back with no image at all and the
 * homepage showed a placeholder instead of their photo. Anything outside the
 * known size list is still considered last, so an unrecognised label costs the
 * user nothing.
 */
export function pickLargestImage(images: LfImage[] | undefined | null) {
  if (!images?.length) return null
  const loose = images as LooseImage[]

  for (const size of IMAGE_SIZES) {
    const found = loose.find((image) => image?.size === size)
    const url = usableImageUrl(found?.['#text'])
    if (url) return url
  }

  // An entry with no recognised size still beats showing nothing.
  for (const image of loose) {
    const url = usableImageUrl(image?.['#text'])
    if (url) return url
  }

  return null
}

export function toScrobbleTime(value: string | number | Date) {
  if (value instanceof Date) return Math.floor(value.getTime() / 1000)
  if (typeof value === 'number') return value
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? Math.floor(Date.now() / 1000) : Math.floor(parsed / 1000)
}

/* ------------------------------------------------------------------ */
/* High level calls                                                     */
/* ------------------------------------------------------------------ */

/** Fetches normalized community tags for one artist without attaching a session key. */
export async function getArtistTopTags(artist: string, credentials: LastfmCredentials) {
  const response = await lastfmRequest<{
    toptags?: { tag?: Array<{ name?: string; count?: string | number }> | { name?: string; count?: string | number } }
  }>('artist.getTopTags', { artist, autocorrect: 1 }, credentials)
  const raw = response.toptags?.tag
  const tags = !raw ? [] : Array.isArray(raw) ? raw : [raw]
  return tags
    .map((tag) => ({
      name: typeof tag.name === 'string' ? tag.name.trim() : '',
      count: Math.max(0, Number(tag.count ?? 0) || 0),
    }))
    .filter((tag) => tag.name)
    .slice(0, 20)
}

export async function getUserInfo(session: LastfmSession, username?: string) {
  if (isListenBrainz(session.name) && !username) {
    const playcount = await getListenCount(session.name, session.sk)
    return { name: session.name.slice(3), playcount: String(playcount), image: [] } as unknown as UserInfo['user']
  }
  const data = await lastfmRequest<UserInfo>('user.getInfo', { user: username ?? session.name }, {
    ...session,
    sk: session.sk,
  })
  return data.user
}

export async function getRecentTracks(
  session: LastfmSession,
  limit = 20,
  page = 1,
  range: { from?: number; to?: number } = {},
) {
  if (isListenBrainz(session.name)) {
    // No page numbers in ListenBrainz: expose one page; sync paginates by timestamp.
    const [track, total] = await Promise.all([
      getListens(session.name, session.sk, limit, range.to === undefined ? undefined : range.to + 1),
      getListenCount(session.name, session.sk),
    ])
    const attr = { user: session.name, page: '1', perPage: String(limit), totalPages: '1', total: String(total) }
    return { track: page === 1 ? track : [], '@attr': attr } as unknown as RecentTracks['recenttracks'] & { track: LfTrack[] }
  }

  const data = await lastfmRequest<RecentTracks>(
    'user.getRecentTracks',
    { user: session.name, limit, page, from: range.from, to: range.to },
    { ...session, sk: session.sk },
  )

  // The API can serialize a single result as an object instead of an array.
  // Normalize once here so every existing screen can safely use .map/.find.
  const rawTrack = data.recenttracks.track as unknown as LfTrack[] | LfTrack | undefined
  const track = !rawTrack ? [] : Array.isArray(rawTrack) ? rawTrack : [rawTrack]

  return { ...data.recenttracks, track }
}

export type LastfmScrobble = {
  artist: string
  album: string | null
  track: string
  uts: number
  mbid: string | null
  albumMbid: string | null
}

export type LastfmHistory = {
  /** Exact lifetime count reported by user.getRecentTracks. */
  totalScrobbles: number
  /** Actual timestamped scrobbles fetched from the API in this response. */
  scrobbles: LastfmScrobble[]
  fetchedScrobbles: number
  complete: boolean
}

const RECENT_TRACKS_PAGE_SIZE = 200
// A safety ceiling prevents a single server render from making hundreds of
// sequential API requests for very old/high-volume accounts. The API total
// remains exact and complete tells the UI when this ceiling was reached.
const MAX_RECENT_TRACKS_PAGES = 100

/**
 * Reads the Last.fm history itself. This deliberately does not read the local
 * scrobbles mirror: that table is only used by sync/import workflows and may
 * be incomplete or behind the user's Last.fm profile.
 */
export async function getAllScrobblesFromLastfm(
  session: LastfmSession,
): Promise<LastfmHistory> {
  const firstPage = await getRecentTracks(session, RECENT_TRACKS_PAGE_SIZE, 1)
  const attrs = firstPage['@attr']
  const totalScrobbles = Math.max(0, Number(attrs?.total ?? 0) || 0)
  const reportedPages = Math.max(
    1,
    Number(attrs?.totalPages ?? Math.ceil(totalScrobbles / RECENT_TRACKS_PAGE_SIZE)) || 1,
  )
  const pagesToFetch = Math.min(reportedPages, MAX_RECENT_TRACKS_PAGES)
  const scrobbles: LastfmScrobble[] = []

  const appendPage = (tracks: LfTrack[]) => {
    for (const track of tracks) {
      // Last.fm inserts a timestamp-less now-playing item on the first page.
      if (track['@attr']?.nowplaying === 'true' || !track.date?.uts) continue

      const uts = Number(track.date.uts)
      const artist = lfArtistName(track.artist)
      if (!Number.isFinite(uts) || uts <= 0 || !artist || !track.name?.trim()) continue

      const albumValue = track.album as unknown
      const album = lfAlbumName(albumValue)
      const albumRecord =
        albumValue && typeof albumValue === 'object'
          ? (albumValue as Record<string, unknown>)
          : null

      scrobbles.push({
        artist,
        album,
        track: track.name.trim(),
        uts,
        mbid: typeof track.mbid === 'string' && track.mbid.trim() ? track.mbid.trim() : null,
        albumMbid:
          typeof albumRecord?.mbid === 'string' && albumRecord.mbid.trim()
            ? albumRecord.mbid.trim()
            : null,
      })
    }
  }

  const asTrackArray = (value: LfTrack[] | LfTrack | undefined) =>
    !value ? [] : Array.isArray(value) ? value : [value]

  appendPage(asTrackArray(firstPage.track))

  // Fetch a small batch of pages concurrently. This keeps the cold load
  // bounded for large histories without launching an unbounded request burst.
  const PAGE_CONCURRENCY = 3
  for (let firstPageNumber = 2; firstPageNumber <= pagesToFetch; firstPageNumber += PAGE_CONCURRENCY) {
    const pageNumbers = Array.from(
      { length: Math.min(PAGE_CONCURRENCY, pagesToFetch - firstPageNumber + 1) },
      (_, index) => firstPageNumber + index,
    )
    const results = await Promise.all(
      pageNumbers.map((page) => getRecentTracks(session, RECENT_TRACKS_PAGE_SIZE, page)),
    )
    for (const result of results) {
      appendPage(asTrackArray(result.track))
    }
    if (firstPageNumber + PAGE_CONCURRENCY <= pagesToFetch) {
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }

  return {
    totalScrobbles,
    scrobbles,
    fetchedScrobbles: scrobbles.length,
    complete: pagesToFetch >= reportedPages && scrobbles.length >= totalScrobbles,
  }
}

export async function getTopArtists(session: LastfmSession, limit = 12) {
  const data = await lastfmRequest<{ topartists: { artist: TopItem<LfArtist>[] } }>(
    'user.getTopArtists',
    { user: session.name, limit, period: 'overall' },{ ...session, sk: session.sk },
  )
  return data.topartists.artist
}

export async function getTopAlbums(session: LastfmSession, limit = 12) {
  const data = await lastfmRequest<{ topalbums: { album: TopItem<LfAlbum>[] } }>(
    'user.getTopAlbums',
    { user: session.name, limit, period: 'overall' },{ ...session, sk: session.sk },
  )
  return data.topalbums.album
}

export type LastfmTopPeriod = 'overall' | '7day' | '1month' | '3month' | '6month' | '12month'

export async function getTopTracks(
  session: LastfmSession,
  limit = 12,
  period: LastfmTopPeriod = 'overall',
) {
  const data = await lastfmRequest<{ toptracks: { track: TopItem<LfTrack>[] } }>(
    'user.getTopTracks',
    { user: session.name, limit, period },{ ...session, sk: session.sk },
  )
  return data.toptracks.track
}


export async function getLovedTracks(session: LastfmSession, limit = 12) {
  // `user.getLovedTracks` answers under `lovedtracks`, not `recenttracks` —
  // reading the wrong key made the tile show a permanent 0.
  const data = await lastfmRequest<{ lovedtracks: { track: LfTrack[] } }>(
    'user.getLovedTracks',
    { user: session.name, limit, page: 1 },{ ...session, sk: session.sk },
  )
  return data.lovedtracks?.track ?? []
}

export async function scrobble(
  session: LastfmSession,
  input: { artist: string; track: string; album?: string; timestamp?: number },
) {
  return lastfmRequest<ScrobbleResult>(
    'track.scrobble',
    {
      artist: input.artist,
      track: input.track,
      album: input.album,
      timestamp: input.timestamp,
      chosenByUser: 1,
    },{ ...session, sk: session.sk },
  )
}

export async function updateNowPlaying(
  session: LastfmSession,
  input: { artist: string; track: string; album?: string; duration?: number },
) {
  return lastfmRequest<NowPlayingResult>(
    'track.updateNowPlaying',
    {
      artist: input.artist,
      track: input.track,
      album: input.album,
      duration: input.duration,
    },{ ...session, sk: session.sk },
  )
}

export async function setLove(
  session: LastfmSession,
  input: { artist: string; track: string; loved: boolean },
) {
  return lastfmRequest(
    input.loved ? 'track.love' : 'track.unlove',
    { artist: input.artist, track: input.track },{ ...session, sk: session.sk },
  )
}

export type SimilarArtist = { name: string; url: string; image?: LfImage[]; match?: number }

export async function getSimilarArtists(session: LastfmSession, artist: string, limit = 12) {
  const data = await lastfmRequest<{
    similarartists: { artist: SimilarArtist[] }
  }>(
    'artist.getSimilar',
    { artist, limit, autocorrect: 1 },
    { ...session, sk: session.sk },
  )
  return data.similarartists?.artist ?? []
}

export type SimilarTrack = {
  name: string
  url: string
  artist: { name: string; url?: string } | string
  image?: LfImage[]
  match?: number
}

/** Similar tracks provide recommendations grounded in the user's actual listening. */
export async function getSimilarTracks(
  session: LastfmSession,
  artist: string,
  track: string,
  limit = 8,
) {
  const data = await lastfmRequest<{
    similartracks?: { track?: SimilarTrack[] }
  }>(
    'track.getSimilar',
    { artist, track, limit, autocorrect: 1 },
    { ...session, sk: session.sk },
  )
  return data.similartracks?.track ?? []
}

export async function searchArtist(session: LastfmSession, artist: string, limit = 8) {
  const data = await lastfmRequest<{
    results: { artistmatches: { artist: SimilarArtist[] } }
  }>('artist.search', { artist, limit }, { ...session })
  return data.results?.artistmatches?.artist ?? []
}

export async function getArtistTopAlbums(session: LastfmSession, artist: string, limit = 6) {
  const data = await lastfmRequest<{
    topalbums: { album: Array<TopItem<LfAlbum>> }
  }>('artist.getTopAlbums', { artist, limit, autocorrect: 1 }, { ...session })
  return data.topalbums?.album ?? []
}

/** Popular albums for a genre tag — the backbone of genre-based discovery. */
export async function getTagTopAlbums(session: LastfmSession, tag: string, limit = 12) {
  const data = await lastfmRequest<{
    albums: { album: Array<TopItem<LfAlbum> & { artist?: { name?: string } }> }
  }>('tag.getTopAlbums', { tag, limit }, { ...session })
  return data.albums?.album ?? []
}

export async function searchAlbum(session: LastfmSession, album: string, limit = 8) {
  const data = await lastfmRequest<{
    results: { albummatches: { album: Array<TopItem<LfAlbum>> } }
  }>('album.search', { album, limit }, { ...session })
  return data.results?.albummatches?.album ?? []
}

/* ------------------------------------------------------------------ */
/* Album lookup                                                        */
/* ------------------------------------------------------------------ */

export type AlbumInfo = {
  name: string
  artist: string
  mbid: string | null
  coverUrl: string | null
  releasedate: string | null
  year: number | null
  trackCount: number
  tags: string[]
}

type AlbumInfoResponse = {
  album: {
    name: string
    artist: string
    mbid?: string
    image?: LfImage[] | LfImage
    releasedate?: string
    tags?: { tag: Array<{ name: string }> | { name: string } }
    tracks?: { track: unknown[] | unknown }
  }
}

/**
 * The canonical Last.fm record for one album: cover, MusicBrainz id, tracklist
 * size and tags. Note that `album.getInfo` carries **no release date**, so the
 * year has to come from MusicBrainz once the id is known.
 *
 * Error 6 means Last.fm has no album under that name — callers treat it as
 * "not matched" rather than as a failure.
 */
export function mapAlbumInfoRecord(record: AlbumInfoResponse['album']): AlbumInfo {
  const images = Array.isArray(record.image) ? record.image : record.image ? [record.image] : []
  const tagRows = record.tags?.tag
  const tags = Array.isArray(tagRows) ? tagRows : tagRows ? [tagRows] : []
  const trackRows = record.tracks?.track
  const trackCount = Array.isArray(trackRows) ? trackRows.length : trackRows ? 1 : 0
  const releasedate = record.releasedate?.trim() || null
  const yearMatch = releasedate?.match(/\b(?:18|19|20|21)\d{2}\b/)

  return {
    name: record.name,
    artist: record.artist,
    mbid: record.mbid || null,
    coverUrl: pickLargestImage(images),
    releasedate,
    year: yearMatch ? Number(yearMatch[0]) : null,
    trackCount,
    tags: tags.map((tag) => tag.name),
  }
}

export async function getAlbumInfo(
  credentials: LastfmCredentials,
  artist: string,
  album: string,
): Promise<AlbumInfo> {
  const data = await lastfmRequest<AlbumInfoResponse>(
    'album.getInfo',
    { artist, album, autocorrect: 1 },
    { ...credentials },
  )

  return mapAlbumInfoRecord(data.album)
}

export async function searchTrack(
  session: LastfmSession,
  query: string,
  limit = 5,
) {
  const data = await lastfmRequest<{
    results: { trackmatches: { track: (LfTrack & { mbid?: string })[] } }
  }>(
    'track.search',
    { track: query, limit, autocorrect: 1 },
    { ...session},
  )
  return data.results.trackmatches.track
}
