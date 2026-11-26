/** Normalize metadata for stable grouping without changing display labels. */
export function normalizeMetadata(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/\\s+/g, ' ')
    .trim()
}

export function artistKey(artist: string): string {
  return normalizeMetadata(artist)
}

export function albumKey(artist: string, album: string | null | undefined): string {
  const normalizedArtist = artistKey(artist)
  const normalizedAlbum = normalizeMetadata(album)
  return normalizedArtist && normalizedAlbum ? `${normalizedArtist}::${normalizedAlbum}` : ''
}

export function trackKey(artist: string, track: string): string {
  const normalizedArtist = artistKey(artist)
  const normalizedTrack = normalizeMetadata(track)
  return normalizedArtist && normalizedTrack ? `${normalizedArtist}::${normalizedTrack}` : ''
}

export function albumTrackKey(artist: string, album: string | null | undefined, track: string): string {
  const normalizedAlbum = normalizeMetadata(album)
  return normalizedAlbum
    ? `${artistKey(artist)}::${normalizedAlbum}::${normalizeMetadata(track)}`
    : trackKey(artist, track)
}
