import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [albums, reviews, history, roulette] = await Promise.all([
    supabase.from('albums').select('id,title,release_year,cover_url,genre,artists(name),created_at').order('created_at', { ascending: false }).limit(50),
    supabase.from('album_reviews').select('album_id,rating,is_favorite,listened_status,updated_at,albums(id,title,release_year,cover_url,artists(name))').eq('user_id', user.id),
    supabase.from('listening_history').select('listened_at,album_id,album_title,artist_name').eq('user_id', user.id).order('listened_at', { ascending: false }).limit(100),
    supabase.from('roulette_history').select('id,selected_at,roulette_mode,albums(id,title,cover_url,artists(name))').eq('user_id', user.id).order('selected_at', { ascending: false }).limit(20),
  ])

  const failed = [albums, reviews, history, roulette].find((result) => result.error)
  if (failed?.error) {
    return NextResponse.json({ error: 'Unable to load your library data.' }, { status: 500 })
  }

  const reviewRows = reviews.data ?? []
  const rated = reviewRows.filter((review) => review.rating !== null)
  const listened = reviewRows.filter((review) => review.listened_status === 'listened').length
  const ratings = rated.map((review) => Number(review.rating)).filter(Number.isFinite)

  return NextResponse.json({
    user: { id: user.id, email: user.email },
    albums: albums.data ?? [],
    reviews: reviewRows,
    history: history.data ?? [],
    roulette: roulette.data ?? [],
    stats: {
      albums: albums.data?.length ?? 0,
      listened,
      rated: rated.length,
      average: ratings.length ? Number((ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length).toFixed(1)) : null,
      favorites: reviewRows.filter((review) => review.is_favorite).length,
    },
  })
}
