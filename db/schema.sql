-- SONORA schema — owned by the Last.fm identity (username), no second auth system.
-- Run with the *owner* connection string (the one Neon gives you by default).

create extension if not exists pgcrypto;

/* ------------------------------------------------------------------ */
/* Library                                                             */
/* ------------------------------------------------------------------ */

create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  mbid text,
  artist_mbid text,
  title text not null,
  artist text not null,
  year integer,
  -- `category` is the roulette draw pool ("Rock"), `genre` is a descriptive
  -- tag ("Grunge", "Thrash Metal", …). Genres never form their own pool, so
  -- the roulette filters on category and only displays genre.
  category text,
  genre text,
  cover_url text,
  release_type text,
  track_count integer,
  duration_ms bigint,
  status text not null default 'want_to_listen'
    check (status in ('want_to_listen', 'listening', 'listened', 'abandoned')),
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
  updated_at timestamptz not null default now()
);

-- Databases created before `category` existed pick it up here; `create table
-- if not exists` below is a no-op for them.
alter table public.albums add column if not exists category text;

-- Dedykuplikacja: jeden album na użytkownika.
create unique index if not exists albums_username_mbid_key
  on public.albums (username, mbid)
  where mbid is not null;

create unique index if not exists albums_username_title_artist_key
  on public.albums (username, lower(artist), lower(title));

create index if not exists albums_username_idx on public.albums (username);
create index if not exists albums_username_status_idx on public.albums (username, status);
create index if not exists albums_username_rating_idx on public.albums (username, rating desc nulls last);
create index if not exists albums_username_category_idx on public.albums (username, category);

create table if not exists public.album_tracks (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  album_id uuid not null references public.albums (id) on delete cascade,
  position integer not null,
  title text not null,
  duration_ms integer,
  play_count integer not null default 0,
  unique (album_id, position)
);

create index if not exists album_tracks_album_idx on public.album_tracks (album_id);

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

create table if not exists public.sync_state (
  username text primary key,
  last_synced_at timestamptz,
  last_scrobble_uts bigint,
  total_playcount integer,
  last_error text,
  updated_at timestamptz not null default now()
);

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
/* Instance profile                                                    */
/*                                                                     */
/* Last.fm application credentials, so the connect screen never has to */
/* ask for them again. The shared secret is encrypted at rest with     */
/* AES-256-GCM using a key derived from SESSION_SECRET, and it is only */
/* ever read on the server — it is never sent to the browser.          */
/* ------------------------------------------------------------------ */

create table if not exists public.app_settings (
  id text primary key default 'lastfm',
  api_key text,
  api_secret_encrypted text,
  updated_at timestamptz not null default now(),
  updated_by text
);

/* ------------------------------------------------------------------ */
/* Row Level Security                                                  */
/*                                                                     */
/* Why the extra role is required: Neon's default role has             */
/* `rolbypassrls`, so Postgres silently ignores every policy for it    */
/* (verified with scripts/diagnose-rls.mjs). Connecting as it would    */
/* look like RLS works while isolating nothing at all.                 */
/*                                                                     */
/* `sonora_app` is a NOLOGIN role without BYPASSRLS. Every transaction */
/* the app opens does:                                                 */
/*   set local role sonora_app;                                        */
/*   select set_config('app.username', <lastfm username>, true);       */
/* so the policies below are evaluated against the least-privileged    */
/* role and cannot be skipped by the connection string.                */
/*                                                                     */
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
grant select, insert, update, delete on public.albums to sonora_app;
grant select, insert, update, delete on public.album_tracks to sonora_app;
grant select, insert, update, delete on public.scrobbles to sonora_app;
grant select, insert, update, delete on public.sync_state to sonora_app;
grant select, insert, update, delete on public.roulette_draws to sonora_app;
grant select, insert, update, delete on public.preferences to sonora_app;
grant usage, select on all sequences in schema public to sonora_app;
grant execute on all functions in schema public to sonora_app;
grant select, insert, update, delete on public.app_settings to sonora_app;

do $$
declare
  target text;
begin
  foreach target in array array[
    'albums', 'album_tracks', 'scrobbles', 'sync_state', 'roulette_draws', 'preferences'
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

/*
 * app_settings is instance-level configuration, not per-user data, so the
 * per-username policy does not apply. It is still locked behind RLS: only a
 * statement that published a non-empty identity may read or write it, which
 * means an anonymous query (or one that forgot set_config) sees nothing.
 */
alter table public.app_settings enable row level security;
alter table public.app_settings force row level security;

drop policy if exists app_settings_authenticated on public.app_settings;
create policy app_settings_authenticated on public.app_settings for all
  using (coalesce(current_setting('app.username', true), '') <> '')
  with check (coalesce(current_setting('app.username', true), '') <> '');