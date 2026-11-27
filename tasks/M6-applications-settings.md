# M6: Applications pipeline, Settings, exports

Goal: replace the sheet's Applications tab completely, and let filters be tuned without code.

Read: `docs/web-ui.md → Applications, Settings`, `docs/data-model.md → applications, settings`.

## Steps
- [ ] `/applications` Table view (all columns, filters: status, need follow-up, company, date range) and Board view (kanban by `status`, dnd-kit, optimistic update).
- [ ] Application drawer editor (all fields, stage dates, notes, `extra` read-only), used from Applications, Inbox Apply, the Company page and the Jobs side sheet.
- [ ] "Add application" manually (for jobs found elsewhere: LinkedIn, e-mail, boards), with company autocomplete and creation.
- [ ] Sidebar badge: count of `need_follow_up = true`.
- [ ] Company list and detail show application counts (computed).
- [ ] `/settings`: the filters form with regex validation and the live **Try it** box (runs `core/filter` client-side), the candidate markdown editor, Telegram "Send test message", and the notify toggle.
- [ ] CSV export route handlers for jobs and applications.

## Acceptance
- [ ] Every application imported from the sheet is visible and editable; moving a card across the board persists.
- [ ] Inbox Apply → the drawer opens with company, position, link and date prefilled; saving shows the card on the board.
- [ ] Changing a filter in Settings affects the next scan (verify with `scan --dry-run`), and an invalid regex is rejected with an inline error.
- [ ] CSV exports open correctly in Google Sheets (UTF-8, quoted fields).
- [ ] After a week of use you no longer open the old sheet. Mark it read-only.
