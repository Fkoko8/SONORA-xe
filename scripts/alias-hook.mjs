/**
 * Lets a plain Node script import application modules.
 *
 * The app resolves `@/lib/...` through the bundler's alias, which bare Node
 * does not know about. Mapping it here means the functional tests exercise the
 * real `lib/albums.ts` / `lib/collections.ts` code instead of a copy of their
 * SQL, so a passing run says the application behaves — not just that a
 * hand-written query would.
 *
 * Registered by scripts/register-alias.mjs.
 */
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('@/')) {
    const path = `../${specifier.slice(2)}`
    return next(new URL(`${path}.ts`, import.meta.url).href, context)
  }
  return next(specifier, context)
}