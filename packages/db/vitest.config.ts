import { defineConfig } from "vitest/config";
import { loadRootEnv } from "./src/loadEnv";

// Picks up TEST_DATABASE_URL from the repo-root .env locally (CI sets it directly).
loadRootEnv();

export default defineConfig({
  test: { testTimeout: 20_000, hookTimeout: 60_000 },
});
