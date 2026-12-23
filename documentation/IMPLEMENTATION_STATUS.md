# SLPPCS – Implementation Status (against SRS v1.1)

Legend: ✅ implemented and tested · 🟡 partial

| SRS area | Status | Notes |
|---|---|---|
| 5.1 Authentication & users | ✅ · 🟡 FR-013 | TOTP two-factor sign-in (SEC-006), forced password change for accounts created with a temporary password, user search/filter. Account-verification email is not sent; accounts are created by staff |
| 5.2 School management | ✅ | School profile, branches, departments, validated settings; super administrator creates and (de)activates schools with their first administrator |
| 5.3 Students | ✅ API · 🟡 web app | API: photos, documents, CSV/Excel import (all-or-nothing, dry run, generated credentials), CSV/Excel export, term comparison, report card download, data export and anonymisation. Web app: list, search, create and the record tabs only; editing details and the features above have no screen yet |
| 5.4 Parents & guardians | ✅ | Multiple guardians/children, relationship types, permission flags |
| 5.5 Teachers | ✅ | Assignments and timetable slots |
| 5.6 Academic | ✅ | Years, terms, grade levels, classes, sections, subjects, grading scales (validated bands), curricula and learning objectives, timetable with clash detection, year roll-over |
| 5.7 Attendance | ✅ | All statuses, class and subject sessions, duplicate prevention, streak detection, explanations with an optional document, reports, parent alerts |
| 5.8 Homework | ✅ | Attachments on assignments; text and/or file submissions (up to 5 files) |
| 5.9 Examinations | ✅ | Workflow, results, report card PDF, term comparison |
| 5.10 Behavior & development | ✅ | Visibility levels; discipline and counseling restricted |
| 5.11 Portfolio | ✅ API · 🟡 web app | API: items with files, draft → reviewed → published, comments. Web app shows items and comments but cannot add items, change their status or comment yet |
| 5.12 Communication | ✅ | Contact-restricted messaging with attachments, unread counts, announcements, meetings, flagging and a moderation queue (hide/restore) |
| 5.13 Notifications | ✅ in-app and email · 🟡 SMS | Email is sent through SMTP when `SMTP_HOST` is set; SMS is logged as skipped (no provider) |
| 5.14 AI analytics | ✅ | Trends, risk, anomalies, recommendations, class clusters, prediction history, model versions, teacher review gate, bias metrics. Models trained on synthetic data until real data exists |
| 5.15 Reporting | ✅ | 10 report types as PDF, Excel or CSV, generated in a background queue (resumed after restart) and scoped by role |
| 5.16 Events | ✅ API · 🟡 web app | Meetings are fully in the web app. School events and holidays appear on dashboards, but there is no screen to create or list them |
| 5.17–5.20 Dashboards | ✅ | Parent, teacher, student, administrator; the super administrator picks a school |
| 6 UI | 🟡 | Most API routes have a screen. Without one: student edit, photo, documents, import/export, term comparison, report card download (available through Reports), data export, anonymisation, portfolio add/review/comment, event create/list, teacher edit |
| 7 Database | ✅ | Migrations 001–002; backups; retention purge (`npm run db:purge`) |
| 8 API | ✅ | SRS 8.2–8.10 plus the additions in API.md |
| 10 Security | ✅ except SEC-013 (TLS is terminated at the reverse proxy) | See SECURITY.md |
| 12 Files | ✅ | Extension allow-list plus magic-byte check, size limit, random names outside the web root, per-record download authorisation |
| 16 Testing | ✅ | Backend unit and integration tests (63), AI engine pytest, frontend type-check/lint/build, and a browser run of every page for every role. `npm run db:reset:bulk` loads a large test data set (see README) |

## Verification (2026-12-22)

* `npm run backend:test`: 5 suites, 63 tests pass (integration tests run against `slppcs_test`).
* `npm run typecheck`, `npm run frontend:lint`, `npm run frontend:build`: clean.
* Browser check against the running stack: every page for super administrator, administrator, principal, teacher, parent and student loads without errors; report generation and download, forced password change, and MFA enrol → sign in with code → turn off all work end to end.
