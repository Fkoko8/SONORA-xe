import assert from 'node:assert/strict'

import {
  albumKey,
  albumTrackKey,
  artistKey,
  dateToOrdinal,
  getZonedDateParts,
  isWithinDateRange,
  monthKey,
  normalizeMetadata,
  ordinalToDate,
  trackKey,
} from '../lib/analytics/core/index.ts'

assert.equal(normalizeMetadata('  Ｔｈｅ   Artist  '), 'the artist')
assert.equal(artistKey('Artist'), 'artist')
assert.equal(albumKey('Artist', 'Album'), 'artist::album')
assert.equal(trackKey('Artist', 'Song'), 'artist::song')
assert.equal(albumTrackKey('Artist', 'Album', 'Song'), 'artist::album::song')
assert.equal(albumTrackKey('Artist', null, 'Song'), 'artist::song')

const winter = getZonedDateParts(new Date('2026-01-15T22:30:00.000Z'))
assert.equal(winter.date, '2026-01-15')
assert.equal(winter.hour, 23)
assert.equal(winter.weekday, 3)

const summer = getZonedDateParts(new Date('2026-07-15T22:30:00.000Z'))
assert.equal(summer.date, '2026-07-16')
assert.equal(summer.hour, 0)
assert.equal(summer.weekday, 3)

assert.equal(monthKey(new Date('2026-12-31T23:30:00.000Z')), '2027-01')
assert.equal(ordinalToDate(dateToOrdinal('2024-02-29')), '2024-02-29')
assert.equal(isWithinDateRange('2026-05-10', { from: '2026-05-01', to: '2026-05-31' }), true)
assert.equal(isWithinDateRange('2026-06-01', { from: '2026-05-01', to: '2026-05-31' }), false)
assert.throws(() => dateToOrdinal('2025-02-29'), RangeError)
assert.throws(() => getZonedDateParts(new Date(Number.NaN)), RangeError)

console.log('Analytics core tests passed.')
