import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Picks up TEST_DATABASE_URL from the repo-root .env locally (CI sets it directly).
const rootEnv = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 60_000 },
});
