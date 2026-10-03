-- SONORA — migration 003: album_events remembers removals too.
--
-- The Listening Journey is the history of what the user *did in SONORA*, and
-- "removed from My Library" is such an action. Until now the constraint only
-- allowed created/rating/status/favorite/review/notes, so a removal left no
-- trace at all — the album simply vanished from the timeline.
--
-- The album row itself stays in the catalog, so the event keeps a valid
-- album_id reference and the history survives the removal.
--
-- Additive and idempotent: it only widens a CHECK constraint.

alter table public.album_events
  drop constraint if exists album_events_kind_check;

alter table public.album_events
  add constraint album_events_kind_check
  check (kind in ('created', 'removed', 'rating', 'status', 'favorite', 'review', 'notes'));