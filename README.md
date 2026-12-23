# SLPPCS – Student Learning Progress & Parent Communication System

Web system that connects schools, teachers, parents and students: attendance, homework, examinations, development records, portfolios, messaging, reports, and advisory AI analytics. Requirements: `documentation/SRS.md` (v1.1).

| Folder | What |
|---|---|
| `frontend/` | Next.js 12 + React 18 + MUI v5 web app (port 3000) |
| `backend/` | Express + TypeScript REST API, `/api/v1` (port 4000 by default) |
| `ai-engine/` | Python 3.7 scikit-learn service, called only by the API (port 5001, localhost) |
| `database/` | SQL migrations and backups |
| `storage/` | Uploaded files and generated reports (outside the web root) |
| `documentation/` | API, architecture (SAD), database (DBD), security, deployment, implementation status |
| `scripts/` | Windows setup and start scripts |

## Requirements

Node 12.22 with npm 6.14, Python 3.7, MySQL 5.6+ or MariaDB 10.x.

All JavaScript dependencies are in the root `package.json` and installed **once** in the root `node_modules`; `backend/` and `frontend/` have no `node_modules` of their own, and their scripts run the tools from `../node_modules`. Never run `npm install` inside a sub-folder.

## Setup and run (development, Windows)

```powershell
scripts\setup.ps1       # npm ci in the root, .env files, database migrate + seed, AI venv + model training
scripts\start-dev.ps1   # AI service, API and web app in three windows
```

Then open http://localhost:3000. The seed creates a demo school; every demo account uses the password `Demo@12345` (for example `admin@demo.school`, `teacher1@demo.school`, `parent1@demo.school`, `student1@demo.school`, and the platform account `superadmin@slppcs.local`).

Main root scripts:

| Script | Does |
|---|---|
| `npm run typecheck` | type-check backend and frontend |
| `npm run backend:test` | backend unit and integration tests (uses the `slppcs_test` database) |
| `npm run frontend:lint` / `frontend:build` | lint / production build of the web app |
| `npm run db:migrate` / `db:seed` / `db:reset` | apply migrations / load demo data / drop, migrate and seed |
| `npm run db:reset:bulk` / `db:seed:bulk` | rebuild with the large test data set / add it to an already seeded database |
| `npm run db:backup` / `db:purge` | database dump / retention purge (`-- --dry` to preview) |

AI engine tests: `cd ai-engine; .\.venv\Scripts\python.exe -m pytest`.

## Large test data set

`npm run db:reset:bulk` rebuilds the database with the demo seed plus a bulk data set from `backend/src/database/seed-bulk.ts`. Run it while the API and the AI service are running, because the last step creates AI analyses, teacher-reviewed recommendations and generated reports through the real API. Without them that step is skipped, and `npm run db:seed:bulk -- --api-only` runs it later.

What it adds, all relative to today's date (UTC):

* Greenfield Academy grows to 11 sections from Grade 3 to Grade 7, 17 teachers and about 230 students. A full term of attendance, exam results for every section and subject, weekly assessments, homework with submissions and grades, behaviour, achievements, portfolios, photos, documents, conversations, meeting requests, announcements, events, notifications and a login/audit history.
* A second school, Riverside International (`admin@riverside.school`, `teacher1@riverside.school`, `parent1@riverside.school`, `student1@riverside.school`), for checking that schools cannot see each other's data.
* Accounts in unusual states: `parent7@demo.school` is locked, `parent9` and `parent11` are pending, `parent13` and `parent15` are unverified, `teacher15` is on leave, `teacher16` has resigned (inactive account), `teacher17` must change the password at first sign-in, `director2` is inactive.
* New accounts follow a numbered pattern: `teacher4` to `teacher17`, `parent3` upward (about 240 parent accounts), `student2` to `student25@demo.school`, plus `counselor2@demo.school`. All use `Demo@12345`.

The automated tests use only the small demo seed, so the bulk data does not affect them. A database reset leaves the old uploaded files on disk; the bulk seed removes stored files that no database row refers to.

Production setup, TLS and scheduling: `documentation/DEPLOYMENT.md`. Security controls and known gaps (the mandated runtimes are past end of life): `documentation/SECURITY.md`.
