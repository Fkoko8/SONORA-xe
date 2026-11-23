import Link from 'next/link'
import {
  ArrowRight,
  Disc3,
  Dices,
  Heart,
  History,
  Music4,
  Radio,
  TrendingUp,
} from 'lucide-react'

import { getAccount, optionalSession } from '@/lib/auth'
import { getLastfmHomeStats, type LastfmHomeStats } from '@/lib/lastfm-stats'

const features = [
  {
    icon: Disc3,
    title: 'Słuchaj swojej historii',
    description:
      'Przeglądaj scrobble, najczęściej słuchanych artystów i albumy zebrane przez Last.fm.',
  },
  {
    icon: Radio,
    title: 'Wspólny katalog albumów',
    description:
      'Znajduj wydania w katalogu SONORA i dodawaj wybrane do swojej osobistej biblioteki.',
  },
  {
    icon: TrendingUp,
    title: 'Zobacz, jak słuchasz',
    description:
      'Czytaj statystyki, rankingi i historię odsłuchów bez mieszania ich z zawartością biblioteki.',
  },
  {
    icon: Heart,
    title: 'Zbuduj własne archiwum',
    description:
      'Oceniaj albumy, zapisuj notatki, oznaczaj ulubione i układaj kolekcje po swojemu.',
  },
  {
    icon: Dices,
    title: 'Wybierz coś z katalogu',
    description:
      'Ruletka losuje albumy ze wspólnego katalogu — również te, których nie ma jeszcze w Twojej bibliotece.',
  },
  {
    icon: History,
    title: 'Zachowaj muzyczne wspomnienia',
    description:
      'Wracaj do zapisanej aktywności, zmian w kolekcji i własnych ocen na osi czasu.',
  },
]

