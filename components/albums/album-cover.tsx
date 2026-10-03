'use client'

import { useEffect, useRef, useState } from 'react'
import { Disc3 } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * Cover art comes from Last.fm's image CDN, which returns a placeholder for
 * releases without artwork and can fail outright. Rather than checking every
 * URL server-side, the image swaps itself for a placeholder on error.
 *
 * The reveal is deliberately not tied to the `load` event alone. When the
 * browser already holds the image — a revisit, or a cached cover — the load
 * event can fire before React attaches its handler, and a cover gated purely on
 * that event stays invisible forever: the page looked empty until navigating to
 * an album and back, which remounts the component and catches the event. The
 * `complete` check below covers exactly that case.
 */
export function AlbumCover({
  src,
  alt,
  className,
  iconClassName,
}: {
  src?: string | null
  alt: string
  className?: string
  iconClassName?: string
}) {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const imageRef = useRef<HTMLImageElement>(null)

  // A new source starts over, and an image the browser has already finished
  // loading is revealed without waiting for an event that will not come again.
  useEffect(() => {
    setFailed(false)
    setLoaded(false)

    const image = imageRef.current
    if (image?.complete) {
      if (image.naturalWidth > 0) setLoaded(true)
      else setFailed(true)
    }
  }, [src])

  const showImage = Boolean(src) && !failed

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-muted ring-1 ring-border/60',
        className,
      )}
    >
      {showImage ? (
        <>
          {/* A quiet placeholder underneath, so a slow image has something to
              cover rather than flashing an empty box. */}
          {!loaded ? <div className="absolute inset-0 animate-pulse bg-muted" /> : null}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={src}
            ref={imageRef}
            src={src as string}
            alt={alt}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={cn(
              'size-full object-cover transition-opacity duration-500',
              loaded ? 'opacity-100' : 'opacity-0',
            )}
          />
        </>
      ) : (
        <div className="flex size-full items-center justify-center text-muted-foreground">
          <Disc3 className={cn('size-6', iconClassName)} />
        </div>
      )}
    </div>
  )
}