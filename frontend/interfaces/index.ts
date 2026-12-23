/**
 * TypeScript types mirroring documentation/API.md (SLPPCS REST API v1).
 * Field names are camelCase as in the public API.
 *
 * Types marked "NOT SPECIFIED IN API.md" are the frontend's best reading of an
 * endpoint whose response shape the contract does not spell out; every field is
 * treated defensively in the UI.
 */

/* ------------------------------------------------------------------ */
/* Envelopes                                                           */
/* ------------------------------------------------------------------ */

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  /** Present on GET /notifications */
  unread?: number;
}

export interface ApiEnvelope<T> {
  data: T;
  meta?: PageMeta;
}

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'AI_UNAVAILABLE'
  | 'INTERNAL_ERROR'
  /** v1.1 auth codes */
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'MFA_REQUIRED'
  | 'MFA_INVALID'
  /** client-side only: request never reached the server */
  | 'NETWORK_ERROR';

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; details?: ApiErrorDetail[] };
}

export interface Paged<T> {
  data: T[];
  meta: PageMeta;
}

export interface PageParams {
  page?: number;
  pageSize?: number;
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

export type RoleCode =
  | 'super_admin'
  | 'school_admin'
  | 'principal'
  | 'academic_director'
  | 'teacher'
  | 'parent'
  | 'student'
  | 'exam_officer'
  | 'counselor';

export interface AuthUser {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  schoolId: number | null;
  schoolName: string | null;
  roles: RoleCode[];
  permissions: string[];
  profile: { teacherId: number | null; parentId: number | null; studentId: number | null };
  /** v1.1: user must change their password before using anything else. */
  mustChangePassword?: boolean;
  /** v1.1: TOTP MFA is enabled for the account. */
  mfaEnabled?: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
  mfaCode?: string;
}

export interface MfaSetupResponse {
  secret: string;
  otpauthUrl: string;
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

export interface RegisterRequest {
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  role: RoleCode;
  password?: string;
}

export interface OkResponse {
  ok: true;
}

/* ------------------------------------------------------------------ */
/* Students                                                            */
/* ------------------------------------------------------------------ */

export interface Student {
  id: number;
  studentNo: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  gender: string | null;
  admissionDate: string | null;
  status: string;
  classSectionId: number | null;
  className: string | null;
  sectionName: string | null;
  /** v1.1 */
  photoFileId?: number | null;
}

export interface CreateStudentRequest {
  firstName: string;
  lastName: string;
  dateOfBirth?: string;
  gender?: string;
  admissionDate?: string;
  classSectionId?: number;
  studentNo?: string;
}

export type UpdateStudentRequest = Partial<Omit<Student, 'id'>>;

export interface StudentListParams extends PageParams {
  search?: string;
  classSectionId?: number;
  status?: string;
}

export interface AttendanceSummary {
  total: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  sickLeave: number;
  earlyDeparture: number;
  rate: number | null;
}

export interface StudentGrade {
  resultId: number;
  examinationName: string;
  examType: string;
  subjectName: string;
  marks: number | null;
  maxMarks: number;
  percentage: number | null;
  grade: string | null;
  isAbsent: boolean;
  examDate: string;
}

export type StudentHomeworkStatus = 'assigned' | 'submitted' | 'late' | 'graded' | 'excused';

export interface StudentHomework {
  homeworkId: number;
  title: string;
  subjectName: string;
  dueAt: string;
  status: StudentHomeworkStatus;
  isOverdue: boolean;
  marks: number | null;
  maxMarks: number | null;
  feedback: string | null;
  submittedAt: string | null;
}

export interface PortfolioComment {
  id: number;
  author: string;
  comment: string;
  createdAt: string;
}

export interface PortfolioItem {
  id: number;
  title: string;
  itemType: string;
  description: string | null;
  status: string;
  subjectName: string | null;
  createdAt: string;
  comments: PortfolioComment[];
  /** v1.1 */
  file?: FileRef | null;
  submittedBy?: string | null;
  subjectId?: number | null;
}

export interface StudentProgressSubject {
  subjectId: number;
  subjectName: string;
  average: number;
  results: { label: string; date: string; percentage: number }[];
}

export interface StudentProgress {
  overallAverage: number | null;
  subjects: StudentProgressSubject[];
}

export interface StudentAttendanceRecord {
  id: number;
  date: string;
  status: AttendanceStatus;
  remarks: string | null;
  subjectName: string | null;
}

export interface StudentAttendance {
  summary: AttendanceSummary;
  records: StudentAttendanceRecord[];
}

export type DevelopmentVisibility = 'staff' | 'parent' | 'student' | 'all' | string;

/** NOT SPECIFIED IN API.md: shape of BehaviorRecord / observations. */
export interface BehaviorRecord {
  id: number;
  category: string;
  title: string;
  description?: string | null;
  points?: number | null;
  recordDate: string;
  visibility?: DevelopmentVisibility;
  recordedBy?: string | null;
}

export interface Achievement {
  id: number;
  title: string;
  date: string;
  category: string | null;
}

/** NOT SPECIFIED IN API.md */
export interface Observation {
  id: number;
  title?: string | null;
  category?: string | null;
  description?: string | null;
  text?: string | null;
  recordDate?: string | null;
  createdAt?: string | null;
  recordedBy?: string | null;
}

export interface StudentDevelopment {
  behavior: BehaviorRecord[];
  achievements: Achievement[];
  observations: Observation[];
}

export interface CreateDevelopmentRequest {
  category: string;
  title: string;
  description?: string;
  points?: number;
  recordDate: string;
  visibility: string;
}

export interface Guardian {
  parentId: number;
  userId: number;
  name: string;
  email: string;
  phone: string | null;
  relationship: string;
  isPrimary: boolean;
}

/* ------------------------------------------------------------------ */
/* Parents & teachers                                                  */
/* ------------------------------------------------------------------ */

export interface ChildSummary {
  studentId: number;
  name: string;
  studentNo: string;
  className: string | null;
  sectionName: string | null;
  relationship: string;
}

/** NOT SPECIFIED IN API.md: list item shape of GET /parents. */
export interface ParentListItem {
  id: number;
  userId?: number;
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string | null;
  /** Number of linked children. */
  children?: number;
}

export interface CreateParentRequest {
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  occupation?: string;
  students?: { studentId: number; relationship: string; isPrimary?: boolean }[];
}

export interface CreatedAccount {
  id: number;
  userId: number;
  temporaryPassword: string;
}

export interface LinkChildRequest {
  studentId: number;
  relationship: string;
  isPrimary?: boolean;
  isEmergencyContact?: boolean;
}

/** NOT SPECIFIED IN API.md: list item shape of GET /teachers. */
export interface TeacherListItem {
  id: number;
  userId?: number;
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string | null;
  employeeNo?: string | null;
  qualification?: string | null;
  employmentStatus?: EmploymentStatus | string | null;
  departmentId?: number | null;
  departmentName?: string | null;
}

export type EmploymentStatus = 'active' | 'on_leave' | 'resigned' | 'retired' | 'terminated';
export const EMPLOYMENT_STATUSES: EmploymentStatus[] = ['active', 'on_leave', 'resigned', 'retired', 'terminated'];

export interface UpdateTeacherRequest {
  phone?: string;
  departmentId?: number | null;
  qualification?: string;
  employmentStatus?: EmploymentStatus;
}

export interface CreateTeacherRequest {
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  employeeNo?: string;
  departmentId?: number;
  qualification?: string;
}

export interface TeacherClass {
  assignmentId: number;
  classSectionId: number;
  className: string;
  sectionName: string;
  label: string;
  subjectId: number | null;
  subjectName: string | null;
  isClassTeacher: boolean;
  studentCount: number;
}

export interface TeacherAssignmentRequest {
  classSectionId: number;
  subjectId?: number;
  isClassTeacher?: boolean;
}

/* ------------------------------------------------------------------ */
/* Academic structure                                                  */
/* ------------------------------------------------------------------ */

export interface AcademicTerm {
  id: number;
  name: string;
  startDate: string;
  endDate: string;
}

export interface AcademicYear {
  id: number;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  terms: AcademicTerm[];
}

export interface ClassSection {
  id: number;
  name: string;
  label: string;
  studentCount: number;
  classTeacherName: string | null;
}

export interface SchoolClass {
  id: number;
  name: string;
  academicYearId: number;
  gradeLevel: number | null;
  sections: ClassSection[];
}

export interface Subject {
  id: number;
  code: string;
  name: string;
}

export interface GradingScale {
  id: number;
  name: string;
  isDefault: boolean;
  details: { grade: string; minPercent: number; maxPercent: number; gradePoint: number | null }[];
}

/* ------------------------------------------------------------------ */
/* Attendance                                                          */
/* ------------------------------------------------------------------ */

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused' | 'sick_leave' | 'early_departure';

export const ATTENDANCE_STATUSES: AttendanceStatus[] = [
  'present',
  'absent',
  'late',
  'excused',
  'sick_leave',
  'early_departure',
];

export interface RosterRow {
  studentId: number;
  studentNo: string;
  name: string;
  recordId: number | null;
  status: AttendanceStatus | null;
  remarks: string | null;
}

export interface SaveAttendanceRequest {
  classSectionId: number;
  date: string;
  subjectId?: number;
  records: { studentId: number; status: AttendanceStatus; remarks?: string }[];
}

export interface SaveAttendanceResponse {
  saved: number;
  notificationsQueued: number;
}

export interface AttendanceReportRow extends AttendanceSummary {
  studentId: number;
  name: string;
  studentNo: string;
  consecutiveAbsences: number;
  flagged: boolean;
}

/** NOT SPECIFIED IN API.md: list item shape of GET /attendance/explanations. */
export interface AttendanceExplanation {
  id: number;
  attendanceRecordId: number;
  studentId?: number;
  studentName?: string;
  date?: string;
  attendanceStatus?: string;
  explanation: string;
  status: 'pending' | 'accepted' | 'rejected';
  submittedBy?: string;
  reviewNote?: string | null;
  createdAt?: string;
  /** v1.1 */
  file?: FileRef | null;
}

/* ------------------------------------------------------------------ */
/* Homework                                                            */
/* ------------------------------------------------------------------ */

export interface TeacherHomework {
  id: number;
  title: string;
  subjectName: string;
  label: string;
  dueAt: string;
  maxMarks: number | null;
  assigned: number;
  submitted: number;
  graded: number;
}

export interface CreateHomeworkRequest {
  classSectionId: number;
  subjectId: number;
  title: string;
  description?: string;
  dueAt: string;
  maxMarks?: number;
  studentIds?: number[];
  /** v1.1 */
  attachmentFileId?: number;
}

export interface HomeworkSubmission {
  studentId: number;
  name: string;
  status: StudentHomeworkStatus;
  content: string | null;
  submittedAt: string | null;
  isLate: boolean;
  marks: number | null;
  feedback: string | null;
  /** v1.1 */
  files?: FileRef[];
}

export interface HomeworkDetail {
  id: number;
  title: string;
  description: string | null;
  subjectName: string;
  label: string;
  dueAt: string;
  maxMarks: number | null;
  submissions: HomeworkSubmission[];
  /** v1.1 */
  attachment?: FileRef | null;
}

export interface HomeworkFeedbackRequest {
  studentId: number;
  marks?: number;
  feedback: string;
}

/* ------------------------------------------------------------------ */
/* Examinations                                                        */
/* ------------------------------------------------------------------ */

export type ExamType = 'daily' | 'weekly' | 'monthly' | 'midterm' | 'final' | 'practical' | 'oral' | 'project';
export const EXAM_TYPES: ExamType[] = ['daily', 'weekly', 'monthly', 'midterm', 'final', 'practical', 'oral', 'project'];

export type ExamStatus = 'draft' | 'scheduled' | 'marks_entry' | 'pending_approval' | 'approved' | 'published';
export const EXAM_STATUS_FLOW: ExamStatus[] = [
  'draft',
  'scheduled',
  'marks_entry',
  'pending_approval',
  'approved',
  'published',
];

export interface Examination {
  id: number;
  name: string;
  examType: ExamType;
  status: ExamStatus;
  academicYearId: number | null;
  termName: string | null;
  weight: number | null;
  scheduleCount: number;
}

export interface ExamSchedule {
  id: number;
  classSectionId: number;
  label: string;
  subjectId: number;
  subjectName: string;
  examDate: string;
  maxMarks: number;
  passMarks: number | null;
  resultsEntered: number;
  studentCount: number;
}

export interface ExaminationDetail extends Examination {
  schedules: ExamSchedule[];
}

export interface CreateExamRequest {
  name: string;
  examType: ExamType;
  academicYearId?: number;
  academicTermId?: number;
  weight?: number;
  gradingScaleId?: number;
}

export interface CreateScheduleRequest {
  classSectionId: number;
  subjectId: number;
  examDate: string;
  maxMarks: number;
  passMarks?: number;
}

export interface ExamResultRow {
  studentId: number;
  studentNo: string;
  name: string;
  marks: number | null;
  percentage: number | null;
  grade: string | null;
  isAbsent: boolean;
  remarks: string | null;
}

export interface ScheduleResults {
  maxMarks: number;
  examStatus: ExamStatus;
  rows: ExamResultRow[];
}

export interface SaveResultsRequest {
  scheduleId: number;
  results: { studentId: number; marks?: number; isAbsent?: boolean; remarks?: string }[];
}

/* ------------------------------------------------------------------ */
/* Communication                                                       */
/* ------------------------------------------------------------------ */

export interface Contact {
  userId: number;
  name: string;
  role: RoleCode | string;
  context: string | null;
  /**
   * NOT IN API.md. POST /meetings needs a teacherId but /contacts only returns
   * userId. Used if the backend provides it; see README "Contract gaps".
   */
  teacherId?: number;
}

export interface Participant {
  userId: number;
  name: string;
  role: string;
}

export interface Conversation {
  id: number;
  subject: string;
  studentId: number | null;
  studentName: string | null;
  participants: Participant[];
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export interface CreateConversationRequest {
  subject: string;
  participantUserIds: number[];
  studentId?: number;
  message: string;
  /** v1.1, max 5 */
  fileIds?: number[];
}

export interface Message {
  id: number;
  senderId: number;
  senderName: string;
  body: string;
  createdAt: string;
  mine: boolean;
  /** v1.1 */
  attachments?: FileRef[];
  /** v1.1: removed by a moderator; body is "[Removed by a moderator]" */
  hidden?: boolean;
}

export interface Announcement {
  id: number;
  title: string;
  body: string;
  audience: string;
  label: string | null;
  authorName: string;
  publishedAt: string;
}

export interface CreateAnnouncementRequest {
  title: string;
  body: string;
  audience: 'school' | 'class';
  classSectionId?: number;
}

export interface Notification {
  id: number;
  category: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreference {
  category: string;
  inApp: boolean;
  email: boolean;
  sms: boolean;
}

export type MeetingStatus = 'requested' | 'accepted' | 'declined' | 'completed' | 'cancelled';

/** NOT SPECIFIED IN API.md: item shape of GET /meetings. */
export interface MeetingRequest {
  id: number;
  status: MeetingStatus | string;
  reason: string;
  teacherId?: number;
  teacherName?: string;
  parentName?: string;
  studentId?: number;
  studentName?: string;
  proposedAt?: string | null;
  scheduledAt?: string | null;
  responseNote?: string | null;
  createdAt?: string;
}

export interface CreateMeetingRequest {
  teacherId: number;
  studentId: number;
  reason: string;
  proposedAt?: string;
}

export interface UpdateMeetingRequest {
  status: 'accepted' | 'declined' | 'completed' | 'cancelled';
  scheduledAt?: string;
  responseNote?: string;
}

export interface SchoolEvent {
  id: number;
  title: string;
  description: string | null;
  eventType: string;
  startAt: string;
  endAt: string | null;
  location: string | null;
}

export type SchoolEventType = 'general' | 'exam' | 'holiday' | 'parent_meeting' | 'activity';
export const SCHOOL_EVENT_TYPES: SchoolEventType[] = ['general', 'exam', 'holiday', 'parent_meeting', 'activity'];

export interface CreateEventRequest {
  title: string;
  description?: string;
  eventType: SchoolEventType;
  startAt: string;
  endAt?: string;
  location?: string;
  notify?: boolean;
}

/* ------------------------------------------------------------------ */
/* AI (advisory only)                                                  */
/* ------------------------------------------------------------------ */

export type RecommendationStatus = 'pending_review' | 'approved' | 'overridden' | 'rejected';

export interface Recommendation {
  id: number;
  studentId: number;
  subjectName: string | null;
  text: string;
  rationale: string | null;
  source: 'ai' | 'teacher';
  status: RecommendationStatus;
  visibleToParent: boolean;
  visibleToStudent: boolean;
  reviewedBy: string | null;
  createdAt: string;
}

export interface ReviewRecommendationRequest {
  action: 'approve' | 'override' | 'reject';
  overrideText?: string;
  visibleToParent?: boolean;
  visibleToStudent?: boolean;
}

export interface RiskFactor {
  feature: string;
  value: number | null;
  contribution: number;
  description: string;
}

export interface LearningRisk {
  level: 'low' | 'medium' | 'high' | string;
  probability: number;
  confidence: number;
  factors: RiskFactor[];
  advisory?: boolean;
  modelVersion?: string;
}

export interface PredictedValue {
  value: number;
  lower: number;
  upper: number;
}

/**
 * GET /ai/student-analysis/:studentId — API.md only says "full analysis
 * (trends, risk, factors, confidence)". This assumes the camelCase form of the
 * internal Python response; every field is optional and read defensively.
 */
/** POST /ai/predict-performance: next-result estimates only. */
export interface PerformancePrediction {
  advisory: boolean;
  isEstimate: boolean;
  modelVersion?: string;
  overall?: { predictedNext?: PredictedValue | null } | null;
  subjects?: { subjectId: number; subjectName: string; trend: string; predictedNext?: PredictedValue | null }[];
  disclaimer?: string;
}

/** GET /ai/models: the AI service's model catalogue with evaluation metrics. */
export interface AiModelInfo {
  code: string;
  name: string;
  algorithm: string;
  version: string;
  trainedAt: string | null;
  metrics: Record<string, any>;
}

export interface AiModelCatalogue {
  modelVersion?: string;
  generatedAt?: string;
  models: AiModelInfo[];
  disclaimer?: string;
}

export interface AiStudentAnalysis {
  advisory?: boolean;
  modelVersion?: string;
  generatedAt?: string;
  studentId?: number;
  overall?: { average: number | null; trend: string; slopePer30d?: number | null; predictedNext?: PredictedValue | null };
  subjects?: {
    subjectId: number;
    subjectName: string;
    average: number | null;
    trend: string;
    slopePer30d?: number | null;
    nPoints?: number;
    predictedNext?: PredictedValue | null;
  }[];
  attendance?: { rate: number | null; lateRate?: number | null; consecutiveAbsences?: number; concern: boolean; notes: string[] };
  homework?: { completionRate: number | null; lateRate?: number | null; concern: boolean; notes: string[] };
  risk?: LearningRisk;
  anomalies?: { subjectId: number; date: string; percentage: number; description: string }[];
  disclaimer?: string;
}

export interface ClassAnalytics {
  advisory?: boolean;
  modelVersion?: string;
  summary: { students: number; average: number | null; attendanceRate: number | null; homeworkCompletion: number | null };
  clusters: {
    clusterId: number;
    label: string;
    studentIds: number[];
    centroid?: { average: number; attendanceRate: number; homeworkCompletion: number };
  }[];
  outliers: { studentId: number; reason: string }[];
}

/* ------------------------------------------------------------------ */
/* Dashboards                                                          */
/* ------------------------------------------------------------------ */

export interface AdminDashboard {
  totals: { students: number; parents: number; teachers: number; classes: number; sections: number };
  attendanceToday: { recorded: number; present: number; absent: number; late: number; rate: number | null };
  attendanceTrend: { date: string; rate: number }[];
  performanceBySubject: { subjectName: string; average: number }[];
  examStats: { total: number; published: number; pendingApproval: number };
  recentActivity: { id: number; userName: string; activity: string; createdAt: string }[];
  announcements: Announcement[];
}

export interface TeacherDashboard {
  teacher: { id: number; name: string; employeeNo: string };
  classes: TeacherClass[];
  attendanceToday: {
    classSectionId: number;
    label: string;
    recorded: boolean;
    present: number;
    absent: number;
    total: number;
  }[];
  homeworkStats: {
    homeworkId: number;
    title: string;
    label: string;
    dueAt: string;
    assigned: number;
    submitted: number;
    graded: number;
  }[];
  upcomingExams: { scheduleId: number; examinationName: string; subjectName: string; label: string; examDate: string }[];
  studentsNeedingSupport: {
    studentId: number;
    name: string;
    label: string;
    average: number | null;
    attendanceRate: number | null;
    reasons: string[];
  }[];
  unreadMessages: number;
  pendingMeetings: number;
  pendingExplanations: number;
}

export interface DashboardStudentInfo {
  id: number;
  name: string;
  studentNo: string;
  className: string | null;
  sectionName: string | null;
}

export interface ProgressSummary {
  overallAverage: number | null;
  subjects: { subjectId: number; subjectName: string; average: number }[];
}

export interface ParentDashboard {
  /** The parent whose dashboard this is. */
  parent?: { id: number; name: string; email: string };
  children: ChildSummary[];
  selectedStudentId: number;
  student: DashboardStudentInfo;
  progress: ProgressSummary;
  attendance: AttendanceSummary;
  homework: { pending: number; submitted: number; overdue: number; graded: number; upcoming: StudentHomework[] };
  recentResults: StudentGrade[];
  feedback: { id: number; text: string; teacherName: string; subjectName: string | null; createdAt: string }[];
  achievements: Achievement[];
  portfolioUpdates: PortfolioItem[];
  upcomingEvents: SchoolEvent[];
  unreadMessages: number;
  notifications: Notification[];
  recommendations: Recommendation[];
}

export interface StudentDashboard {
  student: DashboardStudentInfo;
  progress: ProgressSummary;
  attendance: AttendanceSummary;
  homework: StudentHomework[];
  recentResults: StudentGrade[];
  achievements: Achievement[];
  timetable: { subjectName: string; teacherName: string }[];
  recommendations: Recommendation[];
}

/* ================================================================== */
/* v1.1 additions (API.md "# Additions (v1.1 completion)")             */
/* ================================================================== */

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

export type FileCategory =
  | 'homework'
  | 'submission'
  | 'portfolio'
  | 'message'
  | 'student_photo'
  | 'student_document'
  | 'explanation'
  | 'certificate';

export interface FileRef {
  id: number;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

/* ------------------------------------------------------------------ */
/* Students – more                                                     */
/* ------------------------------------------------------------------ */

export interface StudentDocument {
  id: number;
  title: string;
  documentType: string;
  file: FileRef;
  uploadedBy: string | null;
  createdAt: string;
}

export interface CreateStudentDocumentRequest {
  fileId: number;
  title: string;
  documentType: string;
}

export interface StudentImportResult {
  dryRun: boolean;
  total: number;
  valid: number;
  created: number;
  parentsCreated: number;
  errors: { row: number; message: string }[];
  preview: {
    row: number;
    firstName: string;
    lastName: string;
    className: string | null;
    sectionName: string | null;
    parentEmail: string | null;
  }[];
  /** Temporary passwords for parent accounts the import created. */
  credentials?: { email: string; temporaryPassword: string }[];
}

export interface TermComparison {
  termId: number;
  termName: string;
  overall: number | null;
  subjects: { subjectId: number; subjectName: string; average: number }[];
}

/* ------------------------------------------------------------------ */
/* Portfolio                                                           */
/* ------------------------------------------------------------------ */

export type PortfolioItemType = 'image' | 'video' | 'audio' | 'pdf' | 'project' | 'certificate' | 'text';
export const PORTFOLIO_ITEM_TYPES: PortfolioItemType[] = ['image', 'video', 'audio', 'pdf', 'project', 'certificate', 'text'];
export type PortfolioStatus = 'draft' | 'reviewed' | 'published';

export interface CreatePortfolioItemRequest {
  title: string;
  itemType: PortfolioItemType;
  description?: string;
  subjectId?: number;
  fileId?: number;
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

export type ReportFormat = 'pdf' | 'xlsx' | 'csv';
export type ReportParamKey = 'studentId' | 'classSectionId' | 'subjectId' | 'examinationId' | 'from' | 'to';
export type ReportStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface ReportType {
  type: string;
  title: string;
  description: string;
  formats: ReportFormat[];
  params: ReportParamKey[];
  roles: string[];
}

export interface ReportParams {
  studentId?: number;
  classSectionId?: number;
  subjectId?: number;
  examinationId?: number;
  from?: string;
  to?: string;
}

export interface CreateReportRequest {
  type: string;
  format: ReportFormat;
  params: ReportParams;
}

export interface ReportJob {
  id: number;
  type: string;
  title: string;
  format: ReportFormat;
  status: ReportStatus;
  error: string | null;
  requestedBy: string | null;
  createdAt: string;
  completedAt: string | null;
}

/* ------------------------------------------------------------------ */
/* School administration                                               */
/* ------------------------------------------------------------------ */

export interface SchoolProfile {
  id: number;
  code: string;
  name: string;
  schoolType: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
}

export type UpdateSchoolRequest = Partial<Omit<SchoolProfile, 'id'>>;

export interface Branch {
  id: number;
  name: string;
  address: string | null;
  phone: string | null;
  isMain: boolean;
  isActive: boolean;
}

export type BranchRequest = Partial<Omit<Branch, 'id'>> & { name?: string };

export interface Department {
  id: number;
  name: string;
  headTeacherId: number | null;
  headTeacherName: string | null;
}

export interface DepartmentRequest {
  name: string;
  headTeacherId?: number | null;
}

export interface SchoolSetting {
  key: string;
  value: string | null;
}

export interface CreateGradingScaleRequest {
  name: string;
  isDefault?: boolean;
  details: { grade: string; minPercent: number; maxPercent: number; gradePoint?: number }[];
}

export interface SchoolSummary {
  id: number;
  code: string;
  name: string;
  schoolType: string | null;
  isActive: boolean;
  students: number;
  teachers: number;
}

export interface CreateSchoolRequest {
  code: string;
  name: string;
  schoolType: string;
  address?: string;
  phone?: string;
  email?: string;
  admin: { email: string; firstName: string; lastName: string };
}

export interface CreateSchoolResponse {
  id: number;
  adminUserId: number;
  temporaryPassword: string;
}

export type UserStatus = 'active' | 'inactive' | 'locked';

export interface UserListItem {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  status: UserStatus | string;
  roles: RoleCode[];
  lastLoginAt: string | null;
  mfaEnabled?: boolean;
  mustChangePassword?: boolean;
}

/** NOT SPECIFIED IN API.md: item shape of GET /audit-logs. Read defensively. */
export interface AuditLogEntry {
  id: number;
  userId?: number | null;
  userName?: string | null;
  action?: string | null;
  activity?: string | null;
  entityType?: string | null;
  entityId?: number | string | null;
  ipAddress?: string | null;
  details?: unknown;
  createdAt: string;
}

export interface RolloverRequest {
  targetAcademicYearId: number;
  promotions: { fromClassSectionId: number; toClassSectionId: number | null }[];
}

export interface RolloverResult {
  promoted: number;
  graduated: number;
}

/** POST /academic-years accepts terms in this UI (see report: contract lists only name/dates/isCurrent). */
export interface CreateAcademicYearRequest {
  name: string;
  startDate: string;
  endDate: string;
  isCurrent?: boolean;
  terms?: { name: string; startDate: string; endDate: string }[];
}

/* ------------------------------------------------------------------ */
/* Curriculum & timetable                                              */
/* ------------------------------------------------------------------ */

export interface GradeLevel {
  id: number;
  name: string;
  levelOrder: number;
}

export interface Curriculum {
  id: number;
  name: string;
  subjectId: number;
  subjectName: string;
  gradeLevel: string | number | null;
  objectiveCount: number;
}

export interface LearningObjective {
  id: number;
  code: string;
  description: string;
  termName: string | null;
  sequenceNo: number | null;
}

export interface CurriculumDetail extends Curriculum {
  description: string | null;
  objectives: LearningObjective[];
}

export interface CreateCurriculumRequest {
  name: string;
  subjectId: number;
  gradeLevelId?: number;
  description?: string;
}

export interface CreateObjectiveRequest {
  code: string;
  description: string;
  academicTermId?: number;
}

export interface TimetableSlot {
  id: number;
  classSectionId: number;
  label: string;
  subjectId: number;
  subjectName: string;
  teacherId: number | null;
  teacherName: string | null;
  /** 1 = Monday */
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room: string | null;
}

export interface CreateTimetableSlotRequest {
  classSectionId: number;
  subjectId: number;
  teacherId?: number;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room?: string;
}

/* ------------------------------------------------------------------ */
/* Moderation                                                          */
/* ------------------------------------------------------------------ */

export interface FlaggedMessage {
  id: number;
  conversationId: number;
  subject: string;
  body: string;
  senderName: string;
  flaggedBy: string | null;
  createdAt: string;
  status: string;
}

export interface ModerationActionRequest {
  action: 'clear' | 'hide';
  note?: string;
}

/* ------------------------------------------------------------------ */
/* AI (correction)                                                     */
/* ------------------------------------------------------------------ */

export interface GenerateRecommendationsResponse {
  predictionId: number | null;
  created: number;
  recommendations: Recommendation[];
}
