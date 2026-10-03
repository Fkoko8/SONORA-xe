/**
 * Installs the `@/` alias hook for a Node run.
 *
 * Used as `node --import ./scripts/register-alias.mjs …` by the functional
 * tests, which import application modules directly.
 */
import { register } from 'node:module'

register('./alias-hook.mjs', import.meta.url)