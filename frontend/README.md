# SLPPCS — Web frontend

Next.js 12 (Pages router) + TypeScript 4.9.5 + MUI v5 client for the
Student Learning Progress & Parent Communication System. It talks only to the
REST API described in `../documentation/API.md`.

## Requirements

| Tool    | Version                                    |
|---------|--------------------------------------------|
| Node.js | 12.22.x (mandated by the SRS; do not use another major) |
| npm     | 6.14.x                                     |

All dependency versions are pinned exactly in the root `package.json` and
locked in the root `package-lock.json` (SRS 2.2). `.npmrc` sets `save-exact=true` so new
installs stay pinned.

## Setup

Dependencies are installed once, in the project root (`npm ci` there); this
folder has no `node_modules` of its own and its scripts run Next, ESLint and
TypeScript from `../node_modules`.

```bash
cd frontend
cp .env.example .env.local      # Windows: copy .env.example .env.local
```

Environment variables (`.env.local`):

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000/api/v1` | Base URL of the API (include `/api/v1`). |
| `NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS` | `false` | `true` shows a "Demo accounts" expander on the login page. |

`NEXT_PUBLIC_*` values are inlined at build time: rebuild after changing them.

## Scripts

```bash
npm run dev        # development server on http://localhost:3000
npm run build      # production build
npm run start      # serve the production build on http://localhost:3000
npm run lint       # next lint (eslint-config-next)
npm run typecheck  # tsc --noEmit
```

The backend must allow CORS from the frontend origin **with credentials**
(the refresh token is an httpOnly cookie on `/api/v1/auth`). In development
the frontend runs on `http://localhost:3000` and the API on
`http://localhost:4000`; both are "same-site" (`localhost`), so the
`SameSite=Strict` refresh cookie is sent.

## Folder layout (SRS §15)

```
pages/        routes (Pages router)
components/   reusable UI: DataTable, StatCard, PageHeader, StatusChip, ConfirmDialog,
              EmptyState, LoadingState, ErrorAlert, charts/ (client-only), dashboards/
layouts/      DashboardLayout (AppBar + responsive Drawer), AuthLayout
themes/       MUI theme (light/dark), typography and spacing
styles/       global CSS
hooks/        useApi, useDebounce, useSections, useMyChildren, useUnreadNotifications
contexts/     AuthContext, ThemeModeContext, ToastContext
services/     api.ts (axios + auth refresh) and one module per API area
interfaces/   TypeScript types mirroring API.md
utils/        formatting, roles/navigation, validation, exam workflow
middleware/   client-side RouteGuard and route → role map
public/       static assets
```

## Auth model (from API.md)

* `POST /auth/login` returns a 15-minute access token. It is kept **in memory
  only** (`services/api.ts`), never in localStorage.
* The refresh token is an httpOnly cookie. On page load the app calls
  `POST /auth/refresh` to restore the session.
* Any `401` triggers one `POST /auth/refresh`; concurrent requests wait on the
  same refresh and are then replayed. If refresh fails, the user is sent to
  `/login?next=…`.
* Every request sends `X-Requested-With: XMLHttpRequest` and uses
  `withCredentials: true`.
* Responses are unwrapped from `{ data, meta }`; errors are normalised to
  `ApiError { code, message, status, details[] }`.

Role checks in the UI (navigation, route guard, buttons) are for usability only;
the API enforces authorization.

## Node 12 notes

Node 12 cannot parse `?.` / `??`. Application code is transpiled by SWC, but
server-side rendering loads `node_modules` natively, so every runtime
dependency was checked under Node 12. Charts (`recharts` + d3) are loaded with
`next/dynamic({ ssr: false })` and never run on the server.

## AI output

Everything from `/ai/*` is labelled **"AI estimate — advisory"** and shown in
dashed, separately styled cards, distinct from verified grades and attendance
(FR-193/194). Parents and students only see recommendations a teacher has
approved and marked visible.

## Contract gaps

Places where `API.md` does not fully specify what a page needs. The frontend
does not call any undocumented endpoint; it reads these responses defensively.

1. `POST /meetings` requires `teacherId`, but parents can only discover teachers
   via `GET /contacts`, which returns `userId` only. The meeting form uses
   `contact.teacherId` **if the backend adds it**; otherwise it shows a message
   and disables submission.
2. Response shapes not specified: `GET /meetings` items, `GET /attendance/explanations`
   items, `GET /teachers`, `GET /parents` list items, `BehaviorRecord` and
   `observations` in `GET /students/:id/development`, and the full body of
   `GET /ai/student-analysis/:id` (assumed to be the camelCase form of the
   Python `/v1/analyze/student` response). See `interfaces/index.ts` ("NOT SPECIFIED").
3. Enumerations not specified: student `status` values, development `category`
   and `visibility` values, guardian `relationship` values, notification categories.
4. There is no endpoint to list *all* pending AI recommendations for a teacher, so
   the review queue is per student (pick a student, then review).
5. There is no endpoint for learning materials (FR-248). The full timetable
   is at `GET /timetable` (page `/timetable`).
6. Which roles may perform each examination status transition is not specified
   beyond "approval by principal/exam officer"; the UI uses
   `utils/examWorkflow.ts` and relies on the API to reject anything else.
7. `GET /homework` for admin roles (no `classSectionId`) is not described; the
   staff view assumes the teacher list shape.
