import Link from 'next/link'
import {
  ArrowRight,
  Disc3,
  Heart,
  Music4,
  Radio,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react'

import { getAccount } from '@/lib/auth'

const features = [
  {
    icon: Disc3,
    title: 'Pełna historia odsłuchów',
    description:
      'Ostatnie utwory prosto z profilu, z okładkami, albumami i znacznikami czasu — bez wychodzenia z aplikacji.',
  },
  {
    icon: Radio,
    title: 'Tryb „teraz grany”',
    description:
      'Oznacz słuchaną właśnie piosenkę, a status pojawi się na profilu Last.fm w czasie rzeczywistym.',
  },
  {
    icon: TrendingUp,
    title: 'Top artyści, albumy, utwory',
    description:
      'Statystyki całego okresu, dokładnie tak, jak je liczy Last.fm — w jednym widoku.',
  },
  {
    icon: Heart,
    title: 'Ulubione w zasięgu kciuka',
    description:
      'Dodawaj utwory do ulubionych bez opuszczania pulpitu.',
  },
  {
    icon: ShieldCheck,
    title: 'Jedno hasło, konto tylko Twoje',
    description:
      'Logujesz się hasłem do konta SONORA. Hasło jest hashowane algorytmem scrypt i nigdy nie opuszcza serwera w postaci jawnej.',
  },
  {
    icon: Sparkles,
    title: 'Last.fm podpięty raz',
    description:
      'Przyznajesz dostęp na Last.fm tylko przy pierwszym podpięciu. Klucz sesji leży u nas zaszyfrowany, więc kolejne logowania są natychmiastowe.',
  },
]

const steps = [
  {
    step: '01',
    title: 'Załóż konto w SONORA',
    body: 'Login i hasło. To Twoja własna tożsamość w aplikacji — bazę danych trzymasz u siebie.',
  },
  {
    step: '02',
    title: 'Podepnij konto Last.fm',
    body: 'Jedno przekierowanie i przyznanie dostępu. Dalej logujesz się już tylko hasłem do SONORA.',
  },
  {
    step: '03',
    title: 'Słuchaj i zapisuj',
    body: 'Panel pokazuje historię, a nowe odsłuchy i status „teraz grany” lecą prosto na profil.',
  },
]

export default async function HomePage() {
  const account = await getAccount()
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
        <div className="absolute left-[12%] top-[60px] size-[320px] rounded-full bg-[radial-gradient(circle,oklch(0.58_0.18_285/0.22),transparent_65%)] blur-2xl" />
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
            Publiczne API Last.fm 2.0
          </span>

          <h1 className="font-display mt-6 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
            Twoja muzyka, cała historia,
            <span className="bg-gradient-to-br from-primary to-amber-200 bg-clip-text text-transparent">
              {' '}
              w jednym panelu
            </span>
          </h1>

          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">
            SONORA to lekki pulpit zbudowany wprost na API Last.fm. Załóż
            konto, podepnij Last.fm, przejrzyj odsłuchy, top artystów i
            ulubione — a nowe wpisy dodawaj jednym kliknięciem.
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
              'Darmowe konto w SONORA. Konto Last.fm podepniesz jednym kliknięciem.'
            )}
          </p>
        </div>

        <div className="mt-16 grid gap-4 sm:grid-cols-3">
          {[
            { label: 'Ostatnie odsłuchy', value: '18', hint: 'najświeższych wpisów' },
            { label: 'Top artyści', value: '12', hint: 'całego okresu' },
            { label: 'Ulubione', value: '∞', hint: 'jednym kliknięciem' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-border/70 bg-card/50 p-5 backdrop-blur"
            >
              <p className="text-xs tracking-[0.18em] text-muted-foreground uppercase">
                {stat.label}
              </p>
              <p className="font-display mt-2 text-3xl font-semibold">{stat.value}</p>
              <p className="mt-1 text-sm text-muted-foreground">{stat.hint}</p>
            </div>
          ))}
        </div>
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
            Wszystko, co oferuje Last.fm, w czytelnej formie
          </h2>
          <p className="mt-4 text-muted-foreground">
            Zamiast przeskakiwać między zakładkami, masz jeden ekran z całym
            kontekstem Twojej biblioteki.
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
          <p>SONORA — cienka warstwa nad publicznym API Last.fm.</p>
          <p>
            Dane pochodzą z Last.fm i należą do ich właścicieli. Nie jesteśmy
            powiązani z Last.fm.
          </p>
        </div>
      </footer>
    </main>
  )
}