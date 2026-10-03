import { asUser, asUserOne, q } from '@/lib/db'
import { CATALOG_SELECT, MEMBERSHIP_JOIN, mapAlbumRow, type Album } from '@/lib/albums'

export type Collection = {
  id: string
  name: string
  createdAt: string
  albumCount: number
}

export type CollectionItem = {
  itemId: string
  position: number
  album: Album
  /** Whether the album is still assigned to My Library. */
  inLibrary: boolean
}

function mapCollection(row: Record<string, unknown>): Collection {
  return {
    id: String(row.id),
    name: String(row.name),
    createdAt: String(row.created_at),
    albumCount: Number(row.album_count ?? 0),
  }
}

export async function listCollections(username: string): Promise<Collection[]> {
  const [rows] = await asUser(username, [
    q(
      `select c.id, c.name, c.created_at,
              (select count(*)::int from public.collection_items i
                where i.collection_id = c.id) as album_count
       from public.collections c
       where c.username = $1
       order by lower(c.name) asc`,
      [username],
    ),
  ])
  return (rows as Record<string, unknown>[]).map(mapCollection)
}

export async function createCollection(username: string, name: string) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `insert into public.collections (username, name) values ($1, $2)
       returning id, name, created_at`,
      [username, name.trim()],
    ),
  ])
  return row ? mapCollection({ ...row, album_count: 0 }) : null
}

export async function renameCollection(username: string, id: string, name: string) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `update public.collections set name = $3
       where id = $1 and username = $2
       returning id, name, created_at`,
      [id, username, name.trim()],
    ),
  ])
  return row ? mapCollection({ ...row, album_count: 0 }) : null
}

export async function deleteCollection(username: string, id: string) {
  const rows = await asUser(username, [
    q(`delete from public.collections where id = $1 and username = $2 returning id`, [
      id,
      username,
    ]),
  ])
  return (rows[0] ?? []).length > 0
}

export async function getCollection(username: string, id: string): Promise<Collection | null> {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `select c.id, c.name, c.created_at,
              (select count(*)::int from public.collection_items i
                where i.collection_id = c.id) as album_count
       from public.collections c where c.id = $1 and c.username = $2`,
      [id, username],
    ),
  ])
  return row ? mapCollection(row) : null
}

/**
 * Items of one collection, in its own order.
 *
 * The album's catalog facts come from `albums` and the user's own fields from
 * `library_albums`, joined in rather than read off the catalog row — otherwise
 * every item in a collection rendered with an undefined status. The join is a
 * LEFT JOIN on purpose: removing an album from My Library must not silently
 * remove it from the list the user built.
 */
export async function getCollectionItems(username: string, collectionId: string) {
  const [rows] = await asUser(username, [
    q(
      `select i.id as item_id, i.position, ${CATALOG_SELECT}
       from public.collection_items i
       join public.albums a on a.id = i.album_id
       ${MEMBERSHIP_JOIN}
       where i.collection_id = $1
       order by i.position asc, lower(a.title) asc`,
      [collectionId],
    ),
  ])
  return (rows as Record<string, unknown>[]).map(
    (row): CollectionItem => ({
      itemId: String(row.item_id),
      position: Number(row.position ?? 0),
      album: mapAlbumRow(row),
      /** False once the album leaves My Library; the list itself stays. */
      inLibrary: row.status !== null && row.status !== undefined,
    }),
  )
}

/**
 * Adds one of the user's own albums to one of the user's own collections.
 *
 * Both halves are checked in the statement itself. The RLS policy on
 * `collection_items` compares the *item's* username, so a forged collection id
 * from another account would otherwise pass and insert an item into someone
 * else's list — the item would be owned by the caller while the list it lives in
 * is not theirs.
 */
export async function addAlbumToCollection(
  username: string,
  collectionId: string,
  albumId: string,
) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `insert into public.collection_items (username, collection_id, album_id, position)
       select $1, c.id, l.album_id, coalesce((
         select max(i2.position) from public.collection_items i2
         where i2.collection_id = c.id
       ), 0) + 1
       from public.collections c
       join public.library_albums l on l.album_id = $3
       where c.id = $2 and c.username = $1
       on conflict (collection_id, album_id) do nothing
       returning id`,
      [username, collectionId, albumId],
    ),
  ])
  return Boolean(row)
}

export async function removeAlbumFromCollection(username: string, itemId: string) {
  const rows = await asUser(username, [
    q(
      `delete from public.collection_items where id = $1 and username = $2 returning id`,
      [itemId, username],
    ),
  ])
  return (rows[0] ?? []).length > 0
}

/**
 * Swaps an item with its neighbour *inside the same collection*.
 *
 * This used to load every item the user had, in every collection, and swap
 * positions across them — so moving the top item of one list silently swapped
 * it with an album from a different list. The neighbour is now resolved from
 * the target item's own `collection_id`, and a forged item id belonging to
 * another user matches nothing (RLS plus the explicit username check).
 */
export async function moveCollectionItem(
  username: string,
  itemId: string,
  direction: 'up' | 'down',
) {
  const [rows] = await asUser(username, [
    q(
      `with target as (
         select id, collection_id, position
         from public.collection_items
         where id = $1 and username = $2
       ), neighbour as (
         select i.id, i.position
         from public.collection_items i
         join target t on t.collection_id = i.collection_id
         where i.username = $2
           and i.id <> t.id
           and (
             ($3 = 'up' and i.position < t.position)
             or ($3 = 'down' and i.position > t.position)
           )
         order by case when $3 = 'up' then i.position end desc,
                  case when $3 = 'down' then i.position end asc
         limit 1
       )
       select t.id as own_id, t.position as own_position,
              n.id as other_id, n.position as other_position
       from target t left join neighbour n on true`,
      [itemId, username, direction === 'up' ? 'up' : 'down'],
    ),
  ])

  const row = (rows as Record<string, unknown>[])[0]
  if (!row || !row.other_id) return false

  const ownPosition = Number(row.own_position ?? 0)
  const otherPosition = Number(row.other_position ?? 0)
  if (ownPosition === otherPosition) return false

  await asUser(username, [
    q(
      `update public.collection_items set position = $1
       where id = $2 and username = $3`,
      [otherPosition, row.own_id, username],
    ),
    q(
      `update public.collection_items set position = $1
       where id = $2 and username = $3`,
      [ownPosition, row.other_id, username],
    ),
  ])
  return true
}

/** Which collections already contain a given album — for the detail page. */
export async function getCollectionsForAlbum(username: string, albumId: string) {
  const [rows] = await asUser(username, [
    q(
      `select c.id, c.name,
              (select count(*)::int from public.collection_items i
                where i.collection_id = c.id) as album_count,
              exists(
                select 1 from public.collection_items i2
                where i2.collection_id = c.id and i2.album_id = $2
              ) as contains_album
       from public.collections c
       where c.username = $1
       order by lower(c.name) asc`,
      [username, albumId],
    ),
  ])
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    albumCount: Number(row.album_count ?? 0),
    containsAlbum: Boolean(row.contains_album),
  }))
}
