-- SONORA schema — three logical levels that must never be merged:
--
--   1. LAST.FM        listening data, mirrored per Last.fm username
--   2. SONORA CATALOG every album the app knows about (table: albums)
--   3. MY LIBRARY     which catalog albums *this* user owns (library_albums)
--
-- `albums` is the catalog. It has no user data: a rating, review or favourite
-- belongs to a person, not to the album, so those columns live in
-- `library_albums` which is keyed by (username, album_id). Adding an album to
-- My Library is an assignment, never a copy, and removing it from My Library
-- never deletes the catalog row.
--
-- Run with the *owner* connection string (the one Neon gives you by default).

create extension if not exists pgcrypto;

/* ------------------------------------------------------------------ */
/* SONORA CATALOG — global album records                               */
/*                                                                     */
/* Read-only from the application: every authenticated user sees the   */
/* whole catalog, and only the catalog import (scripts/) may write to   */
/* it. There is no INSERT/UPDATE/DELETE policy for sonora_app, so the   */
/* pool cannot be polluted by a user from inside the app.               */
/* ------------------------------------------------------------------ */

create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  mbid text,
  artist_mbid text,
  title text not null,
  artist text not null,
  year integer,
  -- `category` is the roulette draw pool ("Rock", "Rap"). `genre` is a
  -- descriptive tag ("Grunge", "Hip-Hop") and is never a pool of its own.
  category text,
  genre text,
  cover_url text,
  release_type text,
  track_count integer,
  duration_ms bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.albums add column if not exists category text;
alter table public.albums add column if not exists genre text;

-- The catalog is global, so identity is the album itself: one MusicBrainz
-- release group, and one artist+title spelling. Two users adding "Nevermind"
-- get the same row.
create unique index if not exists albums_mbid_uidx
  on public.albums (mbid)
  where mbid is not null;

create unique index if not exists albums_artist_title_uidx
  on public.albums (lower(artist), lower(title));

create index if not exists albums_category_idx on public.albums (category);
create index if not exists albums_genre_idx on public.albums (genre);
create index if not exists albums_artist_idx on public.albums (lower(artist));

-- Artist artwork lives beside the catalog, not with a listener: Last.fm has
-- no artist photos left, so a picture is the cover of one of the artist's
-- albums and the answer is worth keeping between renders. Keyed by the
-- lowercased name, with a nullable url because "this artist has no cover
-- anywhere" is an answer too.
create table if not exists public.artist_images (
  artist_key text primary key,
  artist text not null,
  image_url text,
  source_album text,
  -- 'deezer' for a portrait, 'lastfm-album' for the cover of one of the
  -- artist's albums. They are not interchangeable, and a portrait is what a
  -- section asking for an artist actually wants.
  source text,
  fetched_at timestamptz not null default now()
);

create index if not exists artist_images_fetched_idx
  on public.artist_images (fetched_at);

/* ------------------------------------------------------------------ */
/* MY LIBRARY — per-user membership and all user-owned data            */
/* ------------------------------------------------------------------ */

create table if not exists public.library_albums (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  album_id uuid not null references public.albums (id) on delete cascade,
  status text not null default 'want_to_listen'
    check (status in ('want_to_listen', 'listening', 'listened', 'abandoned')),
  status_manually_set boolean not null default false,
  rating numeric(3, 1)
    check (rating is null or (rating >= 1.0 and rating <= 10.0)),
  -- manual ordering is deliberately independent from the numeric rating
  rank_position integer,
  is_favorite boolean not null default false,
  review text,
  notes text,
  played_count integer not null default 0,
  last_played_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- one row per (user, album): adding the same album twice is a no-op
  unique (username, album_id)
);

alter table public.library_albums
  add column if not exists status_manually_set boolean not null default false;

create index if not exists library_albums_username_idx on public.library_albums (username);
create index if not exists library_albums_username_status_idx on public.library_albums (username, status);
create index if not exists library_albums_username_rating_idx on public.library_albums (username, rating desc nulls last);
create index if not exists library_albums_album_idx on public.library_albums (album_id);

create table if not exists public.album_tracks (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  album_id uuid not null references public.albums (id) on delete cascade,
  position integer not null,
  title text not null,
  duration_ms integer,
  play_count integer not null default 0,
  constraint album_tracks_username_album_position_key
    unique (username, album_id, position)
);

create index if not exists album_tracks_album_idx on public.album_tracks (album_id);
create index if not exists album_tracks_username_album_idx
  on public.album_tracks (username, album_id);

/* ------------------------------------------------------------------ */
/* Last.fm scrobbles (mirror, deduplicated)                            */
/* ------------------------------------------------------------------ */

