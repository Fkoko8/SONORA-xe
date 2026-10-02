import { neon, type NeonQueryFunction, type NeonQueryPromise } from '@neondatabase/serverless'

type Client = NeonQueryFunction<false, false>

let client: Client | null = null

/**
 * Raw client on the owner connection.
 *
 * WARNING: Neon's owner role has `rolbypassrls`, so queries sent straight
 * through this client ignore every Row Level Security policy. Application code
 * must go through `asUser` / `asInstance` instead; this exists only for
 * migrations and diagnostics.
 */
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
 * non-BYPASSRLS role and then publishes the caller's identity.
 *
 * Both steps are required. The connection string belongs to Neon's owner
 * role, which has `rolbypassrls`, and Postgres silently ignores RLS for such
 * roles — so without the `set local role` the policies would be decorative.
 *
 * Two identities are published because there are two:
 *   app.account_id — the local SONORA account (accounts, sessions, Last.fm links)
 *   app.username   — the linked Last.fm login (the library tables)
 */
async function asIdentity(
  identity: { accountId?: string | null; sessionToken?: string | null; username?: string | null },
  queries: Query[],
): Promise<Record<string, unknown>[][]> {
  const db = sql()
  const setup = [db.query('set local role sonora_app')]

  if (identity.accountId) {
    setup.push(db`select set_config('app.account_id', ${identity.accountId}, true)`)
  }
  if (identity.sessionToken) {
    setup.push(db`select set_config('app.session_token', ${identity.sessionToken}, true)`)
  }
  if (identity.username) {
    setup.push(db`select set_config('app.username', ${identity.username}, true)`)
  }

  const results = await db.transaction([...setup, ...queries])
  // Drop the setup results; callers only care about their own queries.
  return results.slice(setup.length) as Record<string, unknown>[][]
}

/**
 * Runs as a signed-in local account, optionally together with the Last.fm login
 * it is linked to, so one transaction can touch both the account tables and the
 * library tables.
 */
export async function asAccount(
  accountId: string,
  username: string | null,
  queries: Query[],
): Promise<Record<string, unknown>[][]> {
  return asIdentity({ accountId, username }, queries)
}

/** Library access, keyed by the linked Last.fm login. */
export async function asUser(
  username: string,
  queries: Query[],
): Promise<Record<string, unknown>[][]> {
  return asIdentity({ username }, queries)
}

/**
 * Identity used for instance-level configuration (the Last.fm app
 * credentials), which has to be readable *before* anyone is signed in — the
 * connect screen needs them to start the authorization in the first place.
 *
 * It is deliberately not a real Last.fm username, so it can never collide with
 * a user's own rows, and RLS still applies: without an identity nothing is
 * visible, which keeps isolation failing closed.
 */
export const INSTANCE_IDENTITY = '__sonora_instance__'

export async function asInstance(
  queries: Query[],
): Promise<Record<string, unknown>[][]> {
  return asUser(INSTANCE_IDENTITY, queries)
}

export async function asInstanceOne<T>(queries: Query[]): Promise<T | null> {
  return asUserOne<T>(INSTANCE_IDENTITY, queries)
}

/**
 * No identity at all. Only the SECURITY DEFINER entry points for signing up and
 * signing in may run under this, because those two statements necessarily
 * happen before the caller knows who they are.
 */
export async function asAnonymous(queries: Query[]): Promise<Record<string, unknown>[][]> {
  return asIdentity({}, queries)
}

/**
 * Looks a session up by the hash of its cookie token, for the one statement that
 * runs before the account id is known. It can only ever match that single row:
 * the policy compares the published hash against `token_hash`.
 */
export async function asSessionTokenOne<T>(
  tokenHash: string,
  queries: Query[],
): Promise<T | null> {
  const results = await asIdentity({ sessionToken: tokenHash }, queries)
  return (results[0]?.[0] as T) ?? null
}

export async function asUserOne<T>(
  username: string,
  queries: Query[],
): Promise<T | null> {
  const results = await asUser(username, queries)
  return (results[0]?.[0] as T) ?? null
}

export async function asAccountOne<T>(
  accountId: string,
  username: string | null,
  queries: Query[],
): Promise<T | null> {
  const results = await asAccount(accountId, username, queries)
  return (results[0]?.[0] as T) ?? null
}

