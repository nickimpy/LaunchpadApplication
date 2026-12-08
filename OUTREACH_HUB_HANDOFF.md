# Outreach Hub: session handoff

Written 2026-12-08 for whoever picks this up next. Read `OUTREACH_HUB_PLAN.md` first (sections 15 to 19 hold the decisions and findings). This file is only the state of play and what to do next.

## Where things stand

- **Branch:** `claude/eager-gates-rfjfwp` (pushed, clean). Only documentation was added: `OUTREACH_HUB_PLAN.md` and this file. **No app code, no migrations, no live database changes.**
- **Supabase:** a development branch `outreach-hub` (project ref `xbshsowjlabmmbamglbi`, parent `knfpclqsaukjsudkiryv`) was created 2026-11-19 from the live schema, empty (no student data), 20 tables, none of the hub tables. On 2026-12-08 it reports status `FUNCTIONS_DEPLOYED` with preview `INACTIVE`. It may bill while it exists; delete it from the Supabase dashboard if work does not resume soon. Its history shows one `remote_schema` entry, so "identical to live" was not diffed against migrations 0000 to 0015. `schools`, `cycles`, `cycle_settings` are empty there (seed not replayed).
- **Not touched:** the live project, the sheets, and any Apps Script project (the scripts were pulled read-only; nothing pushed).

## Decisions made (Jay)

1. All active admins use the hub; reuse `admin_users` and `is_admin()`. No separate outreach role, no scope flags.
2. Reuse `cycle_settings` and `/admin/settings` for hub settings and approved facts. No new settings tables.
3. `orgs` owns partner status; `schools.is_partner` becomes derived or retired (one source of truth).
4. Applied and enrolled counts are computed from `applications` by school id. Typed by staff: info session and tabling headcounts only.
5. Hub jobs run inside the existing `/api/cron/daily`.
6. Agreement PDFs stay in Google Drive for now.
7. Partner status list: the 15-value lifecycle in the plan is fine.
8. Google access: interim Apps Script bridge now, internal Google OAuth app later; no individual mailboxes read until then.
9. First hub migration is the partners schema, renumbered **0016**.

## Still open

- Partner score and evaluation design is drafted (plan sec 16 and 17) but not confirmed: manual per-contact rating or derived only; whether email-derived signals may change the score or only suggest.
- Dashboard closeout prompts: simple "record headcount for this school" form first, or slot-aware prompts with the activities tables in the first migration (author leaned simple first).
- Whether to fix the live Apps Script bugs now (plan sec 19.2 items 1 to 4 and 11): reply sync, restarting queue, wrong-address check, 200-row limits. Needs Jay's yes before any push.
- Original node tests (`test/*.test.js`) are not available here. They live in the repo this session could not reach (`launchpad/tools/` on branch `claude/modest-carson-196aj5` was not in `nickimpy/LaunchpadApplication`).
- Ask Tom (Building 21) about the Communication App: hardcoded Twilio credentials in the live script, plus the other findings in plan sec 19.3.
- Check column K of the live Slot Inventory (plan sec 19.2 item 5) before anything rewrites it.
- Partner status, referral threshold, waitlist date, allowable-activity gate and the other items in plan sec 10 still need Jay and Nick.

## Next step recommended

Write migration 0016 (partners, contacts, contact log, tags, evaluations, school alias map, season and follow-up settings) in `supabase/migrations/`, apply it to the `outreach-hub` Supabase branch only, and test with real student, admin and logged-out sessions (script pattern: `auth.admin.generateLink` plus `verifyOtp`). Nick reviews before anything touches live. Start in plan mode, one phase per session, per CLAUDE.md.

## Cleanup owed (do these)

- **clasp login:** `/root/.clasprc.json` still holds Jay's OAuth token in the cloud container from 2026-11-19. Revoke at myaccount.google.com/permissions and delete the file. The access was broad (Drive file access, Apps Script, `cloud-platform`).
- **The pasted authorization address** from that login is in the old chat transcript; it was single use and is already spent.
- **Pulled scripts and parity reports** are in the old session's scratchpad only (outreach-script, comms-script, parity/01 to 04). They are not in the repo and may be gone. The live Communication App script has plaintext Twilio credentials, so keep that copy off the repo. Re-pull with clasp if needed (script ids are in Jay's outreach hub map).
- **Supabase branch cost:** see above.

## Tools notes

- `launchpad/tools/clasp.sh` was not reachable; plain `npx @google/clasp@3` with `NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt` worked, `clasp list` shows only standalone scripts, so container-bound scripts need their script id (`clasp clone <id>`).
- Google Drive, Sheets and Supabase connectors were available in the last session; GitHub access is `gh api` REST only.
