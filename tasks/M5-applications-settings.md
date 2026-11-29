# M5: Applications pipeline, Settings, exports

Goal: replace the sheet's Applications tab completely, and let filters be tuned without code.

Read: `docs/web-ui.md → Applications, Settings`, `docs/data-model.md → applications, settings`.

## Steps
- [x] `/applications` Table view (all columns, filters: status, need follow-up, company, date range) and Board view (kanban by `status`, dnd-kit, optimistic update).
- [x] Application drawer editor (all fields, stage dates, notes, `extra` read-only), used from Applications, Inbox Apply, the Company page and the Jobs side sheet.
- [x] "Add application" manually (for jobs found elsewhere: LinkedIn, e-mail, boards), with company autocomplete and creation.
- [x] Sidebar badge: count of `need_follow_up = true`.
- [x] Company list and detail show application counts (computed). (The counts existed since M3; detail rows now open the drawer, plus an "Add" button.)
- [x] `/settings`: the filters form with regex validation and the live **Try it** box (runs `core/filter` client-side), the candidate markdown editor, Telegram "Send test message", and the notify toggle (`profile.notify.enabled`, new; the scan skips the digest when it's off).
- [x] CSV export route handlers for jobs and applications.

## Acceptance
- [ ] Every application imported from the sheet is visible and editable; moving a card across the board persists.
- [ ] Inbox Apply → the drawer opens with company, position, link and date prefilled; saving shows the card on the board.
- [ ] Changing a filter in Settings affects the next scan (verify with `scan --dry-run`), and an invalid regex is rejected with an inline error.
- [ ] CSV exports open correctly in Google Sheets (UTF-8, quoted fields).
- [ ] After a week of use you no longer open the old sheet. Mark it read-only.

## Notes (2026-11-29)
- Built and tested locally. Route tests (real Postgres) cover: manual create (company linked by name), get, patch (400 on a bad status, date or `extra`; 404 unknown; 401), `PUT /api/settings/:key` (an invalid regex → 400 with the item path; a round-trip; notify toggle), the Telegram test (503 without env, 200, 502 with the token kept out of the message), and both CSV exports (BOM, quoting, Cyrillic, Kyiv times, `extra` columns, filters, 401). `runScan` test: notify off sends nothing and the jobs go out once it's back on. `next build` passes.
- Filter → scan, checked on the dev DB: adding `manager` to the title include list took `scan --source elevenlabs --dry-run` from 0 new / 95 rejected to 5 new / 90 rejected (profile restored afterwards). A changed filter applies to jobs the scan sees for the first time; already stored jobs aren't re-filtered.
- Not yet checked in a browser, because local Google sign-in needs the Supabase setup: the board drag and drop, the drawer from Inbox Apply, the inline regex errors and Try it (their logic is unit-tested in `lib/settings-form.test.ts` and `lib/applications.test.ts`), the 375 px layouts, and opening the CSVs in Google Sheets.
- Netlify needs `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` for the Settings test message.
