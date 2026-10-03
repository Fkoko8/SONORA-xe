'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { requireSession } from '@/lib/auth'
import {
  addAlbumToCollection,
  createCollection,
  deleteCollection,
  getCollection,
  listCollections,
  moveCollectionItem,
  removeAlbumFromCollection,
  renameCollection,
} from '@/lib/collections'

export type CollectionState = { error?: string; message?: string }

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Nazwa kolekcji jest wymagana.')
  .max(120, 'Nazwa może mieć maksymalnie 120 znaków.')

const idSchema = z.string().uuid('Nieprawidłowy identyfikator.')

function toMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Nieoczekiwany błąd.'
}

function isDuplicate(error: unknown) {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505'
}

export async function createCollectionAction(
  _prev: CollectionState,
  formData: FormData,
): Promise<CollectionState> {
  const session = await requireSession()

  const parsed = nameSchema.safeParse(String(formData.get('name') ?? ''))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa nazwa.' }

  try {
    const collection = await createCollection(session.name, parsed.data)
    if (!collection) return { error: 'Nie udało się utworzyć kolekcji.' }

    revalidatePath('/collections')
    return { message: `Utworzono kolekcję „${collection.name}”.` }
  } catch (error) {
    if (isDuplicate(error)) return { error: 'Kolekcja o tej nazwie już istnieje.' }
    return { error: toMessage(error) }
  }
}

export async function renameCollectionAction(
  _prev: CollectionState,
  formData: FormData,
): Promise<CollectionState> {
  const session = await requireSession()

  const id = String(formData.get('id') ?? '')
  const parsed = nameSchema.safeParse(String(formData.get('name') ?? ''))
  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator.' }
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa nazwa.' }

  try {
    const collection = await renameCollection(session.name, id, parsed.data)
    if (!collection) return { error: 'Kolekcja nie istnieje.' }

    revalidatePath('/collections')
    return { message: 'Nazwa zmieniona.' }
  } catch (error) {
    if (isDuplicate(error)) return { error: 'Kolekcja o tej nazwie już istnieje.' }
    return { error: toMessage(error) }
  }
}

export async function deleteCollectionAction(
  _prev: CollectionState,
  formData: FormData,
): Promise<CollectionState> {
  const session = await requireSession()

  const id = String(formData.get('id') ?? '')
  if (!idSchema.safeParse(id).success) return { error: 'Nieprawidłowy identyfikator.' }
  if (formData.get('confirm') !== 'yes') {
    return { error: 'Potwierdź usunięcie kolekcji.' }
  }

  try {
    const removed = await deleteCollection(session.name, id)
    if (!removed) return { error: 'Kolekcja nie istnieje.' }

    revalidatePath('/collections')
    return { message: 'Kolekcja usunięta. Albumy zostają w bibliotece.' }
  } catch (error) {
    return { error: toMessage(error) }
  }
}

export async function addAlbumToCollectionAction(
  _prev: CollectionState,
  formData: FormData,
): Promise<CollectionState> {
  const session = await requireSession()

  const collectionId = String(formData.get('collectionId') ?? '')
  const albumId = String(formData.get('albumId') ?? '')
  if (!idSchema.safeParse(collectionId).success || !idSchema.safeParse(albumId).success) {
    return { error: 'Nieprawidłowy identyfikator.' }
  }

  try {
    const collection = await getCollection(session.name, collectionId)
    if (!collection) return { error: 'Kolekcja nie istnieje.' }

    const added = await addAlbumToCollection(session.name, collectionId, albumId)
    revalidatePath('/collections')

    return added
      ? { message: `Dodano do „${collection.name}”.` }
      : { error: 'Ten album jest już w tej kolekcji.' }
  } catch (error) {
    return { error: toMessage(error) }
  }
}

export async function removeAlbumFromCollectionAction(
  _prev: CollectionState,
  formData: FormData,
): Promise<CollectionState> {
  const session = await requireSession()

  const itemId = String(formData.get('itemId') ?? '')
  if (!idSchema.safeParse(itemId).success) return { error: 'Nieprawidłowy identyfikator.' }

  try {
    const removed = await removeAlbumFromCollection(session.name, itemId)
    if (!removed) return { error: 'Nie znaleziono tego albumu w kolekcji.' }

    revalidatePath('/collections')
    return { message: 'Usunięto z kolekcji.' }
  } catch (error) {
    return { error: toMessage(error) }
  }
}

export async function moveCollectionItemAction(
  _prev: CollectionState,
  formData: FormData,
): Promise<CollectionState> {
  const session = await requireSession()

  const itemId = String(formData.get('itemId') ?? '')
  const direction = formData.get('direction') === 'up' ? 'up' : 'down'
  if (!idSchema.safeParse(itemId).success) return { error: 'Nieprawidłowy identyfikator.' }

  try {
    const moved = await moveCollectionItem(session.name, itemId, direction)
    if (!moved) return { message: 'Album jest już na skraju listy.' }

    revalidatePath('/collections')
    return { message: 'Kolejność zaktualizowana.' }
  } catch (error) {
    return { error: toMessage(error) }
  }
}

/** Counts for the collections index — used for the empty-state copy. */
export async function collectionCount() {
  const session = await requireSession()
  const collections = await listCollections(session.name)
  return collections.length
}
