-- ---------------------------------------------------------------------------
-- Design Flow — MySQL schema (17 tables). Mirrors docs/design-flow-er-diagram.html.
-- Target: MySQL 8.0.16+ (JSON type, CHECK constraints). InnoDB, utf8mb4.
-- Run:  mysql -u <user> -p < db/schema.sql
-- ---------------------------------------------------------------------------

CREATE DATABASE IF NOT EXISTS design_flow
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE design_flow;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS design_change_verification, design_change_rows, design_change_sheets,
  checklist_entries, checklist_sheets,
  register_cells, register_rows, register_issues, register_sheets,
  record_attachments, records,
  version_counters, submissions, packages, projects,
  role_assignments, users;
SET FOREIGN_KEY_CHECKS = 1;

-- ===================== ACCESS CONTROL =========================================

CREATE TABLE users (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  m365_oid       CHAR(36)     NULL COMMENT 'Entra ID object id (oid claim) — immutable identity',
  tenant_id      CHAR(36)     NULL COMMENT 'Entra ID tenant (tid claim)',
  username       VARCHAR(255) NULL COMMENT 'local account username; currently the login email',
  password_hash  VARCHAR(255) NULL COMMENT 'scrypt hash; never store plaintext passwords',
  email          VARCHAR(255) NOT NULL,
  display_name   VARCHAR(120) NOT NULL,
  role           ENUM('Management','Design Team','Internal Reviewer','System Admin')
                              NOT NULL DEFAULT 'Design Team' COMMENT 'cached current role; history in role_assignments',
  reviewer_dept  ENUM('QS','Tender','Procurement','Site Team') NULL
                              COMMENT 'only meaningful when role = Internal Reviewer',
  status         ENUM('active','disabled') NOT NULL DEFAULT 'active',
  created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_login_at  DATETIME(3)  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_oid (m365_oid),
  UNIQUE KEY uq_users_username (username),
  KEY ix_users_email (email),
  CONSTRAINT ck_users_reviewer_dept CHECK (reviewer_dept IS NULL OR role = 'Internal Reviewer')
) ENGINE=InnoDB;

CREATE TABLE role_assignments (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  granted_by  BIGINT UNSIGNED NOT NULL COMMENT 'the System Admin who made the change',
  role        ENUM('Management','Design Team','Internal Reviewer','System Admin') NOT NULL,
  granted_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  note        VARCHAR(255) NULL,
  PRIMARY KEY (id),
  KEY ix_ra_user (user_id, granted_at),
  CONSTRAINT fk_ra_user FOREIGN KEY (user_id)    REFERENCES users (id),
  CONSTRAINT fk_ra_by   FOREIGN KEY (granted_by) REFERENCES users (id)
) ENGINE=InnoDB;

-- ===================== CORE HIERARCHY =========================================

CREATE TABLE projects (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_no  VARCHAR(40)  NOT NULL COMMENT 'e.g. P4013 — the id the app uses today (mockProjects.js)',
  name        VARCHAR(200) NOT NULL COMMENT 'Chinese site name (site_cname); the English name when the feed has none',
  site_ename  VARCHAR(255) NULL COMMENT 'English site name (site_ename in the project_sites feed)',
  site_status VARCHAR(30)  NULL COMMENT 'In Progress / Completed / Field Completed / Unknown / Terminate',
  belongs_to  VARCHAR(40)  NULL COMMENT 'business unit the site belongs to, e.g. Foundation, DrillingProject',
  is_show     TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '1 = listed in the app, 0 = hidden',
  short_name  VARCHAR(80)  NULL,
  client      VARCHAR(200) NULL,
  status      VARCHAR(30)  NULL COMMENT 'Active / Completed …',
  profile     JSON NULL COMMENT 'every other project_sites column (address, dates, coordinates, parties, persons in charge …)',
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_projects_no (project_no),
  KEY ix_projects_visibility (is_show, site_status)
) ENGINE=InnoDB;

