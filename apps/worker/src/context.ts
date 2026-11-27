import { closeDb, createWorkerDb, type Db } from "@job-radar/db";
import { dbEnv } from "./env";
import { createLogger, type Logger } from "./log";

/** Open the worker DB (session pooler), run `fn`, always close. */
export async function withWorker<T>(fn: (ctx: { db: Db; log: Logger }) => Promise<T>): Promise<T> {
  const { DATABASE_URL_SESSION } = dbEnv();
  const db = createWorkerDb(DATABASE_URL_SESSION);
  const log = createLogger();
  try {
    return await fn({ db, log });
  } finally {
    await closeDb(db);
    log.flush?.();
  }
}
