// Separate entry point `@job-radar/adapters/browser` (worker only).
// Playwright browser pool + `browser` adapter arrive in M4. apps/web must never import this
// (enforced by @job-radar/eslint-config).
export {};
