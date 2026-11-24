import Link from 'next/link'
import { ArrowRight, Music4 } from 'lucide-react'

import { AlbumCover } from '@/components/albums/album-cover'
import { getAccount, optionalSession } from '@/lib/auth'
import { getCatalogHighlights } from '@/lib/catalog'
import { getLastfmHomeStats, type LastfmHomeItem, type LastfmHomeStats } from '@/lib/lastfm-stats'

type ArtworkItem = Pick<LastfmHomeItem, 'name' | 'artist' | 'image' | 'playcount'> & {
  year?: number | null
}

const PILLARS = [
  {
    title: 'Rozumiej',
    heading: 'Twój gust ma swoją historię.',
    description: 'Rankingi, wzorce słuchania i podróż muzyczna — z danych Last.fm, obok Twoich ocen.',
    destinations: 'Statystyki · Rankingi · Podróż',
    route: '/statistics',
  },
  {
    title: 'Odkrywaj',
    heading: 'Podążaj za albumem dalej.',
    description: 'Wspólny katalog, podobni wykonawcy i ruletka pomagają znaleźć następny trop.',
    destinations: 'Katalog · Odkrywanie · Ruletka',
    route: '/discover',
  },
  {
    title: 'Zbieraj',
    heading: 'Zostaw własny ślad.',
    description: 'Oceny, recenzje, notatki i kolekcje tworzą archiwum, którego nie ma nigdzie indziej.',
    destinations: 'Biblioteka · Kolekcje · Ulubione',
    route: '/library',
  },
]

function formatCount(value: number) {
  return new Intl.NumberFormat('pl-PL').format(value)
}

/**
 * Every number in this panel comes off the Last.fm API. The homepage is about
 * listening, not about SONORA's own library: no album counts, no ratings, no
 * catalog size. Those live on /library and /catalog where they belong.
 */
