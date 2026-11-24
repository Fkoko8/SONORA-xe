'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import {
  ALBUM_STATUSES,
  addToLibrary,
  bulkUpdateAlbums,
  getAlbum,
  removeFromLibrary,
  reorderAlbum,
  replaceAlbumTracks,
  seedRankPositions,
  setAlbumStatus,
  toggleFavorite,
  toggleLibrary,
  updateAlbum,
  type AlbumStatus,
  type BulkOperation,
} from '@/lib/albums'
import { isInLibrary } from '@/lib/catalog'
import { requireSession } from '@/lib/auth'
import { LastfmError } from '@/lib/lastfm'
import { fetchTracklist } from '@/lib/musicbrainz'
import { linkScrobbles, refreshAlbumTrackPlays } from '@/lib/scrobbles'

export type LibraryState = {
  error?: string
  message?: string
}

function toMessage(error: unknown) {
  if (error instanceof LastfmError) return error.message
  if (error instanceof Error) return error.message
  return 'Nieoczekiwany błąd.'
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

/**
 * Only the user's own fields are editable. The album's title, artist, year,
 * cover and category belong to the SONORA catalog and are maintained by the
 * importer, so there is deliberately no form that can change them.
 */
const userFieldsSchema = z.object({
  rating: ratingSchema.nullable().optional(),
  review: z.string().max(5000).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
})

const idSchema = z.string().uuid('Nieprawidłowy identyfikator albumu.')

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
/* Membership: catalog album -> My Library                             */
/* ------------------------------------------------------------------ */

/**
 * Adds an existing catalog album to the user's library.
 *
 * The album must already be in the SONORA catalog — this never creates an
 * album. If the id is not in the pool, nothing is inserted and the user is
 * told why, rather than being handed a duplicate of a shared record.
 */
export async function addToLibraryAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()

  const id = String(formData.get('id') ?? '')
  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }

  const statusRaw = String(formData.get('status') ?? 'want_to_listen')
  const status = ALBUM_STATUSES.includes(statusRaw as AlbumStatus)
    ? (statusRaw as AlbumStatus)
    : 'want_to_listen'

  try {
    const album = await addToLibrary(session.name, id, status)
    if (!album) {
      return {
        error:
          'Tego albumu nie ma w katalogu SONORA. Najpierw dodaj go do katalogu, potem do biblioteki.',
      }
    }

    // The album now exists in My Library, so past scrobbles can attach to it.
    await linkScrobbles(session.name, id).catch(() => {})

    revalidatePath('/library')
    revalidatePath('/played')
    revalidatePath('/unplayed')
    revalidatePath('/roulette')
    revalidatePath('/dashboard')
    revalidatePath(`/album/${id}`)
    revalidatePath('/statistics')
    return { message: `Dodano „${album.title}” do Twojej biblioteki.` }
  } catch (error) {
    return { error: toMessage(error) }
  }
}

/**
 * Removes the album from My Library. The catalog row stays: it belongs to
 * SONORA, not to this user.
 */
export async function removeFromLibraryAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()

  const id = String(formData.get('id') ?? '')
  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }

  if (formData.get('confirm') !== 'yes') {
    return { error: 'Potwierdź usunięcie z biblioteki.' }
  }

  const album = await getAlbum(session.name, id).catch(() => null)
  if (!album) return { error: 'Ten album nie jest w Twojej bibliotece.' }

  try {
    const removed = await removeFromLibrary(session.name, id)
    if (!removed) return { error: 'Nie udało się usunąć albumu z biblioteki.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath('/played')
  revalidatePath('/unplayed')
  revalidatePath('/roulette')
  revalidatePath('/dashboard')
  revalidatePath('/rankings')
  revalidatePath(`/album/${id}`)
  return {
    message: `„${album.title}” usunięty z biblioteki. W katalogu SONORA pozostaje.`,
  }
}

/** Single-button add/remove, used on the album details page. */
export async function toggleLibraryAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()

  const id = String(formData.get('id') ?? '')
  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }

  try {
    const { inLibrary, album } = await toggleLibrary(session.name, id)

    if (inLibrary && album) {
      await linkScrobbles(session.name, id).catch(() => {})
    }

    revalidatePath('/library')
    revalidatePath('/played')
    revalidatePath('/unplayed')
    revalidatePath('/roulette')
    revalidatePath('/dashboard')
    revalidatePath(`/album/${id}`)
    revalidatePath('/statistics')

    return inLibrary
      ? { message: `Dodano „${album?.title ?? 'album'}” do biblioteki.` }
      : { message: 'Usunięto z biblioteki. Album zostaje w katalogu SONORA.' }
  } catch (error) {
    return { error: toMessage(error) }
  }
}

