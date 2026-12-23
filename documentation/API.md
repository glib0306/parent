# SLPPCS REST API (v1)

Base URL: `/api/v1` (backend default `http://localhost:4000/api/v1`).
All payloads are JSON. Field names are **camelCase** in the public API.

## Conventions

Success envelope:

```json
{ "data": <payload>, "meta": { "page": 1, "pageSize": 20, "total": 134 } }
```

`meta` is present only on paginated lists. Pagination query params: `page` (1-based, default 1), `pageSize` (default 20, max 100).

Error envelope (all non-2xx responses):

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human readable", "details": [ { "path": "email", "message": "Invalid email" } ] } }
```

Codes: `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `AI_UNAVAILABLE` (503), `INTERNAL_ERROR` (500).

Dates are `YYYY-MM-DD`; date-times are ISO-8601 strings.

## Authentication model

* `POST /auth/login` returns a short-lived **access token** (JWT, 15 min) in the body. Send it as `Authorization: Bearer <token>`.
* A **refresh token** is set as an `httpOnly`, `SameSite=Strict` cookie `slppcs_rt` scoped to `/api/v1/auth`. Call `POST /auth/refresh` (with `credentials: 'include'` / axios `withCredentials: true`) to obtain a new access token. Refresh tokens rotate on every use.
* Because the API authenticates with a bearer header (not ambient cookies), state-changing endpoints are not CSRF-exposed; the one cookie-authenticated endpoint (`/auth/refresh`) is protected by `SameSite=Strict` plus an `X-Requested-With: XMLHttpRequest` header check.
* The frontend must send `X-Requested-With: XMLHttpRequest` on every request.

### User object (`AuthUser`)

```json
{
  "id": 12, "email": "t.okafor@demo.school", "firstName": "Tunde", "lastName": "Okafor",
  "schoolId": 1, "schoolName": "Greenfield Academy",
  "roles": ["teacher"],
  "permissions": ["attendance.record", "homework.manage", "..."],
  "profile": { "teacherId": 3, "parentId": null, "studentId": null }
}
```

Role codes: `super_admin`, `school_admin`, `principal`, `academic_director`, `teacher`, `parent`, `student`, `exam_officer`, `counselor`.

| Method | Endpoint | Body | Returns |
|---|---|---|---|
| POST | /auth/login | `{ email, password }` | `{ accessToken, user: AuthUser }` |
| POST | /auth/refresh | – (cookie) | `{ accessToken, user }` |
| POST | /auth/logout | – | `{ ok: true }` |
| GET | /auth/me | – | `AuthUser` |
| POST | /auth/register | `{ email, firstName, lastName, phone?, role, password? }` (admin only) | `{ id, temporaryPassword? }` |
| POST | /auth/forgot-password | `{ email }` | `{ ok: true }` (always, no account enumeration) |
| POST | /auth/reset-password | `{ token, password }` | `{ ok: true }` |
| POST | /auth/change-password | `{ currentPassword, newPassword }` | `{ ok: true }` |

Password policy: min 10 chars, at least one letter and one digit.

## Dashboards

| Method | Endpoint | Returns |
|---|---|---|
| GET | /dashboard/admin | `AdminDashboard` |
| GET | /dashboard/teacher | `TeacherDashboard` |
| GET | /dashboard/parent?studentId= | `ParentDashboard` (studentId optional → first child) |
| GET | /dashboard/student | `StudentDashboard` |
| GET | /teachers/:id/dashboard | same as /dashboard/teacher for that teacher |
| GET | /parents/:id/dashboard?studentId= | same as /dashboard/parent, plus `parent { id, name, email }` |

