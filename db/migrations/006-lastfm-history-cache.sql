-- Migration 006 — cache Last.fm API history snapshots.
--
-- This is an API response cache, not an authoritative local scrobble mirror.
-- Every row is populated directly from user.getRecentTracks and expires after
-- a short TTL in application code. It keeps repeat page loads from paginating
-- the entire Last.fm account history on every request.

create table if not exists public.lastfm_history_cache (
  username text primary key,
  total_scrobbles integer not null default 0,
  fetched_scrobbles integer not null default 0,
  is_complete boolean not null default false,
  scrobbles jsonb not null default '[]'::jsonb,
  fetched_at timestamptz not null default now()
);

create index if not exists lastfm_history_cache_fetched_idx
  on public.lastfm_history_cache (fetched_at);
