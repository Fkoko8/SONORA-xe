import { neon, type NeonQueryFunction, type NeonQueryPromise } from '@neondatabase/serverless'

type Client = NeonQueryFunction<false, false>

let client: Client | null = null

/** Lazily created so a missing DATABASE_URL never breaks the build. */
export function sql(): Client {
  const url = process.env.DATABASE_URL
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. Add it in Settings → Environment (Neon connection string).',
    )
  }
  client ??= neon(url)
  return client
}

export function hasDatabase() {
  return Boolean(process.env.DATABASE_URL)
}

type Query = NeonQueryPromise<false, false, Record<string, unknown>[]>

/**
 * Plain parameterized query builder. Used where SQL has to be assembled
 * dynamically (filters, sorting), because tagged templates cannot express
 * optional clauses. Values always travel as $1..$n parameters.
 */
export function q(text: string, params: unknown[] = []): Query {
  return sql().query(text, params) as unknown as Query
}

/**
 * Every read and write runs inside one transaction that first drops into a
 * non-BYPASSRLS role and then publishes the Last.fm username as
 * `app.username`.
 *
 * Both steps are required. The connection string belongs to Neon's owner
 * role, which has `rolbypassrls`, and Postgres silently ignores RLS for such
 * roles — so without the `set local role` the policies would be decorative.
 */
export async function asUser(
  username: string,
  queries: Query[],
): Promise<Record<string, unknown>[][]> {
  const db = sql()
  const results = await db.transaction([
    db.query('set local role sonora_app'),
    db`select set_config('app.username', ${username}, true)`,
    ...queries,
  ])
  // Drop the two setup results; callers only care about their own queries.
  return results.slice(2) as Record<string, unknown>[][]
}

export async function asUserOne<T>(
  username: string,
  queries: Query[],
): Promise<T | null> {
  const results = await asUser(username, queries)
  return (results[0]?.[0] as T) ?? null
}

/** Escape hatch for admin/migration work that needs the owner connection. */
export async function ownerQuery(query: Query): Promise<Record<string, unknown>[]> {
  return (await query) as unknown as Record<string, unknown>[]
}