```ts
interface AdminDashboard {
  totals: { students: number; parents: number; teachers: number; classes: number; sections: number };
  attendanceToday: { recorded: number; present: number; absent: number; late: number; rate: number | null };
  attendanceTrend: { date: string; rate: number }[];          // last 14 school days
  performanceBySubject: { subjectName: string; average: number }[];
  examStats: { total: number; published: number; pendingApproval: number };
  recentActivity: { id: number; userName: string; activity: string; createdAt: string }[];
  announcements: Announcement[];
}
interface TeacherDashboard {
  teacher: { id: number; name: string; employeeNo: string };
  classes: TeacherClass[];
  attendanceToday: { classSectionId: number; label: string; recorded: boolean; present: number; absent: number; total: number }[];
  homeworkStats: { homeworkId: number; title: string; label: string; dueAt: string; assigned: number; submitted: number; graded: number }[];
  upcomingExams: { scheduleId: number; examinationName: string; subjectName: string; label: string; examDate: string }[];
  studentsNeedingSupport: { studentId: number; name: string; label: string; average: number | null; attendanceRate: number | null; reasons: string[] }[];
  unreadMessages: number;
  pendingMeetings: number;
  pendingExplanations: number;
}
interface ParentDashboard {
  children: ChildSummary[];
  selectedStudentId: number;
  student: { id: number; name: string; studentNo: string; className: string | null; sectionName: string | null };
  progress: { overallAverage: number | null; subjects: { subjectId: number; subjectName: string; average: number }[] };
  attendance: AttendanceSummary;
  homework: { pending: number; submitted: number; overdue: number; graded: number; upcoming: StudentHomework[] };
  recentResults: StudentGrade[];
  feedback: { id: number; text: string; teacherName: string; subjectName: string | null; createdAt: string }[];
  achievements: { id: number; title: string; date: string; category: string | null }[];
  portfolioUpdates: PortfolioItem[];
  upcomingEvents: SchoolEvent[];
  unreadMessages: number;
  notifications: Notification[];
  recommendations: Recommendation[];   // approved + visibleToParent only
}
interface StudentDashboard {
  student: { id: number; name: string; studentNo: string; className: string | null; sectionName: string | null };
  progress: ParentDashboard['progress'];
  attendance: AttendanceSummary;
  homework: StudentHomework[];          // open items, ordered by dueAt
  recentResults: StudentGrade[];
  achievements: ParentDashboard['achievements'];
  timetable: { subjectName: string; teacherName: string }[];
  recommendations: Recommendation[];    // approved + visibleToStudent only
}
```

## Students

| Method | Endpoint | Notes |
|---|---|---|
| GET | /students?search=&classSectionId=&status=&page=&pageSize= | paginated `Student[]`; teachers see only their sections, parents only their children |
| POST | /students | `{ firstName, lastName, dateOfBirth?, gender?, admissionDate?, classSectionId?, studentNo? }` (studentNo auto-generated if omitted) |
| GET | /students/:id | `Student` |
| PUT | /students/:id | partial `Student` fields + `status` |
| GET | /students/:id/progress | `{ overallAverage, subjects: [{ subjectId, subjectName, average, results: [{ label, date, percentage }] }] }` |
| GET | /students/:id/attendance?from=&to= | `{ summary: AttendanceSummary, records: [{ id, date, status, remarks, subjectName }] }` |
| GET | /students/:id/grades | `StudentGrade[]` |
| GET | /students/:id/homework | `StudentHomework[]` |
| GET | /students/:id/portfolio | `PortfolioItem[]` |
| GET | /students/:id/development | `{ behavior: BehaviorRecord[], achievements: [...], observations: [...] }` (visibility-filtered) |
| POST | /students/:id/development | `{ category, title, description?, points?, recordDate, visibility }` (staff) |
| GET | /students/:id/guardians | `[{ parentId, userId, name, email, phone, relationship, isPrimary }]` |

