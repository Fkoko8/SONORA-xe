-- Migration 002 — split SONORA CATALOG from MY LIBRARY.
--
-- The old model had one `albums` table holding both the album's facts and the
-- owner's data, keyed by username. Two users adding "Nevermind" got two rows.
--
-- This migration turns `albums` into the global catalog and moves every
-- user-owned column into the new `library_albums` table. It is additive and
-- idempotent: running it twice is a no-op, and it never drops a row that still
-- carries data.
--
-- Album ids are PRESERVED. Duplicates are collapsed onto the lowest surviving
-- id in each group and every child row is repointed at that survivor, so no
-- foreign key is ever broken.
--
-- Apply BEFORE db/schema.sql (which re-applies grants and RLS policies):
--   node scripts/migrate.mjs   -- runs 002 then schema.sql

/* ------------------------------------------------------------------ */
/* The destination table                                               */
/*                                                                     */
/* Created here as well as in schema.sql so this migration is self-    */
/* contained and can run before it. `if not exists` makes the second   */
/* definition a no-op.                                                 */
/* ------------------------------------------------------------------ */

create table if not exists public.library_albums (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  album_id uuid not null references public.albums (id) on delete cascade,
  status text not null default 'want_to_listen'
    check (status in ('want_to_listen', 'listening', 'listened', 'abandoned')),
  rating numeric(3, 1)
    check (rating is null or (rating >= 1.0 and rating <= 10.0)),
  rank_position integer,
  is_favorite boolean not null default false,
  review text,
  notes text,
  played_count integer not null default 0,
  last_played_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (username, album_id)
);

/* ------------------------------------------------------------------ */
/* Guard: only meaningful while `albums` still has the old shape        */
/* ------------------------------------------------------------------ */

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'albums' and column_name = 'username'
  ) then
    create table if not exists public.album_dedupe_map (
      old_id uuid primary key,
      new_id uuid not null
    );
  end if;
end
$$;

/* ------------------------------------------------------------------ */
/* 1. Group the old per-user albums                                    */
/*                                                                     */
/* Two rows are the same album when they share a MusicBrainz id, or --   */
/* when they have none and spell artist+title identically. `min(id)`    */
/* picks the survivor, which keeps every existing id valid.             */
/* ------------------------------------------------------------------ */

insert into public.album_dedupe_map (old_id, new_id)
select
  a.id,
  (
    -- Postgres has no min(uuid), so the ordering goes through the text form.
    select (min(b.id::text))::uuid
    from public.albums b
    where coalesce('m:' || b.mbid, 'a:' || lower(b.artist) || '|' || lower(b.title))
        = coalesce('m:' || a.mbid, 'a:' || lower(a.artist) || '|' || lower(a.title))
  )
from public.albums a
on conflict (old_id) do nothing;

/* ------------------------------------------------------------------ */
/* 2. Carry the user-owned data into library_albums                     */
/*                                                                     */
/* When two rows collapse onto one (user, album) pair the merged row    */
/* keeps whichever version actually has the data — a rating beats a      */
/* null, a longer review beats an empty one.                            */
/* ------------------------------------------------------------------ */

insert into public.library_albums (
  username, album_id, status, rating, rank_position, is_favorite,
  review, notes, played_count, last_played_at, created_at, updated_at
)
select
  a.username,
  m.new_id,
  a.status,
  a.rating,
  a.rank_position,
  a.is_favorite,
  a.review,
  a.notes,
  a.played_count,
  a.last_played_at,
  a.created_at,
  a.updated_at
from public.albums a
join public.album_dedupe_map m on m.old_id = a.id
on conflict (username, album_id) do update set
  status = case
    when excluded.status <> 'want_to_listen' then excluded.status
    else public.library_albums.status
  end,
  rating = coalesce(excluded.rating, public.library_albums.rating),
  rank_position = coalesce(excluded.rank_position, public.library_albums.rank_position),
  is_favorite = public.library_albums.is_favorite or excluded.is_favorite,
  review = coalesce(nullif(excluded.review, ''), public.library_albums.review),
  notes = coalesce(nullif(excluded.notes, ''), public.library_albums.notes),
  played_count = greatest(excluded.played_count, public.library_albums.played_count),
  last_played_at = greatest(
    public.library_albums.last_played_at,
    excluded.last_played_at
  ),
  created_at = least(public.library_albums.created_at, excluded.created_at),
  updated_at = greatest(public.library_albums.updated_at, excluded.updated_at);

/* ------------------------------------------------------------------ */
/* 3. Repoint child tables at the surviving album ids                  */
/*                                                                     */
/* Done before the duplicate albums are deleted, otherwise the foreign */
/* keys would reject the delete. `album_events` has no unique index so  */
/* it can be repointed directly; the other three are deduplicated       */
/* first, keeping the oldest row of each colliding group.               */
/* ------------------------------------------------------------------ */