const steps = [
  {
    step: '01',
    title: 'Utwórz konto SONORA',
    body: 'Załóż osobne konto, które przechowuje Twoją bibliotekę, oceny i kolekcje.',
  },
  {
    step: '02',
    title: 'Podepnij konto Last.fm',
    body: 'Importuj historię słuchania i przeglądaj ją obok — nie zamiast — swojej biblioteki.',
  },
  {
    step: '03',
    title: 'Odkrywaj i zbieraj',
    body: 'Przeglądaj katalog, zapisuj albumy u siebie i dokumentuj własne wrażenia.',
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
  const tiles = [
    { label: 'Scrobble’e', value: formatCount(stats.playcount), hint: 'od początku konta' },
    { label: 'Top artysta', value: stats.topArtists[0]?.name ?? '—', hint: 'cały okres' },
    {
      label: 'Top album',
      value: stats.topAlbums[0]?.name ?? '—',
      hint: stats.topAlbums[0]?.artist ?? null,
    },
    { label: 'Top utwór', value: stats.topTracks[0]?.name ?? '—', hint: stats.topTracks[0]?.artist ?? null },
    { label: 'Konto od', value: stats.joinedYear ? String(stats.joinedYear) : '—', hint: 'rok' },
    { label: 'Profil', value: `@${stats.username}`, hint: stats.country ?? 'na Last.fm' },
  ]

  return (
    <section className="mt-16">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-2xl font-semibold tracking-tight">
          Twoje statystyki Last.fm
        </h2>
        <p className="text-xs text-muted-foreground">
          Wyłącznie dane z Last.fm — biblioteka SONORA nie ma na nie wpływu.
        </p>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur"
          >
            <p className="text-xs tracking-[0.18em] text-muted-foreground uppercase">{tile.label}</p>
            <p className="font-display mt-2 truncate text-2xl font-semibold tracking-tight">
              {tile.value}
            </p>
            {tile.hint ? (
              <p className="mt-1 truncate text-sm text-muted-foreground">{tile.hint}</p>
            ) : null}
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {(
          [
            { label: 'Top artyści', items: stats.topArtists, withCover: true },
            { label: 'Top albumy', items: stats.topAlbums, withCover: true },
            { label: 'Top utwory', items: stats.topTracks, withCover: false },
          ] as const
        ).map((column) => (
          <div key={column.label} className="rounded-2xl border border-border/70 bg-card/40 p-5">
            <p className="text-xs tracking-[0.18em] text-muted-foreground uppercase">
              {column.label}
            </p>
            <ul className="mt-3 space-y-2">
              {column.items.slice(0, 5).map((item) => (
                <li key={`${column.label}-${item.name}`} className="flex items-center gap-2.5">
                  {'withCover' in column && column.withCover ? (
                    // Real artwork straight from Last.fm. The placeholder shows
                    // only when the artist genuinely has no image — nothing is
                    // ever substituted or invented.
                    <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted ring-1 ring-border/60">
                      {item.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.image}
                          alt={item.name}
                          loading="lazy"
                          className="size-full object-cover"
                        />
                      ) : (
                        <Music4 className="size-4 text-muted-foreground" />
                      )}
                    </span>
                  ) : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{item.name}</span>
                    {item.artist ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {item.artist}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-primary">
                    {formatCount(item.playcount)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-2xl border border-border/70 bg-card/40 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs tracking-[0.18em] text-muted-foreground uppercase">
            Ostatnie odsłuchy
          </p>
          <a
            href={stats.profileUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-primary hover:underline"
          >
            Profil na Last.fm
          </a>
        </div>
        <ul className="mt-3 divide-y divide-border/60">
          {stats.recent.slice(0, 5).map((track, index) => (
            <li key={`${track.name}-${index}`} className="flex items-center gap-3 py-2">
              <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted ring-1 ring-border/60">
                {track.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={track.image}
                    alt={track.name}
                    loading="lazy"
                    className="size-full object-cover"
                  />
                ) : (
                  <Music4 className="size-3.5 text-muted-foreground" />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">{track.name}</span>
              <span className="shrink-0 truncate text-xs text-muted-foreground">{track.artist}</span>
              <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                {track.playedAt ?? ''}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export default async function HomePage() {
  // The landing page has to survive a database it cannot reach: an unset or
  // unreachable DATABASE_URL must degrade to the signed-out view, never to a
  // 500 on the front door.
  const [account, session] = await Promise.all([
    getAccount().catch(() => null),
    optionalSession().catch(() => null),
  ])

  // One source only: Last.fm. The homepage deliberately queries no SONORA
  // table, so nothing here can be confused with library or catalog data.
  const lastfm = session ? await getLastfmHomeStats(session).catch(() => null) : null

  const ctaHref = account ? '/dashboard' : '/login'
  const ctaLabel = account ? 'Otwórz pulpit' : 'Zaloguj się lub załóż konto'

  return (
    <main className="relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px]"
        aria-hidden
      >
        <div className="absolute left-1/2 top-[-260px] size-[620px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,oklch(0.72_0.16_45/0.28),transparent_62%)] blur-2xl" />
      </div>

      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-7">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
            <Music4 className="size-4 text-primary" />
          </span>
          <span className="font-display text-lg font-semibold tracking-tight">
            SONORA
          </span>
        </Link>

        <nav className="flex items-center gap-1 text-sm">
          <a
            href="#mozliwosci"
            className="hidden rounded-lg px-3 py-2 text-muted-foreground transition hover:text-foreground sm:block"
          >
            Możliwości
          </a>
          <a
            href="#jak-to-dziala"
            className="hidden rounded-lg px-3 py-2 text-muted-foreground transition hover:text-foreground sm:block"
          >
            Jak to działa
          </a>
          <Link
            href={ctaHref}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 font-medium text-primary-foreground transition hover:bg-primary/85"
          >
            {account ? 'Pulpit' : 'Zaloguj'}
            <ArrowRight className="size-3.5" />
          </Link>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-6 pt-16 pb-20 sm:pt-24">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium tracking-wide text-primary">
            <Radio className="size-3.5" />
            Słuchanie · odkrywanie · kolekcjonowanie
          </span>

          <h1 className="font-display mt-6 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
            Twoja muzyka. Twoja historia. Twoje archiwum.
          </h1>

          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">
            SONORA łączy historię odsłuchów z Last.fm, wspólny katalog albumów i Twoją
            osobistą bibliotekę. Odkrywaj muzykę, rozumiej swój gust i zapisuj to, co
            dla Ciebie ważne — bez odtwarzacza i bez udawania serwisu streamingowego.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href={ctaHref}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 font-medium text-primary-foreground shadow-lg shadow-primary/20 transition hover:bg-primary/85"
            >
              {ctaLabel}
              <ArrowRight className="size-4" />
            </Link>
            <a
              href="#jak-to-dziala"
              className="inline-flex h-11 items-center rounded-xl border border-border bg-card/50 px-5 font-medium backdrop-blur transition hover:bg-muted/60"
            >
              Zobacz, jak działa
            </a>
          </div>

          <p className="mt-6 text-sm text-muted-foreground">
            {account ? (
              <>
                Zalogowano jako{' '}
                <span className="text-foreground">{account.login}</span>.
              </>
            ) : (
              'Utwórz konto SONORA i połącz je ze swoim profilem Last.fm.'
            )}
          </p>
        </div>

        {lastfm ? (
          <LastfmPanel stats={lastfm} />
        ) : (
          <div className="mt-16 max-w-2xl rounded-2xl border border-border/70 bg-card/40 p-5">
            <p className="font-display text-lg font-semibold tracking-tight">Historia słuchania, która należy do Ciebie</p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Połącz Last.fm, aby zobaczyć swoje odsłuchy i statystyki. Katalog SONORA oraz
              osobista biblioteka pozostają odrębnymi częściami Twojego muzycznego archiwum.
            </p>
          </div>
        )}

        </section>

      <section
        id="mozliwosci"
        className="mx-auto max-w-6xl scroll-mt-20 px-6 py-20"
      >
        <div className="max-w-2xl">
          <p className="text-xs tracking-[0.2em] text-primary uppercase">
            Możliwości
          </p>
          <h2 className="font-display mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Więcej niż historia odsłuchów
          </h2>
          <p className="mt-4 text-muted-foreground">
            Odsłuchy, katalog i osobista kolekcja mają różne role. SONORA łączy je w jednym
            miejscu, nie zacierając granicy między tym, czego słuchasz, a tym, co zbierasz.
          </p>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <article
              key={feature.title}
              className="group rounded-2xl border border-border/70 bg-card/50 p-6 backdrop-blur transition hover:border-primary/40 hover:bg-card/70"
            >
              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 ring-1 ring-primary/30 transition group-hover:bg-primary/20">
                <feature.icon className="size-5 text-primary" />
              </span>
              <h3 className="font-display mt-4 text-lg font-semibold tracking-tight">
                {feature.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {feature.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section
        id="jak-to-dziala"
        className="mx-auto max-w-6xl scroll-mt-20 px-6 py-20"
      >
        <div className="rounded-3xl border border-border/70 bg-card/40 p-8 backdrop-blur sm:p-12">
          <p className="text-xs tracking-[0.2em] text-primary uppercase">
            Jak to działa
          </p>
          <h2 className="font-display mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Trzy kroki do własnego panelu
          </h2>

          <ol className="mt-10 grid gap-8 md:grid-cols-3">
            {steps.map((item) => (
              <li key={item.step} className="relative">
                <span className="font-display text-4xl font-semibold text-primary/30">
                  {item.step}
                </span>
                <h3 className="font-display mt-3 text-lg font-semibold tracking-tight">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {item.body}
                </p>
              </li>
            ))}
          </ol>

          <div className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/70 bg-background/40 px-6 py-5">
            <p className="text-sm text-muted-foreground">
              Gotowy, żeby zobaczyć swoją historię?
            </p>
            <Link
              href={ctaHref}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 font-medium text-primary-foreground transition hover:bg-primary/85"
            >
              {ctaLabel}
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
      </section>

      <footer className="mx-auto max-w-6xl px-6 py-10 text-sm text-muted-foreground">
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/60 pt-6">
          <p>SONORA — osobiste archiwum i narzędzia do poznawania własnego gustu.</p>
          <p>
            Dane pochodzą z Last.fm i należą do ich właścicieli. Nie jesteśmy
            powiązani z Last.fm.
          </p>
        </div>
      </footer>
    </main>
  )
}