```ts
interface Student { id: number; studentNo: string; firstName: string; lastName: string; dateOfBirth: string | null;
  gender: string | null; admissionDate: string | null; status: string; classSectionId: number | null;
  className: string | null; sectionName: string | null; }
interface AttendanceSummary { total: number; present: number; absent: number; late: number; excused: number;
  sickLeave: number; earlyDeparture: number; rate: number | null; }   // rate = (present+late+earlyDeparture)/total*100
interface StudentGrade { resultId: number; examinationName: string; examType: string; subjectName: string;
  marks: number | null; maxMarks: number; percentage: number | null; grade: string | null; isAbsent: boolean; examDate: string; }
interface StudentHomework { homeworkId: number; title: string; subjectName: string; dueAt: string;
  status: 'assigned' | 'submitted' | 'late' | 'graded' | 'excused'; isOverdue: boolean; marks: number | null;
  maxMarks: number | null; feedback: string | null; submittedAt: string | null; }
interface PortfolioItem { id: number; title: string; itemType: string; description: string | null; status: string;
  subjectName: string | null; createdAt: string; comments: { id: number; author: string; comment: string; createdAt: string }[]; }
```

## Parents

| Method | Endpoint | Notes |
|---|---|---|
| GET | /parents?search=&page= | admin |
| POST | /parents | `{ email, firstName, lastName, phone?, occupation?, students?: [{ studentId, relationship, isPrimary? }] }` → `{ id, userId, temporaryPassword }` |
| POST | /parents/:id/students | `{ studentId, relationship, isPrimary?, isEmergencyContact? }` link a child |
| GET | /parents/:id/students | `ChildSummary[]` = `{ studentId, name, studentNo, className, sectionName, relationship }` |
| GET | /parents/:id/messages | conversations of that parent (same shape as /conversations) |
| POST | /parents/:id/feedback | `{ studentId, message }` → opens a conversation with the child's class teacher |

## Teachers

| Method | Endpoint | Notes |
|---|---|---|
| GET | /teachers?search= | |
| POST | /teachers | `{ email, firstName, lastName, phone?, employeeNo?, departmentId?, qualification? }` → `{ id, userId, temporaryPassword }` |
| GET | /teachers/:id | |
| PUT | /teachers/:id | `{ phone?, departmentId? (null clears), qualification?, employmentStatus? }`; resigned, retired or terminated deactivate the account. Teacher objects include `departmentId`, `departmentName` and `employmentStatus` |
| GET | /teachers/:id/classes | `TeacherClass[]` |
| POST | /teachers/:id/assignments | `{ classSectionId, subjectId?, isClassTeacher? }` |

```ts
interface TeacherClass { assignmentId: number; classSectionId: number; className: string; sectionName: string;
  label: string /* "Grade 5 - A" */; subjectId: number | null; subjectName: string | null; isClassTeacher: boolean; studentCount: number; }
```

## Academic structure

| Method | Endpoint | Notes |
|---|---|---|
| GET | /academic-years | `[{ id, name, startDate, endDate, isCurrent, terms: [{ id, name, startDate, endDate }] }]` |
| POST | /academic-years | `{ name, startDate, endDate, isCurrent? }` |
| GET | /classes | `[{ id, name, academicYearId, gradeLevel, sections: [{ id, name, label, studentCount, classTeacherName }] }]` (current year) |
| POST | /classes | `{ name, academicYearId?, sections?: string[] }` |
| GET | /sections/:id/students | `Student[]` in the section (active enrollment) |
| GET | /subjects | `[{ id, code, name }]` |
| POST | /subjects | `{ code, name, description? }` |
| GET | /grading-scales | `[{ id, name, isDefault, details: [{ grade, minPercent, maxPercent, gradePoint }] }]` |

## Attendance

Statuses: `present | absent | late | excused | sick_leave | early_departure`.

