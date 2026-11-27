import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const actions = readFileSync(new URL('../app/profile/actions.ts', import.meta.url), 'utf8')
const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8')
assert.match(actions, /delete from public\.library_albums where username = \$1/)
assert.match(actions, /delete from public\.lastfm_history_cache where username = \$1/)
assert.match(actions, /delete from public\.lastfm_artist_tags where username = \$1/)
assert.doesNotMatch(actions, /delete from public\.albums where username = \$1/)
const albumTable = schema.match(/create table if not exists public\.albums \(([\s\S]*?)\n\);/)
assert.ok(albumTable, 'shared catalog table must exist')
assert.doesNotMatch(albumTable[1], /\busername\b/, 'shared catalog must not have user ownership')
assert.match(schema, /create table if not exists public\.lastfm_artist_tags/)
assert.match(schema, /'lastfm_artist_tags'/, 'artist tag cache must use the per-user RLS policy loop')
console.log('Account cleanup regression tests passed.')
