create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  avatar_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.artists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  normalized_name text generated always as (lower(regexp_replace(trim(name), '[^a-zA-Z0-9]+', '', 'g'))) stored,
  image_url text,
  biography text,
  created_at timestamptz not null default now(),
  unique (normalized_name)
);

create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  artist_id uuid not null references public.artists(id) on delete restrict,
  title text not null,
  normalized_title text generated always as (lower(regexp_replace(trim(title), '[^a-zA-Z0-9]+', '', 'g'))) stored,
  release_year smallint check (release_year between 1800 and 2200),
  cover_url text,
  genre text,
  subgenres text[] not null default '{}',
  label text,
  track_count integer check (track_count is null or track_count >= 0),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  description text,
  created_at timestamptz not null default now(),
  unique (artist_id, normalized_title)
);

create table if not exists public.tracks (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references public.albums(id) on delete cascade,
  title text not null,
  track_number integer not null check (track_number > 0),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  unique (album_id, track_number)
);

create table if not exists public.album_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  album_id uuid not null references public.albums(id) on delete cascade,
  rating numeric(3,1) check (rating between 1 and 10),
  review text,
  is_favorite boolean not null default false,
  listened_status text not null default 'unheard' check (listened_status in ('unheard','listened','in_progress')),
  listened_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, album_id)
);

create table if not exists public.listening_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  album_id uuid references public.albums(id) on delete set null,
  track_title text,
  artist_name text,
  album_title text,
  listened_at timestamptz not null,
  source text not null default 'manual' check (source in ('manual','lastfm')),
  external_id text,
  created_at timestamptz not null default now(),
  unique (user_id, source, external_id)
);

create table if not exists public.roulette_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  album_id uuid not null references public.albums(id) on delete cascade,
  selected_at timestamptz not null default now(),
  roulette_mode text not null default 'all'
);

create table if not exists public.user_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lastfm_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  username text not null,
  session_key text not null,
  profile_image_url text,
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  sync_cursor timestamptz
);

create table if not exists public.sync_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'lastfm',
  status text not null check (status in ('running','success','error')),
  imported_count integer not null default 0,
  error_message text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists albums_artist_id_idx on public.albums(artist_id);
create index if not exists reviews_user_rating_idx on public.album_reviews(user_id, rating desc nulls last);
create index if not exists listening_user_date_idx on public.listening_history(user_id, listened_at desc);
create index if not exists roulette_user_date_idx on public.roulette_history(user_id, selected_at desc);
create index if not exists sync_logs_user_date_idx on public.sync_logs(user_id, started_at desc);

alter table public.profiles enable row level security;
alter table public.album_reviews enable row level security;
alter table public.listening_history enable row level security;
alter table public.roulette_history enable row level security;
alter table public.user_settings enable row level security;
alter table public.lastfm_connections enable row level security;
alter table public.sync_logs enable row level security;

create policy profiles_own on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy reviews_own on public.album_reviews for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy listening_own on public.listening_history for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy roulette_own on public.roulette_history for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy settings_own on public.user_settings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy lastfm_own on public.lastfm_connections for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy sync_logs_own on public.sync_logs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.artists enable row level security;
alter table public.albums enable row level security;
alter table public.tracks enable row level security;
create policy artists_read on public.artists for select to authenticated using (true);
create policy albums_read on public.albums for select to authenticated using (true);
create policy tracks_read on public.tracks for select to authenticated using (true);

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.profiles (id, username) values (new.id, coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1))) on conflict (id) do nothing; return new; end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at = now(); return new; end; $$;
drop trigger if exists album_reviews_updated_at on public.album_reviews;
create trigger album_reviews_updated_at before update on public.album_reviews for each row execute function public.touch_updated_at();
drop trigger if exists user_settings_updated_at on public.user_settings;
create trigger user_settings_updated_at before update on public.user_settings for each row execute function public.touch_updated_at();

-- Optional seed data belongs in a separate, manually-run seed script and is never inserted into user accounts.

-- NOTE: apply this migration through the connected Supabase MCP once database URL/permissions are available.
