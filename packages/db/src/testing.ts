// Test helper (node only): a fresh, migrated database per test file.
// Exported as `@job-radar/db/testing`; never import from app code.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { closeDb, createWorkerDb, type Db } from "./client";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

export interface TestDb {
  db: Db;
  url: string;
  /** Drop the database. */
  cleanup(): Promise<void>;
}

/** `TEST_DATABASE_URL` or undefined (tests should `describe.skipIf(!testDatabaseUrl())`). */
export const testDatabaseUrl = () => process.env.TEST_DATABASE_URL || undefined;

/** Create `jr_t_<random>` on the TEST_DATABASE_URL server, apply all migrations, return a client. */
export async function createTestDb(): Promise<TestDb> {
  const base = testDatabaseUrl();
  if (!base) throw new Error("TEST_DATABASE_URL is not set");
  const name = `jr_t_${randomBytes(5).toString("hex")}`;
  const admin = postgres(base, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${name}`);
  await admin.end();

  const url = new URL(base);
  url.pathname = `/${name}`;
  const db = createWorkerDb(url.toString(), { max: 4 });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });

  return {
    db,
    url: url.toString(),
    async cleanup() {
      await closeDb(db);
      const a = postgres(base, { max: 1, onnotice: () => {} });
      await a.unsafe(`drop database if exists ${name} with (force)`);
      await a.end();
    },
  };
}
