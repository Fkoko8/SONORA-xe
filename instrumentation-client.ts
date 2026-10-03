/**
 * Development-only workaround for a known Next.js/React bug:
 * https://github.com/vercel/next.js/issues/86060
 *
 * React's dev-only component timing calls `performance.measure()` with a
 * negative timestamp when a server component interrupts its own render with
 * `redirect()` (our auth guards) or `notFound()`. The dev overlay then shows
 * "Failed to execute 'measure' on 'Performance': '​Page' cannot have a
 * negative time stamp" even though the page itself rendered fine.
 *
 * This wrapper swallows exactly that failure — and only in development. The
 * instrumentation never ships to production, and any other error still
 * propagates unchanged.
 */
if (
  process.env.NODE_ENV === 'development' &&
  typeof performance !== 'undefined' &&
  typeof performance.measure === 'function'
) {
  const originalMeasure = performance.measure.bind(performance)

  performance.measure = ((
    ...args: Parameters<typeof originalMeasure>
  ): PerformanceMeasure | undefined => {
    try {
      return originalMeasure(...args)
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      const isKnownTimestampBug =
        error instanceof TypeError &&
        (message.includes('negative time stamp') ||
          message.includes('cannot be negative'))
      if (isKnownTimestampBug) return undefined
      throw error
    }
  }) as typeof performance.measure
}
