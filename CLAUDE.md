# Design Flow

Engineering Submission Lifecycle & SLA Management platform — tracks a design submission
from internal draft, through the consultant, to statutory approval, and produces the
ISO 9001 audit documents that go with it.

React + Vite + Tailwind + Zustand on the front; a Google Apps Script Web App backed by
Google Sheets (state) and Google Drive (files) behind the `StorageProvider` abstraction.

## Orientation

- `src/models/` — the domain: the 3-stage state machine, the append-only record stream,
  and the ISO 9001 document models (outgoing register, checklist, design change,
  approval record).
- `src/lib/` — pure logic: SLA maths, PDF/Office text extraction, local-model summarising,
  signatories, dashboard metrics. Prefer putting logic here over inside a component.
- `src/services/storage/` — the only place that knows whether files live in Drive, a DMS,
  or IndexedDB. Nothing above it should care.
- `gas/Code.gs` — the Apps Script Web App (deploy separately; a scope change needs a NEW
  deployment, not an update).

Setup: copy `.env.template` to `.env` and fill in the two values.

## House rules that have already cost us once

- **Nothing persists until the user presses Save.** Choosing a file only stages it; a
  mis-picked file must leave no trace in Drive or the record stream.
- **A green `npm run build` does not prove the app renders.** Missing imports and render
  loops only fail at runtime — always load the page before claiming a change works.
- **Vite HMR silently keeps the old module when a mid-edit reload fails.** If a change
  "isn't showing", hard-reload before debugging.

## Daily update log

- After completing a code or configuration change, record its user-visible purpose,
  notable implementation changes, and validation results in
  `docs/updatelog/YYYY-MM-DD.md`, using the local calendar date.
- Keep one Markdown file per day. Append that day's new work instead of replacing
  earlier entries; include key paths and deployment/migration notes when relevant.
- Never copy credentials, tokens, or other secrets into an update log.

## Database initialization

- From the repository root, `npm run db:init` applies pending safe database migrations
  using the backend `DB_*` settings in `.env`; it is safe to rerun.
- This updates an existing Design Flow schema and preserves records. It does not
  initialize an empty database: `db/schema.sql` drops and recreates tables, so never
  run that file against a database containing data.

Deeper project memory lives in `~/.claude/projects/C--Users-user-Desktop-AI-Vibe-Code-Project-Design-Flow/memory/`.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context — `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Triage labels

Canonical triage roles map to our label strings in `docs/agents/triage-labels.md`, which also
lists what forces an issue to `ready-for-human` here (live Drive writes, Apps Script
deployment, print output).
