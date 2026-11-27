import { AppUrlEnvSchema, parseEnv, TelegramEnvSchema, WorkerDbEnvSchema } from "@job-radar/config";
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

/** Telegram + APP_URL, needed by any run that sends the digest. */
export const notifyEnv = () => workerEnv(TelegramEnvSchema.extend(AppUrlEnvSchema.shape));

/** APP_URL when it's set and valid (links in previews), else the local dev URL. */
export function appUrlOrLocal(): string {
  const env = workerEnv(AppUrlEnvSchema.partial().catch({}));
  return env.APP_URL ?? "http://localhost:3000";
}

/** The current GitHub Actions run, when running in one. */
export function githubRunUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = env;
  return GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_RUN_ID
    ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
    : undefined;
}
