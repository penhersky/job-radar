import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index";

export type Db = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql };

/**
 * Prisma-style params that Supabase's "ORMs" tab adds (e.g. `?pgbouncer=true`).
 * postgres.js would forward unknown query params to the server as runtime settings, which fails.
 */
const ORM_ONLY_PARAMS = ["pgbouncer", "connection_limit", "pool_timeout", "schema"];

export function sanitizeDatabaseUrl(url: string): string {
  const parsed = new URL(url);
  for (const p of ORM_ONLY_PARAMS) parsed.searchParams.delete(p);
  return parsed.toString();
}

/**
 * Web (serverless on Netlify) → Supabase transaction pooler (port 6543).
 * The transaction pooler can't use prepared statements, so `prepare: false`.
 */
export function createWebDb(url: string): Db {
  const client = postgres(sanitizeDatabaseUrl(url), {
    prepare: false,
    max: 3,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  return drizzle(client, { schema });
}

/**
 * Worker, migrations, seed → Supabase session pooler (port 5432).
 * One stable session per connection, so session-level advisory locks and
 * multi-statement transactions behave.
 */
export function createWorkerDb(url: string, opts: { max?: number } = {}): Db {
  const client = postgres(sanitizeDatabaseUrl(url), {
    max: opts.max ?? 5,
    idle_timeout: 30,
    connect_timeout: 15,
  });
  return drizzle(client, { schema });
}

export async function closeDb(db: Db): Promise<void> {
  await db.$client.end({ timeout: 5 });
}
