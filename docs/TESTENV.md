# Design Flow on 用家體驗場 (CKW IT test environment)

How this repo maps onto IT's 《用家體驗場 - 用戶指南》. The guide is the authority; if the
two disagree, follow the guide and fix this file. Account names, paths and ports below are
the non-secret values IT issued. **Passwords are never written here, in Git or in a chat.**

## Architecture

```
Browser ── https://apptest.kinwing.com.hk/design/      React build (Vite, base /design/)
   │
   └─────── https://apptest.kinwing.com.hk/designapi/  ──► Node API, 127.0.0.1:8787 (server/)
                                                             ├─► MySQL  design_platform   (state documents)
                                                             └─► Nextcloud  UAT_Design/  (files)
```

- The front end calls `/designapi/...` only. It holds no secrets — everything in the
  front-end `.env` is public in the bundle.
- The API holds every login (MySQL, Nextcloud) in `server/.env`, and streams files between
  the browser and Nextcloud so the Nextcloud login never reaches a browser.
- The site is on the open internet, so everything except `/health` and `/session` needs one
  shared password (`ACCESS_PASSWORD` in `server/.env`, 12+ characters; the API will not start
  without it). A sign-in lasts 7 days; ten wrong tries lock that address for 15 minutes.
  Changing the password and restarting the API signs everyone out. It does not say WHO
  someone is — names and roles are still self-declared. The front-end bundle itself is
  public, including the project list in `src/data/mockProjects.js`.
- State is stored as keyed JSON documents (`state_documents`), the same documents the old
  Google Sheet held, so no screen had to change. Normalised tables can come later.

| Item | Value |
|---|---|
| Site | https://apptest.kinwing.com.hk/design/ |
| API | https://apptest.kinwing.com.hk/designapi/ → 127.0.0.1:8787 |
| SSH | `design@apptest.kinwing.com.hk`, port 10222 |
| Folder on server | `~/Design-Flow` |
| Database | schema `design_platform` (phpMyAdmin: https://apptest.kinwing.com.hk/phpmyadmin/) |
| PM2 names | `design-flow-web`, `design-flow-api` |
| Nextcloud | `https://nextcloud.kinwing.com.hk`, the Design team account from IT; root folder `UAT_Design` |
| Language model | IT's vLLM serving `qwen3.5-9b` at `https://temp-llm-api.kinwing.com.hk/v1` (OpenAI-compatible; key from IT, in `server/.env` only) |

## Running it on your own PC

1. `npm install` in the repo root and in `server/`.
2. Copy `.env.example` → `.env` (front end; usually leave it blank).
3. Copy `server/.env.example` → `server/.env` and fill it in yourself. `PORT=8787`,
   `ACCESS_PASSWORD` (12+ characters), `DB_PORT=3307` (the SSH tunnel below), `NEXTCLOUD_ROOT=UAT_Design`.
4. Open the database tunnel in its own PowerShell window and leave it open
   (guide, appendix C6):
   ```
   ssh -p 10222 -N -L 3307:127.0.0.1:3306 design@apptest.kinwing.com.hk
   ```
5. Start the API: `npm run dev` in `server/`. Check http://127.0.0.1:8787/designapi/health —
   `db` and `dms` should both be `true`.
6. Start the site: `npm run dev` in the root, open http://localhost:5175/design/. Vite
   forwards `/designapi` to the API.

After the first setup, steps 4–6 are one command: `npm run up` (or double-click
`scripts\dev-up.cmd`). It opens the tunnel window for your SSH password, starts the API and
the site in their own windows, skips whatever is already running, and opens the browser
once `db` and `dms` are both `true` (it also reports the language model, `llm`, without blocking on it). `npm run down` stops all three.

Without a database or Nextcloud: `npm test` in `server/` exercises the whole API against a
fake Nextcloud, and `VITE_STORAGE_MODE=local` runs the site on browser storage alone.

## First time on the server

Each step is run by you, one at a time, typing your own password (guide 3.2, 4.2, 5, 7).

1. **Database** — phpMyAdmin → `design_platform` → Export a backup first → SQL tab → run
   `sql/20261215_create_state_documents.sql`.
2. **Nextcloud folder** — nothing to do; the API creates `UAT_Design/` on first upload.
3. **API** — guide step 7.2: pack without `node_modules`/`.env`/`.git`, upload, `npm install
   --omit=dev`, upload the server's own `.env` (`DB_PORT=3306`, not the 3307 of a PC; its own
   `ACCESS_PASSWORD`), start under PM2 as `design-flow-api`.
   ⚠ 待確認 with IT: the server currently runs an older build under these PM2 names (set up
   from the archived repo). Ask IT whether to replace it in place or set up fresh before
   starting anything — never `pm2 start` a second copy (guide 7.4).
4. **Site** — guide step 4.2: `npm run build`, pack `dist`, upload, swap `public` using
   method B (dated backup).

## Branches (guide step 6)

| Branch | Use |
|---|---|
| `main` | only features tested on 用家體驗場. This is what IT receives. |
| `test` | what runs on 用家體驗場. Can be rebuilt any time. |
| `feature/*` | one per change, cut from `main` |

Never merge `test` into a feature or into `main`. Note: GitHub still has a `Test` branch
(capital T) from the archived repo; on Windows `test` and `Test` collide, so rename or
remove it before creating `test`.

## Handover to IT (guide step 9)

IT deploys to UAT/PROD on the 15th and 28th. Before the deadline: features merged to `main`,
version bumped, every `sql/` file listed in order, `.env.example` and `server/.env.example`
up to date, no secret anywhere in Git, tag `vX.Y.Z` on `main`.
