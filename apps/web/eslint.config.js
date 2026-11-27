import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { importRules } from "@job-radar/eslint-config";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // Never Playwright, packages/ai or @job-radar/adapters/browser in the web app.
  importRules("web"),
  // UI code reads and writes data only through the /api route handlers (D15).
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["app/api/**", "lib/server/**", "**/*.test.ts", "vitest.config.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@job-radar/db", "@job-radar/db/*"],
              allowTypeImports: true,
              message: "UI code gets data from the /api routes (lib/api/client.ts). Only app/api/** and lib/server/** may use @job-radar/db.",
            },
            {
              group: ["@/lib/server/*", "**/lib/server/*"],
              message: "lib/server is for route handlers only.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
