-- Create an application user (table `users`) for Design Flow.
-- Run in MySQL against the Design Flow database. Edit the @variables below.
--
-- 1. Generate the password hash (never put a plaintext password in SQL):
--      cd server && npm run hash-password
--    Paste the output (starts with "scrypt$") into @password_hash.
--    Passwords must be 12-128 characters.
-- 2. username is the login name; the app currently uses the login email.
-- 3. role: 'Management' (read-only) | 'Design Team' | 'Internal Reviewer' | 'System Admin'
-- 4. reviewer_dept is only for role 'Internal Reviewer': 'QS' | 'Tender' | 'Procurement' | 'Site Team'
--    Leave NULL for every other role (a CHECK constraint enforces this).

SET @username      = 'name@kinwing.com.hk';
SET @email         = 'name@kinwing.com.hk';
SET @display_name  = 'Display Name';
SET @role          = 'Design Team';
SET @reviewer_dept = NULL;
SET @password_hash = 'scrypt$PASTE_HASH_HERE';
-- An existing System Admin who is granting this role (for the audit trail).
SET @granted_by_username = 'admin@kinwing.com.hk';

START TRANSACTION;

INSERT INTO users (username, email, display_name, role, reviewer_dept, password_hash, status)
VALUES (@username, @email, @display_name, @role, @reviewer_dept, @password_hash, 'active');

SET @new_user_id = LAST_INSERT_ID();

-- Record the initial grant in role history.
INSERT INTO role_assignments (user_id, granted_by, role, note)
SELECT @new_user_id, u.id, @role, 'Initial role (created via SQL)'
FROM users u
WHERE u.username = @granted_by_username AND u.role = 'System Admin';

-- Fails the check below if the granting admin was not found; ROLLBACK in that case.
SELECT ROW_COUNT() AS role_history_rows_written;

COMMIT;

SELECT id, username, email, display_name, role, reviewer_dept, status FROM users WHERE id = @new_user_id;

-- Reset a password later:
--   UPDATE users SET password_hash = 'scrypt$...' WHERE username = 'name@kinwing.com.hk';
-- Disable an account (keeps history):
--   UPDATE users SET status = 'disabled' WHERE username = 'name@kinwing.com.hk';
