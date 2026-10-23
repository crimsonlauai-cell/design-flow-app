# DESIGN FLOW System

https://crimson-guides.crimsonlau-ai.workers.dev/design-flow/dev

## Function

Engineering Submission Lifecycle & SLA Management platform. This application
tracks design submissions from internal draft through consultant review to
statutory approval, and produces the related ISO 9001 audit documents.

## Database and API integration review

Review date: 2026-10-21

### Summary

The project-management feature and user administration have API routes that
read from and write to MySQL. However, not every business feature is currently
persisted in MySQL:

- Project list and visibility management use the Node API and the `projects`
  table.
- Project-site CSV import has a MySQL writer, but the code and CSV tests do not
  establish that the import has been run against the configured database.
- The Node API has read/write routes for JSON state documents, but the current
  frontend storage provider does not call those routes.
- Package, submission, and record data continues to use the existing
  `StorageProvider` (Google Apps Script/Drive when configured, otherwise local
  browser storage). The new normalized MySQL tables are not yet wired to these
  frontend writes.
- User and role administration has MySQL-backed API operations.

Therefore, the implementation is **partially connected**. The source confirms
that some database paths are implemented, but a successful build or unit tests
alone cannot confirm that the live database has been migrated or populated.

### Feature and persistence status

| Feature | API / persistence path | Status |
| --- | --- | --- |
| Project list and project detail | Frontend requests `/api/projects` and `/api/projects/:projectNo`; API reads the `projects` table. See [`src/lib/projects.js`](src/lib/projects.js), [`server/src/routes/projects.js`](server/src/routes/projects.js), and [`server/src/app.js`](server/src/app.js). | Connected in code. Whether the deployed database has the migration is unverified. |
| Manage project visibility | Admin frontend requests `/api/admin/projects`; the API reads project rows and updates `projects.is_show`. See [`src/components/ManageProjectsModal.jsx`](src/components/ManageProjectsModal.jsx) and [`server/src/routes/admin.js`](server/src/routes/admin.js). | Connected in code. Requires the project-sites migration and data to be present in the target database. |
| Project-site CSV import | `npm run db:import-sites` validates and upserts rows into `projects`, matching by project number. Other feed fields are stored in `profile`. See [`server/scripts/import-project-sites.js`](server/scripts/import-project-sites.js) and [`db/demo_data/project_sites.csv`](db/demo_data/project_sites.csv). | A database writer exists. No evidence from the code/test run that the import has been executed against the configured database. |
| JSON state-document API | `GET /api/state`, `POST /api/states`, and `PUT /api/state` read/write `state_documents`. See [`server/src/routes/state.js`](server/src/routes/state.js) and [`db/phase1_state_documents.sql`](db/phase1_state_documents.sql). | Backend path exists. The frontend `StorageProvider` currently uses Google Apps Script/Drive or local storage, not these Node API routes. |
| Packages, submissions, records, and audit documents | The MySQL schema includes normalized tables such as `packages`, `submissions`, `records`, and register/checklist/design-change tables. The frontend currently persists its state documents through `getStorage().saveState(...)`. See [`db/schema.sql`](db/schema.sql), [`src/services/storage/index.js`](src/services/storage/index.js), and [`src/store/useStore.js`](src/store/useStore.js). | Not connected to the normalized MySQL tables through the current frontend storage flow. With GAS configured, writes use Apps Script/Drive; without it, the provider falls back to local browser storage. |
| User and role administration | Admin API operations create/update users and append role history in `users` and `role_assignments`. See [`server/src/routes/admin.js`](server/src/routes/admin.js). | MySQL-backed operations exist in code. Live database behavior still requires integration validation. |

### Database initialization and import

- `npm run db:init` applies the migrations listed in
  [`server/scripts/db-init.js`](server/scripts/db-init.js), including
  `20261015_project_sites`, which adds the project-site columns and visibility
  index to an existing `projects` table.
- `npm run db:import-sites` imports the project-site CSV after `db:init`; add
  `-- --dry-run` to validate/report without writing.
- The `state_documents` table is defined separately in
  [`db/phase1_state_documents.sql`](db/phase1_state_documents.sql). It is not
  included in the current `db:init` migration list, so it must be created
  separately before the state API can use it, unless it already exists.
- **Do not run [`db/schema.sql`](db/schema.sql) against a database containing
  data.** It drops and recreates the schema tables; it is intended only for
  initializing a new, empty database.
- Runtime configuration uses backend `DB_*` settings for MySQL. The frontend
  Node API base URL is configured with `VITE_API_URL`. The existing document
  storage provider is configured separately with `VITE_GAS_API_URL` and
  `VITE_DRIVE_ROOT_FOLDER_ID`.

### Findings and follow-up checks

1. **The state-document endpoint is not the frontend's current persistence
   route.** If the intention is for application state to move to MySQL, the
   frontend `StorageProvider` must be wired to the Node state API. If the
   normalized schema is the target, the data model and migration from existing
   JSON documents also need to be implemented.
2. **Confirm the target database state.** Run `npm run db:init`, then run
   `npm run db:import-sites` only when importing/updating the supplied feed is
   intended. Check the configured database before and after to confirm the
   expected tables, migration version, and project row count.
3. **Verify repeated visibility updates using MySQL integration tests.** The
   route currently uses `affectedRows === 0` to report a missing project after
   an `UPDATE`. Depending on the MySQL connection's affected-row semantics, an
   update that sets `is_show` to its existing value could be mistaken for a
   missing row. The API test expects a repeated update to succeed, but the
   current test run skipped the database-backed tests; confirm this against
   MySQL and adjust the existence check if needed.
4. **Surface persistence failures to the caller.** The package persistence
   method logs a failed write and keeps the updated state in memory. The UI
   should not present that write as successfully saved; consider propagating
   the error so the user can be notified and retry.

### Validation performed

- `npm --prefix server test`: 35 tests discovered; 14 passed, 21 skipped, 0
  failed. The skipped tests include the MySQL-backed API integration tests
  because `TEST_DB_HOST` was not configured. Project-site parser tests passed
  and verified 307 unique CSV rows.
- `npm run build`: passed. Vite emitted a warning that one or more bundled
  chunks exceed 500 kB after minification.
- These checks validate code/build behavior only. They do **not** prove that
  the production database has had migrations applied, the CSV imported, or
  business-state writes persisted to MySQL.


  ## UAT CREATE USER: 
  INSERT INTO users (username, email, display_name, role, reviewer_dept, password_hash, status)
VALUES (@username, @email, @display_name, @role, @reviewer_dept, @password_hash, 'active');