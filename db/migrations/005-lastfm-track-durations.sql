-- Migration 005 — cache Last.fm track durations, not scrobble history.
--
-- Statistics now read scrobbles directly from Last.fm. This table stores only
-- metadata returned by Last.fm album.getInfo / track.getInfo so that page
-- renders do not need to make one API request per unique recording.

create table if not exists public.lastfm_track_durations (
  username text not null,
  artist_key text not null,
  album_key text not null default '',
  track_key text not null,
  artist text not null,
  album text,
  track text not null,
  duration_ms integer,
  source text not null default 'lastfm-album-info',
  checked_at timestamptz not null default now(),
  primary key (username, artist_key, album_key, track_key)
);

create index if not exists lastfm_track_durations_user_idx
  on public.lastfm_track_durations (username);
