import { asUser, asUserOne, q } from '@/lib/db'
import { mapAlbumRow, type Album } from '@/lib/albums'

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
      `update public.collections set name = $2 where id = $1
       returning id, name, created_at`,
      [id, name.trim()],
    ),
  ])
  return row ? mapCollection({ ...row, album_count: 0 }) : null
}

export async function deleteCollection(username: string, id: string) {
  const rows = await asUser(username, [
    q(`delete from public.collections where id = $1 returning id`, [id]),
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

export async function getCollectionItems(username: string, collectionId: string) {
  const [rows] = await asUser(username, [
    q(
      `select i.id as item_id, i.position, a.*
       from public.collection_items i
       join public.albums a on a.id = i.album_id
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
    }),
  )
}

export async function addAlbumToCollection(
  username: string,
  collectionId: string,
  albumId: string,
) {
  const row = await asUserOne<Record<string, unknown>>(username, [
    q(
      `insert into public.collection_items (username, collection_id, album_id, position)
       select $1, $2, $3, coalesce(max(position), 0) + 1
       from public.collection_items where collection_id = $2
       on conflict (collection_id, album_id) do nothing
       returning id`,
      [username, collectionId, albumId],
    ),
  ])
  return Boolean(row)
}

export async function removeAlbumFromCollection(username: string, itemId: string) {
  const rows = await asUser(username, [
    q(`delete from public.collection_items where id = $1 returning id`, [itemId]),
  ])
  return (rows[0] ?? []).length > 0
}

/** Swaps an item with its neighbour, mirroring the manual album ranking. */
export async function moveCollectionItem(
  username: string,
  itemId: string,
  direction: 'up' | 'down',
) {
  const [rows] = await asUser(username, [
    q(
      `select id, position from public.collection_items
       where username = $1
       order by position asc, created_at asc`,
      [username],
    ),
  ])

  const ordered = (rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    position: Number(row.position ?? 0),
  }))

  const index = ordered.findIndex((entry) => entry.id === itemId)
  if (index === -1) return false

  const swapWith = direction === 'up' ? index - 1 : index + 1
  if (swapWith < 0 || swapWith >= ordered.length) return false

  const a = ordered[index]
  const b = ordered[swapWith]

  await asUser(username, [
    q(`update public.collection_items set position = $1 where id = $2`, [b.position, a.id]),
    q(`update public.collection_items set position = $1 where id = $2`, [a.position, b.id]),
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
