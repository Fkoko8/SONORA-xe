'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { ALBUM_STATUSES, addToLibrary, libraryAlbumIndex, updateAlbum, type AlbumStatus } from '@/lib/albums'
import { findCatalogByArtistTitle, findCatalogByMbid } from '@/lib/catalog'
import { addAlbumToCollection, createCollection, listCollections } from '@/lib/collections'
import { csvToObjects } from '@/lib/csv'
import { requireSession } from '@/lib/auth'
import { linkScrobbles } from '@/lib/scrobbles'
import {
  getPreferences,
  resetPreferences,
  ROULETTE_SCOPES,
  savePreferences,
  type RouletteFilters,
  type RouletteScope,
} from '@/lib/preferences'
import { resolveCredentials } from '@/lib/app-settings'
import { requireAccount } from '@/lib/auth'
import { seedCatalogue } from '@/lib/rock-catalogue'
import {
  importScrobbledAlbums,
  MATCH_BATCH_SIZE,
  matchAlbumsWithLastfm,
  SCROBBLE_IMPORT_BATCH_SIZE,
} from '@/lib/album-match'
export type SettingsState = { error?: string; message?: string }

const preferencesSchema = z.object({
  defaultStatus: z.enum(ALBUM_STATUSES),
  excludeRecent: z.number().int().min(0).max(50),
})

export async function saveLibraryPreferencesAction(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const session = await requireSession()

  const excludeRaw = Number(String(formData.get('excludeRecent') ?? '5'))
  const parsed = preferencesSchema.safeParse({
    defaultStatus: String(formData.get('defaultStatus') ?? 'want_to_listen'),
    excludeRecent: Number.isFinite(excludeRaw) ? excludeRaw : 5,
  })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe wartości.' }
  }

  try {
    await savePreferences(session.name, {
      defaultStatus: parsed.data.defaultStatus as AlbumStatus,
      excludeRecent: parsed.data.excludeRecent,
    })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Nie udało się zapisać.' }
  }

  revalidatePath('/settings')
  revalidatePath('/library')
  revalidatePath('/roulette')
  return { message: 'Preferencje zapisane.' }
}

export async function saveRouletteFiltersAction(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const session = await requireSession()

  const scopeRaw = String(formData.get('scope') ?? 'unlistened')
  const category = String(formData.get('category') ?? '').trim()
  const artist = String(formData.get('artist') ?? '').trim()
  const genre = String(formData.get('genre') ?? '').trim()
  const yearFrom = Number(String(formData.get('yearFrom') ?? ''))
  const yearTo = Number(String(formData.get('yearTo') ?? ''))

  const filters: RouletteFilters = {
    scope: (ROULETTE_SCOPES as readonly string[]).includes(scopeRaw)
      ? (scopeRaw as RouletteScope)
      : 'unlistened',
    category: category || undefined,
    artist: artist || undefined,
    genre: genre || undefined,
    yearFrom: Number.isFinite(yearFrom) && yearFrom > 0 ? yearFrom : undefined,
    yearTo: Number.isFinite(yearTo) && yearTo > 0 ? yearTo : undefined,
  }

  try {
    await savePreferences(session.name, { rouletteFilters: filters })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Nie udało się zapisać.' }
  }

  revalidatePath('/settings')
  revalidatePath('/roulette')
  return { message: 'Domyślne filtry ruletki zapisane.' }
}

export async function resetPreferencesAction(): Promise<void> {
  const session = await requireSession()
  await resetPreferences(session.name)
  revalidatePath('/settings')
  revalidatePath('/roulette')
}

/* ------------------------------------------------------------------ */
/* Catalogue                                                           */
/* ------------------------------------------------------------------ */

/**
 * Seeds the global SONORA catalog from the bundled album list.
 *
 * This writes catalog rows, so it runs as the database owner rather than as
 * the signed-in user — the app role has SELECT only on `albums`. It is
 * idempotent: re-running refreshes the category and genre of known albums and
 * adds only genuinely new ones. The catalog is shared, so this is an operator
 * action, not something the user does for their own library.
 */
export async function seedCatalogueAction(
  _prev: SettingsState,
  _formData: FormData,
): Promise<SettingsState> {
  const account = await requireAccount()
  const operatorLogin = process.env.SONORA_OPERATOR_LOGIN?.trim().toLocaleLowerCase()
  if (!operatorLogin || account.login.toLocaleLowerCase() !== operatorLogin) {
    return { error: 'Seedowanie wspólnego katalogu jest dostępne wyłącznie dla skonfigurowanego operatora.' }
  }

  try {
    const { added, existing, category } = await seedCatalogue()

    revalidatePath('/settings')
    revalidatePath('/catalog')
    revalidatePath('/roulette')
    revalidatePath('/discover')

    return {
      message:
        added > 0
          ? `Katalog „${category}”${existing > 0 ? ` zaktualizowany — ${added} nowych, ${existing} istniejących` : ` — dodano ${added} albumów`}.`
          : `Katalog „${category}” był już kompletny — ${existing} albumów bez zmian.`,
    }
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Nie udało się zasiać katalogu.',
    }
  }
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

