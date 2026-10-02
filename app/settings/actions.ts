'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { ALBUM_STATUSES, createAlbum, listAlbums, type AlbumStatus } from '@/lib/albums'
import { requireSession } from '@/lib/auth'
import {
  getPreferences,
  resetPreferences,
  ROULETTE_SCOPES,
  savePreferences,
  type RouletteFilters,
  type RouletteScope,
} from '@/lib/preferences'
import { resolveCredentials } from '@/lib/app-settings'
import { seedRockCatalogue } from '@/lib/rock-catalogue'
import { MATCH_BATCH_SIZE, matchAlbumsWithLastfm } from '@/lib/album-match'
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
  const yearFrom = Number(String(formData.get('yearFrom') ?? ''))
  const yearTo = Number(String(formData.get('yearTo') ?? ''))

  const filters: RouletteFilters = {
    scope: (ROULETTE_SCOPES as readonly string[]).includes(scopeRaw)
      ? (scopeRaw as RouletteScope)
      : 'unlistened',
    category: category || undefined,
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
/* Roulette catalogue                                                  */
/* ------------------------------------------------------------------ */

/**
 * Fills the library with the bundled catalogue. It is applied to the signed-in
 * Last.fm identity only — album rows are private, so this never touches another
 * account — and re-running it is safe.
 */
export async function seedCatalogueAction(
  _prev: SettingsState,
  _formData: FormData,
): Promise<SettingsState> {
  const session = await requireSession()

  try {
    const { added, existing } = await seedRockCatalogue(session.name)
    revalidatePath('/settings')
    revalidatePath('/library')
    revalidatePath('/roulette')
    revalidatePath('/dashboard')

    return {
      message:
        added > 0
          ? `Dodano ${added} albumów do puli „Rock”${existing > 0 ? ` (${existing} było już w bibliotece)` : ''}.`
          : `Katalog był już w bibliotece — ${existing} albumów bez zmian.`,
    }
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Nie udało się dodać katalogu.',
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
        category: album.category ?? null,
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

export async function currentPreferences() {
  const session = await requireSession()
  return getPreferences(session.name)
}
