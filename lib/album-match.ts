import { addToLibrary, getAlbum } from '@/lib/albums'
import { asUser, asUserOne, sql, q } from '@/lib/db'
import { getAlbumInfo, LastfmError, type LastfmCredentials } from '@/lib/lastfm'
import { resolveRelease, searchExactReleaseGroups } from '@/lib/musicbrainz'
import { linkScrobbles } from '@/lib/scrobbles'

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

export const SCROBBLE_IMPORT_BATCH_SIZE = 12
const SCROBBLE_IMPORT_DELAY_MS = 350

export type ScrobbledAlbumImportResult = {
  scanned: number
  catalogAdded: number
  libraryAdded: number
  metadataMissing: number
  failed: number
  remaining: number
}

type ScrobbledAlbum = { artist: string; title: string; lastUts: number }

type ScrobbledImportDependencies = {
  getAlbumInfo: typeof getAlbumInfo
  resolveRelease: typeof resolveRelease
  searchExactReleaseGroups: typeof searchExactReleaseGroups
  sleep: (ms: number) => Promise<unknown>
}

const SCROBBLE_IMPORT_DEPENDENCIES: ScrobbledImportDependencies = {
  getAlbumInfo,
  resolveRelease,
  searchExactReleaseGroups,
  sleep,
}

async function listScrobbledAlbumCandidates(username: string, limit?: number) {
  const rowLimit = limit === undefined ? '' : 'limit $2'
  const params = limit === undefined ? [username] : [username, limit]
  const [rows] = await asUser(username, [
    q(
      `with latest as (
         select lower(trim(s.artist)) as artist_key,
                lower(trim(s.album)) as title_key,
                (array_agg(trim(s.artist) order by s.uts desc))[1] as artist,
                (array_agg(trim(s.album) order by s.uts desc))[1] as title,
                max(s.uts) as last_uts
         from public.scrobbles s
         where s.username = $1 and s.album_id is null and nullif(trim(s.album), '') is not null
         group by lower(trim(s.artist)), lower(trim(s.album))
       )
       select latest.artist, latest.title, latest.last_uts
       from latest
       where not exists (
         select 1 from public.albums a
         where lower(trim(a.artist)) = latest.artist_key
           and lower(trim(a.title)) = latest.title_key
       )
       order by latest.last_uts desc
       ${rowLimit}`,
      params,
    ),
  ])

  return (rows as Record<string, unknown>[]).map((row) => ({
    artist: String(row.artist),
    title: String(row.title),
    lastUts: Number(row.last_uts ?? 0),
  })) satisfies ScrobbledAlbum[]
}

export async function countUnmatchedScrobbledAlbums(username: string) {
  const row = await asUserOne<{ n: number }>(username, [
    q(
      `select count(*)::int as n
       from (
         select lower(trim(s.artist)), lower(trim(s.album))
         from public.scrobbles s
         where s.username = $1 and s.album_id is null and nullif(trim(s.album), '') is not null
           and not exists (
             select 1 from public.albums a
             where lower(trim(a.artist)) = lower(trim(s.artist))
               and lower(trim(a.title)) = lower(trim(s.album))
           )
         group by lower(trim(s.artist)), lower(trim(s.album))
       ) unmatched`,
      [username],
    ),
  ])
  return Number(row?.n ?? 0)
}

async function saveScrobbledAlbumInCatalog(album: {
  artist: string
  title: string
  mbid: string | null
  coverUrl: string | null
  year: number | null
  trackCount: number
}) {
  const db = sql()

  if (album.mbid) {
    const [byMbid] = await db.query(
      `select id from public.albums where mbid = $1 limit 1`,
      [album.mbid],
    )
    if (byMbid) {
      const [updated] = await db.query(
        `update public.albums set
           cover_url = coalesce(cover_url, $2),
           year = coalesce(year, $3),
           track_count = case when track_count is null or track_count = 0
             then $4 else track_count end,
           updated_at = now()
         where id = $1
         returning id`,
        [byMbid.id, album.coverUrl, album.year, album.trackCount || null],
      )
      return { id: String(updated.id), inserted: false }
    }
  }

  try {
    const [row] = await db.query(
      `insert into public.albums (title, artist, mbid, cover_url, year, track_count)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (lower(artist), lower(title)) do update set
         mbid = coalesce(public.albums.mbid, excluded.mbid),
         cover_url = coalesce(public.albums.cover_url, excluded.cover_url),
         year = coalesce(public.albums.year, excluded.year),
         track_count = case when public.albums.track_count is null or public.albums.track_count = 0
           then excluded.track_count else public.albums.track_count end,
         updated_at = now()
       returning id, (xmax = 0) as inserted`,
      [album.title, album.artist, album.mbid, album.coverUrl, album.year, album.trackCount || null],
    )
    return { id: String(row.id), inserted: Boolean(row.inserted) }
  } catch (error) {
    // A different title/artist spelling may already own this unique MBID.
    if (!album.mbid || (error as { code?: string })?.code !== '23505') throw error
    const [byMbid] = await db.query(
      `select id from public.albums where mbid = $1 limit 1`,
      [album.mbid],
    )
    if (!byMbid) throw error
    return { id: String(byMbid.id), inserted: false }
  }
}

