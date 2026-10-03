'use server'

import { revalidatePath } from 'next/cache'

import { getAlbum, setAlbumStatus, type Album } from '@/lib/albums'
import { requireSession } from '@/lib/auth'
import { getPreferences, savePreferences, ROULETTE_SCOPES, type RouletteFilters } from '@/lib/preferences'
import { clearDrawHistory, countRoulettePool, drawAlbum, getRecentDraws } from '@/lib/roulette'

export type RouletteState = {
  error?: string
  message?: string
  album?: Album | null
  poolSize?: number
  /** Bumped on every draw so the client can retrigger its animation. */
  drawId?: number
}

function parseFilters(formData: FormData): RouletteFilters {
  const scopeRaw = String(formData.get('scope') ?? 'unlistened')
  const scope = (ROULETTE_SCOPES as readonly string[]).includes(scopeRaw)
    ? (scopeRaw as RouletteFilters['scope'])
    : 'unlistened'

  const number = (key: string) => {
    const raw = String(formData.get(key) ?? '').trim()
    if (!raw) return undefined
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : undefined
  }

  const text = (key: string) => {
    const raw = String(formData.get(key) ?? '').trim()
    return raw === '' ? undefined : raw
  }

  return {
    scope,
    category: text('category'),
    artist: text('artist'),
    genre: text('genre'),
    yearFrom: number('yearFrom'),
    yearTo: number('yearTo'),
  }
}

export async function drawAction(
  _prev: RouletteState,
  formData: FormData,
): Promise<RouletteState> {
  const session = await requireSession()
  const filters = parseFilters(formData)

  // Optional "save as my default filters" checkbox on the roulette form.
  if (formData.get('persist') === 'on') {
    await savePreferences(session.name, { rouletteFilters: filters })
  }

  const preferences = await getPreferences(session.name)

  try {
    const { album, poolSize } = await drawAlbum(
      session.name,
      filters,
      preferences.excludeRecent,
    )

    if (!album) {
      return {
        error: 'Brak albumów spełniających te kryteria. Zmień filtry lub dodaj albumy do biblioteki.',
        poolSize: 0,
        drawId: Date.now(),
      }
    }

    revalidatePath('/roulette')
    return {
      album,
      poolSize,
      drawId: Date.now(),
      message: `Wylosowano z puli ${poolSize} albumów.`,
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Losowanie nie powiodło się.' }
  }
}

export async function markListenedAction(
  _prev: RouletteState,
  formData: FormData,
): Promise<RouletteState> {
  const session = await requireSession()
  const id = String(formData.get('id') ?? '')
  if (!id) return { error: 'Brak identyfikatora albumu.' }

  try {
    const album = await setAlbumStatus(session.name, id, 'listened')
    if (!album) return { error: 'Album nie istnieje.' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Nie udało się zapisać.' }
  }

  const updated = await getAlbum(session.name, id)

  revalidatePath('/roulette')
  revalidatePath('/library')
  revalidatePath('/dashboard')
  return { message: 'Oznaczono jako przesłuchany.', album: updated }
}

export async function clearHistoryAction(): Promise<void> {
  const session = await requireSession()
  await clearDrawHistory(session.name)
  revalidatePath('/roulette')
}

export async function saveFiltersAction(
  _prev: RouletteState,
  formData: FormData,
): Promise<RouletteState> {
  const session = await requireSession()
  const filters = parseFilters(formData)
  const excludeRecent = Number(String(formData.get('excludeRecent') ?? '5'))

  await savePreferences(session.name, {
    rouletteFilters: filters,
    excludeRecent: Number.isFinite(excludeRecent) ? Math.min(Math.max(excludeRecent, 0), 50) : 5,
  })

  revalidatePath('/roulette')
  revalidatePath('/settings')
  return { message: 'Zapisano preferencje ruletki.' }
}

/** Pool size for the *saved* filters — shown before the first draw. */
export async function poolPreviewAction(filters: RouletteFilters): Promise<number> {
  const session = await requireSession()
  return countRoulettePool(session.name, filters)
}
