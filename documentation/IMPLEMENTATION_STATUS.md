# SLPPCS – Implementation Status (against SRS v1.1)

Legend: ✅ implemented and tested · 🟡 partial

| SRS area | Status | Notes |
|---|---|---|
| 5.1 Authentication & users | ✅ · 🟡 FR-013 | TOTP two-factor sign-in (SEC-006), forced password change for accounts created with a temporary password, user search/filter. Account-verification email is not sent; accounts are created by staff |
| 5.2 School management | ✅ | School profile, branches, departments, validated settings; super administrator creates and (de)activates schools with their first administrator |
| 5.3 Students | ✅ | Edit details and section transfer, photos, documents (staff only), CSV/Excel import (all-or-nothing, dry run, generated parent credentials), CSV/Excel export, term comparison, report card download, data export and anonymisation, all in the web app |
| 5.4 Parents & guardians | ✅ | Multiple guardians/children, relationship types, permission flags |
| 5.5 Teachers | ✅ | Assignments and timetable slots |
| 5.6 Academic | ✅ | Years, terms, grade levels, classes, sections, subjects, grading scales (validated bands), curricula and learning objectives, timetable with clash detection, year roll-over |
| 5.7 Attendance | ✅ | All statuses, class and subject sessions, duplicate prevention, streak detection, explanations with an optional document, reports, parent alerts |
| 5.8 Homework | ✅ | Attachments on assignments; text and/or file submissions (up to 5 files) |
| 5.9 Examinations | ✅ | Workflow, results, report card PDF, term comparison |
| 5.10 Behavior & development | ✅ | Visibility levels; discipline and counseling restricted |
| 5.11 Portfolio | ✅ | Items with files, draft → reviewed → published, comments. Students and teachers add items, staff change the status, everyone who can see an item can comment |
| 5.12 Communication | ✅ | Contact-restricted messaging with attachments, unread counts, announcements, meetings, flagging and a moderation queue (hide/restore) |
| 5.13 Notifications | ✅ in-app and email · 🟡 SMS | Email is sent through SMTP when `SMTP_HOST` is set; SMS is logged as skipped (no provider) |
| 5.14 AI analytics | ✅ | Trends, risk, anomalies, recommendations, class clusters, prediction history, model versions, teacher review gate, bias metrics. Models trained on synthetic data until real data exists |
| 5.15 Reporting | ✅ | 10 report types as PDF, Excel or CSV, generated in a background queue (resumed after restart) and scoped by role |
| 5.16 Events | ✅ | Meetings and the school calendar: an Events page lists events by date range and type; administrators and the principal add events and can notify the whole school |
| 5.17–5.20 Dashboards | ✅ | Parent, teacher, student, administrator; the super administrator picks a school |
| 6 UI | ✅ | Every endpoint now has a screen. Recent additions: attendance correction ("Correct" on the student's Attendance tab, `PUT /attendance/:id`), estimated next results on the Grades tab (`POST /ai/predict-performance`), the Models tab on AI insights (`GET /ai/models`), and read-only teacher and parent dashboards opened from People (`/admin/teachers/[id]`, `/admin/parents/[id]`). Principals, academic directors, examination officers and counselors reach teacher dashboards from a read-only Teachers page (`/admin/teachers`), linked from the menu and the Teachers counter on the school dashboard |
| 7 Database | ✅ | Migrations 001–002; backups; retention purge (`npm run db:purge`) |
| 8 API | ✅ | SRS 8.2–8.10 plus the additions in API.md |
| 10 Security | ✅ except SEC-013 (TLS is terminated at the reverse proxy) | See SECURITY.md |
| 12 Files | ✅ | Extension allow-list plus magic-byte check, size limit, random names outside the web root, per-record download authorisation |
| 16 Testing | ✅ | Backend unit and integration tests (63), AI engine pytest, frontend type-check/lint/build, and a browser run of every page for every role. `npm run db:reset:bulk` loads a large test data set (see README) |

## Verification (2026-12-22)

* `npm run backend:test`: 5 suites, 66 tests pass (integration tests run against `slppcs_test`).
* Browser check of the screens added on 2026-12-23 (32 checks): import with a dry run that rejects a bad row, export, edit details, photo, documents, report card, data export, anonymisation, portfolio add by a student, publish and comment by a teacher, parent view, events add and list, teacher edit, MFA reset.
* `npm run typecheck`, `npm run frontend:lint`, `npm run frontend:build`: clean.
* Browser check against the running stack: every page for super administrator, administrator, principal, teacher, parent and student loads without errors; report generation and download, forced password change, and MFA enrol → sign in with code → turn off all work end to end.
