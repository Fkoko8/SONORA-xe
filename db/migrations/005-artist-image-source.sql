-- Migration 005 — remember where an artist's picture came from.
--
-- A picture can be a portrait from Deezer or the cover of one of the artist's
-- Last.fm albums, and the two are not interchangeable: a portrait is what the
-- section asks for, an album cover is the consolation prize for an artist
-- Deezer has no photo of. Without the source the cache cannot tell a real
-- portrait from a fallback, and there is no way to upgrade one to the other.
--
-- Additive and idempotent: running it twice is a no-op.
--
-- Apply BEFORE db/schema.sql (which re-applies grants and RLS policies):
--   node scripts/migrate.mjs   -- runs 005 then schema.sql

alter table public.artist_images add column if not exists source text;

-- Existing rows predate the column, so they are album covers by construction:
-- the only thing the resolver could produce before Deezer was in the picture.
update public.artist_images
   set source = 'lastfm-album'
 where source is null;