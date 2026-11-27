# M2: Rule filter, applied matching, Telegram digest, daily cron

Goal: a useful daily digest in Telegram. **After M2 the tool is usable, even before the UI.**

Needs: a Telegram bot token and chat id; GitHub repo secrets.
Read: `docs/filtering-scoring.md` §1, `docs/pipeline.md` steps 7, 9, 11 and 12, and `docs/ops.md` (Telegram, `scan.yml`).

## Steps
- [ ] `core/filter.ts`, driven by `settings.profile.filters`. Table tests with ≥ 30 real title and location pairs from the fixtures, including: "Remote – US only", "Remote (EMEA)", "Hybrid, Warsaw", "Founding Engineer", "Senior Software Engineer, Support", "Staff Full-Stack Engineer (Next.js…)", "Engineering Manager".
- [ ] Applied matching against `applications` (normalized job link, plus the company and title fallback); link `applications.job_id`.
- [ ] `core/digest.ts` (pure model) → `packages/notify` render (HTML escaping, chunking at company boundaries) + send (429 retry). Snapshot tests for the render.
- [ ] Set `notified_at` after a successful send. A failure → run `partial`, retried next run.
- [ ] A short failure message to Telegram when the run fails.
- [ ] `.github/workflows/scan.yml` as in `docs/ops.md`.

## Acceptance
- [ ] A full scan over all configured sources finishes in < 5 minutes.
- [ ] The digest arrives grouped by company with working links; jobs already applied to are absent.
- [ ] Scanning twice → the second digest has no repeated jobs (no message if `notifyWhenEmpty: false`).
- [ ] Cron and the manual "Run workflow" in GitHub both work.
- [ ] A bad Telegram token → run `partial`; after fixing it, the next run delivers the missed jobs.
