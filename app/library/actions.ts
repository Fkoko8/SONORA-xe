'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import {
  ALBUM_STATUSES,
  bulkUpdateAlbums,
  createAlbum,
  deleteAlbum,
  getAlbum,
  reorderAlbum,
  replaceAlbumTracks,
  seedRankPositions,
  setAlbumStatus,
  toggleFavorite,
  updateAlbum,
  type AlbumStatus,
  type BulkOperation,
} from '@/lib/albums'
import { requireSession } from '@/lib/auth'
import { LastfmError } from '@/lib/lastfm'
import { fetchTracklist, searchReleaseGroups, type MbSearchResult } from '@/lib/musicbrainz'
import { linkScrobbles, refreshAlbumTrackPlays } from '@/lib/scrobbles'

export type LibraryState = {
  error?: string
  message?: string
  results?: MbSearchResult[]
}

function toMessage(error: unknown) {
  if (error instanceof LastfmError) return error.message
  if (error instanceof Error) return error.message
  return 'Nieoczekiwany błąd.'
}

/** Postgres unique violation — used to report duplicates in plain language. */
function isDuplicate(error: unknown) {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505'
}

const ratingSchema = z
  .number()
  .min(1, 'Ocena musi być w zakresie 1.0–10.0')
  .max(10, 'Ocena musi być w zakresie 1.0–10.0')
  .refine(
    // Guards against 7.14 being silently stored as 7.1.
    (value) => Number(value.toFixed(1)) === value,
    'Ocena może mieć jedno miejsce po przecinku',
  )

const albumFieldsSchema = z.object({
  title: z.string().trim().min(1, 'Tytuł jest wymagany').max(300),
  artist: z.string().trim().min(1, 'Wykonawca jest wymagany').max(300),
  year: z.number().int().min(1800).max(2200).nullable().optional(),
  category: z.string().trim().max(120).nullable().optional(),
  genre: z.string().trim().max(120).nullable().optional(),
  coverUrl: z.string().trim().max(1000).nullable().optional(),
  releaseType: z.string().trim().max(80).nullable().optional(),
  mbid: z.string().trim().max(64).nullable().optional(),
  artistMbid: z.string().trim().max(64).nullable().optional(),
  status: z.enum(ALBUM_STATUSES).optional(),
  rating: ratingSchema.nullable().optional(),
  review: z.string().max(5000).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
})

function optionalNumber(value: FormDataEntryValue | null) {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

function optionalText(value: FormDataEntryValue | null) {
  const raw = String(value ?? '').trim()
  return raw === '' ? null : raw
}

/* ------------------------------------------------------------------ */
/* MusicBrainz search                                                  */
/* ------------------------------------------------------------------ */

export async function searchAlbumsAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  await requireSession()

  const query = String(formData.get('query') ?? '').trim()
  if (query.length < 2) {
    return { error: 'Wpisz co najmniej 2 znaki.' }
  }

  try {
    const results = await searchReleaseGroups(query, 12)
    if (results.length === 0) {
      return { results: [], message: 'Brak wyników w MusicBrainz.' }
    }
    return { results }
  } catch (error) {
    return { error: toMessage(error) }
  }
}

/* ------------------------------------------------------------------ */
/* Create                                                              */
/* ------------------------------------------------------------------ */

export async function addAlbumAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()

  const parsed = albumFieldsSchema.safeParse({
    title: String(formData.get('title') ?? ''),
    artist: String(formData.get('artist') ?? ''),
    year: optionalNumber(formData.get('year')),
    category: optionalText(formData.get('category')),
    genre: optionalText(formData.get('genre')),
    coverUrl: optionalText(formData.get('coverUrl')),
    releaseType: optionalText(formData.get('releaseType')),
    mbid: optionalText(formData.get('mbid')),
    artistMbid: optionalText(formData.get('artistMbid')),
    status: formData.get('status') ? String(formData.get('status')) : undefined,
    rating: optionalNumber(formData.get('rating')),
    review: optionalText(formData.get('review')),
    notes: optionalText(formData.get('notes')),
  })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane.' }
  }

  const input = parsed.data

  try {
    const album = await createAlbum(session.name, {
      title: input.title,
      artist: input.artist,
      year: input.year ?? null,
      category: input.category ?? null,
      genre: input.genre ?? null,
      cover_url: input.coverUrl ?? null,
      release_type: input.releaseType ?? null,
      mbid: input.mbid ?? null,
      artist_mbid: input.artistMbid ?? null,
      status: input.status,
      rating: input.rating ?? null,
      review: input.review ?? null,
      notes: input.notes ?? null,
    })

    if (!album) return { error: 'Nie udało się dodać albumu.' }

    // A tracklist is best-effort enrichment: failing to fetch it must not lose
    // the album the user just added.
    if (album.mbid) {
      try {
        const tracklist = await fetchTracklist(album.mbid)
        if (tracklist.tracks.length > 0) {
          await replaceAlbumTracks(session.name, album.id, tracklist.tracks)
          await updateAlbum(session.name, album.id, {
            track_count: tracklist.tracks.length,
            duration_ms: tracklist.totalDurationMs,
          })
        }
      } catch {
        // Album stays valid without a tracklist; the details page can retry.
      }
    }

    await linkScrobbles(session.name, album.id)

    revalidatePath('/library')
    revalidatePath('/dashboard')
    return { message: `Dodano „${album.title}” do biblioteki.` }
  } catch (error) {
    if (isDuplicate(error)) {
      return { error: 'Ten album jest już w Twojej bibliotece.' }
    }
    return { error: toMessage(error) }
  }
}

