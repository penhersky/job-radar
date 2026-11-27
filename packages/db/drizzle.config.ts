import { defineConfig } from "drizzle-kit";
import { parseEnv, WorkerDbEnvSchema } from "@job-radar/config";
import { loadRootEnv } from "./src/loadEnv";

loadRootEnv();
// Migrations run over the Supabase session pooler (DDL + a stable session).
const { DATABASE_URL_SESSION } = parseEnv(WorkerDbEnvSchema, process.env);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dbCredentials: { url: DATABASE_URL_SESSION },
  strict: true,
  verbose: true,
});
