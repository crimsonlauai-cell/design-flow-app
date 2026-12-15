-- 20261215_create_state_documents.sql
--
-- Design Flow state documents: one row per keyed JSON document (a project's
-- package list, one submission's record stream, a register sheet, …). This is
-- what the Google Sheet held before; the API reads and writes it through
-- server/src/stateStore.js.
--
-- Run against the project's own schema (select it in phpMyAdmin first).
-- Safe to run twice: it does nothing if the table already exists.

CREATE TABLE IF NOT EXISTS state_documents (
  -- Binary collation: keys match exactly and case-sensitively, as they did in
  -- the Sheet ("P3912/Foundation" and "p3912/foundation" are different keys).
  doc_key     VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  state_json  JSON NOT NULL,
  version     INT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'bumped on every write',
  updated_by  VARCHAR(120) NULL COMMENT 'display name of the last writer',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (doc_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