/* ------------------------------------------------------------------ */
/* Update                                                              */
/* ------------------------------------------------------------------ */

export async function updateAlbumAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()

  const id = String(formData.get('id') ?? '')
  if (!id) return { error: 'Brak identyfikatora albumu.' }

  const parsed = albumFieldsSchema.partial().safeParse({
    title: optionalText(formData.get('title')) ?? undefined,
    artist: optionalText(formData.get('artist')) ?? undefined,
    year: optionalNumber(formData.get('year')),
    category: optionalText(formData.get('category')),
    genre: optionalText(formData.get('genre')),
    coverUrl: optionalText(formData.get('coverUrl')),
    releaseType: optionalText(formData.get('releaseType')),
    rating: optionalNumber(formData.get('rating')),
    review: optionalText(formData.get('review')),
    notes: optionalText(formData.get('notes')),
  })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane.' }
  }

  try {
    const album = await updateAlbum(session.name, id, {
      title: parsed.data.title,
      artist: parsed.data.artist,
      year: parsed.data.year ?? undefined,
      category: parsed.data.category,
      genre: parsed.data.genre,
      cover_url: parsed.data.coverUrl,
      release_type: parsed.data.releaseType,
      rating: parsed.data.rating ?? undefined,
      review: parsed.data.review,
      notes: parsed.data.notes,
    })

    if (!album) return { error: 'Album nie istnieje.' }

    // Renaming an album can change which scrobbles match it.
    await linkScrobbles(session.name, id)

    revalidatePath('/library')
    revalidatePath(`/library/${id}`)
    revalidatePath('/rankings')
    revalidatePath('/statistics')
    revalidatePath('/dashboard')
    return { message: 'Zapisano zmiany.' }
  } catch (error) {
    if (isDuplicate(error)) {
      return { error: 'Inny album w bibliotece ma już takiego wykonawcę i tytuł.' }
    }
    return { error: toMessage(error) }
  }
}

