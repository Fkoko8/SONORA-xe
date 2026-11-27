import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8')
const workflow = readFileSync(new URL('../.github/workflows/quality.yml', import.meta.url), 'utf8')

assert.match(
  dockerfile,
  /node_modules\/\.pnpm\/@neondatabase\+serverless@1\.2\.0\/node_modules\/@neondatabase\/serverless/,
  'runner image must include the Neon driver used by scripts/migrate.mjs',
)
assert.match(
  workflow,
  /docker compose run --rm --no-deps sonora node scripts\/migrate\.mjs/,
  'VPS rollout must apply migrations before replacing the running container',
)

console.log('VPS migration runtime regression tests passed.')