CREATE TABLE packages (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id  BIGINT UNSIGNED NOT NULL,
  slug        VARCHAR(120) NOT NULL COMMENT "the app's package id: 'Foundation', 'Others-Temp-Road'",
  type        ENUM('Foundation','Pile Cap','ELS','Hoarding','Site Formation',
                   'Steel Platform','Contractor Shed','Others') NOT NULL,
  name        VARCHAR(120) NOT NULL COMMENT 'display label; for Others this is the free-text name',
  created_date DATE NOT NULL,
  deleted_at  DATETIME(3) NULL COMMENT 'soft delete — the Cleanup Queue still needs to reach its files',
  deleted_by  BIGINT UNSIGNED NULL,
  live_slug   VARCHAR(120) GENERATED ALWAYS AS (IF(deleted_at IS NULL, slug, NULL)) STORED,
  live_name   VARCHAR(120) GENERATED ALWAYS AS (IF(deleted_at IS NULL, name, NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_packages_slug (project_id, live_slug),
  UNIQUE KEY uq_packages_name (project_id, live_name),
  CONSTRAINT fk_packages_project FOREIGN KEY (project_id) REFERENCES projects (id),
  CONSTRAINT fk_packages_deleter FOREIGN KEY (deleted_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE submissions (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  package_id           BIGINT UNSIGNED NOT NULL,
  slug                 VARCHAR(120) NOT NULL COMMENT "the app's submission id (name with spaces -> '-'); never changes on rename",
  name                 VARCHAR(120) NOT NULL COMMENT 'e.g. "5th Amendment (2nd attempt)" — source of truth for the label',
  number_seq           SMALLINT UNSIGNED NULL COMMENT 'derived from name when parseable: 0 = 1st Submission, 1 = 1st Amendment …',
  attempt_no           SMALLINT UNSIGNED NULL COMMENT 'derived from name when parseable',
  major_amendment      TINYINT(1)   NOT NULL DEFAULT 0,
  external_designer    VARCHAR(120) NOT NULL DEFAULT '' COMMENT "'' = none",
  target_draft_date    DATE NULL,
  target_approval_date DATE NULL,
  stage1_completed_on  DATE NULL COMMENT 'Date sent out to Consultant',
  stage2_completed_on  DATE NULL COMMENT 'Date submitted to Government — starts the statutory clock',
  stage3_completed_on  DATE NULL COMMENT 'Approval obtained',
  statutory_deadline   DATE NULL,
  authorities          SET('BD','GEO','ICU','SCU','CEDD','Highway','BS') NOT NULL DEFAULT '',
  authorities_confirmed_at DATETIME(3) NULL,
  authorities_confirmed_by BIGINT UNSIGNED NULL,
  outcome              ENUM('Approval','Disapproval','Withdraw') NULL
                       COMMENT 'DERIVED cache of the latest terminal authorityOutcome record; records are the source of truth',
  concluded_date       DATE NULL COMMENT 'DERIVED, as above',
  created_date         DATE NOT NULL,
  created_by           BIGINT UNSIGNED NULL,
  deleted_at           DATETIME(3) NULL COMMENT 'soft delete (was the `retired` map)',
  deleted_by           BIGINT UNSIGNED NULL,
  live_slug            VARCHAR(120) GENERATED ALWAYS AS (IF(deleted_at IS NULL, slug, NULL)) STORED,
  live_name            VARCHAR(120) GENERATED ALWAYS AS (IF(deleted_at IS NULL, name, NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_submissions_slug (package_id, live_slug),
  UNIQUE KEY uq_submissions_name (package_id, live_name),
  KEY ix_submissions_deadline (statutory_deadline),
  CONSTRAINT fk_submissions_package FOREIGN KEY (package_id) REFERENCES packages (id),
  CONSTRAINT fk_submissions_creator FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_submissions_deleter FOREIGN KEY (deleted_by) REFERENCES users (id),
  CONSTRAINT fk_submissions_authconf FOREIGN KEY (authorities_confirmed_by) REFERENCES users (id)
) ENGINE=InnoDB;

-- High-water mark of the highest version sequence ever issued per upload slot.
-- Version numbers must never repeat or move backwards, even after a delete, so
-- this is independent of how many version records currently exist.
-- Bump atomically: INSERT … ON DUPLICATE KEY UPDATE high_water = GREATEST(high_water, VALUES(high_water))
CREATE TABLE version_counters (
  submission_id BIGINT UNSIGNED NOT NULL,
  slot_key      VARCHAR(40) NOT NULL COMMENT "'stage:docType:block', e.g. '1:RPT:draft'",
  high_water    INT UNSIGNED NOT NULL,
  PRIMARY KEY (submission_id, slot_key),
  CONSTRAINT fk_vc_submission FOREIGN KEY (submission_id) REFERENCES submissions (id)
) ENGINE=InnoDB;

-- ===================== AUDIT TRAIL (append-only) ==============================

CREATE TABLE records (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id BIGINT UNSIGNED NOT NULL,
  author_id     BIGINT UNSIGNED NOT NULL,
  type          ENUM('version','incoming','comment','reply','completion',
                     'deadlineChange','approval','authorityOutcome','resubmission') NOT NULL,
  stage         TINYINT UNSIGNED NOT NULL COMMENT '1 Design, 2 Submission, 3 Authority',
  author_role   ENUM('Management','Design Team','Internal Reviewer','System Admin') NOT NULL
                COMMENT 'role at the time of writing — snapshot, not a join',
  legacy_id     VARCHAR(64) NULL COMMENT "the app's record id (e.g. version-lq3x-1); keeps migrated references intact",
  ref_record_id BIGINT UNSIGNED NULL COMMENT 'reply -> comment it answers',
  file_name     VARCHAR(255) NULL COMMENT 'version / incoming records carry one file',
  file_url      VARCHAR(1024) NULL,
  drive_file_id VARCHAR(128) NULL,
  flagged_for_cleanup TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Cleanup Queue: file is orphaned and awaiting an Admin',
  flagged_by    BIGINT UNSIGNED NULL,
  flagged_at    DATETIME(3) NULL,
  archived_at   DATETIME(3) NULL COMMENT 'moved aside so a re-created submission starts empty; never deleted',
  archived_by   BIGINT UNSIGNED NULL,
  record_date   DATE NULL COMMENT 'key date: received / completion / decision / new deadline',
  detail        JSON NOT NULL COMMENT 'type-specific fields (version tag, channel, content, outcome …)',
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3) NULL COMMENT 'set only when a record corrects its own content (editedAt)',
  PRIMARY KEY (id),
  KEY ix_records_stream (submission_id, created_at),
  KEY ix_records_type (submission_id, type),
  UNIQUE KEY uq_records_legacy (legacy_id),
  KEY ix_records_cleanup (flagged_for_cleanup),
  CONSTRAINT fk_records_submission FOREIGN KEY (submission_id) REFERENCES submissions (id),
  CONSTRAINT fk_records_author     FOREIGN KEY (author_id)     REFERENCES users (id),
  CONSTRAINT fk_records_ref        FOREIGN KEY (ref_record_id) REFERENCES records (id),
  CONSTRAINT fk_records_flagger    FOREIGN KEY (flagged_by)    REFERENCES users (id),
  CONSTRAINT fk_records_archiver   FOREIGN KEY (archived_by)   REFERENCES users (id),
  CONSTRAINT ck_records_stage CHECK (stage BETWEEN 1 AND 3)
) ENGINE=InnoDB;

CREATE TABLE record_attachments (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  record_id   BIGINT UNSIGNED NOT NULL,
  file_name   VARCHAR(255) NOT NULL,
  file_url    VARCHAR(1024) NOT NULL,
  drive_file_id VARCHAR(128) NULL,
  mime_type   VARCHAR(120) NULL,
  PRIMARY KEY (id),
  KEY ix_attach_record (record_id),
  CONSTRAINT fk_attach_record FOREIGN KEY (record_id) REFERENCES records (id)
) ENGINE=InnoDB;

-- ===================== OUTGOING / APPROVAL REGISTER ===========================
-- A matrix: columns = issues/decisions, rows = drawings/reports, cells = revision.

CREATE TABLE register_sheets (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id    BIGINT UNSIGNED NOT NULL,
  package_id    BIGINT UNSIGNED NULL COMMENT 'NULL for the project-wide Outgoing REPORT sheet',
  register_type ENUM('outgoing','approval') NOT NULL,
  sheet_key     VARCHAR(40) NOT NULL COMMENT "'report' or a package type name",
  PRIMARY KEY (id),
  UNIQUE KEY uq_register_sheets (project_id, register_type, sheet_key),
  CONSTRAINT fk_rs_project FOREIGN KEY (project_id) REFERENCES projects (id),
  CONSTRAINT fk_rs_package FOREIGN KEY (package_id) REFERENCES packages (id)
) ENGINE=InnoDB;

CREATE TABLE register_issues (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sheet_id      BIGINT UNSIGNED NOT NULL,
  issue_no      VARCHAR(20) NOT NULL COMMENT 'F1, E1, R1 … or AR-01 for approval decisions',
  issue_date    DATE NOT NULL,
  submission_id BIGINT UNSIGNED NULL,
  decision      ENUM('Approved','Disapproval') NULL COMMENT 'approval register only',
  file_name     VARCHAR(255) NULL COMMENT 'the PDF this column was read from / the approved drawing set',
  file_url      VARCHAR(1024) NULL,
  sort_order    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_register_issues (sheet_id, issue_no),
  CONSTRAINT fk_ri_sheet      FOREIGN KEY (sheet_id)      REFERENCES register_sheets (id),
  CONSTRAINT fk_ri_submission FOREIGN KEY (submission_id) REFERENCES submissions (id)
) ENGINE=InnoDB;

CREATE TABLE register_rows (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sheet_id    BIGINT UNSIGNED NOT NULL,
  row_kind    ENUM('drawing','report','letter') NOT NULL DEFAULT 'drawing',
  drawing_no  VARCHAR(80) NOT NULL COMMENT 'drawing no., report ref, or letter key',
  title       VARCHAR(255) NULL,
  sort_order  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_register_rows (sheet_id, drawing_no),
  CONSTRAINT fk_rr_sheet FOREIGN KEY (sheet_id) REFERENCES register_sheets (id)
) ENGINE=InnoDB;

CREATE TABLE register_cells (
  id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  row_id    BIGINT UNSIGNED NOT NULL,
  issue_id  BIGINT UNSIGNED NOT NULL,
  revision  VARCHAR(8) NOT NULL COMMENT "letter copied from the title block; '-' = none. For letter rows (Approval/Disapproval Letter) this holds the mark, e.g. a tick",
  cell_date DATE NULL COMMENT 'letter rows: date on the letter',
  file_name VARCHAR(255) NULL,
  file_url  VARCHAR(1024) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_register_cells (row_id, issue_id),
  CONSTRAINT fk_rc_row   FOREIGN KEY (row_id)   REFERENCES register_rows (id),
  CONSTRAINT fk_rc_issue FOREIGN KEY (issue_id) REFERENCES register_issues (id)
) ENGINE=InnoDB;

-- ===================== BD CHECKLIST ==========================================

CREATE TABLE checklist_sheets (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id    BIGINT UNSIGNED NOT NULL,
  pkg_type         ENUM('Foundation','Pile Cap','ELS') NOT NULL,
  header           JSON NULL,
  footer           JSON NULL,
  copied_from_id   BIGINT UNSIGNED NULL,
  saved_by         BIGINT UNSIGNED NULL,
  saved_at         DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_checklist_sheet (submission_id),
  CONSTRAINT fk_cs_submission FOREIGN KEY (submission_id)  REFERENCES submissions (id),
  CONSTRAINT fk_cs_copied     FOREIGN KEY (copied_from_id) REFERENCES checklist_sheets (id),
  CONSTRAINT fk_cs_saver      FOREIGN KEY (saved_by)       REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE checklist_entries (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sheet_id    BIGINT UNSIGNED NOT NULL,
  item_key    VARCHAR(80) NOT NULL COMMENT 'matches checklistTemplates.js entry key',
  ticked      TINYINT(1)  NOT NULL DEFAULT 0,
  text_value  TEXT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_checklist_entry (sheet_id, item_key),
  CONSTRAINT fk_ce_sheet FOREIGN KEY (sheet_id) REFERENCES checklist_sheets (id)
) ENGINE=InnoDB;

-- ===================== DESIGN CHANGE (Design Quality Plan) ===================

CREATE TABLE design_change_sheets (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id  BIGINT UNSIGNED NOT NULL,
  section_letter CHAR(1) NOT NULL COMMENT 'A Piling, B Pile Cap, C ELS',
  saved_by       BIGINT UNSIGNED NULL,
  saved_at       DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dc_sheet (submission_id),
  CONSTRAINT fk_dcs_submission FOREIGN KEY (submission_id) REFERENCES submissions (id),
  CONSTRAINT fk_dcs_saver      FOREIGN KEY (saved_by)      REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE design_change_rows (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sheet_id           BIGINT UNSIGNED NOT NULL,
  incoming_record_id BIGINT UNSIGNED NULL COMMENT "records.id where type = 'incoming'",
  description        TEXT NOT NULL,
  sort_order         SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY ix_dcr_sheet (sheet_id, sort_order),
  CONSTRAINT fk_dcr_sheet    FOREIGN KEY (sheet_id)           REFERENCES design_change_sheets (id),
  CONSTRAINT fk_dcr_incoming FOREIGN KEY (incoming_record_id) REFERENCES records (id)
) ENGINE=InnoDB;

CREATE TABLE design_change_verification (
  id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sheet_id  BIGINT UNSIGNED NOT NULL,
  item_key  VARCHAR(120) NOT NULL COMMENT 'e.g. "Site investigation report review"',
  answer    ENUM('Yes','No') NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dcv (sheet_id, item_key),
  CONSTRAINT fk_dcv_sheet FOREIGN KEY (sheet_id) REFERENCES design_change_sheets (id)
) ENGINE=InnoDB;

-- ===================== FIRST SYSTEM ADMIN (managed in the database) ===========
-- Roles and accounts are managed here, not by the server: it never creates or
-- promotes anyone on its own. It only warns at startup if no active System Admin
-- exists. Once one does, they can manage the rest through the admin API.
--
-- (a) Password account. Generate the hash (input is hidden), then insert:
--       cd server && npm run hash-password
--     Username must be lower-case; sign-in lower-cases what is typed.
--
--   INSERT INTO users (username, email, display_name, role, status, password_hash)
--   VALUES ('you@company.com', 'you@company.com', 'Your Name', 'System Admin', 'active', '<paste hash>');
--   INSERT INTO role_assignments (user_id, granted_by, role, note)
--     SELECT id, id, 'System Admin', 'created in database' FROM users WHERE username = 'you@company.com';
--
-- (b) Existing user (e.g. already signed in once with Microsoft 365). Promote them:
--
--   UPDATE users SET role = 'System Admin', reviewer_dept = NULL WHERE email = 'you@company.com';
--   INSERT INTO role_assignments (user_id, granted_by, role, note)
--     SELECT id, id, 'System Admin', 'promoted in database' FROM users WHERE email = 'you@company.com';
--
-- Changing a role by SQL takes effect on the user's next request. Add the
-- role_assignments row too if you want the change to appear in the role history;
-- the app does not need it. Disabling: UPDATE users SET status = 'disabled' WHERE ...;
