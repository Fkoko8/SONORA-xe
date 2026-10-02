/**
 * Applies db/schema.sql to the Neon database.
 *
 * Reads DATABASE_URL from the environment, so the connection string never has
 * to be copied into a shell command or a chat message.
 *
 *   node scripts/migrate.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { neon } from '@neondatabase/serverless'

const here = dirname(fileURLToPath(import.meta.url))
const sqlFile = readFileSync(join(here, '..', 'db', 'schema.sql'), 'utf8')

/**
 * Splits a SQL script on statement boundaries while leaving dollar-quoted
 * blocks (DO $$ ... $$) and string literals intact.
 */
function splitStatements(script) {
  const statements = []
  let current = ''
  let dollarTag = null
  let inSingleQuote = false
  let blockCommentDepth = 0

  for (let i = 0; i < script.length; i += 1) {
    const char = script[i]
    const rest = script.slice(i)

    if (blockCommentDepth > 0) {
      if (rest.startsWith('/*')) {
        blockCommentDepth += 1
        i += 1
      } else if (rest.startsWith('*/')) {
        blockCommentDepth -= 1
        i += 1
      }
      continue
    }

    if (dollarTag) {
      if (rest.startsWith(dollarTag)) {
        current += dollarTag
        i += dollarTag.length - 1
        dollarTag = null
        continue
      }
    } else if (inSingleQuote) {
      if (char === "'") inSingleQuote = false
    } else if (char === "'") {
      inSingleQuote = true
    } else if (char === '$') {
      const match = rest.match(/^\$[A-Za-z_]*\$/)
      if (match) {
        dollarTag = match[0]
        current += dollarTag
        i += dollarTag.length - 1
        continue
      }
    } else if (rest.startsWith('/*')) {
      // Postgres block comments nest, so track the depth.
      blockCommentDepth = 1
      i += 1
      continue
    } else if (char === '-' && rest.startsWith('--')) {
      const newline = script.indexOf('\n', i)
      i = newline === -1 ? script.length : newline
      continue
    } else if (char === ';') {
      statements.push(current.trim())
      current = ''
      continue
    }

    current += char
  }

  if (current.trim()) statements.push(current.trim())
  return statements.filter((statement) => statement.length > 0)
}

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Add it in Settings → Environment first.')
  process.exit(1)
}

const client = neon(url)
const statements = splitStatements(sqlFile)

let applied = 0
for (const statement of statements) {
  const label = statement.split('\n')[0].slice(0, 72)
  try {
    await client.query(statement)
    applied += 1
    console.log(`  ok  ${label}`)
  } catch (error) {
    console.error(`FAIL  ${label}`)
    console.error(`      ${error.message}`)
    process.exit(1)
  }
}

console.log(`\nApplied ${applied} statements.`)