export async function rateAlbumAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()
  const id = String(formData.get('id') ?? '')
  const rating = optionalNumber(formData.get('rating'))

  if (!id) return { error: 'Brak identyfikatora albumu.' }

  if (rating !== null) {
    const parsed = ratingSchema.safeParse(rating)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa ocena.' }
    }
  }

  try {
    const album = await updateAlbum(session.name, id, { rating })
    if (!album) return { error: 'Album nie istnieje.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath(`/library/${id}`)
  revalidatePath('/rankings')
  revalidatePath('/statistics')
  return { message: rating === null ? 'Usunięto ocenę.' : `Ocena zapisana: ${rating.toFixed(1)}.` }
}

export async function setStatusAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()
  const id = String(formData.get('id') ?? '')
  const status = String(formData.get('status') ?? '')

  if (!id) return { error: 'Brak identyfikatora albumu.' }
  if (!ALBUM_STATUSES.includes(status as AlbumStatus)) {
    return { error: 'Nieznany status.' }
  }

  try {
    const album = await setAlbumStatus(session.name, id, status as AlbumStatus)
    if (!album) return { error: 'Album nie istnieje.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath(`/library/${id}`)
  revalidatePath('/dashboard')
  return { message: 'Status zaktualizowany.' }
}

export async function toggleFavoriteAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()
  const id = String(formData.get('id') ?? '')
  const favorite = formData.get('favorite') === 'true'

  if (!id) return { error: 'Brak identyfikatora albumu.' }

  try {
    const album = await toggleFavorite(session.name, id, favorite)
    if (!album) return { error: 'Album nie istnieje.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath(`/library/${id}`)
  revalidatePath('/rankings')
  return { message: favorite ? 'Dodano do ulubionych.' : 'Usunięto z ulubionych.' }
}

export async function deleteAlbumAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()
  const id = String(formData.get('id') ?? '')

  if (!id) return { error: 'Brak identyfikatora albumu.' }
  if (formData.get('confirm') !== 'yes') {
    return { error: 'Potwierdź usunięcie albumu.' }
  }

  try {
    const existing = await getAlbum(session.name, id)
    if (!existing) return { error: 'Album nie istnieje.' }

    const removed = await deleteAlbum(session.name, id)
    if (!removed) return { error: 'Nie udało się usunąć albumu.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath('/dashboard')
  revalidatePath('/rankings')
  return { message: 'Album usunięty z biblioteki.' }
}

export async function refreshTracklistAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()
  const id = String(formData.get('id') ?? '')

  const album = id ? await getAlbum(session.name, id) : null
  if (!album) return { error: 'Album nie istnieje.' }
  if (!album.mbid) return { error: 'Ten album nie ma identyfikatora MusicBrainz — dodaj go ponownie z wyszukiwania.' }

  try {
    const tracklist = await fetchTracklist(album.mbid)
    if (tracklist.tracks.length === 0) {
      return { error: 'MusicBrainz nie zwrócił tracklisty dla tego wydania.' }
    }

    await replaceAlbumTracks(session.name, id, tracklist.tracks)
    await updateAlbum(session.name, id, {
      track_count: tracklist.tracks.length,
      duration_ms: tracklist.totalDurationMs,
    })
    await refreshAlbumTrackPlays(session.name, id)
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath(`/library/${id}`)
  return { message: 'Pobrano tracklistę z MusicBrainz.' }
}

/* ------------------------------------------------------------------ */
/* Ranking                                                             */
/* ------------------------------------------------------------------ */

export async function reorderAlbumAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()
  const id = String(formData.get('id') ?? '')
  const direction = formData.get('direction') === 'up' ? 'up' : 'down'

  if (!id) return { error: 'Brak identyfikatora albumu.' }

  try {
    const moved = await reorderAlbum(session.name, id, direction)
    if (!moved) return { message: 'Album jest już na skraju listy.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/rankings')
  return { message: 'Kolejność zaktualizowana.' }
}

/** Form-friendly wrapper: plain `<form action>` handlers must return void. */
export async function moveAlbumAction(formData: FormData): Promise<void> {
  await reorderAlbumAction({}, formData)
}

export async function seedRankingAction(): Promise<void> {
  const session = await requireSession()
  await seedRankPositions(session.name)
  revalidatePath('/rankings')
}

/* ------------------------------------------------------------------ */
/* Bulk operations                                                     */
/* ------------------------------------------------------------------ */

export async function bulkAlbumsAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()

  const ids = formData
    .getAll('ids')
    .map((value) => String(value))
    .filter(Boolean)

  if (ids.length === 0) {
    return { error: 'Nie zaznaczono żadnych albumów.' }
  }
  if (ids.length > 200) {
    return { error: 'Za dużo albumów naraz — maksimum 200.' }
  }

  const op = String(formData.get('op') ?? '')
  let operation: BulkOperation

  if (op === 'delete') {
    if (formData.get('confirm') !== 'yes') {
      return { error: 'Potwierdź masowe usunięcie.' }
    }
    operation = { type: 'delete' }
  } else if (op === 'status') {
    const status = String(formData.get('status') ?? '')
    if (!ALBUM_STATUSES.includes(status as AlbumStatus)) {
      return { error: 'Nieznany status.' }
    }
    operation = { type: 'status', status: status as AlbumStatus }
  } else if (op === 'favorite') {
    operation = { type: 'favorite', favorite: formData.get('favorite') === 'true' }
  } else {
    return { error: 'Nieznana operacja.' }
  }

  try {
    const updated = await bulkUpdateAlbums(session.name, ids, operation)

    revalidatePath('/library')
    revalidatePath('/dashboard')
    revalidatePath('/rankings')
    revalidatePath('/statistics')

    if (operation.type === 'delete') {
      return { message: `Usunięto ${updated} albumów.` }
    }
    return { message: `Zaktualizowano ${updated} albumów.` }
  } catch (error) {
    return { error: toMessage(error) }
  }
}
