import "server-only";
import { parseEnv, WebDbEnvSchema } from "@job-radar/config";
import { createWebDb, type Db } from "@job-radar/db";

// One client per server instance (also survives dev hot reloads).
const globalForDb = globalThis as unknown as { jobRadarDb?: Db };

export function getDb(): Db {
  if (!globalForDb.jobRadarDb) {
    const { DATABASE_URL } = parseEnv(WebDbEnvSchema, process.env);
    globalForDb.jobRadarDb = createWebDb(DATABASE_URL);
  }
  return globalForDb.jobRadarDb;
}
