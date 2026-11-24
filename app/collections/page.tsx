import Link from 'next/link'
import { ArrowLeft, FolderPlus, ListMusic } from 'lucide-react'

import {
  AddAlbumPicker,
  CollectionActions,
  CreateCollectionForm,
  ItemControls,
} from '@/app/collections/collections-client'
import { AppNav } from '@/components/app-nav'
import { AlbumCover } from '@/components/albums/album-cover'
import { listAllAlbums, STATUS_LABELS } from '@/lib/albums'
import { getCollection, getCollectionItems, listCollections } from '@/lib/collections'
import { requireSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function CollectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>
}) {
  const session = await requireSession()
  const { id } = await searchParams

  const collections = await listCollections(session.name).catch(() => [])
  const active = id ? await getCollection(session.name, id).catch(() => null) : null

  const [items, library] = await Promise.all([
    active ? getCollectionItems(session.name, active.id).catch(() => []) : Promise.resolve([]),
    // Every library album, not one page: the picker used to be unable to offer
    // anything past the first 200 albums.
    active ? listAllAlbums(session.name, { sort: 'artist' }) : Promise.resolve([]),
  ])

  const itemsNotInCollection = active
    ? library.filter((album) => !items.some((item) => item.album.id === album.id))
    : []

  return (
    <>
      <AppNav username={session.name} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <header>
          <h1 className="font-display flex items-center gap-2 text-3xl font-semibold tracking-tight">
            <ListMusic className="size-7 text-primary" />
            Kolekcje
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Własne listy spoza biblioteki — „Must Listen”, „90s Grunge”, „Do powtórki”.
            Kolekcje nie zmieniają statusów ani ocen albumów.
          </p>
        </header>

        <div className="mt-6 space-y-4">
          <CreateCollectionForm />

          {collections.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/30 px-6 py-14 text-center">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 ring-1 ring-primary/30">
                <FolderPlus className="size-5 text-primary" />
              </span>
              <h2 className="font-display mt-4 text-xl font-semibold tracking-tight">
                Brak kolekcji
              </h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                Utwórz pierwszą listę powyżej, a potem dodawaj do niej albumy z biblioteki.
              </p>
            </div>
          ) : (
            <nav className="flex flex-wrap gap-2">
              {collections.map((collection) => (
                <Link
                  key={collection.id}
                  href={`/collections?id=${collection.id}`}
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition ${
                    active?.id === collection.id
                      ? 'bg-primary/15 text-primary ring-1 ring-primary/30'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  }`}
                >
                  {collection.name}
                  <span className="text-xs opacity-70">{collection.albumCount}</span>
                </Link>
              ))}
            </nav>
          )}
        </div>

        {active ? (
          <section className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold tracking-tight">{active.name}</h2>
                <p className="text-sm text-muted-foreground">
                  {items.length} {items.length === 1 ? 'album' : 'albumów'} · kolejność
                  zmieniasz strzałkami
                </p>
              </div>
              <CollectionActions id={active.id} name={active.name} />
            </div>

            <div className="mt-4 rounded-2xl border border-border/70 bg-card/50 p-4 backdrop-blur">
              <AddAlbumPicker
                collectionId={active.id}
                albums={itemsNotInCollection.map((album) => ({
                  id: album.id,
                  label: `${album.artist} — ${album.title}`,
                }))}
              />
            </div>

            {items.length === 0 ? (
              <p className="mt-6 rounded-xl border border-dashed border-border/70 px-4 py-10 text-center text-sm text-muted-foreground">
                Ta kolekcja jest pusta. Dodaj albumy powyżej.
              </p>
            ) : (
              <ol className="mt-6 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                {items.map((item, index) => (
                  <li key={item.itemId} className="flex items-center gap-4 px-4 py-3">
                    <span className="w-6 shrink-0 text-right text-xs text-muted-foreground">
                      {index + 1}
                    </span>
                    <Link href={`/library/${item.album.id}`} prefetch={false} className="shrink-0">
                      <AlbumCover
                        src={item.album.cover_url}
                        alt={item.album.title}
                        className="size-12 rounded-lg"
                        iconClassName="size-4"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/library/${item.album.id}`} prefetch={false}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {item.album.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {item.album.artist}
                        {item.album.year ? ` · ${item.album.year}` : ''} ·{' '}
                        {item.inLibrary
                          ? STATUS_LABELS[item.album.status]
                          : 'poza biblioteką'}
                      </p>
                    </div>
                    <ItemControls itemId={item.itemId} index={index} total={items.length} />
                  </li>
                ))}
              </ol>
            )}
          </section>
        ) : collections.length > 0 ? (
          <p className="mt-10 rounded-xl border border-dashed border-border/70 px-4 py-10 text-center text-sm text-muted-foreground">
            Wybierz kolekcję powyżej, żeby zobaczyć i edytować jej albumy.
          </p>
        ) : null}

        <Link
          href="/library"
          className="mt-10 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Wróć do biblioteki
        </Link>
      </main>
    </>
  )
}
