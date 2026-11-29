import { defineConfig } from "vitest/config";

// `pnpm --filter @job-radar/adapters test:browser`: needs Chromium (playwright-core install --only-shell chromium).
export default defineConfig({
  test: { include: ["src/**/*.browser.test.ts"], testTimeout: 60_000 },
});
