/**
 * Reports whether artwork actually resolves — for the catalog and for artists.
 *
 *   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
 *        --import ./scripts/register-alias.mjs scripts/diagnose-covers.mjs
 *
 * Answers the questions behind "the covers are missing": what is stored in the
 * catalog, does that URL return an image over HTTP, and which artist entries are
 * really Last.fm's no-image placeholder rather than a photo.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function loadEnv() {
  const file = join(root, '.env')
  if (!existsSync(file)) return

  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const eq = trimmed.indexOf('=')
    if (eq === -1) continue

    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }

    process.env[trimmed.slice(0, eq).trim()] ??= value
  }
}

loadEnv()

const { sql } = await import('@/lib/db')
const { pickLargestImage, lastfmCall } = await import(join(root, 'lib', 'lastfm.ts'))

/* --- catalog ---------------------------------------------------------- */

const totals = await sql().query(
  `select count(*)::int as albums,
          count(*) filter (where cover_url is null or cover_url = '')::int as without_cover
   from public.albums`,
)

console.log(`\nKatalog: ${totals[0].albums} albumów, ${totals[0].without_cover} bez okładki`)

async function probe(label, urls) {
  if (urls.length === 0) {
    console.log(`\n${label}\n  (brak URL-i do sprawdzenia)`)
    return
  }

  const results = await Promise.all(
    urls.slice(0, 6).map(async (url) => {
      try {
        const response = await fetch(url, { redirect: 'follow' })
        const type = (response.headers.get('content-type') ?? '').split(';')[0]
        return `${response.status} ${type || 'brak content-type'}`
      } catch (error) {
        return `BŁĄD ${error.message}`
      }
    }),
  )

  console.log(`\n${label}`)
  urls.slice(0, 6).forEach((url, index) => {
    console.log(`  ${results[index].padEnd(30)} ${String(url).slice(0, 88)}`)
  })
}

const covers = await sql().query(
  `select cover_url from public.albums where cover_url is not null limit 6`,
)
await probe(
  'Okładki z katalogu',
  covers.map((row) => row.cover_url),
)

/* --- artists ---------------------------------------------------------- */

const { LASTFM_API_KEY, LASTFM_API_SECRET } = process.env
if (!LASTFM_API_KEY || !LASTFM_API_SECRET) {
  console.log('\nBrak kluczy Last.fm — pomijam sprawdzenie artystów.')
  process.exit(0)
}

const [link] = await sql().query(`select lastfm_username from public.lastfm_links limit 1`)
const username = link?.lastfm_username ?? 'radiohead'

const response = await lastfmCall(
  'user.getTopArtists',
  { user: username, limit: 8 },
  { apiKey: LASTFM_API_KEY, apiSecret: LASTFM_API_SECRET },
)

const artists = response?.topartists?.artist ?? []
console.log(`\nTop artyści @${username}: ${artists.length}`)

let withPhoto = 0
for (const artist of artists) {
  const resolved = pickLargestImage(artist.image)
  if (resolved) withPhoto += 1
  const sizes = (artist.image ?? []).map((image) => image.size).join(',')
  console.log(`  ${artist.name}`)
  console.log(`    rozpoznane: ${resolved ?? 'BRAZ (placeholder Last.fm)'}`)
  console.log(`    rozmiary:  ${sizes || '(brak)'}`)
}

console.log(`\n  z prawdziwym zdjęciem: ${withPhoto} z ${artists.length}`)