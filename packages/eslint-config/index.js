// Shared flat ESLint config for Job Radar.
// Encodes the dependency rules from docs/architecture.md → "Dependency rules".
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const PLAYWRIGHT = ["playwright", "playwright-core", "@playwright/*", "playwright/*"];

const ws = (name) => [`@job-radar/${name}`, `@job-radar/${name}/*`];

/**
 * Workspace packages each target may NOT import.
 * core → nothing; adapters → core, config; ai → core, adapters, config;
 * notify → core, config; db → core, config; config → nothing;
 * web → db, core, config, adapters (never the browser entry), notify; worker → everything.
 */
const FORBIDDEN = {
  core: { patterns: ["@job-radar/*", "node:*", ...PLAYWRIGHT], message: "packages/core is pure: no workspace deps, no Node built-ins, no Playwright." },
  config: { patterns: ["@job-radar/*", "node:*", ...PLAYWRIGHT], message: "packages/config must stay dependency-free and browser-safe." },
  adapters: { patterns: [...ws("db"), ...ws("ai"), ...ws("notify")], message: "adapters may import only core and config." },
  ai: { patterns: [...ws("db"), ...ws("notify")], message: "ai may import only core, adapters and config." },
  notify: { patterns: [...ws("db"), ...ws("ai"), ...ws("adapters"), ...PLAYWRIGHT], message: "notify may import only core and config." },
  db: { patterns: [...ws("ai"), ...ws("adapters"), ...ws("notify"), ...PLAYWRIGHT], message: "db may import only core and config." },
  web: { patterns: [...ws("ai"), "@job-radar/adapters/browser", ...PLAYWRIGHT], message: "apps/web must never import Playwright, packages/ai or the adapters browser entry point." },
  worker: { patterns: [], message: "" },
};

/** Purity rules for packages/core (no process.env, no Date.now). */
const pureRules = {
  "no-restricted-globals": [
    "error",
    { name: "process", message: "core is pure: pass values in instead of reading process." },
    { name: "fetch", message: "core is pure: no network." },
    { name: "Buffer", message: "core must run in the browser: no Buffer." },
  ],
  "no-restricted-properties": [
    "error",
    { object: "Date", property: "now", message: "core is pure: pass `now` in." },
    { object: "Math", property: "random", message: "core is deterministic." },
  ],
};

/**
 * @param {keyof typeof FORBIDDEN} target
 * @param {{ ignores?: string[] }} [opts]
 */
export function forTarget(target, opts = {}) {
  const forbidden = FORBIDDEN[target];
  if (!forbidden) throw new Error(`Unknown eslint target: ${target}`);

  const restrictImports = forbidden.patterns.length
    ? {
        "no-restricted-imports": [
          "error",
          { patterns: [{ group: forbidden.patterns, message: forbidden.message }] },
        ],
      }
    : {};

  const config = [
    { ignores: ["node_modules/**", "dist/**", ".next/**", ".turbo/**", "coverage/**", "migrations/**", ...(opts.ignores ?? [])] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
      files: ["**/*.{ts,tsx,js,mjs}"],
      rules: {
        "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
        "@typescript-eslint/consistent-type-imports": "error",
      },
    },
    {
      // Dependency rules apply to source code, not to tooling files like eslint.config.js.
      files: ["src/**/*.{ts,tsx,js,mjs}"],
      // Tests of pure packages may read fixtures with node:fs.
      ignores: target === "core" || target === "config" ? ["**/*.test.ts"] : [],
      rules: restrictImports,
    },
  ];
  if (target === "core") {
    config.push({ files: ["src/**/*.ts"], ignores: ["src/**/*.test.ts"], rules: pureRules });
  }
  return config;
}

/**
 * Only the dependency-rule block, for apps that bring their own base config
 * (apps/web uses eslint-config-next, which already registers typescript-eslint).
 * @param {keyof typeof FORBIDDEN} target
 */
export function importRules(target) {
  const forbidden = FORBIDDEN[target];
  if (!forbidden) throw new Error(`Unknown eslint target: ${target}`);
  return {
    files: ["**/*.{ts,tsx,js,mjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: forbidden.patterns, message: forbidden.message }] },
      ],
    },
  };
}

export { FORBIDDEN };