| Method | Endpoint | Notes |
|---|---|---|
| GET | /attendance?classSectionId=&date=&subjectId= | roster: `[{ studentId, studentNo, name, recordId, status, remarks }]` (status null if not yet recorded) |
| POST | /attendance | `{ classSectionId, date, subjectId?, records: [{ studentId, status, remarks? }] }` → `{ saved, notificationsQueued }`. Idempotent upsert: one record per student/date/session (FR-086) |
| PUT | /attendance/:id | `{ status, remarks? }` |
| GET | /attendance/reports?classSectionId=&from=&to= | `[{ studentId, name, studentNo, ...AttendanceSummary, consecutiveAbsences, flagged }]` |
| POST | /attendance/explanations | `{ attendanceRecordId, explanation }` (parent) |
| GET | /attendance/explanations?status=pending | staff: explanations for their scope |
| PUT | /attendance/explanations/:id | `{ status: 'accepted'|'rejected', reviewNote? }` — accepting changes the record to `excused` |

## Homework

| Method | Endpoint | Notes |
|---|---|---|
| GET | /homework?classSectionId=&studentId= | teacher: `[{ id, title, subjectName, label, dueAt, maxMarks, assigned, submitted, graded }]`; student/parent: `StudentHomework[]` (parent must pass `studentId`) |
| POST | /homework | `{ classSectionId, subjectId, title, description?, dueAt, maxMarks?, studentIds? }` (studentIds → individual target) |
| GET | /homework/:id | `{ id, title, description, subjectName, label, dueAt, maxMarks, submissions: [{ studentId, name, status, content, submittedAt, isLate, marks, feedback }] }` (student sees only own entry) |
| POST | /homework/:id/submit | `{ content }` (student) |
| POST | /homework/:id/feedback | `{ studentId, marks?, feedback }` (teacher) |

## Examinations

Exam types: `daily | weekly | monthly | midterm | final | practical | oral | project`.
Status workflow: `draft → scheduled → marks_entry → pending_approval → approved → published`. Parents and students see results only when `published`.

| Method | Endpoint | Notes |
|---|---|---|
| GET | /examinations | `[{ id, name, examType, status, academicYearId, termName, weight, scheduleCount }]` |
| POST | /examinations | `{ name, examType, academicYearId?, academicTermId?, weight?, gradingScaleId? }` |
| GET | /examinations/:id | exam + `schedules: [{ id, classSectionId, label, subjectId, subjectName, examDate, maxMarks, passMarks, resultsEntered, studentCount }]` |
| POST | /examinations/:id/schedules | `{ classSectionId, subjectId, examDate, maxMarks, passMarks? }` |
| GET | /examinations/schedules/:scheduleId/results | roster `[{ studentId, studentNo, name, marks, percentage, grade, isAbsent, remarks }]` + `maxMarks` → `{ maxMarks, examStatus, rows }` |
| POST | /examinations/:id/results | `{ scheduleId, results: [{ studentId, marks?, isAbsent?, remarks? }] }` — marks validated `0 ≤ marks ≤ maxMarks` (FR-114); percentage + grade computed (FR-115/116) |
| POST | /examinations/:id/status | `{ status }` — approval by principal/exam officer; publishing notifies parents |

## Communication

