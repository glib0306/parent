import { Router } from 'express';
import { asyncHandler as h } from '../utils/http';
import { authenticate, passwordChangeGate, requirePermission as can } from '../middleware/auth';
import { validateBody as body } from '../middleware/validate';
import { authLimiter, requireXhrHeader } from '../middleware/security';
import * as authC from '../controllers/auth.controller';
import * as students from '../controllers/students.controller';
import * as people from '../controllers/people.controller';
import * as academic from '../controllers/academic.controller';
import * as attendance from '../controllers/attendance.controller';
import * as homework from '../controllers/homework.controller';
import * as exams from '../controllers/exams.controller';
import * as comm from '../controllers/communication.controller';
import * as ai from '../controllers/ai.controller';
import * as dash from '../controllers/dashboard.controller';
import * as system from '../controllers/system.controller';
import * as records from '../controllers/records.controller';
import * as reports from '../controllers/reports.controller';
import * as admin from '../controllers/admin.controller';

export function buildRouter(): Router {
  const r = Router();

  // --- public auth endpoints
  r.post('/auth/login', authLimiter, body(authC.loginSchema), h(authC.login));
  r.post('/auth/refresh', requireXhrHeader, h(authC.refresh));
  r.post('/auth/logout', requireXhrHeader, h(async (req, res, next) => {
    // Logout works with or without a valid access token.
    if (req.get('Authorization')) {
      await new Promise<void>((resolve) => authenticate(req, res, () => resolve()));
    }
    return authC.logout(req, res).catch(next);
  }));
  r.post('/auth/forgot-password', authLimiter, body(authC.forgotSchema), h(authC.forgotPassword));
  r.post('/auth/reset-password', authLimiter, body(authC.resetSchema), h(authC.resetPassword));
  r.get('/health', h(system.health));

  // --- everything below requires authentication (SEC-020)
  r.use(authenticate);
  r.use(passwordChangeGate);

  r.get('/auth/me', h(authC.me));
  r.post('/auth/change-password', authLimiter, body(authC.changePasswordSchema), h(authC.changePassword));
  r.post('/auth/mfa/setup', h(authC.mfaSetup));
  r.post('/auth/mfa/enable', authLimiter, body(authC.mfaEnableSchema), h(authC.mfaEnable));
  r.post('/auth/mfa/disable', authLimiter, body(authC.mfaDisableSchema), h(authC.mfaDisable));
  r.post('/auth/register', can('users.manage'), body(authC.registerSchema), h(authC.register));
  r.put('/users/:id/status', can('users.manage'), body(authC.statusSchema), h(authC.setUserStatus));
  r.post('/users/:id/mfa/reset', can('users.manage'), h(authC.resetUserMfa));
  r.get('/users', can('users.manage'), h(system.listUsers));
  r.get('/audit-logs', can('audit.view'), h(system.auditLogs));

  // dashboards
  r.get('/dashboard/admin', h(dash.adminDashboard));
  r.get('/dashboard/teacher', h(dash.teacherDashboard));
  r.get('/dashboard/parent', h(dash.parentDashboard));
  r.get('/dashboard/student', h(dash.studentDashboard));

  // students
  r.get('/students', h(students.listStudents));
  r.get('/students/export', can('students.manage'), h(records.exportStudents));
  r.post('/students/import', can('students.manage'), h(records.importStudents));
  r.post('/students', can('students.manage'), body(students.createStudentSchema), h(students.createStudent));
  r.get('/students/:id', h(students.getStudent));
  r.put('/students/:id', can('students.manage'), body(students.updateStudentSchema), h(students.updateStudent));
  r.get('/students/:id/progress', h(students.getProgress));
  r.get('/students/:id/attendance', h(students.getAttendance));
  r.get('/students/:id/grades', h(students.getGrades));
  r.get('/students/:id/homework', h(students.getHomework));
  r.get('/students/:id/portfolio', h(students.getPortfolio));
  r.get('/students/:id/development', h(students.getDevelopment));
  r.post('/students/:id/development', can('development.record'), body(students.developmentSchema), h(students.addDevelopment));
  r.get('/students/:id/guardians', h(students.getGuardians));
  r.put('/students/:id/photo', can('students.manage'), body(records.photoSchema), h(records.setStudentPhoto));
  r.get('/students/:id/documents', h(records.listStudentDocuments));
  r.post('/students/:id/documents', can('students.manage'), body(records.documentSchema), h(records.addStudentDocument));
  r.get('/students/:id/term-comparison', h(records.termComparison));
  r.get('/students/:id/data-export', can('students.manage'), h(records.studentDataExport));
  r.post('/students/:id/anonymize', can('students.manage'), body(records.anonymizeSchema), h(records.anonymizeStudent));
  r.post('/students/:id/portfolio', body(records.portfolioItemSchema), h(records.addPortfolioItem));
  r.put('/portfolio/items/:itemId/status', body(records.portfolioStatusSchema), h(records.setPortfolioStatus));
  r.post('/portfolio/items/:itemId/comments', body(records.portfolioCommentSchema), h(records.addPortfolioComment));

  // files (FILE-001..010)
  r.post('/files', h(records.uploadFile));
  r.get('/files/:id/download', h(records.downloadFile));

  // reports (FR-195..FR-209)
  r.get('/reports/types', h(reports.reportTypes));
  r.get('/reports', h(reports.listReports));
  r.post('/reports', body(reports.reportRequestSchema), h(reports.requestReport));
  r.get('/reports/report-card/:studentId', h(reports.reportCard));
  r.get('/reports/:id/download', h(reports.downloadReport));

  // school administration
  r.get('/school', h(admin.getSchool));
  r.put('/school', can('school.manage'), body(admin.schoolSchema), h(admin.updateSchool));
  r.get('/branches', h(admin.listBranches));
  r.post('/branches', can('school.manage'), body(admin.branchSchema), h(admin.createBranch));
  r.put('/branches/:id', can('school.manage'), body(admin.branchSchema.partial()), h(admin.updateBranch));
  r.get('/departments', h(admin.listDepartments));
  r.post('/departments', can('school.manage'), body(admin.departmentSchema), h(admin.createDepartment));
  r.get('/settings', can('school.manage'), h(admin.getSettings));
  r.put('/settings', can('school.manage'), body(admin.settingsSchema), h(admin.updateSettings));
  r.get('/schools', can('platform.manage'), h(admin.listSchools));
  r.post('/schools', can('platform.manage'), body(admin.createSchoolSchema), h(admin.createSchool));
  r.put('/schools/:id', can('platform.manage'), body(admin.updateSchoolStatusSchema), h(admin.updateSchoolById));

  // moderation (FR-159)
  r.get('/moderation/messages', can('messages.moderate'), h(comm.listModeration));
  r.put('/moderation/messages/:id', can('messages.moderate'), body(comm.moderateSchema), h(comm.moderateMessage));

  // parents
  r.get('/parents', can('parents.manage'), h(people.listParents));
  r.post('/parents', can('parents.manage'), body(people.createParentSchema), h(people.createParent));
  r.post('/parents/:id/students', can('parents.manage'), body(people.linkStudentSchema), h(people.linkStudent));
  r.get('/parents/:id/students', h(people.getParentStudents));
  r.get('/parents/:id/dashboard', h(dash.parentDashboardById));
  r.get('/parents/:id/messages', h(comm.parentMessages));
  r.post('/parents/:id/feedback', body(people.feedbackSchema), h(people.parentFeedback));

  // teachers
  r.get('/teachers', can('teachers.manage', 'students.view_all'), h(people.listTeachers));
  r.post('/teachers', can('teachers.manage'), body(people.createTeacherSchema), h(people.createTeacher));
  r.get('/teachers/:id', h(people.getTeacher));
  r.put('/teachers/:id', can('teachers.manage'), body(people.updateTeacherSchema), h(people.updateTeacher));
  r.get('/teachers/:id/classes', h(people.getTeacherClasses));
  r.get('/teachers/:id/dashboard', h(dash.teacherDashboardById));
  r.post('/teachers/:id/assignments', can('teachers.manage'), body(people.assignmentSchema), h(people.addAssignment));
  r.get('/contacts', h(people.contacts));

  // academic structure
  r.get('/academic-years', h(academic.listYears));
  r.post('/academic-years', can('academic.manage'), body(academic.createYearSchema), h(academic.createYear));
  r.get('/classes', h(academic.listClasses));
  r.post('/classes', can('academic.manage'), body(academic.createClassSchema), h(academic.createClass));
  r.get('/sections/:id/students', h(academic.sectionStudents));
  r.get('/subjects', h(academic.listSubjects));
  r.post('/subjects', can('academic.manage'), body(academic.createSubjectSchema), h(academic.createSubject));
  r.get('/grading-scales', h(academic.listGradingScales));
  r.post('/grading-scales', can('academic.manage'), body(admin.gradingScaleSchema), h(admin.createGradingScale));
  r.post('/classes/:id/sections', can('academic.manage'), body(admin.sectionSchema), h(admin.createSection));
  r.post('/academic-years/:id/rollover', can('academic.manage'), body(admin.rolloverSchema), h(admin.rolloverYear));
  r.get('/grade-levels', h(admin.listGradeLevels));
  r.get('/curricula', h(admin.listCurricula));
  r.post('/curricula', can('academic.manage'), body(admin.curriculumSchema), h(admin.createCurriculum));
  r.delete('/curricula/objectives/:objectiveId', can('academic.manage'), h(admin.deleteObjective));
  r.get('/curricula/:id', h(admin.getCurriculum));
  r.post('/curricula/:id/objectives', can('academic.manage'), body(admin.objectiveSchema), h(admin.addObjective));
  r.get('/timetable', h(admin.listTimetable));
  r.post('/timetable', can('academic.manage'), body(admin.timetableSchema), h(admin.createTimetableSlot));
  r.delete('/timetable/:id', can('academic.manage'), h(admin.deleteTimetableSlot));

  // attendance
  r.get('/attendance', can('attendance.record', 'students.view_all'), h(attendance.roster));
  r.post('/attendance', can('attendance.record'), body(attendance.recordSchema), h(attendance.recordAttendance));
  r.get('/attendance/reports', can('attendance.record', 'reports.view', 'students.view_all'), h(attendance.attendanceReport));
  r.post('/attendance/explanations', body(attendance.explanationSchema), h(attendance.submitExplanation));
  r.get('/attendance/explanations', h(attendance.listExplanations));
  r.put('/attendance/explanations/:id', can('attendance.review'), body(attendance.reviewSchema), h(attendance.reviewExplanation));
  r.put('/attendance/:id', can('attendance.record'), body(attendance.updateSchema), h(attendance.updateAttendance));

  // homework
  r.get('/homework', h(homework.listHomework));
  r.post('/homework', can('homework.manage'), body(homework.createHomeworkSchema), h(homework.createHomework));
  r.get('/homework/:id', h(homework.getHomework));
  r.post('/homework/:id/submit', can('homework.submit'), body(homework.submitSchema), h(homework.submitHomework));
  r.post('/homework/:id/feedback', can('homework.manage'), body(homework.feedbackSchema), h(homework.gradeHomework));

  // examinations
  r.get('/examinations', h(exams.listExams));
  r.post('/examinations', can('exams.manage'), body(exams.createExamSchema), h(exams.createExam));
  r.get('/examinations/schedules/:scheduleId/results', can('exams.enter_marks', 'exams.manage', 'students.view_all'), h(exams.scheduleResults));
  r.get('/examinations/:id', can('exams.enter_marks', 'exams.manage', 'students.view_all'), h(exams.getExam));
  r.post('/examinations/:id/schedules', can('exams.manage'), body(exams.scheduleSchema), h(exams.addSchedule));
  r.post('/examinations/:id/results', can('exams.enter_marks', 'exams.manage'), body(exams.resultsSchema), h(exams.submitResults));
  r.post('/examinations/:id/status', body(exams.statusSchema), h(exams.changeStatus));

  // communication
  r.get('/conversations', h(comm.listConversations));
  r.post('/conversations', body(comm.createConversationSchema), h(comm.createConversation));
  r.get('/messages', h(comm.listMessages));
  r.post('/messages', body(comm.sendMessageSchema), h(comm.sendMessage));
  r.post('/messages/:id/flag', h(comm.flagMessage));
  r.get('/announcements', h(comm.listAnnouncements));
  r.post('/announcements', can('announcements.create'), body(comm.announcementSchema), h(comm.createAnnouncement));
  r.get('/notifications', h(comm.listNotifications));
  r.put('/notifications/read-all', h(comm.markAllRead));
  r.get('/notifications/preferences', h(comm.getPreferences));
  r.put('/notifications/preferences', body(comm.preferencesSchema), h(comm.updatePreferences));
  r.put('/notifications/:id/read', h(comm.markNotificationRead));
  r.get('/meetings', h(comm.listMeetings));
  r.post('/meetings', body(comm.meetingSchema), h(comm.requestMeeting));
  r.put('/meetings/:id', body(comm.meetingUpdateSchema), h(comm.updateMeeting));
  r.get('/events', h(comm.listEvents));
  r.post('/events', can('events.manage'), body(comm.eventSchema), h(comm.createEvent));

  // AI analytics
  r.get('/ai/student-analysis/:studentId', h(ai.studentAnalysis));
  r.get('/ai/learning-risks/:studentId', h(ai.learningRisks));
  r.post('/ai/predict-performance', body(ai.predictSchema), h(ai.predictPerformance));
  r.get('/ai/recommendations/:studentId', h(ai.listRecommendations));
  r.post('/ai/recommendations/:studentId/generate', h(ai.generateRecommendations));
  r.put('/ai/recommendations/review/:recommendationId', body(ai.reviewSchema), h(ai.reviewRecommendation));
  r.get('/ai/class-analytics/:classSectionId', h(ai.classAnalytics));
  r.get('/ai/models', h(ai.listModels));

  return r;
}
