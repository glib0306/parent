# SLPPCS – Software Architecture (SAD)

## Overview

Modular monolith (SRS 4.1) made of three deployable processes and one database:

```
 Browser ──HTTPS──▶ frontend (Next.js 12, :3000)
    │                     │ (pages are rendered client/server side; all data comes from the API)
    └──────── HTTPS JSON ─▶ backend (Express, Node 12, :4000, /api/v1) ──▶ MySQL (slppcs_db)
                                   │
                                   └── internal HTTP + X-Internal-Key ──▶ ai-engine (Flask/waitress, Python 3.7, 127.0.0.1:5001)
```

| Layer | Location | Notes |
|---|---|---|
| Presentation | `frontend/` | Pages router, MUI v5, role-specific navigation, access token kept in memory |
| Application | `backend/src/` | Express routes → controllers → services/repositories; Zod validation; RBAC + object-level checks |
| Database | `database/migrations/` | Versioned SQL migrations, MySQL 5.6 compatible |
| AI & analytics | `ai-engine/` | scikit-learn models behind an internal API; advisory output only |
| File storage | `storage/` | Folder layout from SRS 12.2 (upload endpoints are the next phase) |
| Notifications | `backend/src/services/notification.service.ts` | In-app now; email/SMS channels logged as `skipped` until a provider is configured |

## Backend module layout

```
src/
  config/env.ts            environment parsing and production safety checks
  database/                pool (UTC sessions, transactions), migrate, seed, backup
  middleware/              auth (JWT + live session check), RBAC guards, validation, rate limits, CSRF header, errors
  models/rbac.ts           role and permission catalogue (seeded into the DB, editable there)
  services/                access control, notifications, audit, AI client, users
  repositories/            shared student queries (progress, attendance, grades, homework, portfolio)
  controllers/             one file per functional area
  routes/index.ts          the complete /api/v1 route table
```

### Request pipeline

`helmet → CORS allow-list → JSON (1 MB limit) → rate limit → router → authenticate → permission guard → Zod body validation → controller → object-level access check (access.service) → parameterized SQL → audit log → JSON envelope`.

### Authorization model

Two layers, both required:

1. **Permission** (RBAC, SEC-007): `requirePermission('attendance.record')` on the route. Permissions are loaded from `role_permissions` at login, so administrators can change them in the database.
2. **Object scope** (SEC-008..012, DBR-013): `assertStudentAccess` / `assertSectionAccess` decide whether *this* user may touch *this* student or class:
   - other school → 404 (existence is not revealed)
   - school-wide staff (`students.view_all`) → allowed
   - teacher → only students enrolled in sections they are assigned to
   - parent → only linked children (`student_guardians`)
   - student → only themselves

Visibility rules on top: parents and students see only **published** exam results, **published** portfolio items, **parent-visible** behavior/observations, and **teacher-approved** AI recommendations flagged for them.

### Sessions

* Access token: HS256 JWT, 15 minutes, sent as a bearer header; each request also checks that its session row is still live, so logout and deactivation take effect immediately.
* Refresh token: random 256-bit value, stored only as a SHA-256 hash, `httpOnly` + `SameSite=Strict` cookie scoped to `/api/v1/auth`, rotated on every refresh, idle timeout 60 minutes (FR-015).

### Notifications

`notify()` inserts with `INSERT IGNORE` on `(user_id, dedupe_key)`, so re-saving attendance or re-publishing results never produces duplicates (FR-174). User preferences can mute categories per channel (FR-171); every delivery attempt is logged (FR-173).

### AI integration

The backend assembles a minimal, de-identified feature payload (no names, no demographics), calls the AI service with a short timeout, stores the full response in `ai_predictions` with the model version, and converts it to camelCase. If the AI service is down, AI endpoints return `503 AI_UNAVAILABLE` and the rest of the system is unaffected (NFR-006). Recommendations are created as `pending_review` and reach families only after a teacher approves or overrides them (FR-189, FR-193).

## Technology constraints

The SRS mandates Node 12, Next.js 12.3, TypeScript 4.9.5, MUI 5, Python 3.7 and MySQL 5.6. All dependency versions are pinned to releases that support these runtimes (see each `package.json` / `requirements.txt`). These runtimes are end-of-life; see SECURITY.md for the compensating controls and the migration recommendation.
