-- Cache community tags from Last.fm artist.getTopTags per account.
-- The cache is derived metadata, not a source of listening history. Application
-- queries remain account-scoped through the same username RLS policy as history.
create table if not exists public.lastfm_artist_tags (
  username text not null,
  artist_key text not null,
  artist text not null,
  tags jsonb not null default '[]'::jsonb,
  fetched_at timestamptz not null default now(),
  primary key (username, artist_key)
);

create index if not exists lastfm_artist_tags_fetched_idx
  on public.lastfm_artist_tags (fetched_at);