/**
 * Imports a bounded batch of distinct, unmatched identities from this user's
 * stored Last.fm scrobbles. Album facts are inserted once into the shared
 * catalog, while only the listening user gets a `listened` membership. A
 * definite Last.fm miss still produces an artist/title-only row from the real
 * scrobble; transient failures stay pending for retry.
 */
export async function importScrobbledAlbums(
  username: string,
  credentials: LastfmCredentials,
  options: {
    limit?: number
    dependencies?: Partial<ScrobbledImportDependencies>
  } = {},
): Promise<ScrobbledAlbumImportResult> {
  const limit = Math.min(Math.max(options.limit ?? SCROBBLE_IMPORT_BATCH_SIZE, 1), 20)
  const deps = { ...SCROBBLE_IMPORT_DEPENDENCIES, ...options.dependencies }

  // Link any existing catalog matches first; only genuinely new album identities
  // should be sent to Last.fm's metadata endpoint.
  await linkScrobbles(username)
  const candidates = await listScrobbledAlbumCandidates(username, limit)
  let catalogAdded = 0
  let libraryAdded = 0
  let metadataMissing = 0
  let failed = 0

  for (const candidate of candidates) {
    let info: Awaited<ReturnType<typeof getAlbumInfo>> | null = null
    let missing = false

    for (let attempt = 0; attempt < RETRIES; attempt += 1) {
      try {
        info = await deps.getAlbumInfo(credentials, candidate.artist, candidate.title)
        break
      } catch (error) {
        if (error instanceof LastfmError && error.code === 6) {
          missing = true
          break
        }
        const retryable =
          !(error instanceof LastfmError) || [11, 16, 29].includes(error.code)
        if (!retryable || attempt === RETRIES - 1) break
        await deps.sleep(900 * (attempt + 1))
      }
    }

    // Do not create a record on an authentication or network failure; it will
    // remain pending. A definite API miss is safe to import from scrobble text.
    if (!info && !missing) {
      failed += 1
      await deps.sleep(SCROBBLE_IMPORT_DELAY_MS)
      continue
    }

    let mbid = info?.mbid ?? null
    let year = info?.year ?? null
    if (info?.mbid) {
      const release = await deps.resolveRelease(info.mbid)
      if (release) {
        mbid = release.releaseGroupMbid
        year ??= release.year
      }
      await deps.sleep(1050)

      if (mbid === info.mbid && year === null) {
        const exact = await deps.searchExactReleaseGroups(info.artist, info.name)
        if (exact[0]) {
          mbid = exact[0].releaseGroupMbid
          year = exact[0].year
        }
        await deps.sleep(1050)
      }
    }

    const saved = await saveScrobbledAlbumInCatalog({
      artist: info?.artist.trim() || candidate.artist,
      title: info?.name.trim() || candidate.title,
      mbid,
      coverUrl: info?.coverUrl ?? null,
      year,
      trackCount: info?.trackCount ?? 0,
    })
    if (saved.inserted) catalogAdded += 1
    if (missing) metadataMissing += 1

    // Last.fm may autocorrect the album name. Attach the original scrobble
    // spelling to the canonical catalog row returned by album.getInfo.
    await asUser(username, [
      q(
        `update public.scrobbles
         set album_id = $3
         where username = $1 and album_id is null
           and lower(trim(artist)) = lower(trim($2))
           and lower(trim(album)) = lower(trim($4))`,
        [username, candidate.artist, saved.id, candidate.title],
      ),
    ])

    if (!(await getAlbum(username, saved.id))) {
      if (await addToLibrary(username, saved.id, 'listened')) libraryAdded += 1
    }
    await linkScrobbles(username, saved.id)
    await deps.sleep(SCROBBLE_IMPORT_DELAY_MS)
  }

  return {
    scanned: candidates.length,
    catalogAdded,
    libraryAdded,
    metadataMissing,
    failed,
    remaining: await countUnmatchedScrobbledAlbums(username),
  }
}
