export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type Row<T> = { Row: T; Insert: Partial<T>; Update: Partial<T> }

export type Database = {
  public: {
    Tables: {
      artists: Row<{ id: string; name: string; normalized_name: string; image_url: string | null; biography: string | null; created_at: string }>
      albums: Row<{ id: string; artist_id: string; title: string; normalized_title: string; release_year: number | null; cover_url: string | null; genre: string | null; subgenres: string[]; label: string | null; track_count: number | null; duration_seconds: number | null; description: string | null; created_at: string }>
      tracks: Row<{ id: string; album_id: string; title: string; track_number: number; duration_seconds: number | null }>
      album_reviews: Row<{ id: string; user_id: string; album_id: string; rating: number | null; review: string | null; is_favorite: boolean; listened_status: 'unheard' | 'listened' | 'in_progress'; listened_at: string | null; created_at: string; updated_at: string }>
      listening_history: Row<{ id: string; user_id: string; album_id: string | null; track_title: string | null; artist_name: string | null; album_title: string | null; listened_at: string; source: 'manual' | 'lastfm'; external_id: string | null; created_at: string }>
      roulette_history: Row<{ id: string; user_id: string; album_id: string; selected_at: string; roulette_mode: string }>
      user_settings: Row<{ id: string; user_id: string; preferences: Json; created_at: string; updated_at: string }>
      lastfm_connections: Row<{ id: string; user_id: string; username: string; session_key: string; profile_image_url: string | null; connected_at: string; last_synced_at: string | null; sync_cursor: string | null }>
      sync_logs: Row<{ id: string; user_id: string; provider: string; status: 'running' | 'success' | 'error'; imported_count: number; error_message: string | null; started_at: string; finished_at: string | null }>
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
