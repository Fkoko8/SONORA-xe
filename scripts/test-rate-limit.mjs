import assert from 'node:assert/strict'
import { SlidingWindowRateLimiter } from '../lib/rate-limit.ts'
const limiter = new SlidingWindowRateLimiter(2, 100)
assert.equal(limiter.check('ip:account', 1_000).allowed, true)
limiter.record('ip:account', 1_000)
assert.equal(limiter.check('ip:account', 1_050).remaining, 1)
limiter.record('ip:account', 1_050)
const blocked = limiter.check('ip:account', 1_075)
assert.equal(blocked.allowed, false)
assert.equal(blocked.retryAfterMs, 25)
assert.equal(limiter.check('ip:account', 1_101).allowed, true)
limiter.reset('ip:account')
assert.equal(limiter.check('ip:account', 1_101).remaining, 2)
console.log('Rate limit tests passed.')