create table if not exists public.scrobbles (
  id bigserial primary key,
  username text not null,
  uts bigint not null,
  artist text not null,
  album text,
  track text not null,
  album_id uuid references public.albums (id) on delete set null,
  created_at timestamptz not null default now(),
  -- ten sam użytkownik nie może mieć dwóch identycznych scrobble'i w tej samej sekundzie
  unique (username, uts, artist, track)
);

create index if not exists scrobbles_username_uts_idx on public.scrobbles (username, uts desc);
create index if not exists scrobbles_album_idx on public.scrobbles (album_id);

/* ------------------------------------------------------------------ */
/* Last.fm track metadata cache (not a scrobble mirror)                */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/* Last.fm API history cache — derived from the live external source    */
/* ------------------------------------------------------------------ */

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


/* ------------------------------------------------------------------ */
/* Last.fm artist tag cache — community metadata weighted by scrobbles */
/* ------------------------------------------------------------------ */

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

create table if not exists public.sync_state (
  username text primary key,
  last_synced_at timestamptz,
  last_scrobble_uts bigint,
  total_playcount integer,
  history_cursor_uts bigint,
  history_complete boolean not null default false,
  last_error text,
  updated_at timestamptz not null default now()
);

alter table public.sync_state
  add column if not exists history_cursor_uts bigint;

alter table public.sync_state
  add column if not exists history_complete boolean not null default false;

/* ------------------------------------------------------------------ */
/* Roulette                                                            */
/* ------------------------------------------------------------------ */

