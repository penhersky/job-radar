import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { importRules } from "@job-radar/eslint-config";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // Never Playwright, packages/ai or @job-radar/adapters/browser in the web app.
  importRules("web"),
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
