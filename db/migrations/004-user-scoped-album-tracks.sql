-- Migration 004 — make album tracklists genuinely user-scoped.
--
-- album_tracks has a username column and RLS, but the original unique key
-- (album_id, position) accidentally allowed only one user's copy of a tracklist.
-- This migration changes the key to (username, album_id, position), matching
-- the table's ownership model and allowing each user to refresh independently.

alter table public.album_tracks
  drop constraint if exists album_tracks_album_id_position_key;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.album_tracks'::regclass
      and conname = 'album_tracks_username_album_position_key'
  ) then
    alter table public.album_tracks
      add constraint album_tracks_username_album_position_key
      unique (username, album_id, position);
  end if;
end
$$;

create index if not exists album_tracks_username_album_idx
  on public.album_tracks (username, album_id);
