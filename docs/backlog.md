# Backlog (after the MVP)

- **Telegram bot commands** (webhook in `apps/web/app/api/telegram`): `/scan`, `/today`, and inline buttons Apply / Later / Skip on digest items that update `jobs.triage`.
- **Job boards** through official feeds or email alerts: parse LinkedIn, Wellfound or Djinni alert e-mails via the Gmail API into jobs (`source.adapter = email`).
- **Weekly `pg_dump` backup** as a GitHub Actions artifact.
- **Analytics page**: response rate by resource, company size and interest; time from application to first call.
- **"Why it matches" + intro draft** helper on a job (a note to copy, never auto-sent).
- **Description diffing**: notify when an applied job changes or closes.
- **Move the worker** off GitHub Actions to a small always-on container (Fly.io, Railway, or AWS ECS/Lambda container) if runner startup (20–60 s) starts to annoy, then add SSE progress.
- **Multi-user** (other job seekers): per-user settings, sources and jobs. That's a product decision; it needs a tenancy model, quotas and terms of use for scraping.
