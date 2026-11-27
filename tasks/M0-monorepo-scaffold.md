# M0: Monorepo scaffold

Goal: a Turborepo with all workspaces wired up, a Next.js shell, a worker CLI skeleton, a DB connection and CI. No features yet.

Needs: a Supabase project (`DATABASE_URL` transaction pooler, `DATABASE_URL_SESSION` session pooler; see `docs/ops.md → Supabase`). Everything except the DB acceptance checks can be built without it.

## Steps
- [ ] Root: `pnpm-workspace.yaml` (`apps/*`, `packages/*`), `turbo.json` (tasks from `architecture.md`), `.nvmrc` (22), `packageManager: pnpm@10.x` (via corepack), root scripts (`dev`, `worker`, `db:*`, `test`, `typecheck`, `lint`), prettier.
- [ ] `packages/tsconfig` (base, nextjs, node) and `packages/eslint-config` (flat config, typescript-eslint, with the import restrictions from `architecture.md → Dependency rules`).
- [ ] `packages/core`, `adapters`, `db`, `ai` (empty stub until M6), `notify`, `config`: internal TS packages (`"exports": {".": "./src/index.ts"}`), each with `typecheck`, `lint` and `test` scripts and a placeholder test.
- [ ] `packages/core/src/types.ts` exactly as in `docs/data-model.md`. Add `@noble/hashes` (sync sha1; `core` must run in the browser).
- [ ] `packages/config`: `WebEnvSchema`, `WorkerEnvSchema` (the `LLM_*` vars optional) and `ProfileSchema` (mirrors `config/profile.example.yaml`), plus `parseEnv(schema)` with readable errors that name the missing variables.
- [ ] `packages/db`: Drizzle + `postgres` (postgres.js). `src/client.ts` exports `createWebDb(DATABASE_URL)` (`prepare: false`, small pool) and `createWorkerDb(DATABASE_URL_SESSION)`. `drizzle.config.ts` uses `DATABASE_URL_SESSION`. An empty `schema/index.ts`. Scripts `db:generate`, `db:migrate`, `db:studio`.
- [ ] `packages/adapters/src/http/client.ts`: fetch wrapper with timeout, retries (network errors, 429 honoring `Retry-After`, 5xx; backoff 1 s then 3 s), a per-host limiter (1 in flight), the UA header, and JSON/text helpers. Tests against a local `http.createServer`.
- [ ] `apps/web`: create-next-app (App Router, TS, Tailwind, ESLint), shadcn/ui init, `transpilePackages` for the workspace packages, an app shell layout with the sidebar from `web-ui.md` and placeholder pages, and a `/api/health` route that runs `select 1`.
- [ ] `apps/worker`: `src/cli.ts` with commander or cac; registers every command from `CLAUDE.md`. Unimplemented ones print `not implemented (Mx)` and exit with code 2. `pnpm worker <cmd>` runs it via tsx.
- [ ] `.github/workflows/ci.yml`: install, then `turbo run typecheck lint test`.
- [ ] `.env.example` files per app (copy from the root `.env.example`), and a `.gitignore`.

## Acceptance
- [ ] `pnpm typecheck && pnpm lint && pnpm test` pass from the root, and turbo caching works (the second run shows cache hits).
- [ ] `pnpm dev` shows the shell with the sidebar; `/api/health` returns `{ok:true}` against Supabase.
- [ ] `pnpm worker scan --help` lists the options; a missing env var produces an error naming it.
- [ ] A lint error appears if `apps/web` imports `playwright`.
- [ ] HTTP client tests: timeout, retry on 503, no retry on 404, per-host serialization.
