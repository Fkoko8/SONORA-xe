const DAY_MS = 86_400_000

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function getFormatter(timeZone: string) {
  let formatter = formatterCache.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
    formatterCache.set(timeZone, formatter)
  }
  return formatter
}

/** Extract calendar fields in an explicit IANA time zone (DST-safe). */
export function getZonedDateParts(date: Date | number, timeZone = 'Europe/Warsaw') {
  const value = date instanceof Date ? date : new Date(date)
  if (!Number.isFinite(value.getTime())) throw new RangeError('Invalid date supplied to analytics')

  const fields = Object.fromEntries(
    getFormatter(timeZone).formatToParts(value).map((part) => [part.type, part.value]),
  )
  const year = Number(fields.year)
  const month = Number(fields.month)
  const day = Number(fields.day)
  const hour = Number(fields.hour)
  const dateKey = `${fields.year}-${fields.month}-${fields.day}`
  const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay()

  return {
    date: dateKey,
    year,
    month,
    day,
    hour,
    weekday: (weekday + 6) % 7,
  }
}

export function dateToOrdinal(date: string): number {
  const match = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(date)
  if (!match) throw new RangeError(`Invalid calendar date: ${date}`)
  const [, year, month, day] = match
  const value = Date.UTC(Number(year), Number(month) - 1, Number(day))
  const parsed = new Date(value)
  if (
    parsed.getUTCFullYear() !== Number(year) ||
    parsed.getUTCMonth() !== Number(month) - 1 ||
    parsed.getUTCDate() !== Number(day)
  ) throw new RangeError(`Invalid calendar date: ${date}`)
  return Math.floor(value / DAY_MS)
}

export function ordinalToDate(ordinal: number): string {
  if (!Number.isInteger(ordinal)) throw new RangeError('Day ordinal must be an integer')
  return new Date(ordinal * DAY_MS).toISOString().slice(0, 10)
}

export function monthKey(date: Date | number, timeZone = 'Europe/Warsaw'): string {
  const parts = getZonedDateParts(date, timeZone)
  return `${parts.year}-${String(parts.month).padStart(2, '0')}`
}

export function isWithinDateRange(date: string, range?: { from?: string; to?: string }): boolean {
  if (!range) return true
  return (!range.from || date >= range.from) && (!range.to || date <= range.to)
}
