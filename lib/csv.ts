/**
 * Minimal CSV reader/writer for library import & export.
 *
 * Written by hand on purpose: the project has no CSV dependency, and the
 * format we need is a plain table with quoted fields. Every value is treated
 * as a string — parsing into album fields stays in the caller, which already
 * validates them with zod.
 */

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  // Strip the UTF-8 BOM that Excel likes to prepend.
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]

    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }

    if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (char === '\r') {
      // Ignore; \n handles the line break.
    } else {
      field += char
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows.filter((entry) => entry.some((value) => value.trim() !== ''))
}

/** Turns CSV text into objects keyed by the header row. */
export function csvToObjects(text: string): Array<Record<string, string>> {
  const rows = parseCsv(text)
  if (rows.length < 2) return []

  const header = rows[0].map((value) => value.trim().toLowerCase())
  return rows.slice(1).map((values) => {
    const entry: Record<string, string> = {}
    header.forEach((key, index) => {
      entry[key] = (values[index] ?? '').trim()
    })
    return entry
  })
}

export function toCsvValue(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`
  }
  return raw
}

export function objectsToCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const lines = [headers.map(toCsvValue).join(',')]
  for (const row of rows) {
    lines.push(headers.map((header) => toCsvValue(row[header])).join(','))
  }
  return lines.join('\r\n')
}
