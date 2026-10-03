/**
 * Fills the artist artwork cache in the background.
 *
 * Every artist picture SONORA shows comes from the cover of one of that
 * artist's albums, because Last.fm no longer has any artist photos. Resolving
 * it costs one request per artist, so a page load only ever resolves a handful
 * and leaves the rest for later — this script is that "later", so the first
 * render of a page is already complete.
 *
 *   pnpm artists:backfill            # every artist we know about
 *   pnpm artists:backfill 20         # stop after 20 (dry run of the pace)
 *   pnpm artists:backfill --refresh  # re-check the ones with no artwork
 *   pnpm artists:backfill --all      # forget every answer and ask again
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

function loadEnv() {
  const file = join(root, '.env')
  if (!existsSync(file)) return

  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue

    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }

    process.env[key] ??= value
  }
}

loadEnv()

const { getArtistImages } = await import(join(root, 'lib', 'artist-image.ts'))
const { q } = await import(join(root, 'lib', 'db.ts'))

// Read straight from the environment rather than through lib/session.ts, which
// imports next/headers and therefore cannot run outside a request.
const credentials = {
  apiKey: process.env.LASTFM_API_KEY,
  apiSecret: process.env.LASTFM_API_SECRET,
}
if (!credentials.apiKey || !credentials.apiSecret) {
  console.error('LASTFM_API_KEY and LASTFM_API_SECRET must be set.')
  process.exit(1)
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set.')
  process.exit(1)
}

/** Matches the batch size the resolver allows per call. */
const BATCH = 8

// `process.argv[2]` is either a count, a single artist name, or a flag such as
// --refresh. A leading dash means flag, never an artist called "--refresh".
const positional = process.argv.slice(2).filter((value) => !value.startsWith('-'))
const arg = positional[0]
const limit = arg !== undefined && Number.isFinite(Number(arg)) ? Number(arg) : Infinity
const only = arg !== undefined && Number.isNaN(Number(arg)) ? arg : null

// A miss is worth retrying once the lookup got smarter — collaborations used to
// come back empty and are resolved through the performer's albums now — so
// `--refresh` drops the empty answers and lets them be asked again.
if (process.argv.includes('--all')) {
  // For when the sources themselves improve: an album cover cached yesterday
  // should be replaced by a portrait today.
  await q('delete from public.artist_images')
  console.log('Cache wyczyszczony — każdy artysta zostanie zapytany od nowa.')
} else if (process.argv.includes('--refresh')) {
  await q('delete from public.artist_images where image_url is null')
  const left = await q('select count(*)::int as n from public.artist_images where image_url is null')
  console.log('Wyczyszczono puste odpowiedzi; zostało:', left[0].n)
}

// Scrobbles carry the artists a listener actually plays; the catalog carries
// the ones they own. Both deserve a picture.
const rows = await q(
  `select artist from (
       select distinct artist from public.scrobbles
       union
       select distinct artist from public.albums
     ) t
   order by artist`,
)

const all = rows.map((row) => String(row.artist).trim()).filter(Boolean)
const artists = only ? all.filter((name) => name.toLowerCase() === only.toLowerCase()) : all

console.log(`Artyści do obsługi: ${artists.length}`)

let done = 0
let found = 0
let missing = 0
let portraits = 0
let covers = 0

for (let index = 0; index < artists.length; index += BATCH) {
  if (done >= limit) break

  const batch = artists.slice(index, index + BATCH)
  const images = await getArtistImages(batch, {
    ...credentials,
    sk: '',
    name: 'sonora-backfill',
  })

  for (const artist of batch) {
    const answer = images.get(artist.toLowerCase())
    if (answer) {
      found += 1
      const what =
        answer.source === 'deezer' ? 'portret (Deezer)' : `okładka: ${answer.sourceAlbum}`
      if (answer.source === 'deezer') portraits += 1
      else covers += 1
      console.log(`  ✓ ${artist} — ${what}`)
    } else {
      missing += 1
      console.log(`  · ${artist} — brak zdjęcia`)
    }
    done += 1
  }
}

console.log(`\nZ obsłużonych ${done}: ${found} z zdjęciem, ${missing} bez.`)
console.log(`  portretów: ${portraits} | okładek albumów: ${covers}`)

const cached = await q('select count(*)::int as n from public.artist_images')
console.log(`W cache: ${cached[0].n} artystów.`)