/**
 * Calls a Next.js server action over HTTP with the exact wire format the
 * browser React runtime produces (React's own encodeReply + Next-Action
 * header), so server actions can be exercised without a browser.
 *
 *   COOKIE="sonora_account=$(node scripts/dev-session.mjs SONORA_LOGIN)" \
 *     node scripts/call-action.mjs <actionId> <path> '<jsonFields>' [--no-prev]
 *
 * Action IDs come from .next/dev/server/server-reference-manifest.json
 * (node.<id>.filename / node.<id>.exportedName).
 * `--no-prev` skips the useActionState prev-state argument.
 */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { encodeReply } = require(
  'next/dist/compiled/react-server-dom-turbopack/cjs/react-server-dom-turbopack-client.node.production.js',
)

const [actionId, path, jsonFields = '{}', ...flags] = process.argv.slice(2)
if (!actionId || !path) {
  console.error(
    "Usage: COOKIE='sonora_account=...' node scripts/call-action.mjs <actionId> <path> '<jsonFields>' [--no-prev]",
  )
  process.exit(1)
}
if (!process.env.COOKIE) {
  console.error('COOKIE is not set. Generate one with scripts/dev-session.mjs <sonora-login>.')
  process.exit(1)
}

const withPrev = !flags.includes('--no-prev')
const fields = JSON.parse(jsonFields)
const form = new FormData()
for (const [key, value] of Object.entries(fields)) {
  if (Array.isArray(value)) {
    for (const item of value) form.append(key, String(item))
  } else if (value !== null && typeof value === 'object') {
    form.append(
      key,
      new Blob([value.content], { type: value.type ?? 'text/plain' }),
      value.filename ?? 'upload.txt',
    )
  } else {
    form.append(key, String(value))
  }
}

const encoded = await encodeReply(withPrev ? [{}, form] : [form])
const body = encoded instanceof FormData ? encoded : new URLSearchParams(encoded)

const res = await fetch(`http://localhost:3000${path}`, {
  method: 'POST',
  headers: {
    'Next-Action': actionId,
    Cookie: process.env.COOKIE,
    Accept: 'text/x-component',
  },
  body,
})

const text = await res.text()
console.log(`STATUS ${res.status}`)
for (const line of text.split('\n')) {
  if (
    line.startsWith('0:') ||
    line.startsWith('1:E') ||
    line.includes('"message"') ||
    line.includes('"error"')
  ) {
    console.log(line.slice(0, 600))
  }
}