const importSchema = z.object({
  albums: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        artist: z.string().trim().min(1).max(300),
        year: z.number().int().min(1800).max(2200).nullable().optional(),
        category: z.string().max(120).nullable().optional(),
        genre: z.string().max(120).nullable().optional(),
        cover_url: z.string().max(1000).nullable().optional(),
        // Present in our own exports; used to match a catalog album exactly.
        mbid: z.string().max(64).nullable().optional(),
        status: z.enum(ALBUM_STATUSES).optional(),
        status_manually_set: z.boolean().optional(),
        rating: z.number().min(1).max(10).nullable().optional(),
        rank_position: z.number().int().min(1).nullable().optional(),
        is_favorite: z.boolean().optional(),
        review: z.string().max(5000).nullable().optional(),
        notes: z.string().max(5000).nullable().optional(),
        played_count: z.number().int().min(0).optional(),
      }),
    )
    .max(2000),
  collections: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        albums: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(300),
              artist: z.string().trim().min(1).max(300),
              position: z.number().int().min(0).optional(),
            }),
          )
          .max(2000)
          .optional(),
      }),
    )
    .max(100)
    .optional(),
})

type ImportAlbum = ImportRow

type ImportRow = z.infer<typeof importSchema>['albums'][number]

/**
 * CSV rows arrive as strings; this normalizes them into the same shape the
 * JSON schema validates, so both formats share one merge path.
 */
function csvToAlbums(text: string): ImportRow[] {
  const rows = csvToObjects(text)
  if (rows.length === 0) {
    throw new Error('Plik CSV nie ma wiersza nagłówków albo jest pusty.')
  }

  const allowedHeaders = new Set([
    'title',
    'artist',
    'year',
    'category',
    'genre',
    'cover_url',
    'status',
    'status_manually_set',
    'rating',
    'rank_position',
    'is_favorite',
    'review',
    'notes',
    'played_count',
    // Produced by our own CSV export. They are not editable fields, so they
    // are accepted and ignored on import — that keeps export → import a valid
    // round trip while still rejecting genuinely unknown columns (typos).
    'last_played_at',
    'created_at',
    'mbid',
    'artist_mbid',
    'release_type',
    'track_count',
    'duration_ms',
  ])

  const headers = Object.keys(rows[0])
  const hasTitle = headers.includes('title')
  const hasArtist = headers.includes('artist')
  if (!hasTitle || !hasArtist) {
    throw new Error('CSV musi mieć kolumny „title” i „artist”.')
  }
  if (headers.some((header) => !allowedHeaders.has(header))) {
    const unknown = headers.find((header) => !allowedHeaders.has(header))
    throw new Error(`Nieznana kolumna w CSV: „${unknown}”.`)
  }

  return rows.map((row) => {
    const year = row.year ? Number(row.year) : null
    const rating = row.rating ? Number(row.rating.replace(',', '.')) : null
    const rank = row.rank_position ? Number(row.rank_position) : null
    const played = row.played_count ? Number(row.played_count) : 0

    return {
      title: row.title ?? '',
      artist: row.artist ?? '',
      year: Number.isFinite(year) ? year : null,
      category: row.category || null,
      genre: row.genre || null,
      cover_url: row.cover_url || null,
      // Kept for the MBID-first match; the catalog's own metadata is never
      // written from an import file.
      mbid: row.mbid || null,
      status: (row.status as AlbumStatus | undefined) || undefined,
      status_manually_set: headers.includes('status_manually_set')
        ? row.status_manually_set === '1' || row.status_manually_set === 'true'
        : undefined,
      rating: Number.isFinite(rating) ? rating : null,
      rank_position: Number.isFinite(rank) ? rank : null,
      is_favorite: row.is_favorite === '1' || row.is_favorite === 'true',
      review: row.review || null,
      notes: row.notes || null,
      played_count: Number.isFinite(played) ? played : 0,
    }
  })
}

