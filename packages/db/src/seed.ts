// `pnpm db:seed`: insert settings defaults from config/*.example.* if missing.
import { parseEnv, WorkerDbEnvSchema } from "@job-radar/config";
import { closeDb, createWorkerDb } from "./client";
import { loadRootEnv } from "./loadEnv";
import { seedSettings } from "./seedSettings";

loadRootEnv();
const { DATABASE_URL_SESSION } = parseEnv(WorkerDbEnvSchema, process.env);
const db = createWorkerDb(DATABASE_URL_SESSION, { max: 1 });
try {
  const inserted = await seedSettings(db);
  console.log(inserted.length ? `seeded: ${inserted.join(", ")}` : "settings already present; nothing to do");
} finally {
  await closeDb(db);
}
