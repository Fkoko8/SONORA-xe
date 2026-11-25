-- Persist a backwards pagination cursor for the local Last.fm mirror.
-- Existing accounts start incomplete and resume from their oldest stored
-- scrobble; accounts with short histories are marked complete on the next scan.
alter table public.sync_state
  add column if not exists history_cursor_uts bigint;

alter table public.sync_state
  add column if not exists history_complete boolean not null default false;
