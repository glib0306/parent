# SLPPCS – Security

## Implemented controls

| Requirement | Control | Where |
|---|---|---|
| SEC-001 password hashing | bcrypt, cost 12 | `services/user.service.ts` |
| SEC-002/003, FR-009/015 sessions | 15-min JWT + per-request live-session check; rotating refresh token stored as SHA-256 hash; 60-min idle timeout; revoke on logout, password change, deactivation | `middleware/auth.ts`, `controllers/auth.controller.ts` |
| SEC-004 recovery | single-use reset tokens (hashed, 60 min), all sessions revoked after reset, no account enumeration | `auth.controller.ts` |
| SEC-006 MFA | optional TOTP (RFC 6238, ±1 step); secret encrypted at rest with AES-256-GCM (key derived from `JWT_ACCESS_SECRET`); enabling and disabling need a valid code or the password | `utils/totp.ts`, `auth.controller.ts` |
| Temporary passwords | accounts created by staff or import must change their password first: every non-`/auth` endpoint answers `403 PASSWORD_CHANGE_REQUIRED` until then | `middleware/auth.ts` (`passwordChangeGate`) |
| SEC-005 failed logins | lockout after 5 failures for 15 min; constant-time path for unknown emails; strict rate limit on auth routes; every attempt logged | `auth.controller.ts`, `middleware/security.ts` |
| SEC-007 RBAC | permission catalogue seeded to DB; route guards | `models/rbac.ts`, `routes/index.ts` |
| SEC-008..012 object access | central `assertStudentAccess` / `assertSectionAccess`; visibility filters for discipline, counseling, unpublished results and drafts | `services/access.service.ts` |
| SEC-014 input validation | Zod schemas on every body; query params parsed and range-checked | `middleware/validate.ts` |
| SEC-015 SQL injection | parameterized queries only; dynamic column lists come from fixed allow-lists | all controllers |
| SEC-016 XSS | API returns JSON only; React escapes output; `helmet` sets CSP and related headers | `app.ts` |
| SEC-017 CSRF | API uses bearer tokens (not ambient cookies); the one cookie endpoint requires `X-Requested-With` + `SameSite=Strict` + CORS allow-list | `middleware/security.ts` |
| SEC-019 config | secrets in `.env` (git-ignored); production refuses default JWT / AI keys | `config/env.ts` |
| SEC-020 API access | everything after `/auth/*` and `/health` requires authentication | `routes/index.ts` |
| SEC-024 data access logging | audit log for every write and export; activity log for logins | `services/audit.service.ts` |
| AI 9.4 | data minimisation (no names/demographics sent), advisory flag, teacher review gate, model version on every prediction, bias metrics per group in training | `controllers/ai.controller.ts`, `ai-engine/` |
| CSV export | formula-injection guard on exported cells (CSV and report output) | `utils/tabular.ts` |
| FILE-001..010 uploads | extension allow-list and magic-byte check, executables rejected, size limit (`MAX_UPLOAD_MB`), stored under random names in `STORAGE_ROOT` outside the web root, every download authorised against the owning record; unattached uploads purged after 24 h | `services/file.service.ts` |
| FR-159 moderation | flagged messages go to a queue; moderators can hide them (body replaced for every reader) or restore them; actions audited | `communication.controller.ts` |
| SEC-025/027/028 retention and erasure | `npm run db:purge` removes old activity logs (per-school `data_retention_days_logs`), ended sessions, used reset tokens, orphan uploads and old report files; per-student data export (JSON) and anonymisation | `database/purge.ts`, `records.controller.ts` |

## Verified by automated tests

`backend/tests/integration/completion.test.ts` adds: upload type checks and download authorisation, the forced password change, MFA enrol/sign-in/disable, moderation permissions, teacher limits on reports, import and school settings.

`backend/tests/integration/api.test.ts` checks: generic login errors, lockout, refresh-token rotation and reuse rejection, CSRF header requirement, immediate logout, unauthenticated rejection, parent/student/teacher scoping, discipline records hidden from parents, cross-family explanation attempts, exam approval role checks, message recipient restrictions, and the AI review gate.

## Known gaps (must close before production)

1. **Obsolete runtimes.** Node 12, Python 3.7 and MySQL 5.6 no longer receive security fixes, and the pinned dependencies (e.g. Next.js 12, jsonwebtoken, multer) carry published advisories (`npm audit`). Run only on an isolated network segment behind a patched reverse proxy, and schedule the approved migration (Node 20 LTS, Python 3.11+, MySQL 8.0) the SRS requires.
2. **HTTPS (SEC-013)** must be terminated at a reverse proxy (IIS/nginx); then set `COOKIE_SECURE=true`.
3. **Email** needs an SMTP account (`SMTP_*` in `backend/.env`); without it, password-reset links are only written to the API log. **SMS** has no provider.
4. **Rotating `JWT_ACCESS_SECRET`** also changes the key that encrypts MFA secrets: users with MFA on would have to be reset (`UPDATE users SET mfa_enabled = 0, mfa_secret = NULL`) and enrol again.
5. **Uploaded files are not virus-scanned.** Add a scanner (e.g. ClamAV) at the storage step if the school requires it.
6. **Retention periods** (default 365 days for activity logs, 90 days for report files) are placeholders: confirm them against school policy, and schedule `npm run db:purge` daily.
