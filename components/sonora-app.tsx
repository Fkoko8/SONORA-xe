'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  Album,
  BarChart3,
  BookOpen,
  ChevronRight,
  Compass,
  Disc3,
  Flame,
  Heart,
  Library,
  ListMusic,
  Menu,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  Settings,
  Shuffle,
  Star,
  Trophy,
  X,
  Radio,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Clock3,
  Unplug,
} from 'lucide-react'

const albums = [
  { title: 'Nevermind', artist: 'Nirvana', year: '1991', rating: '9.2', cover: 'https://images.unsplash.com/photo-1524368535928-5b5e00ddc76b?auto=format&fit=crop&w=700&q=85', tone: 'from-violet-500/30' },
  { title: 'OK Computer', artist: 'Radiohead', year: '1997', rating: '9.6', cover: 'https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&w=700&q=85', tone: 'from-sky-500/30' },
  { title: 'Grace', artist: 'Jeff Buckley', year: '1994', rating: '9.4', cover: 'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=700&q=85', tone: 'from-amber-500/30' },
  { title: 'Lateralus', artist: 'Tool', year: '2001', rating: '9.1', cover: 'https://images.unsplash.com/photo-1506157786151-b8491531f063?auto=format&fit=crop&w=700&q=85', tone: 'from-fuchsia-500/30' },
  { title: 'Dirt', artist: 'Alice in Chains', year: '1992', rating: '8.8', cover: 'https://images.unsplash.com/photo-1524650359799-842906ca1c06?auto=format&fit=crop&w=700&q=85', tone: 'from-rose-500/30' },
]

const chartData = [
  { day: '01', plays: 2 }, { day: '04', plays: 5 }, { day: '07', plays: 3 }, { day: '10', plays: 8 },
  { day: '13', plays: 6 }, { day: '16', plays: 11 }, { day: '19', plays: 7 }, { day: '22', plays: 14 },
  { day: '25', plays: 10 }, { day: '28', plays: 16 }, { day: '30', plays: 13 },
]

const navItems = [
  { label: 'Dashboard', href: '/', icon: BarChart3 }, { label: 'My Library', href: '/library', icon: Library }, { label: 'Rankings', href: '/rankings', icon: Trophy },
  { label: 'Roulette', href: '/roulette', icon: Shuffle }, { label: 'Discover', href: '/discover', icon: Compass }, { label: 'Statistics', href: '/statistics', icon: ListMusic }, { label: 'Last.fm', href: '/lastfm', icon: Radio },
]

function AlbumCover({ album, className = '' }: { album: typeof albums[number]; className?: string }) {
  return <div className={`relative overflow-hidden rounded-xl bg-gradient-to-br ${album.tone} ${className}`}><img src={album.cover} alt={`${album.title} cover`} className="size-full object-cover transition-transform duration-500 group-hover:scale-105" /><div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" /></div>
}

