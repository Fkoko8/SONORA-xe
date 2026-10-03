import { sql, q } from '@/lib/db'
import { getAlbumInfo, LastfmError, type LastfmCredentials } from '@/lib/lastfm'
import { resolveRelease, searchExactReleaseGroups } from '@/lib/musicbrainz'

/**
 * Last.fm asks clients to stay under roughly one request per second, and
 * throttles with 503 rather than a rate-limit header. A slow-down is retried
 * instead of failing the whole run.
 */
const DELAY_MS = 350
const RETRIES = 3

export type MatchOutcome = 'matched' | 'missing' | 'failed'

export type MatchResult = {
  outcome: MatchOutcome
  artist: string
  title: string
  /** How Last.fm spells it, which often differs from what was typed. */
  matchedAs?: string
  coverUrl?: string | null
  mbid?: string | null
  year?: number | null
  error?: string
}

export type MatchSummary = {
  scanned: number
  matched: number
  missing: number
  failed: number
  /** Rows that gained a cover they did not have. */
  filled: number
  results: MatchResult[]
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * How many catalog albums still lack a cover, an id or a year.
 *
 * These queries read and write the shared catalog, so they go through the owner
 * connection: `sonora_app` only gets SELECT on `albums` from inside the app.
 * Matching backfills factual columns for everyone at once.
 */
export async function countUnmatched(_username: string): Promise<number> {
  const [row] = await sql().query(
    `select count(*)::int as n from public.albums
     where cover_url is null or mbid is null or year is null`,
    [],
  )
  return Number((row as { n?: number } | undefined)?.n ?? 0)
}

/**
 * One call's worth of albums. Each match costs two throttled HTTP requests, so
 * the Settings button works through the library in batches instead of running
 * long enough to be cut off mid-way.
 */
export const MATCH_BATCH_SIZE = 12

type Filled = {
  id: string
  mbid: string | null
  coverUrl: string | null
  year: number | null
  trackCount: number
}

/**
 * Pairs albums with their real Last.fm record and backfills the factual
 * columns: cover art, MusicBrainz id, release year and track count.
 *
 * `genre` and `category` are never written here — those belong to the
 * catalogue, and a lookup must not silently reclassify an album.
 *
 * The catalog is shared, so this backfills it for every user at once rather
 * than once per library.
 *
 * The year is the one field Last.fm does not return from `album.getInfo`, so it
 * is resolved from MusicBrainz using the id Last.fm just handed us.
 */
export async function matchAlbumsWithLastfm(
  _username: string,
  credentials: LastfmCredentials,
  options: { limit?: number; refetchMatched?: boolean } = {},
): Promise<MatchSummary> {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 200)

  const [rows] = await sql().query(
    options.refetchMatched
      ? `select id, artist, title from public.albums
         order by created_at asc, lower(artist) asc limit $1`
      : `select id, artist, title from public.albums
         where cover_url is null or mbid is null or year is null
         order by created_at asc, lower(artist) asc limit $1`,
    [limit],
  )

  const albums = rows as Array<{ id: string; artist: string; title: string }>
  const results: MatchResult[] = []
  const filled: Filled[] = []

  for (const album of albums) {
    let info: Awaited<ReturnType<typeof getAlbumInfo>> | null = null
    let outcome: MatchOutcome = 'failed'
    let error: string | undefined

    for (let attempt = 0; attempt < RETRIES; attempt += 1) {
      try {
        info = await getAlbumInfo(credentials, album.artist, album.title)
        outcome = 'matched'
        break
      } catch (cause) {
        // 6 = "album not found": retrying cannot help.
        if (cause instanceof LastfmError && cause.code === 6) {
          outcome = 'missing'
          error = cause.message
          break
        }

        error = cause instanceof Error ? cause.message : 'Nieznany błąd'
        await sleep(900 * (attempt + 1))
      }
    }

    // Last.fm gives a release id and no date at all; MusicBrainz resolves both
    // the year and the release-group id the library stores.
    let year: number | null = null
    let releaseGroupMbid: string | null = info?.mbid ?? null

    if (info?.mbid) {
      const release = await resolveRelease(info.mbid)
      year = release?.year ?? null
      if (release?.releaseGroupMbid) releaseGroupMbid = release.releaseGroupMbid
      // MusicBrainz allows roughly one request per second.
      await sleep(1050)
    }

    // Some albums carry no id at all, or a date MusicBrainz never filled in, so
    // a search by artist and title is the second attempt before giving up.
    if (info && (releaseGroupMbid === null || year === null)) {
      const matches = await searchExactReleaseGroups(album.artist, album.title)
      const best = matches[0]
      if (best) {
        if (releaseGroupMbid === null) releaseGroupMbid = best.releaseGroupMbid
        if (year === null) year = best.year
      }
      await sleep(1050)
    }

    if (info) {
      filled.push({
        id: album.id,
        mbid: releaseGroupMbid,
        coverUrl: info.coverUrl,
        year,
        trackCount: info.trackCount,
      })
    }

    results.push({
      outcome,
      artist: album.artist,
      title: album.title,
      matchedAs: info ? `${info.artist} — ${info.name}` : undefined,
      coverUrl: info?.coverUrl ?? null,
      mbid: releaseGroupMbid,
      year,
      error,
    })

    await sleep(DELAY_MS)
  }

  // One statement for the whole batch, so the write cost does not grow with it.
  let withCover = 0
  if (filled.length > 0) {
    const ids = filled.map((entry) => entry.id)

    const [beforeRow] = await sql().query(
      `select count(*)::int as n from public.albums
       where id = any($1::uuid[]) and cover_url is not null`,
      [ids],
    )

    await sql().query(
      `update public.albums a set
         mbid = coalesce(s.mbid, a.mbid),
         cover_url = coalesce(s.cover_url, a.cover_url),
         year = coalesce(s.year, a.year),
         track_count = case when s.track_count > 0 then s.track_count else a.track_count end,
         updated_at = now()
       from jsonb_to_recordset($2::jsonb) as s(
         id uuid, mbid text, cover_url text, year int, track_count int
       )
       where a.id = s.id`,
      [
        ids,
        JSON.stringify(
          filled.map(({ id, mbid, coverUrl, year, trackCount }) => ({
            id,
            mbid,
            cover_url: coverUrl,
            year,
            track_count: trackCount,
          })),
        ),
      ],
    )

    const [afterRow] = await sql().query(
      `select count(*)::int as n from public.albums
       where id = any($1::uuid[]) and cover_url is not null`,
      [ids],
    )

    withCover =
      Number((afterRow as { n?: number } | undefined)?.n ?? 0) -
      Number((beforeRow as { n?: number } | undefined)?.n ?? 0)
  }

  return {
    scanned: albums.length,
    matched: results.filter((result) => result.outcome === 'matched').length,
    missing: results.filter((result) => result.outcome === 'missing').length,
    failed: results.filter((result) => result.outcome === 'failed').length,
    filled: Math.max(0, withCover),
    results,
  }
}
