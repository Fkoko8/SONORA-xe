import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/database.types'

type AlbumInsert = Database['public']['Tables']['albums']['Insert']
type ReviewInsert = Database['public']['Tables']['album_reviews']['Insert']

export async function getAlbums(options?: { search?: string; limit?: number }) {
  const supabase = await createClient()
  let query = supabase.from('albums').select('*, artists(name)').order('created_at', { ascending: false }).limit(options?.limit ?? 50)
  if (options?.search) query = query.ilike('title', `%${options.search}%`)
  const { data, error } = await query
  if (error) throw error
  return data
}

export async function createAlbum(album: AlbumInsert) {
  const supabase = await createClient()
  const { data, error } = await supabase.from('albums').insert(album).select().single()
  if (error) throw error
  return data
}

export async function getTopRatedAlbums(userId: string, limit = 5) {
  const supabase = await createClient()
  const { data, error } = await supabase.from('album_reviews').select('rating, albums(*)').eq('user_id', userId).not('rating', 'is', null).order('rating', { ascending: false }).limit(limit)
  if (error) throw error
  return data
}

export async function upsertReview(review: ReviewInsert) {
  const supabase = await createClient()
  const { data, error } = await supabase.from('album_reviews').upsert(review, { onConflict: 'user_id,album_id' }).select().single()
  if (error) throw error
  return data
}

export async function getListeningHistory(userId: string, page = 0, pageSize = 25) {
  const supabase = await createClient()
  const from = page * pageSize
  const { data, error, count } = await supabase.from('listening_history').select('*', { count: 'exact' }).eq('user_id', userId).order('listened_at', { ascending: false }).range(from, from + pageSize - 1)
  if (error) throw error
  return { data, count: count ?? 0 }
}

export async function getRouletteHistory(userId: string, limit = 20) {
  const supabase = await createClient()
  const { data, error } = await supabase.from('roulette_history').select('*, albums(*)').eq('user_id', userId).order('selected_at', { ascending: false }).limit(limit)
  if (error) throw error
  return data
}

export const AlbumRepository = { getAll: getAlbums, create: createAlbum }
export const ArtistRepository = { async getAll() { const supabase = await createClient(); const { data, error } = await supabase.from('artists').select('*').order('name'); if (error) throw error; return data } }
export const ReviewRepository = { topRated: getTopRatedAlbums, upsert: upsertReview }
export const ListeningHistoryRepository = { list: getListeningHistory }
export const RouletteRepository = { list: getRouletteHistory }
