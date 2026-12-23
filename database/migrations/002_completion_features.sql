-- SLPPCS migration 002: features completing SRS v1.1
-- MySQL 5.6 compatible (see 001 for conventions).

SET NAMES utf8mb4;

-- First-login password change for accounts created with a temporary password (FR-013, SEC-004).
ALTER TABLE users
  ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER password_changed_at;

-- Controlled deletion / anonymization (SEC-028).
ALTER TABLE students
  ADD COLUMN anonymized_at DATETIME NULL AFTER status;

-- Message moderation (FR-159).
ALTER TABLE messages
  ADD COLUMN moderation_status ENUM('none','flagged','cleared','hidden') NOT NULL DEFAULT 'none' AFTER is_flagged,
  ADD COLUMN flagged_by INT UNSIGNED NULL AFTER moderation_status,
  ADD COLUMN moderated_by INT UNSIGNED NULL AFTER flagged_by,
  ADD COLUMN moderated_at DATETIME NULL AFTER moderated_by,
  ADD COLUMN moderation_note VARCHAR(255) NULL AFTER moderated_at;
UPDATE messages SET moderation_status = 'flagged' WHERE is_flagged = 1;

-- Curricula and learning objectives (FR-068, FR-069).
CREATE TABLE curricula (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  academic_year_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NOT NULL,
  grade_level_id INT UNSIGNED NULL,
  name VARCHAR(191) NOT NULL,
  description TEXT NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_curricula_school (school_id, academic_year_id),
  CONSTRAINT fk_curricula_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_curricula_year FOREIGN KEY (academic_year_id) REFERENCES academic_years (id),
  CONSTRAINT fk_curricula_subject FOREIGN KEY (subject_id) REFERENCES subjects (id),
  CONSTRAINT fk_curricula_grade FOREIGN KEY (grade_level_id) REFERENCES grade_levels (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE learning_objectives (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  curriculum_id INT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  description VARCHAR(1000) NOT NULL,
  academic_term_id INT UNSIGNED NULL,
  sequence_no SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_objectives_code (curriculum_id, code),
  CONSTRAINT fk_objectives_curriculum FOREIGN KEY (curriculum_id) REFERENCES curricula (id) ON DELETE CASCADE,
  CONSTRAINT fk_objectives_term FOREIGN KEY (academic_term_id) REFERENCES academic_terms (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Weekly timetable (FR-059, FR-070, FR-243).
CREATE TABLE timetable_slots (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_id INT UNSIGNED NOT NULL,
  academic_year_id INT UNSIGNED NOT NULL,
  class_section_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NOT NULL,
  teacher_id INT UNSIGNED NULL,
  day_of_week TINYINT UNSIGNED NOT NULL COMMENT '1 = Monday .. 7 = Sunday',
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  room VARCHAR(60) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_timetable_section_slot (class_section_id, day_of_week, start_time),
  KEY ix_timetable_teacher (teacher_id, day_of_week, start_time),
  CONSTRAINT fk_timetable_section FOREIGN KEY (class_section_id) REFERENCES class_sections (id),
  CONSTRAINT fk_timetable_subject FOREIGN KEY (subject_id) REFERENCES subjects (id),
  CONSTRAINT fk_timetable_teacher FOREIGN KEY (teacher_id) REFERENCES teachers (id),
  CONSTRAINT fk_timetable_year FOREIGN KEY (academic_year_id) REFERENCES academic_years (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Report job details (FR-207, FR-208, NFR-005).
ALTER TABLE generated_reports
  ADD COLUMN title VARCHAR(191) NULL AFTER report_type,
  ADD COLUMN error_message VARCHAR(500) NULL AFTER status;

-- Attachments for homework assignments and absence explanations reuse file_metadata.
ALTER TABLE file_metadata
  ADD KEY ix_files_school (school_id, category);
