# Design Flow

Engineering Submission Lifecycle & SLA Management platform — tracks a design submission
from internal draft, through the consultant, to statutory approval, and produces the
ISO 9001 audit documents that go with it.

React + Vite + Tailwind + Zustand on the front; a Node.js (Express) API in `server/` that keeps
state documents in MySQL and files in Nextcloud, behind the `StorageProvider` abstraction.
It runs on CKW IT's 用家體驗場 test server — read `docs/TESTENV.md` before any deploy,
database, server or Git-branch work.

## Orientation

- `src/models/` — the domain: the 3-stage state machine, the append-only record stream,
  and the ISO 9001 document models (outgoing register, checklist, design change,
  approval record).
- `src/lib/` — pure logic: SLA maths, PDF/Office text extraction, local-model summarising,
  signatories, dashboard metrics. Prefer putting logic here over inside a component.
- `src/services/storage/` — the only place that knows whether data goes to the API
  (`ApiProvider`) or stays in the browser (`LocalProvider`). Nothing above it should care.
- `server/` — the API. Every route is under `/designapi`; it listens on 127.0.0.1 only.
  `npm test` in `server/` runs it end to end against a fake Nextcloud.
- `sql/` — every database change, as `YYYYMMDD_what.sql`. IT replays these on UAT/PROD.

Setup: copy `.env.example` to `.env` (front end) and `server/.env.example` to `server/.env` (API).

## Test-environment rules (from IT's 用家體驗場 guide)

- Never read, print or commit a real `.env` value, password, token or key. The front-end
  `.env` holds no secrets at all — everything in it is public in the bundle.
- Branches: work on `feature/*` cut from `main`; never edit `main` or `test` directly;
  never merge `test` into anything. Commit, push, merge and tag each need the user's OK.
- The front end calls `/designapi/...` only — never `http://localhost:…`. Vite `base` is `/design/`.
- The API port comes from `PORT` in `server/.env`, never hard-coded.
- Database changes: a `.sql` file in `sql/` every time; `UPDATE`/`DELETE` always with `WHERE`.
- Server: no `sudo`, `npm install -g`, `pm2 startup`, `pm2 delete` or any PM2 `all` command.
  SSH/scp that need a password are run by the user, not by the agent.

## House rules that have already cost us once

- **Nothing persists until the user presses Save.** Choosing a file only stages it; a
  mis-picked file must leave no trace in Nextcloud or the record stream.
- **A green `npm run build` does not prove the app renders.** Missing imports and render
  loops only fail at runtime — always load the page before claiming a change works.
- **Vite HMR silently keeps the old module when a mid-edit reload fails.** If a change
  "isn't showing", hard-reload before debugging.

Deeper project memory lives in `~/.claude/projects/C--Users-user-Desktop-AI-Vibe-Code-Project-Design-Flow/memory/`.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context — `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Triage labels

Canonical triage roles map to our label strings in `docs/agents/triage-labels.md`, which also
lists what forces an issue to `ready-for-human` here (server deploys, database changes,
print output).
