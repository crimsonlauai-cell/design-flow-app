-- Add password-based accounts alongside the existing Entra identity columns.
-- Run once against an existing database; do not rerun db/schema.sql on live data
-- because that file recreates the schema and drops existing tables.

USE design_flow;

ALTER TABLE users
  MODIFY m365_oid CHAR(36) NULL COMMENT 'Entra ID object id (oid claim) — immutable identity',
  MODIFY tenant_id CHAR(36) NULL COMMENT 'Entra ID tenant (tid claim)',
  ADD COLUMN username VARCHAR(255) NULL COMMENT 'local account username; currently the login email' AFTER tenant_id,
  ADD COLUMN password_hash VARCHAR(255) NULL COMMENT 'scrypt hash; never store plaintext passwords' AFTER username,
  ADD UNIQUE KEY uq_users_username (username);