function LastFmPanel() {
  const [syncing, setSyncing] = useState(false)
  const [connected, setConnected] = useState(false)

  function handleSync() {
    setSyncing(true)
    window.setTimeout(() => setSyncing(false), 1200)
  }

  return <div className="mx-auto max-w-[1080px]">
    <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
      <div><p className="mb-2 text-xs font-medium uppercase tracking-[0.16em] text-[#A78BFA]">Integrations</p><h1 className="font-[family-name:var(--font-display)] text-3xl font-medium tracking-[-0.05em] sm:text-[38px]">Last.fm connection<span className="text-[#A78BFA]">.</span></h1><p className="mt-2 max-w-xl text-sm text-[#777580]">Bring your scrobbles into Sonora without giving the frontend access to your API credentials.</p></div>
      <span className="flex items-center gap-2 text-xs text-[#686771]"><ShieldCheck size={14} className="text-[#A78BFA]" /> Private by default</span>
    </div>
    <div className="grid gap-5 lg:grid-cols-[1.35fr_.65fr]">
      <section className="rounded-2xl border border-white/[0.08] bg-[#121216] p-5 sm:p-7">
        <div className="flex items-start justify-between gap-4"><div className="flex items-center gap-4"><div className="grid size-12 place-items-center rounded-xl bg-[#D92323] text-white"><Radio size={22} /></div><div><h2 className="font-[family-name:var(--font-display)] text-xl tracking-[-0.03em]">Last.fm</h2><p className="mt-1 text-xs text-[#777580]">Official Web Services API</p></div></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] ${connected ? 'bg-emerald-400/10 text-emerald-300' : 'bg-white/[0.06] text-[#92919A]'}`}>{connected ? 'Connected' : 'Not connected'}</span></div>
        <div className="mt-8 rounded-xl border border-[#A78BFA]/15 bg-[#A78BFA]/[0.05] p-4"><div className="flex gap-3"><ExternalLink size={16} className="mt-0.5 shrink-0 text-[#C4B5FD]" /><p className="text-xs leading-relaxed text-[#B8B5C0]">Authorization opens Last.fm in a new secure window. Your API secret and session key are handled server-side and are never sent to the browser.</p></div></div>
        {!connected ? <button onClick={() => setConnected(true)} className="mt-6 flex items-center gap-2 rounded-lg bg-[#A78BFA] px-4 py-2.5 text-xs font-semibold text-[#100C1F] transition-transform hover:scale-[1.02]"><Radio size={15} /> Connect Last.fm</button> : <div className="mt-6 flex flex-wrap gap-3"><button onClick={handleSync} disabled={syncing} className="flex items-center gap-2 rounded-lg bg-[#A78BFA] px-4 py-2.5 text-xs font-semibold text-[#100C1F] disabled:opacity-60"><RefreshCw size={15} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Syncing…' : 'Sync now'}</button><button onClick={() => setConnected(false)} className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2.5 text-xs text-[#92919A] hover:border-white/20 hover:text-white"><Unplug size={15} /> Disconnect</button></div>}
      </section>
      <aside className="rounded-2xl border border-white/[0.08] bg-[#121216] p-5 sm:p-7"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#686771]">Sync coverage</p><div className="mt-5 flex flex-col gap-4">{[['Recent tracks','Incremental'],['Top artists','Weekly'],['Top albums','Weekly'],['Listening history','Private']].map(([label, value]) => <div key={label} className="flex items-center justify-between border-b border-white/[0.06] pb-3 last:border-0 last:pb-0"><span className="text-xs text-[#92919A]">{label}</span><span className="text-[10px] font-medium text-[#C4B5FD]">{value}</span></div>)}</div><div className="mt-7 flex items-center gap-2 text-[11px] text-[#686771]"><Clock3 size={14} /> Last sync: not yet</div></aside>
    </div>
    <section className="mt-5 grid gap-4 sm:grid-cols-3">{[['0','Scrobbles imported'],['—','Top artist'],['—','Listening streak']].map(([value,label]) => <div key={label} className="rounded-xl border border-white/[0.08] bg-[#121216] p-5"><p className="font-[family-name:var(--font-display)] text-2xl">{value}</p><p className="mt-2 text-xs text-[#686771]">{label}</p></div>)}</section>
  </div>
}

type SonoraView = 'dashboard' | 'library' | 'rankings' | 'roulette' | 'discover' | 'statistics' | 'lastfm'

function RouteContent({ view }: { view: Exclude<SonoraView, 'dashboard'> }) {
  const content = {
    library: { eyebrow: 'Your collection', title: 'My library.', description: 'Every record, organized around your listening life.', action: 'Add album' },
    rankings: { eyebrow: 'Personal rankings', title: 'Your rankings.', description: 'A living order of the albums that define your taste.', action: 'Rank albums' },
    roulette: { eyebrow: 'Discovery mode', title: 'Spin the roulette.', description: 'Let the collection choose what you listen to next.', action: 'Spin now' },
    discover: { eyebrow: 'Curated discovery', title: 'Discover something new.', description: 'Explore essential records and find your next favorite.', action: 'Explore picks' },
    statistics: { eyebrow: 'Listening intelligence', title: 'Your statistics.', description: 'See the patterns behind your personal music library.', action: 'View insights' },
    lastfm: { eyebrow: 'Integrations', title: 'Last.fm connection.', description: 'Bring your scrobbles into Sonora without giving the frontend access to your credentials.', action: 'Connect Last.fm' },
  }[view]

  if (view === 'lastfm') return <LastFmPanel />

  return <div className="mx-auto max-w-[1080px]">
    <div className="mb-9 flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><p className="mb-2 text-xs font-medium uppercase tracking-[0.16em] text-[#A78BFA]">{content.eyebrow}</p><h1 className="font-[family-name:var(--font-display)] text-3xl font-medium tracking-[-0.05em] sm:text-[38px]">{content.title}</h1><p className="mt-2 text-sm text-[#777580]">{content.description}</p></div><button className="flex w-fit items-center gap-2 rounded-lg bg-[#A78BFA] px-4 py-2.5 text-sm font-medium text-[#100C1F]"><Plus size={16} /> {content.action}</button></div>
    <div className="rounded-2xl border border-white/[0.08] bg-[#121216] p-5 sm:p-7"><div className="flex items-center justify-between border-b border-white/[0.07] pb-5"><div><h2 className="font-[family-name:var(--font-display)] text-xl tracking-[-0.03em]">{view === 'library' ? 'Albums in your collection' : view === 'rankings' ? 'Highest rated albums' : view === 'roulette' ? 'Ready to discover' : view === 'discover' ? 'Recommended for you' : 'Listening overview'}</h2><p className="mt-1 text-xs text-[#686771]">Connect your Supabase account to load your personal data.</p></div><span className="rounded-full bg-[#A78BFA]/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#C4B5FD]">Empty for now</span></div><div className="grid min-h-48 place-items-center py-10 text-center"><div><Album size={28} className="mx-auto text-[#A78BFA]/70" /><p className="mt-4 text-sm text-[#92919A]">Your {view} workspace is ready.</p><p className="mt-1 text-xs text-[#686771]">Add your first album to start building this view.</p></div></div></div>
  </div>
}

export default function SonoraApp({ view = 'dashboard' }: { view?: SonoraView }) {
  const pathname = usePathname()
  const activeNav = navItems.find((item) => item.href === pathname)?.label ?? 'Dashboard'
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [searchOpen, setSearchOpen] = useState(false)
  const [favorite, setFavorite] = useState(false)
  const [dashboard, setDashboard] = useState<{ albums: typeof albums; stats: { albums: number; listened: number; rated: number; average: number | null; favorites: number } } | null>(null)
  const [dataState, setDataState] = useState<'loading' | 'ready' | 'unauthenticated' | 'error'>('loading')
  const greeting = useMemo(() => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date()), [])

  useEffect(() => {
    let active = true
    fetch('/api/dashboard', { credentials: 'include' })
      .then(async (response) => {
        if (response.status === 401) return { state: 'unauthenticated' as const }
        if (!response.ok) throw new Error('dashboard')
        return { state: 'ready' as const, payload: await response.json() }
      })
      .then((result) => {
        if (!active) return
        if (result.state === 'unauthenticated') return setDataState(result.state)
        setDashboard({ albums: result.payload.albums, stats: result.payload.stats })
        setDataState('ready')
      })
      .catch(() => active && setDataState('error'))
    return () => { active = false }
  }, [])

  const displayAlbums = dashboard?.albums?.length ? dashboard.albums : []
  const stats = dashboard?.stats ?? { albums: 0, listened: 0, rated: 0, average: null, favorites: 0 }

  return (
    <main className="min-h-screen bg-[#0A0A0C] text-[#F4F3F5]">
      <aside className={`fixed inset-y-0 left-0 z-30 hidden border-r border-white/[0.07] bg-[#0D0D10] transition-all duration-300 lg:flex lg:flex-col ${sidebarOpen ? 'w-[248px]' : 'w-[76px]'}`}>
        <div className="flex h-20 items-center gap-3 px-6">
          <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#A78BFA] text-[#100C1F]"><Disc3 size={18} strokeWidth={2.5} /></div>
          {sidebarOpen && <span className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-[-0.04em]">sonora</span>}
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-3 pt-8">
          <p className={`mb-3 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#5F5E68] ${!sidebarOpen && 'sr-only'}`}>Workspace</p>
          {navItems.map(({ label, href, icon: Icon }) => <Link key={label} href={href} aria-label={label} className={`group flex h-11 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${activeNav === label ? 'bg-[#A78BFA]/12 text-[#C4B5FD]' : 'text-[#92919A] hover:bg-white/[0.04] hover:text-white'}`}><Icon size={18} strokeWidth={1.8} /><span className={!sidebarOpen ? 'sr-only' : ''}>{label}</span>{activeNav === label && sidebarOpen && <span className="ml-auto size-1.5 rounded-full bg-[#A78BFA]" />}</Link>)}
        </nav>
        <div className="border-t border-white/[0.07] p-3"><Link href="/lastfm" className="flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-[#92919A] transition-colors hover:bg-white/[0.04] hover:text-white"><Settings size={18} strokeWidth={1.8} /><span className={!sidebarOpen ? 'sr-only' : ''}>Settings</span></Link><div className="mt-4 flex items-center gap-3 rounded-lg px-3 py-2"><div className="grid size-8 shrink-0 place-items-center rounded-full bg-[#312B44] text-xs font-medium text-[#C4B5FD]">AK</div>{sidebarOpen && <div className="min-w-0"><p className="truncate text-xs font-medium">Alex Kim</p><p className="truncate text-[11px] text-[#686771]">Personal account</p></div>}</div></div>
      </aside>

      <section className={`transition-all duration-300 ${sidebarOpen ? 'lg:pl-[248px]' : 'lg:pl-[76px]'}`}>
        <header className="flex h-20 items-center justify-between border-b border-white/[0.07] px-5 sm:px-8 lg:px-10"><div className="flex items-center gap-3"><button onClick={() => setSidebarOpen(!sidebarOpen)} className="hidden rounded-lg p-2 text-[#92919A] hover:bg-white/[0.05] hover:text-white lg:block" aria-label="Toggle sidebar">{sidebarOpen ? <Menu size={19} /> : <Menu size={19} />}</button><div className="grid size-8 place-items-center rounded-lg bg-[#A78BFA] text-[#100C1F] lg:hidden"><Disc3 size={18} /></div><span className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-[-0.04em] lg:hidden">sonora</span><div className="hidden h-5 w-px bg-white/10 sm:block" /><span className="hidden text-xs text-[#686771] sm:block">{activeNav}</span></div><div className="flex items-center gap-2"><div className={`flex items-center overflow-hidden rounded-lg border border-white/[0.07] bg-white/[0.025] transition-all ${searchOpen ? 'w-52' : 'w-10'}`}><button onClick={() => setSearchOpen(!searchOpen)} className="grid size-10 shrink-0 place-items-center text-[#92919A] hover:text-white" aria-label="Search"><Search size={17} /></button>{searchOpen && <input autoFocus placeholder="Search library" className="w-full bg-transparent pr-3 text-xs outline-none placeholder:text-[#5F5E68]" />}</div><button className="hidden size-10 place-items-center rounded-lg text-[#92919A] hover:bg-white/[0.05] hover:text-white sm:grid" aria-label="Add album"><Plus size={18} /></button><div className="grid size-9 place-items-center rounded-full bg-[#312B44] text-[11px] font-medium text-[#C4B5FD] lg:hidden">AK</div></div></header>

        <div className="mx-auto max-w-[1440px] px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
          {view !== 'dashboard' ? <RouteContent view={view} /> : <>
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-9 flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><p className="mb-2 text-xs font-medium text-[#777580]">{greeting}</p><h1 className="font-[family-name:var(--font-display)] text-3xl font-medium tracking-[-0.05em] sm:text-[38px]">Good morning, Alex<span className="text-[#A78BFA]">.</span></h1><p className="mt-2 text-sm text-[#777580]">Your listening world, beautifully organized.</p></div><button className="flex w-fit items-center gap-2 rounded-lg bg-[#A78BFA] px-4 py-2.5 text-sm font-medium text-[#100C1F] transition-transform hover:scale-[1.02]"><Plus size={16} /> Add album</button></motion.div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">{[['Albums', String(stats.albums), Library], ['Listened', String(stats.listened), Play], ['Rated', String(stats.rated), Star], ['Avg. rating', stats.average === null ? '—' : stats.average.toFixed(1), Trophy], ['Favorites', String(stats.favorites), Heart]].map(([label, value, Icon], index) => <motion.div key={label as string} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * .05 }} className="rounded-xl border border-white/[0.07] bg-[#121216] p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><span className="text-[11px] font-medium uppercase tracking-[0.1em] text-[#686771]">{label as string}</span><Icon size={15} className="text-[#777580]" /></div><p className="font-[family-name:var(--font-display)] text-2xl font-medium tracking-[-0.04em]">{value as string}</p></motion.div>)}</div>

          <div className="mt-8 grid gap-8 xl:grid-cols-[1fr_360px]">
            <div className="min-w-0"><div className="mb-4 flex items-center justify-between"><div><h2 className="font-[family-name:var(--font-display)] text-xl tracking-[-0.03em]">Recently added</h2><p className="mt-1 text-xs text-[#686771]">Your latest additions to the collection</p></div><button className="flex items-center gap-1 text-xs text-[#A78BFA] hover:text-[#C4B5FD]">View library <ChevronRight size={14} /></button></div><div className="grid grid-cols-3 gap-3 sm:grid-cols-5">{dataState === 'loading' ? <p className="col-span-full rounded-xl border border-white/[0.07] bg-[#121216] p-6 text-sm text-[#777580]">Loading your library…</p> : dataState === 'unauthenticated' ? <p className="col-span-full rounded-xl border border-[#A78BFA]/20 bg-[#161320] p-6 text-sm text-[#B8B5C0]">Sign in to load your personal library.</p> : dataState === 'error' ? <p className="col-span-full rounded-xl border border-red-400/20 bg-red-400/[0.05] p-6 text-sm text-red-200">We couldn&apos;t load your library.</p> : displayAlbums.length === 0 ? <p className="col-span-full rounded-xl border border-white/[0.07] bg-[#121216] p-6 text-sm text-[#777580]">Your library is empty.</p> : displayAlbums.map((album, i) => <motion.div key={album.title} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .1 + i * .06 }} className="group min-w-0 cursor-pointer"><AlbumCover album={album} className="aspect-square" /><div className="mt-3 min-w-0"><p className="truncate text-sm font-medium">{album.title}</p><p className="mt-0.5 truncate text-xs text-[#686771]">{album.artist}</p></div></motion.div>)}</div>

              <div className="mt-10 mb-4 flex items-end justify-between"><div><h2 className="font-[family-name:var(--font-display)] text-xl tracking-[-0.03em]">Top rated</h2><p className="mt-1 text-xs text-[#686771]">The albums that define your taste</p></div><button className="text-xs text-[#A78BFA] hover:text-[#C4B5FD]">Open rankings</button></div><div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#121216]">{displayAlbums.slice(0, 4).map((album, index) => <div key={album.title} className="flex items-center gap-4 border-b border-white/[0.06] px-4 py-3 last:border-0 sm:px-5"><span className="w-4 text-xs text-[#686771]">0{index + 1}</span><AlbumCover album={album} className="size-10 shrink-0 rounded-lg" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{album.title}</p><p className="truncate text-xs text-[#686771]">{album.artist} · {album.year}</p></div><span className="hidden text-xs text-[#686771] sm:block">{index % 2 === 0 ? 'Alternative' : 'Rock'}</span><div className="flex items-center gap-1 rounded-md bg-[#A78BFA]/10 px-2 py-1 text-xs font-medium text-[#C4B5FD]"><Star size={11} fill="currentColor" /> {album.rating}</div><button className="text-[#686771] hover:text-white" aria-label={`More options for ${album.title}`}><MoreHorizontal size={17} /></button></div>)}</div></div>

            <div className="flex flex-col gap-6"><div className="relative overflow-hidden rounded-xl border border-[#A78BFA]/20 bg-[#161320] p-6"><div className="absolute -right-10 -top-10 size-36 rounded-full bg-[#A78BFA]/15 blur-3xl" /><div className="relative"><div className="mb-7 flex items-center justify-between"><span className="grid size-9 place-items-center rounded-lg bg-[#A78BFA]/15 text-[#C4B5FD]"><Shuffle size={17} /></span><span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#777580]">Discovery mode</span></div><h3 className="max-w-[220px] font-[family-name:var(--font-display)] text-2xl leading-tight tracking-[-0.04em]">Find your next favorite album.</h3><p className="mt-3 text-xs leading-relaxed text-[#92919A]">Let the collection surprise you. A new record is one spin away.</p><button className="mt-6 flex items-center gap-2 rounded-lg bg-[#A78BFA] px-4 py-2.5 text-xs font-semibold text-[#100C1F] transition-transform hover:scale-[1.02]"><Play size={14} fill="currentColor" /> Spin the roulette</button></div></div><div className="rounded-xl border border-white/[0.07] bg-[#121216] p-5"><div className="mb-4 flex items-center justify-between"><div><h3 className="font-[family-name:var(--font-display)] text-lg tracking-[-0.03em]">Listening activity</h3><p className="mt-1 text-[11px] text-[#686771]">Last 30 days</p></div><span className="text-xs font-medium text-[#A78BFA]">86 albums</span></div><div className="h-[142px] w-full"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 8, right: 0, left: -26, bottom: 0 }}><defs><linearGradient id="activityFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#A78BFA" stopOpacity={0.32} /><stop offset="100%" stopColor="#A78BFA" stopOpacity={0} /></linearGradient></defs><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#686771', fontSize: 10 }} /><YAxis hide domain={[0, 18]} /><Tooltip contentStyle={{ background: '#19191F', border: '1px solid rgba(255,255,255,.1)', borderRadius: 8, fontSize: 11 }} cursor={{ stroke: 'rgba(167,139,250,.25)' }} /><Area type="monotone" dataKey="plays" stroke="#A78BFA" strokeWidth={2} fill="url(#activityFill)" /></AreaChart></ResponsiveContainer></div></div></div>
          </div>

          <div className="mt-10 rounded-xl border border-white/[0.07] bg-[#121216] p-5 sm:p-6"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"><div><div className="mb-2 flex items-center gap-2"><Flame size={15} className="text-[#C4B5FD]" /><span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#A78BFA]">Your current mood</span></div><h2 className="font-[family-name:var(--font-display)] text-xl tracking-[-0.03em]">A little more intensity?</h2><p className="mt-1 text-xs text-[#777580]">You have 12 albums waiting in your heavy rotation.</p></div><button onClick={() => setFavorite(!favorite)} className={`flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs transition-colors ${favorite ? 'border-[#A78BFA]/30 bg-[#A78BFA]/10 text-[#C4B5FD]' : 'border-white/10 text-[#92919A] hover:border-white/20 hover:text-white'}`}><Heart size={14} fill={favorite ? 'currentColor' : 'none'} /> {favorite ? 'Saved' : 'Explore collection'}</button></div></div>
          </>}
        </div>
        <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-white/[0.08] bg-[#0D0D10]/95 px-2 pb-2 pt-2 backdrop-blur-lg lg:hidden">{navItems.slice(0, 5).map(({ label, href, icon: Icon }) => <Link key={label} href={href} aria-label={label} className={`flex flex-col items-center gap-1 py-1.5 text-[10px] ${activeNav === label ? 'text-[#C4B5FD]' : 'text-[#686771]'}`}><Icon size={17} /><span>{label === 'Dashboard' ? 'Home' : label.split(' ')[0]}</span></Link>)}</nav>
      </section>
    </main>
  )
}
