/**
 * Vercel production build:
 *   1. Apply database migrations before Next.js compiles server code.
 *   2. Leave Preview and local builds read-only.
 *
 * DATABASE_URL must be configured in Vercel's Production environment.
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function runNode(script) {
  const result = spawnSync(process.execPath, [join(root, script)], {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
  })

  if (result.error) {
    console.error(result.error)
    return 1
  }

  return result.status ?? 1
}

const isVercelProduction =
  process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production'

if (isVercelProduction) {
  if (!process.env.DATABASE_URL) {
    console.error('[vercel-build] DATABASE_URL is required for production migrations.')
    process.exit(1)
  }

  console.log('[vercel-build] Applying database migrations...')
  const migrationExit = runNode('scripts/migrate.mjs')
  if (migrationExit !== 0) {
    console.error('[vercel-build] Migration failed; stopping the deployment.')
    process.exit(migrationExit)
  }
} else {
  console.log('[vercel-build] Skipping automatic migrations outside Vercel Production.')
}

const nextCli = join(root, 'node_modules', 'next', 'dist', 'bin', 'next')
const build = spawnSync(process.execPath, [nextCli, 'build'], {
  cwd: root,
  env: process.env,
  stdio: 'inherit',
})

if (build.error) {
  console.error(build.error)
  process.exit(1)
}

process.exit(build.status ?? 1)
