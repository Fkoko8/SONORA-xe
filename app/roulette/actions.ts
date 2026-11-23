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
  /** Whether the drawn album is already in this user's My Library. */
  inLibrary?: boolean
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
    const { album, poolSize, inLibrary } = await drawAlbum(
      session.name,
      filters,
      preferences.excludeRecent,
    )

    if (!album) {
      // An empty pool is a normal state, not a failure: a category can be part
      // of the roulette before the catalog holds anything for it (Rap is the
      // obvious case). It gets its own wording so the page never looks broken.
      const scopeName = filters.category ?? null
      return {
        error: scopeName
          ? `Pula „${scopeName}” jest jeszcze pusty — katalog SONORA nie ma w niej żadnego albumu. Wybierz inną kategorię albo zasil katalog w Ustawieniach.`
          : 'Żaden album w katalogu nie pasuje do tych filtrów. Zmień zakres lub wyczyść filtry.',
        poolSize: 0,
        drawId: Date.now(),
      }
    }

    revalidatePath('/roulette')
    return {
      album,
      inLibrary,
      poolSize,
      drawId: Date.now(),
      message: inLibrary
        ? `Wylosowano z puli ${poolSize} albumów — masz go już w bibliotece.`
        : `Wylosowano z puli ${poolSize} albumów — nowy dla Ciebie, z katalogu SONORA.`,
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
    if (!album) return { error: 'Ten album nie jest w Twojej bibliotece.' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Nie udało się zapisać.' }
  }

  const updated = await getAlbum(session.name, id)

  revalidatePath('/roulette')
  revalidatePath('/library')
  revalidatePath('/played')
  revalidatePath('/unplayed')
  revalidatePath('/dashboard')
  return { message: 'Oznaczono jako odsłuchane.', album: updated }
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
