-- Remember when a status was explicitly selected by the user.
-- Existing "listened" and "abandoned" entries are kept as manual decisions;
-- queue statuses remain eligible for Last.fm reconciliation.
alter table public.library_albums
  add column if not exists status_manually_set boolean not null default false;

update public.library_albums
set status_manually_set = true
where status in ('listened', 'abandoned')
  and status_manually_set = false;