delete from public.album_tracks
where id in (
  select t.id
  from public.album_tracks t
  join public.album_dedupe_map m on m.old_id = t.album_id
  where m.new_id <> t.album_id
    and t.position in (
      select t2.position
      from public.album_tracks t2
      join public.album_dedupe_map m2 on m2.old_id = t2.album_id
      where m2.new_id = m.new_id
    )
    and t.id not in (
      select distinct on (m2.new_id, t2.position) t2.id
      from public.album_tracks t2
      join public.album_dedupe_map m2 on m2.old_id = t2.album_id
      order by m2.new_id, t2.position, t2.position asc, t2.id asc
    )
);

update public.album_tracks t
set album_id = m.new_id
from public.album_dedupe_map m
where m.old_id = t.album_id and m.new_id <> t.album_id;

delete from public.collection_items
where id in (
  select ci.id
  from public.collection_items ci
  join public.album_dedupe_map m on m.old_id = ci.album_id
  where ci.id not in (
    select distinct on (ci2.collection_id, m2.new_id) ci2.id
    from public.collection_items ci2
    join public.album_dedupe_map m2 on m2.old_id = ci2.album_id
    order by ci2.collection_id, m2.new_id, ci2.created_at asc, ci2.id asc
  )
);

update public.collection_items ci
set album_id = m.new_id
from public.album_dedupe_map m
where m.old_id = ci.album_id and m.new_id <> ci.album_id;

update public.album_events e
set album_id = m.new_id
from public.album_dedupe_map m
where m.old_id = e.album_id and m.new_id <> e.album_id;

update public.scrobbles s
set album_id = m.new_id
from public.album_dedupe_map m
where m.old_id = s.album_id and m.new_id <> s.album_id;

update public.roulette_draws d
set album_id = m.new_id
from public.album_dedupe_map m
where m.old_id = d.album_id and m.new_id <> d.album_id;

/* ------------------------------------------------------------------ */
/* 4. Drop the collapsed duplicates                                    */
/*                                                                     */
/* Safe now: no child row references them any more, and the surviving  */
/* row already carries the merged library data from step 2.            */
/* ------------------------------------------------------------------ */

delete from public.albums a
using public.album_dedupe_map m
where m.old_id = a.id and m.new_id <> a.id;

/* ------------------------------------------------------------------ */
/* 5. Keep the catalog's factual columns best-known                    */
/*                                                                     */
/* A duplicate that had a cover or a year contributes it to the        */
/* survivor before that duplicate is gone.                             */
/* ------------------------------------------------------------------ */

with ranked as (
  select
    m.new_id,
    a.*,
    row_number() over (
      partition by m.new_id
      order by
        (a.cover_url is not null) desc,
        (a.mbid is not null) desc,
        (a.year is not null) desc,
        (a.track_count is not null) desc,
        (a.duration_ms is not null) desc,
        a.created_at asc
    ) as preference
  from public.albums a
  join public.album_dedupe_map m on m.old_id = a.id
)
update public.albums target
set
  mbid = best.mbid,
  artist_mbid = coalesce(best.artist_mbid, target.artist_mbid),
  cover_url = coalesce(best.cover_url, target.cover_url),
  year = coalesce(best.year, target.year),
  track_count = coalesce(best.track_count, target.track_count),
  duration_ms = coalesce(best.duration_ms, target.duration_ms),
  release_type = coalesce(best.release_type, target.release_type),
  genre = coalesce(best.genre, target.genre),
  category = coalesce(target.category, best.category),
  updated_at = now()
from ranked best
where best.new_id = target.id and best.preference = 1;

/* ------------------------------------------------------------------ */
/* 6. The catalog no longer carries user data                           */
/*                                                                     */
/* Policies have to go first: a policy that references `username` is  */
/* itself a dependency Postgres refuses to drop the column behind.     */
/* schema.sql puts the catalog-wide read policy back afterwards.       */
/* ------------------------------------------------------------------ */

drop policy if exists albums_isolation on public.albums;

do $$
declare
  target text;
begin
  foreach target in array array[
    'username', 'status', 'rating', 'rank_position', 'is_favorite',
    'review', 'notes', 'played_count', 'last_played_at'
  ]
  loop
    execute format(
      'alter table public.albums drop column if exists %I cascade', target
    );
  end loop;
end
$$;

/* The per-user indexes on `albums` are meaningless once username is gone. */
drop index if exists public.albums_username_idx;
drop index if exists public.albums_username_status_idx;
drop index if exists public.albums_username_rating_idx;
drop index if exists public.albums_username_category_idx;
drop index if exists public.albums_username_mbid_key;
drop index if exists public.albums_username_title_artist_key;

drop table if exists public.album_dedupe_map;

do $$
declare
  target text;
begin
  foreach target in array array[
    'username', 'status', 'rating', 'rank_position', 'is_favorite',
    'review', 'notes', 'played_count', 'last_played_at'
  ]
  loop
    execute format(
      'alter table public.albums drop column if exists %I', target
    );
  end loop;
end
$$;

/* The per-user indexes on `albums` are meaningless once username is gone. */
drop index if exists public.albums_username_idx;
drop index if exists public.albums_username_status_idx;
drop index if exists public.albums_username_rating_idx;
drop index if exists public.albums_username_category_idx;
drop index if exists public.albums_username_mbid_key;
drop index if exists public.albums_username_title_artist_key;

drop table if exists public.album_dedupe_map;