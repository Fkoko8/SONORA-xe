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
    check (kind in ('created', 'rating', 'status', 'favorite', 'review', 'notes')),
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
/*                                                                     */
/* One row per sync run (success or failure), so "last sync" is never  */
/* the only thing the user can see about when sync ran.                */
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
/* SONORA has its own login. A local account is the identity the library */
/* belongs to; the Last.fm account is an attribute attached to it, so a */
/* person signs in once with a password and only visits Last.fm when    */
/* they link or re-link the account.                                    */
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

-- One Last.fm account per SONORA account, and one SONORA account per
-- Last.fm account: linking the same scrobbler twice would merge two
-- people's libraries into one set of rows.
create table if not exists public.lastfm_links (
  account_id uuid primary key references public.accounts (id) on delete cascade,
  lastfm_username text not null,
  lastfm_username_key text not null,
  -- Encrypted with AES-256-GCM under a key derived from SESSION_SECRET.
  -- Readable only on the server, and revocable in a single delete.
  session_key_encrypted text,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists lastfm_links_username_key_uidx
  on public.lastfm_links (lastfm_username_key);

-- Server-side session records. Only the hash of the token is stored, so a
-- database dump cannot be replayed as a login.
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
grant select, update, delete on public.accounts to sonora_app;
grant select, insert, update, delete on public.lastfm_links to sonora_app;
-- update is needed for the sliding expiry in getAccountSession()
grant select, insert, update, delete on public.local_sessions to sonora_app;

do $$
declare
  target text;
begin
  foreach target in array array[
    'albums', 'album_tracks', 'scrobbles', 'sync_state', 'roulette_draws', 'preferences',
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

/* ------------------------------------------------------------------ */
/* Local account policies                                              */
/* ------------------------------------------------------------------ */
/* `accounts` is deliberately NOT `force row level security`: signing up   */
/* and signing in both happen before the caller knows their own id, and   */
/* the two SECURITY DEFINER functions below are what the app calls then.  */
/* Running as the table owner they bypass RLS on purpose; every other     */
/* statement goes through `asAccount`, which publishes the id and is      */
/* therefore subject to the policy below.                                 */
/* ------------------------------------------------------------------ */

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
 * no identity yet — the account is being created. These functions run as the
 * table owner instead:
 *
 *   register_account      creates the account, refusing a login that is taken
 *   account_credentials   hands back the stored digest for one login
 *
 * `password_hash` travels in and out as a parameter, so the database only
 * ever handles the scrypt digest and never the password itself. Execute is
 * granted to sonora_app, which is the role the application runs as — end
 * users never speak SQL.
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
 * statement publishes the token hash instead. It matches a single row and can
 * neither read nor modify anything else.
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