| Method | Endpoint | Notes |
|---|---|---|
| GET | /contacts | users the caller may message: `[{ userId, name, role, context }]` (parents → their children's teachers; teachers → parents of their students) |
| GET | /conversations | `[{ id, subject, studentId, studentName, participants: [{ userId, name, role }], lastMessage, lastMessageAt, unreadCount }]` |
| POST | /conversations | `{ subject, participantUserIds: number[], studentId?, message }` |
| GET | /messages?conversationId= | `[{ id, senderId, senderName, body, createdAt, mine }]`; marks the conversation read |
| POST | /messages | `{ conversationId, body }` |
| POST | /messages/:id/flag | report a message for moderation |
| GET | /announcements | visible to caller |
| POST | /announcements | `{ title, body, audience: 'school'|'class', classSectionId? }` |
| GET | /notifications?unreadOnly=true | `Notification[]` + `meta.unread` |
| PUT | /notifications/:id/read | |
| PUT | /notifications/read-all | |
| GET | /notifications/preferences | `[{ category, inApp, email, sms }]` |
| PUT | /notifications/preferences | same array |
| GET | /meetings | caller's meeting requests |
| POST | /meetings | `{ teacherId, studentId, reason, proposedAt? }` (parent) |
| PUT | /meetings/:id | `{ status: 'accepted'|'declined'|'completed'|'cancelled', scheduledAt?, responseNote? }` |

```ts
interface Notification { id: number; category: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string; }
interface Announcement { id: number; title: string; body: string; audience: string; label: string | null; authorName: string; publishedAt: string; }
```

## Events

| Method | Endpoint | Notes |
|---|---|---|
| GET | /events?from=&to= | `SchoolEvent[]` = `{ id, title, description, eventType, startAt, endAt, location }` |
| POST | /events | admin |

## AI analytics (advisory only, FR-193)

All AI responses carry `advisory: true`, `modelVersion`, and are labelled as **estimates**, distinct from verified records (FR-194).

| Method | Endpoint | Notes |
|---|---|---|
| GET | /ai/student-analysis/:studentId | staff: full analysis (trends, risk, factors, confidence) — stored in `ai_predictions` |
| GET | /ai/learning-risks/:studentId | staff: `{ level, probability, confidence, factors }` |
| POST | /ai/predict-performance | `{ studentId }` → `{ overall.predictedNext, subjects[].predictedNext }` |
| GET | /ai/recommendations/:studentId | role-filtered `Recommendation[]` |
| POST | /ai/recommendations/:studentId/generate | teacher: create `pending_review` recommendations from a fresh analysis |
| PUT | /ai/recommendations/review/:recommendationId | `{ action: 'approve'|'override'|'reject', overrideText?, visibleToParent?, visibleToStudent? }` |
| GET | /ai/class-analytics/:classSectionId | `{ clusters, outliers, summary }` |
| GET | /ai/models | model registry & metrics |

```ts
interface Recommendation { id: number; studentId: number; subjectName: string | null; text: string; rationale: string | null;
  source: 'ai' | 'teacher'; status: 'pending_review' | 'approved' | 'overridden' | 'rejected';
  visibleToParent: boolean; visibleToStudent: boolean; reviewedBy: string | null; createdAt: string; }
```

## Internal AI service contract (Node → Python)

The Python service listens on `http://127.0.0.1:5001` (env `AI_SERVICE_URL`) and requires header `X-Internal-Key: <AI_INTERNAL_KEY>`. Field names are snake_case.

* `GET /health` → `{ "status": "ok", "model_version": "..." }` (no key needed)
* `GET /v1/models` → `{ "models": [{ "code", "name", "algorithm", "version", "trained_at", "metrics": { ... } }] }`
* `POST /v1/analyze/student` — body:

```json
{
  "student_id": 7,
  "assessments": [ { "subject_id": 1, "subject_name": "Mathematics", "date": "2026-10-03", "percentage": 72.5 } ],
  "attendance": { "total": 60, "present": 52, "absent": 5, "late": 2, "excused": 1, "sick_leave": 0, "early_departure": 0,
                  "recent": [ { "date": "2026-12-01", "status": "absent" } ] },
  "homework": { "assigned": 20, "submitted": 15, "late": 3, "missing": 5, "average_percentage": 68.0 },
  "observations": { "positive": 3, "concerns": 1 }
}
```

  response:

```json
{
  "advisory": true, "model_version": "slppcs-ai-1.0.0", "generated_at": "2026-12-19T10:00:00Z", "student_id": 7,
  "overall": { "average": 70.1, "trend": "declining", "slope_per_30d": -3.2,
               "predicted_next": { "value": 66.0, "lower": 58.0, "upper": 74.0 } },
  "subjects": [ { "subject_id": 1, "subject_name": "Mathematics", "average": 64.0, "trend": "declining",
                  "slope_per_30d": -5.1, "n_points": 6, "predicted_next": { "value": 59.0, "lower": 50.0, "upper": 68.0 } } ],
  "attendance": { "rate": 90.0, "late_rate": 3.3, "consecutive_absences": 2, "concern": false, "notes": [] },
  "homework": { "completion_rate": 75.0, "late_rate": 15.0, "concern": true, "notes": ["5 assignments missing"] },
  "risk": { "level": "medium", "probability": 0.46, "confidence": 0.71,
            "factors": [ { "feature": "homework_completion", "value": 75.0, "contribution": 0.21, "description": "Homework completion is below 80%" } ] },
  "anomalies": [ { "subject_id": 1, "date": "2026-11-20", "percentage": 31.0, "description": "Unusually low result compared to this student's history" } ],
  "recommendations": [ { "subject_id": 1, "category": "academic_support", "priority": "high",
                         "text": "Schedule targeted practice in Mathematics ...", "rationale": "Mathematics average fell 5.1 points per month over 6 assessments" } ],
  "disclaimer": "AI-generated estimates are advisory and must be reviewed by a teacher. They must not be used on their own for promotion, discipline or placement decisions."
}
```

* `POST /v1/analyze/class` — body `{ "class_section_id": 3, "students": [ { "student_id": 7, "name": "A. Student", "average": 70.1, "attendance_rate": 90.0, "homework_completion": 75.0, "trend_slope": -3.2 } ] }`
  response `{ "advisory": true, "model_version", "summary": { "students": 28, "average": 71.4, "attendance_rate": 93.1, "homework_completion": 82.0 }, "clusters": [ { "cluster_id": 0, "label": "Consistent high performers", "student_ids": [..], "centroid": { "average": .., "attendance_rate": .., "homework_completion": .. } } ], "outliers": [ { "student_id": 7, "reason": "..." } ] }`
  With fewer than 4 students, clustering is skipped and `clusters` is `[]`.

---

# Additions (v1.1 completion)

## Files (FILE-001..010)

Upload first, then reference the returned id. Files are validated by extension **and** magic bytes, limited to `MAX_UPLOAD_MB` (default 20), stored under random names outside the web root, and downloadable only by users allowed to see the record they are attached to (the uploader can always download their own unattached file).

| Method | Endpoint | Notes |
|---|---|---|
| POST | /files | `multipart/form-data`: `file`, `category` ∈ `homework, submission, portfolio, message, student_photo, student_document, explanation, certificate` → `FileRef` |
| GET | /files/:id/download | binary stream with `Content-Disposition: attachment`; needs the bearer header, so fetch as a blob (`responseType: 'blob'`) |

Allowed types: pdf, png, jpg/jpeg, gif, webp, mp3, wav, m4a, mp4, webm, docx, xlsx, pptx, txt, csv. Executables are always rejected.

```ts
interface FileRef { id: number; originalName: string; mimeType: string; sizeBytes: number; }
```

Attachments on existing endpoints:

| Endpoint | New field |
|---|---|
| POST /homework | `attachmentFileId?: number` — `GET /homework/:id` returns `attachment: FileRef \| null` |
| POST /homework/:id/submit | `fileIds?: number[]` (max 5) — each submission in `GET /homework/:id` has `files: FileRef[]` |
| POST /conversations, POST /messages | `fileIds?: number[]` (max 5) — each message has `attachments: FileRef[]`; moderated messages have `hidden: true` and body `"[Removed by a moderator]"` |
| POST /attendance/explanations | `fileId?: number` (e.g. a doctor's note) — explanations list returns `file: FileRef \| null` |
| `Student` | adds `photoFileId: number \| null` |
| `PortfolioItem` | adds `file: FileRef \| null`, `submittedBy: string \| null` |

## Students – more

| Method | Endpoint | Notes |
|---|---|---|
| PUT | /students/:id/photo | `{ fileId }` (category `student_photo`, image only) — admin |
| GET | /students/:id/documents | staff: `[{ id, title, documentType, file: FileRef, uploadedBy, createdAt }]` |
| POST | /students/:id/documents | `{ fileId, title, documentType }` — admin |
| POST | /students/import | `multipart/form-data`: `file` (.csv or .xlsx), `dryRun` (`"true"`/`"false"`). Columns: `firstName, lastName, dateOfBirth, gender, className, sectionName, studentNo, parentEmail, parentFirstName, parentLastName, relationship`. Returns `{ dryRun, total, valid, created, parentsCreated, errors: [{ row, message }], preview: [{ row, firstName, lastName, className, sectionName, parentEmail }] }`. Nothing is written when any row is invalid. |
| GET | /students/export?format=csv\|xlsx | file download (admin) |
| GET | /students/:id/term-comparison | `[{ termId, termName, overall: number \| null, subjects: [{ subjectId, subjectName, average }] }]` (FR-122; published results only for families) |
| GET | /students/:id/data-export | admin: JSON download of every record held about the student (SEC-028) |
| POST | /students/:id/anonymize | admin: `{ confirmStudentNo }` — replaces personal data with placeholders, keeps aggregate academic records, revokes the student account (SEC-028) |

## Portfolio (FR-134..FR-147)

| Method | Endpoint | Notes |
|---|---|---|
| POST | /students/:id/portfolio | `{ title, itemType: 'image'\|'video'\|'audio'\|'pdf'\|'project'\|'certificate'\|'text', description?, subjectId?, fileId? }` — the student (own) or a teacher of the student. Student items start `draft`; teacher uploads start `reviewed` |
| PUT | /portfolio/items/:itemId/status | `{ status: 'draft'\|'reviewed'\|'published' }` — teachers/staff; parents see only `published` |
| POST | /portfolio/items/:itemId/comments | `{ comment }` — teacher, the student, or a parent of the student on a published item |

## Reports (FR-195..FR-209, NFR-005)

| Method | Endpoint | Notes |
|---|---|---|
| GET | /reports/types | `[{ type, title, description, formats: ('pdf'\|'xlsx'\|'csv')[], params: ('studentId'\|'classSectionId'\|'subjectId'\|'examinationId'\|'from'\|'to')[], roles: string[] }]` — only types the caller may run |
| POST | /reports | `{ type, format, params: { studentId?, classSectionId?, subjectId?, examinationId?, from?, to? } }` → `202 { id, status: 'queued' }`; generated in the background |
| GET | /reports | caller's history (admins: whole school) `[{ id, type, title, format, status: 'queued'\|'running'\|'completed'\|'failed', error, requestedBy, createdAt, completedAt }]` |
| GET | /reports/:id/download | the generated file |
| GET | /reports/report-card/:studentId?termId= | PDF report card generated on the fly (FR-118). Parents/students: published results only |

Report types: `student_progress`, `report_card`, `attendance`, `class_performance`, `subject_performance`, `school_performance`, `homework`, `examination`, `development`, `parent_engagement`.

## School administration

| Method | Endpoint | Notes |
|---|---|---|
| GET | /school | `{ id, code, name, schoolType, address, phone, email, website }` |
| PUT | /school | same fields (admin) |
| GET | /branches · POST /branches · PUT /branches/:id | `{ id, name, address, phone, isMain, isActive }` |
| GET | /departments · POST /departments | `{ id, name, headTeacherId, headTeacherName }` |
| GET | /settings · PUT /settings | `[{ key, value }]` (admin). Known keys: `attendance_late_cutoff`, `timezone`, `data_retention_days_logs`, `low_attendance_threshold` |
| POST | /classes/:id/sections | `{ name, capacity? }` |
| POST | /grading-scales | `{ name, isDefault?, details: [{ grade, minPercent, maxPercent, gradePoint? }] }` |
| GET | /schools | super admin: `[{ id, code, name, schoolType, isActive, students, teachers }]` |
| POST | /schools | super admin: `{ code, name, schoolType, address?, phone?, email?, admin: { email, firstName, lastName } }` → `{ id, adminUserId, temporaryPassword }` |
| PUT | /schools/:id | super admin: `{ name?, isActive? }` |
| GET | /users?search=&role= | admin: paginated `[{ id, email, firstName, lastName, status, roles, lastLoginAt, mfaEnabled, mustChangePassword }]` |
| POST | /auth/register | admin creates a staff account (principal, academic_director, exam_officer, counselor, school_admin) |
| PUT | /users/:id/status | `{ status: 'active'\|'inactive'\|'locked' }` |
| POST | /users/:id/mfa/reset | admin (`users.manage`): turns off two-step sign-in for a user who lost their authenticator and revokes their sessions. 400 for your own account or when MFA is off |
| GET | /audit-logs?page= | admin |

## Curriculum and timetable

| Method | Endpoint | Notes |
|---|---|---|
| GET | /curricula?subjectId= | `[{ id, name, subjectId, subjectName, gradeLevel, objectiveCount }]` |
| POST | /curricula | `{ name, subjectId, gradeLevelId?, description? }` (academic.manage) |
| GET | /curricula/:id | `{ ..., description, objectives: [{ id, code, description, termName, sequenceNo }] }` |
| POST | /curricula/:id/objectives | `{ code, description, academicTermId? }` |
| DELETE | /curricula/objectives/:objectiveId | |
| GET | /grade-levels | `[{ id, name, levelOrder }]` |
| GET | /timetable?classSectionId= \| ?teacherId= | `[{ id, classSectionId, label, subjectId, subjectName, teacherId, teacherName, dayOfWeek (1=Mon), startTime 'HH:MM', endTime, room }]`. Students/parents call it without params to get their (child's) section; parents pass `studentId` |
| POST | /timetable | `{ classSectionId, subjectId, teacherId?, dayOfWeek, startTime, endTime, room? }` — 409 if the section or teacher is already booked at an overlapping time |
| DELETE | /timetable/:id | |
| POST | /academic-years/:id/rollover | `{ targetAcademicYearId, promotions: [{ fromClassSectionId, toClassSectionId: number \| null }] }` — `null` graduates the students. Returns `{ promoted, graduated }` (FR-074) |

## Authentication – more

* `AuthUser` adds `mustChangePassword: boolean` and `mfaEnabled: boolean`. When `mustChangePassword` is true the UI must send the user to change their password before anything else; every other endpoint except `/auth/*` returns `403 { code: 'PASSWORD_CHANGE_REQUIRED' }` until they do.
* `POST /auth/login` accepts `mfaCode?`. If the account has MFA and no/invalid code was sent the response is `401 { code: 'MFA_REQUIRED' }` (no code) or `401 { code: 'MFA_INVALID' }`.

| Method | Endpoint | Notes |
|---|---|---|
| POST | /auth/mfa/setup | → `{ secret, otpauthUrl }` (TOTP, 6 digits, 30 s) |
| POST | /auth/mfa/enable | `{ code }` |
| POST | /auth/mfa/disable | `{ password }` |

## Moderation (FR-159)

| Method | Endpoint | Notes |
|---|---|---|
| GET | /moderation/messages?status=flagged | `[{ id, conversationId, subject, body, senderName, flaggedBy, createdAt, status }]` (messages.moderate) |
| PUT | /moderation/messages/:id | `{ action: 'clear'\|'hide', note? }` |

## Development records (existing endpoint, documented)

`POST /students/:id/development` body: `{ kind: 'behavior'\|'achievement'\|'observation', category?, title?, description?, points?, recordDate?, visibility?: 'staff_only'\|'counselor_only'\|'parent_visible', subjectId?, observationType?: 'feedback'\|'support_recommendation'\|'counseling', parentVisible? }`.

## Corrections

* `POST /ai/recommendations/:studentId/generate` returns `{ predictionId, created: number, recommendations: Recommendation[] }` (not an array).
