'use client'

import { useActionState, useState } from 'react'
import { Heart, LoaderCircle, Radio, Save } from 'lucide-react'

import {
  loveAction,
  nowPlayingAction,
  scrobbleAction,
  type ActionState,
} from '@/app/actions'

const initial: ActionState = {}

function useSubmit(action: (state: ActionState, formData: FormData) => Promise<ActionState>) {
  return useActionState(action, initial)
}

export function ScrobblePanel({ defaultArtist, defaultTrack }: { defaultArtist?: string; defaultTrack?: string }) {
  const [scrobbleState, scrobbleForm, scrobblePending] = useSubmit(scrobbleAction)
  const [nowPlayingState, nowPlayingForm, nowPlayingPending] = useSubmit(nowPlayingAction)
  const [mode, setMode] = useState<'scrobble' | 'now'>('scrobble')

  const activeForm = mode === 'scrobble' ? scrobbleForm : nowPlayingForm
  const pending = mode === 'scrobble' ? scrobblePending : nowPlayingPending
  const feedback =
    mode === 'scrobble'
      ? scrobbleState
      : nowPlayingState

  return (
    <section className="rounded-2xl border border-border/70 bg-card/60 p-6 backdrop-blur">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight">Wyślij odsłuch</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Zapisz utwór na swoim profilu Last.fm.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-border p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMode('scrobble')}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              mode === 'scrobble'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Scrobble
          </button>
          <button
            type="button"
            onClick={() => setMode('now')}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              mode === 'now'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Teraz grany
          </button>
        </div>
      </header>

      <form action={activeForm} className="mt-5 grid gap-3 sm:grid-cols-2">
        <input
          name="artist"
          required
          defaultValue={defaultArtist}
          placeholder="Artysta"
          className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
        />
        <input
          name="track"
          required
          defaultValue={defaultTrack}
          placeholder="Tytuł utworu"
          className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40"
        />
        <input
          name="album"
          placeholder="Album (opcjonalnie)"
          className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40 sm:col-span-2"
        />
        {mode === 'scrobble' ? (
          <input
            name="timestamp"
            type="datetime-local"
            className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40 sm:col-span-2"
          />
        ) : (
          <input
            name="duration"
            type="number"
            min={1}
            placeholder="Czas trwania w sekundach"
            className="h-10 rounded-lg border border-border bg-background/60 px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/40 sm:col-span-2"
          />
        )}

        <div className="flex items-center gap-3 sm:col-span-2">
          <button
            type="submit"
            disabled={pending}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60"
          >
            {pending ? <LoaderCircle className="size-4 animate-spin" /> : mode === 'scrobble' ? <Save className="size-4" /> : <Radio className="size-4" />}
            {mode === 'scrobble' ? 'Zapisz odsłuch' : 'Ustaw teraz grany'}
          </button>
          {feedback?.message ? (
            <p className="text-sm text-emerald-500">{feedback.message}</p>
          ) : null}
          {feedback?.error ? (
            <p className="text-sm text-destructive">{feedback.error}</p>
          ) : null}
        </div>
      </form>
    </section>
  )
}

export function LoveButton({ artist, track }: { artist: string; track: string }) {
  const [state, formAction, pending] = useSubmit(loveAction)

  return (
    <form action={formAction} className="inline">
      <input type="hidden" name="artist" value={artist} />
      <input type="hidden" name="track" value={track} />
      <input type="hidden" name="loved" value="true" />
      <button
        type="submit"
        disabled={pending}
        title="Dodaj do ulubionych"
        className="rounded-lg border border-border/70 p-2 text-muted-foreground transition hover:border-primary/60 hover:text-primary disabled:opacity-50"
      >
        <Heart className="size-4" />
      </button>
      {state.error ? <span className="sr-only">{state.error}</span> : null}
    </form>
  )
}