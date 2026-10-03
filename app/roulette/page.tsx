import { RouletteClient } from '@/app/roulette/roulette-client'
import { countRoulettePool } from '@/lib/roulette'
import { listCategories, listGenres } from '@/lib/albums'
import { requireSession } from '@/lib/auth'
import { getPreferences } from '@/lib/preferences'
import { getRecentDraws } from '@/lib/roulette'

export const dynamic = 'force-dynamic'

export default async function RoulettePage() {
  const session = await requireSession()

  const preferences = await getPreferences(session.name)

  const [history, categories, genres] = await Promise.all([
    getRecentDraws(session.name, 12),
    listCategories(session.name),
    listGenres(session.name),
  ])

  // Pool size for the saved filters, so the counter works before any draw.
  const initialPoolSize = await countRoulettePool(
    session.name,
    preferences.rouletteFilters,
  ).catch(() => 0)

  return (
    <RouletteClient
      username={session.name}
      preferences={preferences}
      history={history}
      categories={categories.map((entry) => entry.category)}
      genres={genres.map((entry) => entry.genre)}
      initialPoolSize={initialPoolSize}
    />
  )
}