/** True when the album is already owned, so a button can skip the round trip. */
export async function libraryMembership(username: string, albumId: string) {
  return isInLibrary(username, albumId)
}

/* ------------------------------------------------------------------ */
/* User-owned fields                                                   */
/* ------------------------------------------------------------------ */

export async function updateAlbumAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()

  const id = String(formData.get('id') ?? '')
  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }

  const parsed = userFieldsSchema.safeParse({
    rating: optionalNumber(formData.get('rating')),
    review: optionalText(formData.get('review')),
    notes: optionalText(formData.get('notes')),
  })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane.' }
  }

  try {
    const album = await updateAlbum(session.name, id, {
      rating: parsed.data.rating,
      review: parsed.data.review,
      notes: parsed.data.notes,
    })

    if (!album) return { error: 'Ten album nie jest w Twojej bibliotece.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath('/played')
  revalidatePath('/unplayed')
  revalidatePath('/roulette')
  revalidatePath(`/album/${id}`)
  revalidatePath('/rankings')
  revalidatePath('/statistics')
  revalidatePath('/dashboard')
  revalidatePath('/journey')
  return { message: 'Zapisano zmiany.' }
}

export async function rateAlbumAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()
  const id = String(formData.get('id') ?? '')
  const rating = optionalNumber(formData.get('rating'))

  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }

  if (rating !== null) {
    const parsed = ratingSchema.safeParse(rating)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa ocena.' }
    }
  }

  try {
    const album = await updateAlbum(session.name, id, { rating })
    if (!album) return { error: 'Ten album nie jest w Twojej bibliotece.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath('/played')
  revalidatePath('/unplayed')
  revalidatePath('/roulette')
  revalidatePath(`/album/${id}`)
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

  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }
  if (!ALBUM_STATUSES.includes(status as AlbumStatus)) {
    return { error: 'Nieznany status.' }
  }

  try {
    const album = await setAlbumStatus(session.name, id, status as AlbumStatus)
    if (!album) return { error: 'Ten album nie jest w Twojej bibliotece.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath('/played')
  revalidatePath('/unplayed')
  revalidatePath('/roulette')
  revalidatePath(`/album/${id}`)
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

  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }

  try {
    const album = await toggleFavorite(session.name, id, favorite)
    if (!album) return { error: 'Ten album nie jest w Twojej bibliotece.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath(`/album/${id}`)
  revalidatePath('/rankings')
  return { message: favorite ? 'Dodano do ulubionych.' : 'Usunięto z ulubionych.' }
}

/* ------------------------------------------------------------------ */
/* Tracklist                                                           */
/* ------------------------------------------------------------------ */

/**
 * Clear one text field of the membership row (review or notes).
 *
 * A separate action rather than an empty textarea: an empty submit is
 * ambiguous between "I cleared it" and "the form never loaded my text", and
 * getting that wrong would silently erase a long review.
 */
export async function clearUserTextAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()

  const id = String(formData.get('id') ?? '')
  const field = String(formData.get('field') ?? '')
  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }
  if (field !== 'review' && field !== 'notes') return { error: 'Nieznane pole.' }

  try {
    const album = await updateAlbum(session.name, id, { [field]: null })
    if (!album) return { error: 'Ten album nie jest w Twojej bibliotece.' }
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath('/library')
  revalidatePath(`/album/${id}`)
  revalidatePath('/journey')
  return { message: field === 'review' ? 'Recenzja usunięta.' : 'Notatki usunięte.' }
}

/**
 * Refetches the tracklist from MusicBrainz into this user's own copy.
 *
 * The tracklist is cached per user rather than in the catalog so the catalog
 * stays read-only from the app; `track_count` and `duration_ms` on the catalog
 * row are the importer's business.
 */
export async function refreshTracklistAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const session = await requireSession()
  const id = String(formData.get('id') ?? '')

  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }

  const album = await getAlbum(session.name, id).catch(() => null)
  if (!album) return { error: 'Ten album nie jest w Twojej bibliotece.' }
  if (!album.mbid) {
    return { error: 'Ten album nie ma identyfikatora MusicBrainz w katalogu SONORA.' }
  }

  try {
    const tracklist = await fetchTracklist(album.mbid)
    if (tracklist.tracks.length === 0) {
      return { error: 'MusicBrainz nie zwrócił tracklisty dla tego wydania.' }
    }

    await replaceAlbumTracks(session.name, id, tracklist.tracks)
    await refreshAlbumTrackPlays(session.name, id)
  } catch (error) {
    return { error: toMessage(error) }
  }

  revalidatePath(`/album/${id}`)
  revalidatePath('/statistics')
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

  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator albumu.' }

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

/**
 * "remove" drops the albums from My Library. The catalog rows survive — only
 * the membership is deleted.
 */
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

  if (op === 'remove') {
    if (formData.get('confirm') !== 'yes') {
      return { error: 'Potwierdź masowe usunięcie z biblioteki.' }
    }
    operation = { type: 'remove' }
  } else if (op === 'status') {
    const status = String(formData.get('status') ?? '')
    if (!ALBUM_STATUSES.includes(status as AlbumStatus)) {
      return { error: 'Nieznany status.' }
    }
    operation = { type: 'status', status: status as AlbumStatus }
  } else if (op === 'favorite') {
    operation = { type: 'favorite', favorite: formData.get('favorite') === 'true' }
  } else if (op === 'rating') {
    const rating = optionalNumber(formData.get('rating'))
    if (rating === null) {
      return { error: 'Wpisz ocenę od 1.0 do 10.0 albo użyj przycisku „Bez oceny”.' }
    }
    const parsed = ratingSchema.safeParse(rating)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa ocena.' }
    }
    operation = { type: 'rating', rating: parsed.data }
  } else if (op === 'rating_clear') {
    operation = { type: 'rating', rating: null }
  } else {
    return { error: 'Nieznana operacja.' }
  }

  try {
    const updated = await bulkUpdateAlbums(session.name, ids, operation)

    revalidatePath('/library')
    revalidatePath('/played')
    revalidatePath('/unplayed')
    revalidatePath('/roulette')
    revalidatePath('/dashboard')
    revalidatePath('/rankings')
    revalidatePath('/statistics')

    if (operation.type === 'remove') {
      return {
        message: `Usunięto ${updated} albumów z biblioteki. Katalog SONORA bez zmian.`,
      }
    }
    if (operation.type === 'rating') {
      return {
        message:
          updated === 0
            ? 'Żaden zaznaczony album nie miał innej oceny — nic nie zmieniono.'
            : operation.rating === null
              ? `Usunięto ocenę z ${updated} albumów.`
              : `Ustawiono ocenę ${operation.rating.toFixed(1)} dla ${updated} albumów.`,
      }
    }
    return {
      message: updated === 0
        ? 'Żaden zaznaczony album nie miał innego statusu — nic nie zmieniono.'
        : `Zaktualizowano ${updated} albumów.`,
    }
  } catch (error) {
    return { error: toMessage(error) }
  }
}
