-- SLPPCS initial schema
-- Target: MySQL 5.6 baseline (also runs on MySQL 5.7/8.0 and MariaDB 10.x)
-- Compatibility notes:
--   * No JSON column type (5.7+): JSON payloads are stored as TEXT.
--   * MySQL 5.6.3 allows only ONE TIMESTAMP column with CURRENT_TIMESTAMP per table and no
--     DATETIME defaults, so created_at is TIMESTAMP DEFAULT CURRENT_TIMESTAMP and updated_at
--     is a nullable DATETIME set by the application.
--   * Indexed utf8mb4 VARCHAR columns are kept at <= 191 characters (767-byte index prefix limit).

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------------
-- School management
-- ---------------------------------------------------------------------------
CREATE TABLE schools (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(191) NOT NULL,
  school_type VARCHAR(40) NOT NULL DEFAULT 'primary',
  address VARCHAR(255) NULL,
  phone VARCHAR(40) NULL,
  email VARCHAR(191) NULL,
  website VARCHAR(191) NULL,
  logo_file_id INT UNSIGNED NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_schools_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE school_branches (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  name VARCHAR(191) NOT NULL,
  address VARCHAR(255) NULL,
  phone VARCHAR(40) NULL,
  is_main TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_branches_school (school_id),
  CONSTRAINT fk_branches_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE departments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  name VARCHAR(191) NOT NULL,
  head_teacher_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_departments_school_name (school_id, name),
  CONSTRAINT fk_departments_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE academic_years (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  name VARCHAR(40) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_current TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_years_school_name (school_id, name),
  CONSTRAINT fk_years_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE academic_terms (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  academic_year_id INT UNSIGNED NOT NULL,
  name VARCHAR(60) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  sequence_no TINYINT UNSIGNED NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_terms_year_name (academic_year_id, name),
  CONSTRAINT fk_terms_year FOREIGN KEY (academic_year_id) REFERENCES academic_years (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE grade_levels (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  name VARCHAR(60) NOT NULL,
  level_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_grade_levels (school_id, name),
  CONSTRAINT fk_grade_levels_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE classes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  branch_id INT UNSIGNED NULL,
  academic_year_id INT UNSIGNED NOT NULL,
  grade_level_id INT UNSIGNED NULL,
  name VARCHAR(60) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_classes (school_id, academic_year_id, name),
  KEY ix_classes_year (academic_year_id),
  CONSTRAINT fk_classes_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_classes_branch FOREIGN KEY (branch_id) REFERENCES school_branches (id),
  CONSTRAINT fk_classes_year FOREIGN KEY (academic_year_id) REFERENCES academic_years (id),
  CONSTRAINT fk_classes_grade FOREIGN KEY (grade_level_id) REFERENCES grade_levels (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE class_sections (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id INT UNSIGNED NOT NULL,
  name VARCHAR(40) NOT NULL,
  class_teacher_id INT UNSIGNED NULL,
  capacity SMALLINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sections (class_id, name),
  CONSTRAINT fk_sections_class FOREIGN KEY (class_id) REFERENCES classes (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE subjects (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  department_id INT UNSIGNED NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subjects (school_id, code),
  CONSTRAINT fk_subjects_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_subjects_department FOREIGN KEY (department_id) REFERENCES departments (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE school_settings (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  setting_key VARCHAR(100) NOT NULL,
  setting_value TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_settings (school_id, setting_key),
  CONSTRAINT fk_settings_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- Authentication, roles and permissions
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NULL COMMENT 'NULL only for platform-level super administrators',
  email VARCHAR(191) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  phone VARCHAR(40) NULL,
  status ENUM('pending','active','inactive','locked') NOT NULL DEFAULT 'active',
  email_verified_at DATETIME NULL,
  failed_login_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  last_login_at DATETIME NULL,
  password_changed_at DATETIME NULL,
  mfa_enabled TINYINT(1) NOT NULL DEFAULT 0,
  mfa_secret VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY ix_users_school (school_id),
  CONSTRAINT fk_users_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE roles (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE permissions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE user_roles (
  user_id INT UNSIGNED NOT NULL,
  role_id INT UNSIGNED NOT NULL,
  assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role_id),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE role_permissions (
  role_id INT UNSIGNED NOT NULL,
  permission_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_role_perms_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_role_perms_perm FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE user_sessions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  refresh_token_hash CHAR(64) NOT NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  expires_at DATETIME NOT NULL,
  last_used_at DATETIME NULL,
  revoked_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_token (refresh_token_hash),
  KEY ix_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE password_reset_tokens (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reset_token (token_hash),
  CONSTRAINT fk_reset_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE user_activity_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NULL,
  school_id INT UNSIGNED NULL,
  activity VARCHAR(100) NOT NULL,
  details VARCHAR(500) NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  success TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_activity_user (user_id, created_at),
  KEY ix_activity_school (school_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
CREATE TABLE teachers (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  employee_no VARCHAR(40) NOT NULL,
  department_id INT UNSIGNED NULL,
  qualification VARCHAR(191) NULL,
  hire_date DATE NULL,
  employment_status ENUM('active','on_leave','resigned','retired','terminated') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_teachers_employee_no (school_id, employee_no),
  UNIQUE KEY uq_teachers_user (user_id),
  CONSTRAINT fk_teachers_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_teachers_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_teachers_department FOREIGN KEY (department_id) REFERENCES departments (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE teacher_assignments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  teacher_id INT UNSIGNED NOT NULL,
  class_section_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NULL COMMENT 'NULL = class teacher assignment',
  academic_year_id INT UNSIGNED NOT NULL,
  is_class_teacher TINYINT(1) NOT NULL DEFAULT 0,
  schedule_notes VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_teacher_assignment (teacher_id, class_section_id, subject_id),
  KEY ix_assign_section (class_section_id),
  CONSTRAINT fk_assign_teacher FOREIGN KEY (teacher_id) REFERENCES teachers (id),
  CONSTRAINT fk_assign_section FOREIGN KEY (class_section_id) REFERENCES class_sections (id),
  CONSTRAINT fk_assign_subject FOREIGN KEY (subject_id) REFERENCES subjects (id),
  CONSTRAINT fk_assign_year FOREIGN KEY (academic_year_id) REFERENCES academic_years (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE students (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NULL COMMENT 'login account, optional for young learners',
  student_no VARCHAR(40) NOT NULL,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  date_of_birth DATE NULL,
  gender VARCHAR(20) NULL,
  admission_date DATE NULL,
  admission_no VARCHAR(40) NULL,
  photo_file_id INT UNSIGNED NULL,
  address VARCHAR(255) NULL,
  medical_notes TEXT NULL COMMENT 'restricted',
  status ENUM('active','inactive','graduated','transferred','withdrawn','suspended') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_students_no (school_id, student_no),
  UNIQUE KEY uq_students_user (user_id),
  KEY ix_students_name (school_id, last_name, first_name),
  CONSTRAINT fk_students_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_students_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE parents (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  occupation VARCHAR(120) NULL,
  address VARCHAR(255) NULL,
  alternate_phone VARCHAR(40) NULL,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  verified_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_parents_user (user_id),
  CONSTRAINT fk_parents_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_parents_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE student_guardians (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  parent_id INT UNSIGNED NOT NULL,
  relationship ENUM('mother','father','legal_guardian','grandparent','sibling','other') NOT NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 0,
  is_emergency_contact TINYINT(1) NOT NULL DEFAULT 0,
  can_view_academics TINYINT(1) NOT NULL DEFAULT 1,
  can_view_behavior TINYINT(1) NOT NULL DEFAULT 1,
  can_receive_notifications TINYINT(1) NOT NULL DEFAULT 1,
  verified_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_student_guardian (student_id, parent_id),
  KEY ix_guardians_parent (parent_id),
  CONSTRAINT fk_guardians_student FOREIGN KEY (student_id) REFERENCES students (id),
  CONSTRAINT fk_guardians_parent FOREIGN KEY (parent_id) REFERENCES parents (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE student_enrollments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  academic_year_id INT UNSIGNED NOT NULL,
  class_section_id INT UNSIGNED NOT NULL,
  roll_no VARCHAR(20) NULL,
  enrolled_on DATE NOT NULL,
  left_on DATE NULL,
  status ENUM('active','completed','transferred','withdrawn') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_enrollment_year (student_id, academic_year_id),
  KEY ix_enroll_section (class_section_id, status),
  CONSTRAINT fk_enroll_student FOREIGN KEY (student_id) REFERENCES students (id),
  CONSTRAINT fk_enroll_year FOREIGN KEY (academic_year_id) REFERENCES academic_years (id),
  CONSTRAINT fk_enroll_section FOREIGN KEY (class_section_id) REFERENCES class_sections (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE student_documents (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  file_id INT UNSIGNED NOT NULL,
  document_type VARCHAR(60) NOT NULL,
  title VARCHAR(191) NOT NULL,
  is_confidential TINYINT(1) NOT NULL DEFAULT 1,
  uploaded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_student_docs (student_id),
  CONSTRAINT fk_student_docs_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE student_transfers (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  from_section_id INT UNSIGNED NULL,
  to_section_id INT UNSIGNED NULL,
  from_school_id INT UNSIGNED NULL,
  to_school_name VARCHAR(191) NULL,
  transfer_date DATE NOT NULL,
  reason VARCHAR(500) NULL,
  recorded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_transfers_student (student_id),
  CONSTRAINT fk_transfers_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- Academic: grading, assessments, examinations
-- ---------------------------------------------------------------------------
CREATE TABLE grading_scales (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_scales_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE grading_scale_details (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  grading_scale_id INT UNSIGNED NOT NULL,
  grade VARCHAR(10) NOT NULL,
  min_percent DECIMAL(5,2) NOT NULL,
  max_percent DECIMAL(5,2) NOT NULL,
  grade_point DECIMAL(4,2) NULL,
  remark VARCHAR(100) NULL,
  PRIMARY KEY (id),
  KEY ix_scale_details (grading_scale_id, min_percent),
  CONSTRAINT fk_scale_details_scale FOREIGN KEY (grading_scale_id) REFERENCES grading_scales (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE assessment_types (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL COMMENT 'daily, weekly, monthly, midterm, final, practical, oral, project',
  name VARCHAR(100) NOT NULL,
  default_weight DECIMAL(5,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_assessment_types (school_id, code),
  CONSTRAINT fk_assess_types_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE assessments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  assessment_type_id INT UNSIGNED NOT NULL,
  class_section_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NOT NULL,
  academic_term_id INT UNSIGNED NULL,
  title VARCHAR(191) NOT NULL,
  assessment_date DATE NOT NULL,
  max_marks DECIMAL(6,2) NOT NULL,
  weight DECIMAL(5,2) NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_assessments_section (class_section_id, subject_id),
  CONSTRAINT fk_assessments_type FOREIGN KEY (assessment_type_id) REFERENCES assessment_types (id),
  CONSTRAINT fk_assessments_section FOREIGN KEY (class_section_id) REFERENCES class_sections (id),
  CONSTRAINT fk_assessments_subject FOREIGN KEY (subject_id) REFERENCES subjects (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE assessment_results (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  marks DECIMAL(6,2) NULL,
  is_absent TINYINT(1) NOT NULL DEFAULT 0,
  remarks VARCHAR(255) NULL,
  recorded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_assessment_result (assessment_id, student_id),
  CONSTRAINT fk_assess_results_assessment FOREIGN KEY (assessment_id) REFERENCES assessments (id),
  CONSTRAINT fk_assess_results_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE examinations (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  academic_year_id INT UNSIGNED NOT NULL,
  academic_term_id INT UNSIGNED NULL,
  assessment_type_id INT UNSIGNED NULL,
  name VARCHAR(191) NOT NULL,
  exam_type ENUM('daily','weekly','monthly','midterm','final','practical','oral','project') NOT NULL,
  weight DECIMAL(5,2) NOT NULL DEFAULT 100,
  grading_scale_id INT UNSIGNED NULL,
  status ENUM('draft','scheduled','marks_entry','pending_approval','approved','published') NOT NULL DEFAULT 'draft',
  approved_by INT UNSIGNED NULL,
  approved_at DATETIME NULL,
  published_at DATETIME NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_exams_school_year (school_id, academic_year_id),
  CONSTRAINT fk_exams_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_exams_year FOREIGN KEY (academic_year_id) REFERENCES academic_years (id),
  CONSTRAINT fk_exams_term FOREIGN KEY (academic_term_id) REFERENCES academic_terms (id),
  CONSTRAINT fk_exams_scale FOREIGN KEY (grading_scale_id) REFERENCES grading_scales (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE examination_schedules (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  examination_id INT UNSIGNED NOT NULL,
  class_section_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NOT NULL,
  exam_date DATE NOT NULL,
  start_time TIME NULL,
  end_time TIME NULL,
  room VARCHAR(60) NULL,
  max_marks DECIMAL(6,2) NOT NULL,
  pass_marks DECIMAL(6,2) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_exam_schedule (examination_id, class_section_id, subject_id),
  CONSTRAINT fk_exam_sched_exam FOREIGN KEY (examination_id) REFERENCES examinations (id),
  CONSTRAINT fk_exam_sched_section FOREIGN KEY (class_section_id) REFERENCES class_sections (id),
  CONSTRAINT fk_exam_sched_subject FOREIGN KEY (subject_id) REFERENCES subjects (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE examination_results (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  examination_schedule_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  marks DECIMAL(6,2) NULL,
  percentage DECIMAL(5,2) NULL,
  grade VARCHAR(10) NULL,
  is_absent TINYINT(1) NOT NULL DEFAULT 0,
  remarks VARCHAR(255) NULL,
  recorded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_exam_result (examination_schedule_id, student_id),
  KEY ix_exam_results_student (student_id),
  CONSTRAINT fk_exam_results_schedule FOREIGN KEY (examination_schedule_id) REFERENCES examination_schedules (id),
  CONSTRAINT fk_exam_results_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- Attendance
-- ---------------------------------------------------------------------------
CREATE TABLE attendance_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  class_section_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NULL,
  attendance_date DATE NOT NULL,
  session_key VARCHAR(40) NOT NULL DEFAULT 'DAY' COMMENT 'DAY for class attendance or SUBJ-<subject_id>; enforces one record per session (FR-086)',
  status ENUM('present','absent','late','excused','sick_leave','early_departure') NOT NULL,
  remarks VARCHAR(255) NULL,
  recorded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_session (student_id, attendance_date, session_key),
  KEY ix_attendance_section_date (class_section_id, attendance_date),
  CONSTRAINT fk_attendance_student FOREIGN KEY (student_id) REFERENCES students (id),
  CONSTRAINT fk_attendance_section FOREIGN KEY (class_section_id) REFERENCES class_sections (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE attendance_explanations (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  attendance_record_id BIGINT UNSIGNED NOT NULL,
  submitted_by INT UNSIGNED NOT NULL,
  explanation TEXT NOT NULL,
  file_id INT UNSIGNED NULL,
  status ENUM('pending','accepted','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by INT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  review_note VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_explanations_record (attendance_record_id),
  CONSTRAINT fk_explanations_record FOREIGN KEY (attendance_record_id) REFERENCES attendance_records (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- Homework
-- ---------------------------------------------------------------------------
CREATE TABLE homework (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  class_section_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NOT NULL,
  teacher_id INT UNSIGNED NOT NULL,
  title VARCHAR(191) NOT NULL,
  description TEXT NULL,
  assigned_date DATE NOT NULL,
  due_at DATETIME NOT NULL,
  max_marks DECIMAL(6,2) NULL,
  target ENUM('class','individual') NOT NULL DEFAULT 'class',
  attachment_file_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_homework_section_due (class_section_id, due_at),
  CONSTRAINT fk_homework_section FOREIGN KEY (class_section_id) REFERENCES class_sections (id),
  CONSTRAINT fk_homework_subject FOREIGN KEY (subject_id) REFERENCES subjects (id),
  CONSTRAINT fk_homework_teacher FOREIGN KEY (teacher_id) REFERENCES teachers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE homework_assignments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  homework_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  status ENUM('assigned','submitted','late','graded','excused') NOT NULL DEFAULT 'assigned',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_homework_student (homework_id, student_id),
  KEY ix_hw_assign_student (student_id, status),
  CONSTRAINT fk_hw_assign_homework FOREIGN KEY (homework_id) REFERENCES homework (id) ON DELETE CASCADE,
  CONSTRAINT fk_hw_assign_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE homework_submissions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  homework_assignment_id INT UNSIGNED NOT NULL,
  content TEXT NULL,
  submitted_at DATETIME NOT NULL,
  is_late TINYINT(1) NOT NULL DEFAULT 0,
  marks DECIMAL(6,2) NULL,
  feedback TEXT NULL,
  graded_by INT UNSIGNED NULL,
  graded_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_submission_assignment (homework_assignment_id),
  CONSTRAINT fk_submission_assignment FOREIGN KEY (homework_assignment_id) REFERENCES homework_assignments (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE homework_submission_files (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id INT UNSIGNED NOT NULL,
  file_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY ix_submission_files (submission_id),
  CONSTRAINT fk_submission_files_sub FOREIGN KEY (submission_id) REFERENCES homework_submissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- Student development
-- ---------------------------------------------------------------------------
CREATE TABLE behavior_records (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  category ENUM('positive','participation','observation','leadership','cooperation','communication','extracurricular','discipline') NOT NULL,
  title VARCHAR(191) NOT NULL,
  description TEXT NULL,
  points SMALLINT NULL,
  record_date DATE NOT NULL,
  visibility ENUM('staff_only','counselor_only','parent_visible') NOT NULL DEFAULT 'staff_only',
  recorded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_behavior_student (student_id, record_date),
  CONSTRAINT fk_behavior_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE student_achievements (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  title VARCHAR(191) NOT NULL,
  description TEXT NULL,
  achievement_date DATE NOT NULL,
  category VARCHAR(60) NULL,
  certificate_file_id INT UNSIGNED NULL,
  is_parent_visible TINYINT(1) NOT NULL DEFAULT 1,
  recorded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_achievements_student (student_id),
  CONSTRAINT fk_achievements_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE teacher_observations (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NULL,
  observation TEXT NOT NULL,
  observation_type ENUM('feedback','support_recommendation','counseling') NOT NULL DEFAULT 'feedback',
  is_parent_visible TINYINT(1) NOT NULL DEFAULT 0,
  is_confidential TINYINT(1) NOT NULL DEFAULT 0,
  recorded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_observations_student (student_id),
  CONSTRAINT fk_observations_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- Digital portfolio
-- ---------------------------------------------------------------------------
CREATE TABLE portfolios (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  title VARCHAR(191) NOT NULL DEFAULT 'Learning Portfolio',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_portfolio_student (student_id),
  CONSTRAINT fk_portfolios_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE portfolio_items (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  portfolio_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NULL,
  item_type ENUM('image','video','audio','pdf','project','certificate','text') NOT NULL,
  title VARCHAR(191) NOT NULL,
  description TEXT NULL,
  file_id INT UNSIGNED NULL,
  status ENUM('draft','reviewed','published') NOT NULL DEFAULT 'draft',
  submitted_by INT UNSIGNED NULL,
  reviewed_by INT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_portfolio_items (portfolio_id, status),
  CONSTRAINT fk_portfolio_items_portfolio FOREIGN KEY (portfolio_id) REFERENCES portfolios (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE portfolio_comments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  portfolio_item_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  comment TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_portfolio_comments (portfolio_item_id),
  CONSTRAINT fk_portfolio_comments_item FOREIGN KEY (portfolio_item_id) REFERENCES portfolio_items (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- Communication
-- ---------------------------------------------------------------------------
CREATE TABLE conversations (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  subject VARCHAR(191) NOT NULL,
  student_id INT UNSIGNED NULL COMMENT 'student the conversation is about (FR-155)',
  created_by INT UNSIGNED NOT NULL,
  last_message_at DATETIME NULL,
  is_flagged TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_conversations_school (school_id, last_message_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE conversation_participants (
  conversation_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  last_read_at DATETIME NULL,
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conversation_id, user_id),
  KEY ix_participants_user (user_id),
  CONSTRAINT fk_participants_conversation FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT fk_participants_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id INT UNSIGNED NOT NULL,
  sender_id INT UNSIGNED NOT NULL,
  body TEXT NOT NULL,
  is_flagged TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_messages_conversation (conversation_id, created_at),
  CONSTRAINT fk_messages_conversation FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT fk_messages_sender FOREIGN KEY (sender_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE message_attachments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  message_id BIGINT UNSIGNED NOT NULL,
  file_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_msg_attach_message FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE announcements (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  title VARCHAR(191) NOT NULL,
  body TEXT NOT NULL,
  audience ENUM('school','class','role') NOT NULL DEFAULT 'school',
  class_section_id INT UNSIGNED NULL,
  role_code VARCHAR(40) NULL,
  created_by INT UNSIGNED NOT NULL,
  published_at DATETIME NULL,
  expires_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_announcements_school (school_id, published_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE announcement_recipients (
  announcement_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  read_at DATETIME NULL,
  PRIMARY KEY (announcement_id, user_id),
  KEY ix_ann_recipients_user (user_id),
  CONSTRAINT fk_ann_recipients_ann FOREIGN KEY (announcement_id) REFERENCES announcements (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
CREATE TABLE notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  school_id INT UNSIGNED NULL,
  category ENUM('attendance','homework','examination','result','progress','message','announcement','event','system') NOT NULL,
  title VARCHAR(191) NOT NULL,
  body VARCHAR(1000) NULL,
  link VARCHAR(255) NULL,
  dedupe_key VARCHAR(150) NULL COMMENT 'prevents duplicate processing (FR-174)',
  read_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_notifications_dedupe (user_id, dedupe_key),
  KEY ix_notifications_user (user_id, read_at, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE notification_preferences (
  user_id INT UNSIGNED NOT NULL,
  category VARCHAR(40) NOT NULL,
  in_app TINYINT(1) NOT NULL DEFAULT 1,
  email TINYINT(1) NOT NULL DEFAULT 0,
  sms TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, category),
  CONSTRAINT fk_notif_prefs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE notification_delivery_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  notification_id BIGINT UNSIGNED NOT NULL,
  channel ENUM('in_app','email','sms') NOT NULL,
  status ENUM('queued','sent','failed','skipped') NOT NULL,
  error_message VARCHAR(500) NULL,
  attempted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_delivery_notification (notification_id),
  CONSTRAINT fk_delivery_notification FOREIGN KEY (notification_id) REFERENCES notifications (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- AI analytics
-- ---------------------------------------------------------------------------
CREATE TABLE ai_models (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(60) NOT NULL,
  name VARCHAR(191) NOT NULL,
  algorithm VARCHAR(100) NOT NULL,
  purpose VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_models_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ai_model_versions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ai_model_id INT UNSIGNED NOT NULL,
  version VARCHAR(40) NOT NULL,
  artifact_path VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  trained_at DATETIME NULL,
  notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_model_version (ai_model_id, version),
  CONSTRAINT fk_model_versions_model FOREIGN KEY (ai_model_id) REFERENCES ai_models (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ai_predictions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NULL,
  class_section_id INT UNSIGNED NULL,
  prediction_type VARCHAR(60) NOT NULL,
  model_version VARCHAR(80) NOT NULL,
  result_json TEXT NOT NULL,
  confidence DECIMAL(5,4) NULL,
  requested_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_predictions_student (student_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE learning_recommendations (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  prediction_id BIGINT UNSIGNED NULL,
  subject_id INT UNSIGNED NULL,
  recommendation TEXT NOT NULL,
  rationale TEXT NULL,
  source ENUM('ai','teacher') NOT NULL DEFAULT 'ai',
  status ENUM('pending_review','approved','overridden','rejected') NOT NULL DEFAULT 'pending_review',
  visible_to_parent TINYINT(1) NOT NULL DEFAULT 0,
  visible_to_student TINYINT(1) NOT NULL DEFAULT 0,
  reviewed_by INT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  override_text TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_recommendations_student (student_id, status),
  CONSTRAINT fk_recommendations_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ai_training_jobs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ai_model_id INT UNSIGNED NOT NULL,
  status ENUM('queued','running','completed','failed') NOT NULL DEFAULT 'queued',
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  log TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_training_jobs_model FOREIGN KEY (ai_model_id) REFERENCES ai_models (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ai_model_metrics (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ai_model_version_id INT UNSIGNED NOT NULL,
  metric_name VARCHAR(60) NOT NULL,
  metric_value DECIMAL(10,6) NOT NULL,
  segment VARCHAR(100) NULL COMMENT 'used for bias monitoring by group (FR-192)',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_metrics_version (ai_model_version_id),
  CONSTRAINT fk_metrics_version FOREIGN KEY (ai_model_version_id) REFERENCES ai_model_versions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- Events and reporting
-- ---------------------------------------------------------------------------
CREATE TABLE school_events (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  title VARCHAR(191) NOT NULL,
  description TEXT NULL,
  event_type ENUM('general','exam','holiday','parent_meeting','activity') NOT NULL DEFAULT 'general',
  start_at DATETIME NOT NULL,
  end_at DATETIME NULL,
  location VARCHAR(191) NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_events_school_start (school_id, start_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE parent_meetings (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  parent_id INT UNSIGNED NOT NULL,
  teacher_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  requested_by INT UNSIGNED NOT NULL,
  reason VARCHAR(500) NOT NULL,
  proposed_at DATETIME NULL,
  scheduled_at DATETIME NULL,
  status ENUM('requested','accepted','declined','completed','cancelled') NOT NULL DEFAULT 'requested',
  response_note VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_meetings_teacher (teacher_id, status),
  KEY ix_meetings_parent (parent_id),
  CONSTRAINT fk_meetings_parent FOREIGN KEY (parent_id) REFERENCES parents (id),
  CONSTRAINT fk_meetings_teacher FOREIGN KEY (teacher_id) REFERENCES teachers (id),
  CONSTRAINT fk_meetings_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE report_templates (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NULL,
  code VARCHAR(60) NOT NULL,
  name VARCHAR(191) NOT NULL,
  definition TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_report_templates (school_id, code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE generated_reports (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  report_type VARCHAR(60) NOT NULL,
  format ENUM('pdf','xlsx','csv','json') NOT NULL,
  parameters TEXT NULL,
  file_id INT UNSIGNED NULL,
  status ENUM('queued','running','completed','failed') NOT NULL DEFAULT 'queued',
  requested_by INT UNSIGNED NOT NULL,
  completed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_reports_school (school_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- System management
-- ---------------------------------------------------------------------------
CREATE TABLE file_metadata (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NULL,
  category VARCHAR(40) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(100) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  owner_type VARCHAR(40) NULL,
  owner_id INT UNSIGNED NULL,
  uploaded_by INT UNSIGNED NULL,
  deleted_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_files_stored (stored_name),
  KEY ix_files_owner (owner_type, owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NULL,
  user_id INT UNSIGNED NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NULL,
  entity_id VARCHAR(40) NULL,
  details TEXT NULL,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_audit_school (school_id, created_at),
  KEY ix_audit_entity (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE database_backups (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  file_name VARCHAR(255) NOT NULL,
  size_bytes BIGINT UNSIGNED NULL,
  status ENUM('running','completed','failed','verified') NOT NULL DEFAULT 'running',
  started_at DATETIME NOT NULL,
  finished_at DATETIME NULL,
  restore_tested_at DATETIME NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;
