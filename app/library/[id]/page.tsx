import { redirect } from 'next/navigation'

/**
 * Album details moved to /album/[id] so the same page can serve an album that
 * is in the SONORA catalog but not yet in My Library. This route only forwards,
 * keeping every existing link and bookmark working.
 */
export default async function LegacyAlbumPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  redirect(`/album/${id}`)
}