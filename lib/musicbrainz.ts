const MB_ROOT = 'https://musicbrainz.org/ws/2'
const CAA_ROOT = 'https://coverartarchive.org'

/**
 * MusicBrainz requires a descriptive User-Agent and answers 503 without one.
 * Requests are also rate limited to roughly one per second per client.
 */
const USER_AGENT =
  'SONORA/1.0 (https://github.com/Fkoko8/SONORA-xe)'

export type MbSearchResult = {
  mbid: string
  title: string
  artist: string
  artistMbid: string | null
  year: number | null
  primaryType: string | null
  coverUrl: string | null
  releaseDate: string | null
}

export type MbTrack = {
  position: number
  title: string
  durationMs: number | null
}

export type MbTracklist = {
  tracks: MbTrack[]
  totalDurationMs: number | null
  releaseMbid: string | null
}

export class MusicBrainzError extends Error {}

async function mbFetch<T>(path: string, attempt = 0): Promise<T> {
  const response = await fetch(`${MB_ROOT}${path}`, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
    cache: 'no-store',
  })

  // MusicBrainz asks clients to back off rather than retry immediately.
  if (response.status === 503 && attempt < 2) {
    await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)))
    return mbFetch<T>(path, attempt + 1)
  }

  if (!response.ok) {
    throw new MusicBrainzError(`MusicBrainz zwrócił ${response.status}.`)
  }

  return (await response.json()) as T
}

/**
 * Cover Art Archive path that resolves to the front cover. It 404s for
 * releases without art, so the UI falls back to a placeholder on image error
 * instead of us paying one extra request per search result.
 */
export function coverArtUrl(mbid: string, size: 250 | 500 = 500) {
  return `${CAA_ROOT}/release-group/${mbid}/front-${size}`
}

type MbSearchResponse = {
  'release-groups'?: Array<{
    id: string
    title: string
    'primary-type'?: string
    'first-release-date'?: string
    'artist-credit'?: Array<{ name?: string; artist?: { id?: string; name?: string } }>
  }>
}

export async function searchReleaseGroups(query: string, limit = 12): Promise<MbSearchResult[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const params = new URLSearchParams({
    query: trimmed,
    fmt: 'json',
    limit: String(Math.min(Math.max(limit, 1), 25)),
  })

  const data = await mbFetch<MbSearchResponse>(`/release-group?${params.toString()}`)

  return (data['release-groups'] ?? []).map((group) => {
    const credit = group['artist-credit']?.[0]
    const date = group['first-release-date'] ?? null
    return {
      mbid: group.id,
      title: group.title,
      artist: credit?.artist?.name ?? credit?.name ?? 'Nieznany wykonawca',
      artistMbid: credit?.artist?.id ?? null,
      year: date ? Number(date.slice(0, 4)) || null : null,
      primaryType: group['primary-type'] ?? null,
      releaseDate: date,
      coverUrl: coverArtUrl(group.id),
    }
  })
}

export type ResolvedRelease = {
  /** The release *group* id — what the library stores and what CAA expects. */
  releaseGroupMbid: string
  title: string
  year: number | null
  releaseDate: string | null
  country: string | null
}

type MbReleaseLookupResponse = {
  id?: string
  title?: string
  date?: string
  country?: string
  'release-group'?: {
    id?: string
    title?: string
    'first-release-date'?: string
    'primary-type'?: string
  }
}

/**
 * Last.fm hands out the id of a concrete **release**, not of a release group,
 * and its `album.getInfo` carries no release date at all. One lookup of that
 * release therefore resolves both open questions: the year, and the
 * release-group id the rest of the library is keyed on.
 *
 * Returns null for an id MusicBrainz does not know, which is not an error —
 * plenty of Last.fm albums predate their MusicBrainz entry.
 */
