import assert from 'node:assert/strict'

import { discoveryRecencyWeight, scoreDiscoverySeed } from '../lib/discovery-engine.ts'

const now = 1_800_000_000
const recent = discoveryRecencyWeight(now - 86_400, now)
const old = discoveryRecencyWeight(now - 365 * 86_400, now)

assert.ok(recent > old)
assert.ok(old >= 0.55)
assert.ok(recent <= 1)
assert.equal(discoveryRecencyWeight(now + 10_000, now), 1)
assert.ok(scoreDiscoverySeed(20, now - 86_400, now) > scoreDiscoverySeed(2, now - 86_400, now))
assert.ok(scoreDiscoverySeed(20, now - 365 * 86_400, now) > 0)

console.log('Discovery engine tests passed.')