export async function importDataAction(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const session = await requireSession()
  const file = formData.get('file')

  if (!(file instanceof File) || file.size === 0) {
    return { error: 'Wybierz plik JSON albo CSV z eksportu.' }
  }
  if (file.size > 5_000_000) {
    return { error: 'Plik jest zbyt duży (limit 5 MB).' }
  }

  const text = await file.text()
  const isCsv = file.name.toLowerCase().endsWith('.csv') || text.trimStart().startsWith('title,')

  let payload: unknown
  if (isCsv) {
    try {
      payload = { albums: csvToAlbums(text) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Nie udało się odczytać CSV.' }
    }
  } else {
    try {
      payload = JSON.parse(text)
    } catch {
      return { error: 'Plik nie jest poprawnym JSON-em.' }
    }
  }

  const parsed = importSchema.safeParse(payload)
  if (!parsed.success) {
    return {
      error: `Struktura pliku jest nieprawidłowa: ${parsed.error.issues[0]?.path.join('.')} — ${parsed.error.issues[0]?.message}`,
    }
  }

  /*
   * Import creates no albums. Every row is matched against the SONORA catalog
   * by MusicBrainz id first and artist+title second; only a catalog hit can be
   * added to My Library. Anything else is reported as "not in the catalog" so
   * the user knows the pool has to grow before that album can be owned —
   * silently inventing a duplicate of a shared record is exactly what this
   * split exists to prevent.
   *
   * The duplicate check reads the *whole* library, not one page of it: a
   * truncated read made everything past the first page look new.
   */
  const owned = new Map<string, string>(
    (await libraryAlbumIndex(session.name)).map((entry) => [entry.key, entry.id]),
  )

  let added = 0
  let matched = 0
  let restored = 0
  let duplicates = 0
  let notInCatalog = 0
  let failed = 0
  const missing: string[] = []
  const problems: string[] = []

  for (const album of parsed.data.albums) {
    const key = `${album.artist.toLowerCase()}::${album.title.toLowerCase()}`
    if (owned.has(key)) {
      duplicates += 1
      continue
    }

    const catalogAlbum = album.mbid
      ? await findCatalogByMbid(session.name, album.mbid).catch(() => null)
      : null
    const match =
      catalogAlbum ??
      (await findCatalogByArtistTitle(session.name, album.artist, album.title).catch(() => null))

    if (!match) {
      notInCatalog += 1
      if (missing.length < 5) missing.push(`${album.artist} — ${album.title}`)
      continue
    }

    matched += 1

    const membership = await addToLibrary(
      session.name,
      match.id,
      album.status ?? 'want_to_listen',
      album.status_manually_set ?? (album.status !== undefined),
    ).catch(() => null)

    if (!membership) {
      failed += 1
      continue
    }

    owned.set(key, match.id)
    added += 1

    /*
     * Export → import has to be a round trip, so the user's own fields are
     * restored onto the membership row. They are written to `library_albums`,
     * never to the catalog album: a rating belongs to a person, and importing
     * one must not touch shared metadata.
     */
    const userPatch: Parameters<typeof updateAlbum>[2] = {
      rating: album.rating ?? null,
      is_favorite: album.is_favorite ?? false,
      review: album.review ?? null,
      notes: album.notes ?? null,
    }
    if (album.rank_position) userPatch.rank_position = album.rank_position

    const withData = await updateAlbum(session.name, match.id, userPatch).catch(() => null)
    if (withData) restored += 1
    else if (problems.length < 3) {
      problems.push(`${album.artist} — ${album.title} (dodano, ale dane nie odtworzyły się)`)
    }
  }

  // Reapply existing Last.fm history after restoring memberships: a scrobble
  // already in the mirror should immediately move a restored queue item to the
  // listened state, without importing play counts or statuses as album facts.
  await linkScrobbles(session.name).catch(() => {
    if (problems.length < 3) problems.push('Nie udało się dopasować części historii Last.fm.')
  })

  // Collections ride along with JSON backups; they are rebuilt by name and
  // membership is merged the same way albums are.
  let collectionsImported = 0
  if (parsed.data.collections?.length) {
    const existingCollections = await listCollections(session.name).catch(() => [])
    const byName = new Map(existingCollections.map((entry) => [entry.name.toLowerCase(), entry.id]))

    for (const collection of parsed.data.collections) {
      let collectionId = byName.get(collection.name.toLowerCase())
      if (!collectionId) {
        const created = await createCollection(session.name, collection.name).catch(() => null)
        if (!created) continue
        collectionId = created.id
        byName.set(collection.name.toLowerCase(), collectionId)
        collectionsImported += 1
      }

      for (const entry of collection.albums ?? []) {
        const albumId = owned.get(`${entry.artist.toLowerCase()}::${entry.title.toLowerCase()}`)
        if (albumId) {
          await addAlbumToCollection(session.name, collectionId, albumId).catch(() => {})
        }
      }
    }
  }

  revalidatePath('/settings')
  revalidatePath('/library')
  revalidatePath('/played')
  revalidatePath('/unplayed')
  revalidatePath('/roulette')
  revalidatePath('/dashboard')
  revalidatePath('/collections')
  revalidatePath('/rankings')
  revalidatePath('/statistics')

  /*
   * The report always names every bucket, so "dodano 12" is never confused
   * with "przetworzono 12". A row is only ever *skipped* for a stated reason.
   */
  const parts = [
    `wierszy ${parsed.data.albums.length}`,
    `dopasowanych do katalogu ${matched}`,
    `dodano ${added}`,
    `już w bibliotece ${duplicates}`,
    `spóza katalogu SONORA ${notInCatalog}`,
    `błędy ${failed}`,
  ]
  if (collectionsImported > 0) parts.push(`kolekcje ${collectionsImported}`)
  if (restored > 0) parts.push(`odtworzono oceny/notatki ${restored}`)

  let message = `Import: ${parts.join(' · ')}.`
  if (missing.length > 0) {
    message += ` Nie ma ich w katalogu, więc nie zostały dodane: ${missing.join('; ')}.`
  }
  if (problems.length > 0) {
    message += ` UWAGA: ${problems.join('; ')}.`
    return { message, error: 'Część albumów dodano bez odtworzenia wszystkich pól.' }
  }
  return { message }
}

/**
 * Matches the next batch of albums against Last.fm. Batched on purpose: each
 * match is two rate-limited HTTP calls, and one request has to finish long
 * before the platform's function timeout.
 */
export async function matchLastfmAction(
  _prev: SettingsState,
  _formData: FormData,
): Promise<SettingsState> {
  const session = await requireSession()

  const { credentials } = await resolveCredentials()
  if (!credentials) {
    return { error: 'Najpierw zapisz klucze API Last.fm (Profil → Poświadczenia API).' }
  }

  try {
    // Album rows are keyed by the Last.fm login, which is exactly what the
    // session resolves to for the signed-in account.
    const result = await matchAlbumsWithLastfm(session.name, credentials, {
      limit: MATCH_BATCH_SIZE,
    })

    if (result.scanned === 0) {
      return { message: 'Wszystkie albumy mają już dane z Last.fm.' }
    }

    revalidatePath('/library')
    revalidatePath('/dashboard')
    revalidatePath('/settings')

    const parts = [`Dopasowano ${result.matched} z ${result.scanned} albumów.`]
    if (result.missing > 0) parts.push(`${result.missing} nie znaleziono w Last.fm`)
    if (result.failed > 0) parts.push(`${result.failed} błędów`)

    const missing = result.results
      .filter((entry) => entry.outcome !== 'matched')
      .slice(0, 3)
      .map((entry) => `${entry.artist} — ${entry.title}`)

    return {
      message: missing.length > 0 ? `${parts.join(' · ')}. Np. ${missing.join('; ')}` : parts.join(' · '),
    }
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Nie udało się dopasować albumów.',
    }
  }
}

