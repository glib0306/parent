# SLPPCS – Database Design (DBD)

* Database: `slppcs_db`, InnoDB, `utf8mb4`.
* Source of truth: `database/migrations/*.sql`, applied by `npm run db:migrate` and tracked in `schema_migrations` (DBR-015).
* Compatibility: written for MySQL 5.6 (no JSON column type, one `TIMESTAMP DEFAULT CURRENT_TIMESTAMP` per table, indexed `VARCHAR` ≤ 191). Tested on MariaDB 10.4.

## Conventions

| Convention | Rule |
|---|---|
| Keys | `INT UNSIGNED AUTO_INCREMENT` (`BIGINT` for high-volume logs, attendance, messages, notifications) |
| Time | All `DATETIME` values are UTC; every connection runs `SET time_zone = '+00:00'` |
| Audit columns | `created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`, `updated_at DATETIME NULL` set by the application |
| School isolation | Every school-owned root table has `school_id`; child rows inherit scope through their parent (DBR-013) |
| History | Enrollments, transfers, attendance, results, predictions and audit rows are never overwritten by a newer year (DBR-005) |

## Key integrity rules

| Rule | Implementation |
|---|---|
| DBR-003 student number unique per school | `UNIQUE (school_id, student_no)` on `students` |
| DBR-004 multiple guardians | `student_guardians (student_id, parent_id)` many-to-many with relationship and permission flags |
| DBR-006 results reference schedules | `examination_results.examination_schedule_id` FK, `UNIQUE (schedule, student)` |
| DBR-007 / FR-086 no duplicate attendance | `UNIQUE (student_id, attendance_date, session_key)`; `session_key` is `DAY` or `SUBJ-<id>` |
| DBR-008 marks ≤ max | Enforced in the API (`validateMarks`) before insert; MySQL 5.6 ignores `CHECK` constraints |
| DBR-009 transactions | `transaction()` helper wraps every multi-row write |
| FR-174 notification dedupe | `UNIQUE (user_id, dedupe_key)` on `notifications` |
| One enrollment per year | `UNIQUE (student_id, academic_year_id)` on `student_enrollments` |

## Modules and tables

| Module | Tables |
|---|---|
| Authentication | users, roles, permissions, user_roles, role_permissions, user_sessions, password_reset_tokens, user_activity_logs |
| School | schools, school_branches, departments, academic_years, academic_terms, grade_levels, classes, class_sections, subjects, school_settings |
| People | students, parents, student_guardians, student_enrollments, student_documents, student_transfers, teachers, teacher_assignments |
| Assessment | grading_scales, grading_scale_details, assessment_types, assessments, assessment_results, examinations, examination_schedules, examination_results |
| Attendance | attendance_records, attendance_explanations |
| Homework | homework, homework_assignments, homework_submissions, homework_submission_files |
| Development | behavior_records (with `visibility`), student_achievements, teacher_observations |
| Portfolio | portfolios, portfolio_items (draft → reviewed → published), portfolio_comments |
| Communication | conversations, conversation_participants (per-user `last_read_at`), messages, message_attachments, announcements, announcement_recipients |
| Notifications | notifications, notification_preferences, notification_delivery_logs |
| AI | ai_models, ai_model_versions, ai_predictions, learning_recommendations, ai_training_jobs, ai_model_metrics |
| Events & reports | school_events, parent_meetings, report_templates, generated_reports |
| Curriculum & timetable | curricula, learning_objectives, timetable_slots (migration 002) |
| System | file_metadata, audit_logs, database_backups |

## Backup and recovery (DBR-011, DBR-012)

`npm run db:backup` runs `mysqldump --single-transaction` into `database/backups/` and records the run in `database_backups`. Restore test procedure:

```bash
mysql -u root -e "CREATE DATABASE slppcs_restore_test"
mysql -u root slppcs_restore_test < database/backups/slppcs_<timestamp>.sql
mysql -u root -e "SELECT COUNT(*) FROM slppcs_restore_test.students"
```

Then set `restore_tested_at` on the backup row. Schedule backups with Windows Task Scheduler or cron.

## Migration 002 (v1.1 completion)

Adds `users.must_change_password`, `students.anonymized_at`, message moderation columns (`moderation_status`, `moderated_by`, `moderated_at`), `generated_reports.title` and `error_message`, an owner index on `file_metadata`, and the curriculum and timetable tables. Timetable clashes (same section, or same teacher, in an overlapping period on the same day) are rejected by the API.

## Retention (SEC-027, DBR-014)

`npm run db:purge` deletes activity logs older than the school's `data_retention_days_logs` setting, ended sessions after 30 days, used or expired reset tokens after 7 days, uploads never attached to a record after 24 hours, and report files after 90 days. Audit logs are never purged by it.
