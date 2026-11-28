import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Repo-root `.env` (one file for all local tools). CI and the web host set real env vars instead. */
export const ROOT_ENV_PATH = fileURLToPath(new URL("../../../.env", import.meta.url));

/** Load the repo-root `.env` into process.env if it exists. Existing variables win. */
export function loadRootEnv(): void {
  if (existsSync(ROOT_ENV_PATH)) process.loadEnvFile(ROOT_ENV_PATH);
}
