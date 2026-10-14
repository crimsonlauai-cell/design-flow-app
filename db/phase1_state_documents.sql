-- ---------------------------------------------------------------------------
-- Phase 1 (transitional): keeps the app's existing key -> whole-JSON-document
-- contract, but in MySQL instead of a Google Sheet. Dropped once each document
-- shape has moved onto the normalized tables in schema.sql.
-- Run AFTER schema.sql:  mysql -u <user> -p < db/phase1_state_documents.sql
-- ---------------------------------------------------------------------------

USE design_flow;

CREATE TABLE IF NOT EXISTS state_documents (
  -- NO PAD + binary: keys are matched exactly, case-sensitively, like the Sheet did.
  doc_key     VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
  state_json  JSON NOT NULL,
  version     INT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'bumped on every write; clients may send ifVersion to detect lost updates',
  updated_by  BIGINT UNSIGNED NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (doc_key),
  CONSTRAINT fk_state_documents_user FOREIGN KEY (updated_by) REFERENCES users (id)
) ENGINE=InnoDB;