function LastfmPanel({ stats }: { stats: LastfmHomeStats }) {
  return (
    <section id="historia" className="mx-auto mt-20 max-w-7xl scroll-mt-16 border-t border-border/70 px-6 pt-12 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Tak słuchasz.
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Rzeczywiste dane z Last.fm; niezależne od Twojej biblioteki SONORA.
          </p>
        </div>
        <a
          href={stats.profileUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center gap-2 text-sm text-primary underline-offset-4 transition hover:underline"
        >
          @{stats.username} na Last.fm
          <ArrowRight aria-hidden="true" className="size-4" />
        </a>
      </header>

      <dl className="mt-8 grid grid-cols-2 border-y border-border/70 sm:grid-cols-4">
        {[
          { label: 'Scrobble’e', value: formatCount(stats.playcount) },
          { label: 'Najczęściej artysta', value: stats.topArtists[0]?.name ?? '—' },
          { label: 'Najczęściej album', value: stats.topAlbums[0]?.name ?? '—' },
          { label: 'Słuchasz od', value: stats.joinedYear ? String(stats.joinedYear) : '—' },
        ].map((item, index) => (
          <div
            key={item.label}
            className={`min-w-0 py-4 pr-4 ${index % 2 ? 'sm:border-l sm:pl-5' : ''} ${index > 1 ? 'border-t border-border/70 sm:border-t-0' : ''}`}
          >
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className="font-display mt-1 truncate text-lg font-semibold tracking-tight sm:text-xl">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-10 grid gap-12 lg:grid-cols-[1.1fr_0.9fr]">
        <section>
          <div className="flex items-baseline justify-between gap-3 border-b border-border/70 pb-3">
            <h3 className="font-display text-xl font-semibold tracking-tight">Albumy, do których wracasz</h3>
            <span className="text-xs text-muted-foreground">cały okres</span>
          </div>
          <ul className="divide-y divide-border/70">
            {stats.topAlbums.slice(0, 6).map((item, index) => (
              <li key={item.name} className="flex items-center gap-4 py-3">
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                  {index + 1}
                </span>
                <AlbumCover src={item.image} alt={item.name} className="size-12 shrink-0 rounded-md" iconClassName="size-4" />
                <span className="min-w-0 flex-1">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block min-h-6 truncate text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.name}
                  </a>
                  <span className="block truncate text-xs text-muted-foreground">{item.artist ?? 'Nieznany wykonawca'}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-primary">
                  {formatCount(item.playcount)}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid content-start gap-10 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <section>
            <h3 className="font-display border-b border-border/70 pb-3 text-xl font-semibold tracking-tight">
              Wykonawcy
            </h3>
            <ul className="divide-y divide-border/70">
              {stats.topArtists.slice(0, 4).map((item) => (
                <li key={item.name} className="flex items-center gap-3 py-2.5">
                  <AlbumCover src={item.image} alt={item.name} className="size-9 shrink-0 rounded-full" iconClassName="size-3.5" />
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 flex-1 truncate text-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.name}
                  </a>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {formatCount(item.playcount)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="font-display border-b border-border/70 pb-3 text-xl font-semibold tracking-tight">
              Ostatni ślad
            </h3>
            <ul className="divide-y divide-border/70">
              {stats.recent.slice(0, 4).map((track) => (
                <li key={`${track.name}-${track.playedAt}`} className="flex min-w-0 items-center gap-3 py-2.5">
                  <Music4 aria-hidden="true" className="size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <a
                      href={track.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block min-h-6 truncate text-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {track.name}
                    </a>
                    <span className="block truncate text-xs text-muted-foreground">{track.artist}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </section>
  )
}

function HomeArtworkStage({
  items,
  sourceLabel,
}: {
  items: ArtworkItem[]
  sourceLabel: string
}) {
  const [featured, second, third] = items

  if (!featured) {
    return (
      <div className="relative mx-auto w-full max-w-xl py-8 lg:py-0">
        <div className="space-y-0 border-y border-border/70">
          {[
            ['Last.fm', 'historia odsłuchów'],
            ['SONORA', 'wspólny katalog'],
            ['Ty', 'osobista biblioteka'],
          ].map(([label, description]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 border-b border-border/70 py-5 last:border-b-0">
              <span className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{label}</span>
              <span className="text-right text-sm text-muted-foreground">{description}</span>
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          Trzy różne role, jedno miejsce do poznawania własnego gustu.
        </p>
      </div>
    )
  }

  return (
    <figure className="mx-auto w-full max-w-xl">
      <div className="relative aspect-square w-full">
        {third ? (
          <div className="absolute top-[1%] right-[2%] z-0 aspect-square w-[47%] rotate-[5deg] overflow-hidden rounded-md shadow-2xl shadow-black/30">
            <AlbumCover src={third.image} alt={third.name} className="size-full" iconClassName="size-8" />
          </div>
        ) : null}
        {second ? (
          <div className="absolute right-[0%] bottom-[5%] z-[1] aspect-square w-[52%] rotate-[2deg] overflow-hidden rounded-md shadow-2xl shadow-black/35">
            <AlbumCover src={second.image} alt={second.name} className="size-full" iconClassName="size-8" />
          </div>
        ) : null}
        <div className="absolute top-[10%] left-[5%] z-10 aspect-square w-[65%] -rotate-[3deg] overflow-hidden rounded-md shadow-2xl shadow-black/50">
          <AlbumCover src={featured.image} alt={featured.name} className="size-full" iconClassName="size-10" />
        </div>
      </div>
      <figcaption className="mt-1 flex items-end justify-between gap-4 border-b border-border/70 pb-4">
        <div className="min-w-0">
          <p className="text-xs text-primary">{sourceLabel}</p>
          <p className="font-display mt-1 truncate text-lg font-semibold tracking-tight">{featured.name}</p>
          <p className="truncate text-sm text-muted-foreground">{featured.artist ?? 'Nieznany wykonawca'}</p>
        </div>
        {featured.playcount ? (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {formatCount(featured.playcount)} scrobble’i
          </span>
        ) : null}
      </figcaption>
    </figure>
  )
}

export default async function HomePage() {
  // The landing page has to survive a database it cannot reach: an unset or
  // unreachable DATABASE_URL must degrade to the signed-out view, never to a
  // 500 on the front door.
  const [account, session, catalogHighlights] = await Promise.all([
    getAccount().catch(() => null),
    optionalSession().catch(() => null),
    getCatalogHighlights(4).catch(() => []),
  ])

  const lastfm = session ? await getLastfmHomeStats(session).catch(() => null) : null
  const personalArt = lastfm?.topAlbums
    .filter((album) => album.image)
    .slice(0, 3)
    .map((album) => ({ ...album, year: null }))
  const artworkItems: ArtworkItem[] = personalArt?.length
    ? personalArt
    : catalogHighlights.map((album) => ({
        name: album.title,
        artist: album.artist,
        image: album.coverUrl,
        playcount: 0,
        year: album.year,
      }))
  const artworkSource = personalArt?.length ? 'Z Twojego Last.fm' : 'Ze wspólnego katalogu SONORA'

  const ctaHref = account ? '/dashboard' : '/login'
  const ctaLabel = account ? 'Otwórz pulpit' : 'Zaloguj się lub załóż konto'

  return (
    <main className="relative overflow-hidden">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8 lg:px-10">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/12">
            <Music4 aria-hidden="true" className="size-4 text-primary" />
          </span>
          <span className="font-display text-lg font-semibold tracking-tight">SONORA</span>
        </Link>

        <nav aria-label="Nawigacja strony" className="flex items-center gap-1 text-sm">
          <a
            href="#archiwum"
            className="hidden min-h-11 rounded-lg px-3 py-2 text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex sm:items-center"
          >
            Archiwum
          </a>
          <a
            href={lastfm ? '#historia' : '#archiwum'}
            className="hidden min-h-11 rounded-lg px-3 py-2 text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex sm:items-center"
          >
            {lastfm ? 'Twoje Last.fm' : 'Jak działa'}
          </a>
          <Link
            href={ctaHref}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 font-medium text-primary-foreground transition hover:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {account ? 'Pulpit' : 'Zaloguj'}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </nav>
      </header>

      <section className="mx-auto grid max-w-7xl items-center gap-10 px-5 pt-9 pb-16 sm:px-8 md:pt-14 lg:grid-cols-[0.96fr_1.04fr] lg:gap-8 lg:px-10 lg:pb-20">
        <div className="max-w-2xl py-5 lg:py-12">
          <h1 className="font-display max-w-[13ch] text-5xl font-semibold leading-[0.98] tracking-[-0.045em] text-balance sm:text-6xl lg:text-7xl">
            Zrozum muzykę, której słuchasz.
          </h1>

          <p className="mt-6 max-w-[54ch] text-base leading-7 text-muted-foreground sm:text-lg">
            Last.fm pokazuje, czego słuchasz. SONORA pomaga zauważyć wzorce, odkrywać albumy i budować
            własne archiwum — bez odtwarzacza.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href={ctaHref}
              className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-lg shadow-black/20 transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {account ? 'Otwórz swoje archiwum' : 'Zacznij od swojej historii'}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <a
              href="#archiwum"
              className="hidden min-h-12 items-center rounded-lg px-4 text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
            >
              Poznaj trzy warstwy SONORA
            </a>
          </div>

          {account ? (
            <p className="mt-5 text-sm text-muted-foreground">
              Zalogowano jako <span className="text-foreground">{account.login}</span>
            </p>
          ) : null}
        </div>

        <HomeArtworkStage items={artworkItems} sourceLabel={artworkSource} />
      </section>

      {lastfm ? <LastfmPanel stats={lastfm} /> : null}

      <section id="archiwum" className="mx-auto max-w-7xl scroll-mt-16 px-5 py-16 sm:px-8 lg:px-10 lg:py-20">
        <header className="grid gap-4 border-b border-border/70 pb-6 md:grid-cols-[0.7fr_1.3fr] md:items-end">
          <h2 className="font-display max-w-[14ch] text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Jedno archiwum. Trzy różne perspektywy.
          </h2>
          <p className="max-w-[62ch] text-sm leading-6 text-muted-foreground sm:text-base">
            Odsłuchy pochodzą z Last.fm. Katalog jest wspólny. Biblioteka, oceny i notatki należą do Ciebie.
            SONORA łączy te warstwy, ale nie miesza ich ze sobą.
          </p>
        </header>

        <div className="divide-y divide-border/70 md:grid md:grid-cols-3 md:divide-x md:divide-y-0">
          {PILLARS.map((pillar) => (
            <article key={pillar.title} className="flex min-w-0 flex-col py-7 md:px-6 md:py-8 first:md:pl-0 last:md:pr-0">
              <h3 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{pillar.title}</h3>
              <p className="font-display mt-5 min-h-[3.5rem] text-lg font-medium leading-snug text-foreground/90">
                {pillar.heading}
              </p>
              <p className="mt-3 min-h-[4.5rem] text-sm leading-6 text-muted-foreground">
                {pillar.description}
              </p>
              <p className="mt-5 text-xs text-muted-foreground">{pillar.destinations}</p>
              <Link
                href={account ? pillar.route : '/login'}
                className="mt-5 inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {account ? 'Otwórz' : 'Zobacz po zalogowaniu'}
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </article>
          ))}
        </div>
      </section>

      <section id="start" className="mx-auto max-w-7xl scroll-mt-16 px-5 py-10 sm:px-8 lg:px-10 lg:py-14">
        <div className="flex flex-wrap items-end justify-between gap-6 border-t border-border/70 pt-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              Zacznij od tego, czego już słuchasz.
            </h2>
            <p className="mt-3 max-w-[60ch] text-sm leading-6 text-muted-foreground sm:text-base">
              Połącz profil Last.fm, a SONORA pokaże Twoją historię obok katalogu i osobistej kolekcji.
            </p>
          </div>
          <Link
            href={ctaHref}
            className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {ctaLabel}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </section>

      <footer className="mx-auto max-w-7xl px-5 py-8 text-sm text-muted-foreground sm:px-8 lg:px-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/60 pt-6">
          <p>SONORA — osobiste archiwum i narzędzia do poznawania własnego gustu.</p>
          <p>Dane Last.fm należą do ich właścicieli. SONORA nie jest z Last.fm powiązana.</p>
        </div>
      </footer>
    </main>
  )
}
