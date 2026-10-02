import { RouletteClient } from '@/app/roulette/roulette-client'
import { listGenres } from '@/lib/albums'
import { requireSession } from '@/lib/auth'
import { getPreferences } from '@/lib/preferences'
import { getRecentDraws } from '@/lib/roulette'

export const dynamic = 'force-dynamic'

export default async function RoulettePage() {
  const session = await requireSession()

  const [preferences, history, genres] = await Promise.all([
    getPreferences(session.name),
    getRecentDraws(session.name, 12),
    listGenres(session.name),
  ])

  return (
    <RouletteClient
      username={session.name}
      preferences={preferences}
      history={history}
      genres={genres.map((entry) => entry.genre)}
    />
  )
}
