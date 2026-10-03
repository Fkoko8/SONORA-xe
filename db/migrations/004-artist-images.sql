-- Migration 004 — cache artist artwork, because Last.fm no longer has any.
--
-- `artist.getInfo` and `user.getTopArtists` answer every artist with the same
-- grey stand-in asset (2a96cbd8b46e442fc41c2b86b821562f.png), served with
-- HTTP 200 at every size. Album artwork, by contrast, is real and per-release:
-- Nevermind is e8693de0…, OK Computer is 62d26c6c….
--
-- So an artist's picture is the cover of one of their albums. This table
-- remembers that answer, because resolving it costs a Last.fm request and a
-- page of top artists must not re-ask on every render.
--
-- Additive and idempotent: running it twice is a no-op.
--
-- Apply BEFORE db/schema.sql (which re-applies grants and RLS policies):
--   node scripts/migrate.mjs   -- runs 004 then schema.sql

/* ------------------------------------------------------------------ */
/* The cache                                                           */
/*                                                                     */
/* One row per artist, keyed by the lowercased name so "AC/DC" and    */
/* "ac/dc" share a single lookup. `image_url` is nullable on purpose:  */
/* an artist whose albums have no cover is a real answer, and storing  */
/* it stops every page render from re-fetching a miss forever.          */
/* ------------------------------------------------------------------ */

create table if not exists public.artist_images (
  artist_key text primary key,
  artist text not null,
  image_url text,
  source_album text,
  fetched_at timestamptz not null default now()
);

create index if not exists artist_images_fetched_idx
  on public.artist_images (fetched_at);

/* ------------------------------------------------------------------ */
/* The cache is not user data                                          */
/*                                                                     */
/* Artwork describes the world, not a listener, so there is no         */
/* username to isolate on — the same shape as the catalog: readable    */
/* by anyone with an identity, writable by nobody through the app.      */
/* The resolver in lib/artist-image.ts runs on the owner connection.    */
/* ------------------------------------------------------------------ */

alter table public.artist_images enable row level security;
alter table public.artist_images force row level security;

revoke insert, update, delete, truncate on public.artist_images from sonora_app;
grant select on public.artist_images to sonora_app;

drop policy if exists artist_images_catalog_read on public.artist_images;
create policy artist_images_catalog_read on public.artist_images for select
  using (coalesce(current_setting('app.username', true), '') <> '');