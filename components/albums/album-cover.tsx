'use client'

import { useState } from 'react'
import { Disc3 } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * Cover art comes from Cover Art Archive, which returns 404 for releases
 * without artwork. Rather than checking every URL server-side, the image swaps
 * itself for a placeholder on error.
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
          {!loaded ? <div className="absolute inset-0 animate-pulse bg-muted" /> : null}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src as string}
            alt={alt}
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={cn(
              'size-full object-cover transition duration-500',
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
