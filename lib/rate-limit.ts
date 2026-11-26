/**
 * Process-local sliding-window limiter for authentication endpoints.
 * Multi-replica/serverless deployments must replace this with shared storage.
 */
export type RateLimitStatus = { allowed: boolean; retryAfterMs: number; remaining: number }
export class SlidingWindowRateLimiter {
  private readonly attempts = new Map<string, number[]>()
  private readonly maxAttempts: number
  private readonly windowMs: number
  private readonly maxKeys: number

  constructor(maxAttempts: number, windowMs: number, maxKeys = 10_000) {
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || !Number.isFinite(windowMs) || windowMs < 1) {
      throw new RangeError('Rate limit parameters must be positive')
    }
    this.maxAttempts = maxAttempts
    this.windowMs = windowMs
    this.maxKeys = maxKeys
  }
  check(key: string, now = Date.now()): RateLimitStatus {
    const active = this.activeAttempts(key, now)
    const allowed = active.length < this.maxAttempts
    return { allowed, retryAfterMs: allowed ? 0 : Math.max(0, active[0] + this.windowMs - now), remaining: Math.max(0, this.maxAttempts - active.length) }
  }
  record(key: string, now = Date.now()): void {
    const active = this.activeAttempts(key, now)
    active.push(now)
    this.attempts.set(key, active)
    if (this.attempts.size > this.maxKeys) this.prune(now)
  }
  reset(key: string): void { this.attempts.delete(key) }
  private activeAttempts(key: string, now: number): number[] {
    const active = (this.attempts.get(key) ?? []).filter((timestamp) => timestamp > now - this.windowMs)
    if (active.length) this.attempts.set(key, active)
    else this.attempts.delete(key)
    return active
  }
  private prune(now: number): void {
    for (const [key, values] of this.attempts) {
      const active = values.filter((timestamp) => timestamp > now - this.windowMs)
      if (active.length) this.attempts.set(key, active)
      else this.attempts.delete(key)
    }
  }
}
export const loginFailureLimiter = new SlidingWindowRateLimiter(8, 15 * 60 * 1000)
export const registrationLimiter = new SlidingWindowRateLimiter(4, 60 * 60 * 1000)