/** Imports the next bounded batch of album identities found in stored scrobbles. */
export async function importScrobbledAlbumsAction(
  _prev: SettingsState,
  _formData: FormData,
): Promise<SettingsState> {
  const session = await requireSession()

  try {
    const result = await importScrobbledAlbums(session.name, session, {
      limit: SCROBBLE_IMPORT_BATCH_SIZE,
    })

    revalidatePath('/settings')
    revalidatePath('/catalog')
    revalidatePath('/discover')
    revalidatePath('/library')
    revalidatePath('/played')
    revalidatePath('/unplayed')
    revalidatePath('/roulette')
    revalidatePath('/dashboard')
    revalidatePath('/journey')
    revalidatePath('/statistics')

    if (result.scanned === 0) {
      return { message: 'Wszystkie albumy ze scrobble’i mają już rekord w katalogu SONORA.' }
    }

    const parts = [
      `Przetworzono ${result.scanned}: ${result.catalogAdded} nowych w katalogu, ${result.libraryAdded} dodanych do biblioteki jako odsłuchane.`,
    ]
    if (result.metadataMissing > 0) {
      parts.push(`${result.metadataMissing} dodano bez metadanych — zachowano nazwę z Last.fm.`)
    }
    if (result.failed > 0) parts.push(`${result.failed} pozostawiono do ponowienia.`)
    if (result.remaining > 0) parts.push(`Pozostało ${result.remaining}; uruchom kolejną partię.`)
    return { message: parts.join(' ') }
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Nie udało się importować albumów ze scrobble’i.',
    }
  }
}

export async function currentPreferences() {
  const session = await requireSession()
  return getPreferences(session.name)
}
