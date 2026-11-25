-- Persist a backwards pagination cursor for the local Last.fm mirror.
-- Create the base table here as migrations run before db/schema.sql on a fresh
-- installation. Existing tables are upgraded without losing sync state.
create table if not exists public.sync_state (
  username text primary key,
  last_synced_at timestamptz,
  last_scrobble_uts bigint,
  total_playcount integer,
  last_error text,
  updated_at timestamptz not null default now()
);

alter table public.sync_state
  add column if not exists history_cursor_uts bigint;

alter table public.sync_state
  add column if not exists history_complete boolean not null default false;