create table if not exists public.roulette_draws (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  album_id uuid not null references public.albums (id) on delete cascade,
  filters jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists roulette_draws_username_idx
  on public.roulette_draws (username, created_at desc);

create table if not exists public.preferences (
  username text primary key,
  roulette_filters jsonb not null default '{}'::jsonb,
  exclude_recent integer not null default 5,
  default_status text not null default 'want_to_listen',
  updated_at timestamptz not null default now()
);

/* ------------------------------------------------------------------ */
/* Album events — listening journey & change history                   */
/*                                                                     */
/* Every user decision (rating, status, favourite, review, notes) is   */
/* appended here with its previous value, so the journey page can show */
/* a real timeline instead of reconstructing one from `updated_at`.     */
/* ------------------------------------------------------------------ */

create table if not exists public.album_events (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  album_id uuid not null references public.albums (id) on delete cascade,
  kind text not null
    check (kind in ('created', 'removed', 'rating', 'status', 'favorite', 'review', 'notes')),
  old_value text,
  new_value text,
  created_at timestamptz not null default now()
);

create index if not exists album_events_username_idx
  on public.album_events (username, created_at desc);
create index if not exists album_events_album_idx
  on public.album_events (album_id, created_at desc);

/* ------------------------------------------------------------------ */
/* Collections (custom lists)                                          */
/* ------------------------------------------------------------------ */

create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  name text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists collections_username_name_key
  on public.collections (username, lower(name));

create table if not exists public.collection_items (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  collection_id uuid not null references public.collections (id) on delete cascade,
  album_id uuid not null references public.albums (id) on delete cascade,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (collection_id, album_id)
);

create index if not exists collection_items_collection_idx
  on public.collection_items (collection_id, position asc);

/* ------------------------------------------------------------------ */
/* Sync history                                                        */
/* ------------------------------------------------------------------ */

create table if not exists public.sync_history (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  inserted integer not null default 0,
  error text,
  created_at timestamptz not null default now()
);

create index if not exists sync_history_username_idx
  on public.sync_history (username, created_at desc);

/* ------------------------------------------------------------------ */
/* Local accounts                                                      */
/* ------------------------------------------------------------------ */

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  -- `login` keeps the casing the user typed, `login_key` is what is compared.
  login text not null,
  login_key text not null,
  -- scrypt digest, never the password itself.
  password_hash text not null,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create unique index if not exists accounts_login_key_uidx on public.accounts (login_key);

create table if not exists public.lastfm_links (
  account_id uuid primary key references public.accounts (id) on delete cascade,
  lastfm_username text not null,
  lastfm_username_key text not null,
  -- Encrypted with AES-256-GCM under a key derived from SESSION_SECRET.
  session_key_encrypted text,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists lastfm_links_username_key_uidx
  on public.lastfm_links (lastfm_username_key);

create table if not exists public.local_sessions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create unique index if not exists local_sessions_token_uidx on public.local_sessions (token_hash);
create index if not exists local_sessions_account_idx on public.local_sessions (account_id);
create index if not exists local_sessions_expiry_idx on public.local_sessions (expires_at);

/* ------------------------------------------------------------------ */
/* Instance profile                                                    */
/* ------------------------------------------------------------------ */

create table if not exists public.app_settings (
  id text primary key default 'lastfm',
  api_key text,
  api_secret_encrypted text,
  updated_at timestamptz not null default now(),
  updated_by text
);

/* ------------------------------------------------------------------ */
/* ROLES                                                               */
/*                                                                     */
/* Neon's default role has `rolbypassrls`, so Postgres silently ignores */
/* every policy for it. `sonora_app` is a NOLOGIN role without         */
/* BYPASSRLS; every transaction does:                                  */
/*   set local role sonora_app;                                        */
/*   select set_config('app.username', <lastfm username>, true);       */
/* A statement that forgets set_config sees nothing, so isolation      */
/* fails closed instead of open.                                       */
/* ------------------------------------------------------------------ */

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'sonora_app') then
    create role sonora_app
      nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
end
$$;

do $$
begin
  execute format('grant sonora_app to %I', current_user);
end
$$;

grant usage on schema public to sonora_app;

-- The catalog is readable by anyone who has an identity, and writable by
-- nobody through the app. The importer runs as the owner instead.
--
-- The revoke is not redundant: before the catalog split `albums` was a per-user
-- table, so the app role was granted full CRUD on it. Those grants survive the
-- table's rewrite, and while the missing write policy is what actually blocks
-- an insert, a table that *looks* writable to the app role is one stray policy
-- away from a catalog any user could edit.
revoke insert, update, delete, truncate on public.albums from sonora_app;
grant select on public.albums to sonora_app;

-- Same rule for the artwork cache: read-only for the app, written only by the
-- resolver running on the owner connection.
revoke insert, update, delete, truncate on public.artist_images from sonora_app;
grant select on public.artist_images to sonora_app;

-- Per-user tables keep full CRUD, scoped by the username policy below.
grant select, insert, update, delete on public.library_albums to sonora_app;
grant select, insert, update, delete on public.album_tracks to sonora_app;
grant select, insert, update, delete on public.scrobbles to sonora_app;
grant select, insert, update, delete on public.sync_state to sonora_app;
grant select, insert, update, delete on public.roulette_draws to sonora_app;
grant select, insert, update, delete on public.preferences to sonora_app;
grant select, insert, update, delete on public.app_settings to sonora_app;
grant select, update, delete on public.accounts to sonora_app;
grant select, insert, update, delete on public.lastfm_links to sonora_app;
grant update on public.local_sessions to sonora_app;
grant select, insert, update, delete on public.local_sessions to sonora_app;
grant usage, select on all sequences in schema public to sonora_app;
grant execute on all functions in schema public to sonora_app;

do $$
declare
  target text;
begin
  foreach target in array array[
    'library_albums', 'album_tracks', 'scrobbles', 'lastfm_track_durations',
    'lastfm_history_cache', 'lastfm_artist_tags', 'sync_state', 'roulette_draws', 'preferences',
    'album_events', 'collections', 'collection_items', 'sync_history'
  ]
  loop
    execute format('alter table public.%I enable row level security', target);
    execute format('alter table public.%I force row level security', target);
    execute format('grant select, insert, update, delete on public.%I to sonora_app', target);
    execute format('drop policy if exists %I on public.%I', target || '_isolation', target);
    execute format(
      'create policy %I on public.%I for all '
      'using (username = current_setting(''app.username'', true)) '
      'with check (username = current_setting(''app.username'', true))',
      target || '_isolation',
      target
    );
  end loop;
end
$$;

/* ------------------------------------------------------------------ */
/* Catalog RLS                                                         */
/*                                                                     */
/* The catalog has no username, so the per-user isolation policy does  */
/* not apply. It is still locked: only a statement that published a     */
/* non-empty identity may read it, and there is no write policy at      */
/* all, so sonora_app cannot insert into the pool.                      */
/* ------------------------------------------------------------------ */

alter table public.albums enable row level security;
alter table public.albums force row level security;

drop policy if exists albums_catalog_read on public.albums;
create policy albums_catalog_read on public.albums for select
  using (coalesce(current_setting('app.username', true), '') <> '');

alter table public.artist_images enable row level security;
alter table public.artist_images force row level security;

drop policy if exists artist_images_catalog_read on public.artist_images;
create policy artist_images_catalog_read on public.artist_images for select
  using (coalesce(current_setting('app.username', true), '') <> '');

/* Shared Last.fm API credentials are readable by authenticated server-side
 * flows, but only the account that claimed them may mutate them. The reserved
 * instance identity can read credentials for OAuth, never write them. */
alter table public.app_settings enable row level security;
alter table public.app_settings force row level security;

drop policy if exists app_settings_authenticated on public.app_settings;
drop policy if exists app_settings_read_authenticated on public.app_settings;
drop policy if exists app_settings_insert_owner on public.app_settings;
drop policy if exists app_settings_update_owner on public.app_settings;
drop policy if exists app_settings_delete_owner on public.app_settings;
create policy app_settings_read_authenticated on public.app_settings for select
  using (coalesce(current_setting('app.username', true), '') <> '');
create policy app_settings_insert_owner on public.app_settings for insert
  with check (updated_by = current_setting('app.username', true));
create policy app_settings_update_owner on public.app_settings for update
  using (updated_by is null or updated_by = current_setting('app.username', true))
  with check (updated_by = current_setting('app.username', true));
create policy app_settings_delete_owner on public.app_settings for delete
  using (updated_by = current_setting('app.username', true));

/* ------------------------------------------------------------------ */
/* Local account policies                                              */
/* ------------------------------------------------------------------ */

/*
 * `accounts` is deliberately NOT `force row level security`: signing up and
 * signing in both happen before the caller knows their own id, and the two
 * SECURITY DEFINER functions below are what the app calls then.
 */
alter table public.accounts enable row level security;

drop policy if exists accounts_self on public.accounts;
create policy accounts_self on public.accounts
  for select using (id::text = coalesce(current_setting('app.account_id', true), ''));

drop policy if exists accounts_update_self on public.accounts;
create policy accounts_update_self on public.accounts
  for update using (id::text = coalesce(current_setting('app.account_id', true), ''))
  with check (id::text = coalesce(current_setting('app.account_id', true), ''));

drop policy if exists accounts_delete_self on public.accounts;
create policy accounts_delete_self on public.accounts
  for delete using (id::text = coalesce(current_setting('app.account_id', true), ''));

/*
 * Sign-up and sign-in cannot go through a policy, because the statement has
 * no identity yet. These run as the table owner instead. `password_hash`
 * travels in and out as a parameter, so the database only ever handles the
 * scrypt digest and never the password itself.
 */
create or replace function public.register_account(p_login text, p_password_hash text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_id uuid;
begin
  if p_login is null or length(p_login) < 3 then
    raise exception 'login_too_short' using errcode = '22023';
  end if;

  if p_password_hash is null or length(p_password_hash) < 32 then
    raise exception 'invalid_digest' using errcode = '22023';
  end if;

  insert into public.accounts (login, login_key, password_hash)
  values (p_login, lower(p_login), p_password_hash)
  returning id into new_id;

  return new_id;
end
$$;

create or replace function public.account_credentials(p_login text)
returns table (account_id uuid, login text, password_hash text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return query
    select a.id, a.login, a.password_hash
    from public.accounts a
    where a.login_key = lower(p_login);
end
$$;

drop policy if exists lastfm_links_self on public.lastfm_links;
create policy lastfm_links_self on public.lastfm_links for all
  using (account_id::text = coalesce(current_setting('app.account_id', true), ''))
  with check (account_id::text = coalesce(current_setting('app.account_id', true), ''));

alter table public.lastfm_links enable row level security;
alter table public.lastfm_links force row level security;

alter table public.local_sessions enable row level security;
alter table public.local_sessions force row level security;

drop policy if exists local_sessions_self on public.local_sessions;
create policy local_sessions_self on public.local_sessions for all
  using (account_id::text = coalesce(current_setting('app.account_id', true), ''))
  with check (account_id::text = coalesce(current_setting('app.account_id', true), ''));

/*
 * The cookie token has to be looked up before its account is known, so that one
 * statement publishes the token hash instead. It matches a single row.
 */
drop policy if exists local_sessions_by_token on public.local_sessions;
create policy local_sessions_by_token on public.local_sessions
  for select using (token_hash = coalesce(current_setting('app.session_token', true), ''));

drop policy if exists local_sessions_delete_by_token on public.local_sessions;
create policy local_sessions_delete_by_token on public.local_sessions
  for delete using (token_hash = coalesce(current_setting('app.session_token', true), ''));

grant execute on function public.register_account(text, text) to sonora_app;
grant execute on function public.account_credentials(text) to sonora_app;
revoke all on function public.register_account(text, text) from public;
revoke all on function public.account_credentials(text) from public;

/* Expired rows are garbage; a scheduled job is overkill for one account. */
delete from public.local_sessions where expires_at < now();