# M2: Applied matching, Telegram digest, daily cron

Goal: a useful daily digest in Telegram. **After M2 the tool is usable, even before the UI.** (The rule filter was built in M1.)

Needs: a Telegram bot token and chat id; GitHub repo secrets (`DATABASE_URL_SESSION`, `TELEGRAM_*`, `APP_URL`).
Read: `docs/pipeline.md` steps 9, 11 and 12, and `docs/ops.md` (Telegram, `scan.yml`).

## Steps
- [x] Applied matching against `applications` (normalized job link, plus the company and title fallback); link `applications.job_id`. (`core/applied.ts`; runs over all open unapplied jobs after the inserts.)
- [x] `core/digest.ts` (pure model) → `packages/notify` render (HTML escaping, chunking at company boundaries) + send (429 retry). Snapshot tests for the render. Until M6 there are no scores: list every candidate, ordered by interest then `first_seen_at`.
- [x] Set `notified_at` after a successful send (per delivered message). A failure → run `partial`, retried next run.
- [x] A short failure message to Telegram when the run fails (also when the DB is unreachable; credentials redacted).
- [x] `.github/workflows/scan.yml` as in `docs/ops.md` (Playwright steps commented until M4). `ci.yml` `migrate` job enabled.
- [x] Extras: `telegram:test`, `digest:preview`; dry-run prints the digest preview.

## Acceptance
- [ ] A full scan over all configured sources finishes in < 5 minutes.
- [ ] The digest arrives grouped by company with working links; jobs already applied to are absent.
- [ ] Scanning twice → the second digest has no repeated jobs (no message if `notifyWhenEmpty: false`).
- [ ] Cron and the manual "Run workflow" in GitHub both work (the runner reaches Supabase over the session pooler).
- [ ] A bad Telegram token → run `partial`; after fixing it, the next run delivers the missed jobs.
