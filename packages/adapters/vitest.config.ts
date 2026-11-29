import { defineConfig } from "vitest/config";

// Real-Chromium tests (*.browser.test.ts) run only via `test:browser` (vitest.browser.config.ts).
export default defineConfig({
  test: { exclude: ["**/node_modules/**", "**/*.browser.test.ts"] },
});
