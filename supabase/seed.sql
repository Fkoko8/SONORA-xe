-- Optional seed for shared metadata only. Run manually in development.
insert into public.artists (name) values ('Nirvana'), ('Radiohead'), ('Alice in Chains'), ('Tool'), ('Jeff Buckley') on conflict (normalized_name) do nothing;
insert into public.albums (artist_id, title, release_year, genre)
select id, 'Nevermind', 1991, 'Alternative Rock' from public.artists where normalized_name = 'nirvana' on conflict do nothing;
insert into public.albums (artist_id, title, release_year, genre)
select id, 'OK Computer', 1997, 'Alternative Rock' from public.artists where normalized_name = 'radiohead' on conflict do nothing;