export async function resolveRelease(releaseMbid: string): Promise<ResolvedRelease | null> {
  if (!/^[0-9a-f-]{36}$/i.test(releaseMbid)) return null

  try {
    const data = await mbFetch<MbReleaseLookupResponse>(
      `/release/${releaseMbid}?inc=release-groups&fmt=json`,
    )
    if (!data?.id) return null

    const group = data['release-group']
    const date = group?.['first-release-date'] ?? data.date ?? null

    return {
      releaseGroupMbid: group?.id ?? data.id,
      title: group?.title ?? data.title ?? '',
      year: date ? Number(String(date).slice(0, 4)) || null : null,
      releaseDate: date,
      country: data.country ?? null,
    }
  } catch {
    // A missing release must not abort a matching run.
    return null
  }
}

/**
 * Titles are compared loosely but predictably: MusicBrainz writes "Tiny Music…"
 * where a catalogue writes "Tiny Music...", and punctuation should not decide
 * whether two spellings are the same album.
 */
function normalizeTitle(value: string) {
  return value
    .toLowerCase()
    .replace(/\u2026/g, '...')
    .replace(/[''`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Fallback for albums Last.fm knows but MusicBrainz has not linked: searches by
 * artist and title and returns the exact-looking album matches, so a missing
 * release does not leave the row permanently empty.
 */
export async function searchExactReleaseGroups(
  artist: string,
  title: string,
): Promise<ResolvedRelease[]> {
  const trimmedArtist = artist.trim()
  const trimmedTitle = title.trim()
  if (!trimmedArtist || !trimmedTitle) return []

  try {
    const params = new URLSearchParams({
      query: `releasegroup:"${trimmedTitle}" AND artist:"${trimmedArtist}"`,
      fmt: 'json',
      limit: '5',
    })

    const data = await mbFetch<MbSearchResponse>(`/release-group?${params.toString()}`)
    const normalizedTitle = normalizeTitle(trimmedTitle)

    return (data['release-groups'] ?? [])
      .filter((group) => {
        // `releasegroup:"…"` is a fuzzy match, so the title is compared here.
        const candidate = normalizeTitle(group.title ?? '')
        return candidate === normalizedTitle || candidate.includes(normalizedTitle)
      })
      .map((group) => {
        const date = group['first-release-date'] ?? null
        return {
          releaseGroupMbid: group.id,
          title: group.title ?? '',
          year: date ? Number(date.slice(0, 4)) || null : null,
          releaseDate: date,
          country: null,
        }
      })
  } catch {
    return []
  }
}

type MbReleaseResponse = {
  releases?: Array<{
    id: string
    media?: Array<{
      position?: number
      tracks?: Array<{
        position?: number
        title?: string
        length?: number | null
        number?: string
      }>
      'track-count'?: number
    }>
  }>
}

/**
 * Picks the earliest release of a release group and flattens its media into a
 * single ordered tracklist.
 */
export async function fetchTracklist(releaseGroupMbid: string): Promise<MbTracklist> {
  const params = new URLSearchParams({
    'release-group': releaseGroupMbid,
    inc: 'recordings',
    fmt: 'json',
    limit: '1',
  })

  const data = await mbFetch<MbReleaseResponse>(`/release?${params.toString()}`)
  const release = data.releases?.[0]
  if (!release?.media?.length) return { tracks: [], totalDurationMs: null, releaseMbid: release?.id ?? null }

  const tracks: MbTrack[] = []
  for (const medium of release.media) {
    for (const track of medium.tracks ?? []) {
      // MusicBrainz track positions restart on every medium/disc.
      // SONORA stores one flattened album tracklist, so assign a global
      // sequential position to avoid collisions on multi-disc releases.
      tracks.push({
        position: tracks.length + 1,
        title: track.title ?? 'Utwór bez tytułu',
        durationMs: typeof track.length === 'number' ? track.length : null,
      })
    }
  }

  const total = tracks.reduce((sum, track) => sum + (track.durationMs ?? 0), 0)
  return {
    tracks,
    totalDurationMs: total > 0 ? total : null,
    releaseMbid: release.id ?? null,
  }
}
