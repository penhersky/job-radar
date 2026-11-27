import { parseEnv, WorkerDbEnvSchema } from "@job-radar/config";
import { loadRootEnv } from "@job-radar/db/load-env";
import type { z } from "zod";

let loaded = false;

/** Load the repo-root .env once (locally), then validate the given schema against process.env. */
export function workerEnv<S extends z.ZodType>(schema: S): z.infer<S> {
  if (!loaded) {
    loadRootEnv();
    loaded = true;
  }
  return parseEnv(schema, process.env);
}

export const dbEnv = () => workerEnv(WorkerDbEnvSchema);
