'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { ALBUM_STATUSES, createAlbum, listAlbums, type AlbumStatus } from '@/lib/albums'
import { requireSession } from '@/lib/auth'
import {
  getPreferences,
  resetPreferences,
  savePreferences,
  type RouletteFilters,
} from '@/lib/preferences'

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

  const scope = String(formData.get('scope') ?? 'unlistened')
  const genre = String(formData.get('genre') ?? '').trim()
  const artist = String(formData.get('artist') ?? '').trim()
  const yearFrom = Number(String(formData.get('yearFrom') ?? ''))
  const yearTo = Number(String(formData.get('yearTo') ?? ''))

  const filters: RouletteFilters = {
    scope: scope as RouletteFilters['scope'],
    genre: genre || undefined,
    artist: artist || undefined,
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
/* Import                                                              */
/* ------------------------------------------------------------------ */

const importSchema = z.object({
  albums: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        artist: z.string().trim().min(1).max(300),
        year: z.number().int().min(1800).max(2200).nullable().optional(),
        genre: z.string().max(120).nullable().optional(),
        cover_url: z.string().max(1000).nullable().optional(),
        status: z.enum(ALBUM_STATUSES).optional(),
        rating: z.number().min(1).max(10).nullable().optional(),
        is_favorite: z.boolean().optional(),
        review: z.string().max(5000).nullable().optional(),
        notes: z.string().max(5000).nullable().optional(),
        played_count: z.number().int().min(0).optional(),
      }),
    )
    .max(2000),
})

export async function importDataAction(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const session = await requireSession()
  const file = formData.get('file')

  if (!(file instanceof File) || file.size === 0) {
    return { error: 'Wybierz plik JSON z eksportu.' }
  }
  if (file.size > 5_000_000) {
    return { error: 'Plik jest zbyt duży (limit 5 MB).' }
  }

  let payload: unknown
  try {
    payload = JSON.parse(await file.text())
  } catch {
    return { error: 'Plik nie jest poprawnym JSON-em.' }
  }

  const parsed = importSchema.safeParse(payload)
  if (!parsed.success) {
    return {
      error: `Struktura pliku jest nieprawidłowa: ${parsed.error.issues[0]?.path.join('.')} — ${parsed.error.issues[0]?.message}`,
    }
  }

  // Merge by design: existing albums are left untouched, so an import can never
  // silently overwrite ratings or reviews the user wrote by hand.
  const existing = await listAlbums(session.name, { limit: 200 })
  const known = new Set(
    existing.map((album) => `${album.artist.toLowerCase()}::${album.title.toLowerCase()}`),
  )

  let imported = 0
  let skipped = 0

  for (const album of parsed.data.albums) {
    const key = `${album.artist.toLowerCase()}::${album.title.toLowerCase()}`
    if (known.has(key)) {
      skipped += 1
      continue
    }

    try {
      await createAlbum(session.name, {
        title: album.title,
        artist: album.artist,
        year: album.year ?? null,
        genre: album.genre ?? null,
        cover_url: album.cover_url ?? null,
        status: album.status ?? 'want_to_listen',
        rating: album.rating ?? null,
        is_favorite: album.is_favorite ?? false,
        review: album.review ?? null,
        notes: album.notes ?? null,
      })
      known.add(key)
      imported += 1
    } catch {
      skipped += 1
    }
  }

  revalidatePath('/settings')
  revalidatePath('/library')
  revalidatePath('/dashboard')

  return {
    message: `Zaimportowano ${imported} albumów, pominięto ${skipped} (duplikaty lub błędy).`,
  }
}

export async function currentPreferences() {
  const session = await requireSession()
  return getPreferences(session.name)
}
