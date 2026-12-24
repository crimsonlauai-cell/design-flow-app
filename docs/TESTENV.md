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

## What runs on the server

First deployed 2026-12-25 (`bc31e19`). It is **not** the `public/` layout of IT's guide:

| PM2 name | Runs | Serves |
|---|---|---|
| `design-flow-web` | `vite preview`, port 5175, in `~/Design-Flow` | `~/Design-Flow/dist` |
| `design-flow-api` | `~/Design-Flow/server/src/index.js`, port 8787 | `/designapi` |

- A deploy replaces two folders, `server/` and `dist/`, and restarts `design-flow-api` only.
  The rest of `~/Design-Flow` (its `vite.config.js`, `node_modules`, `ecosystem.config.cjs`) is
  an old Git checkout from the archived repo that `design-flow-web` still needs. Never
  `git pull` there.
- **Uploads over 50 MB fail**: the openresty proxy answers 413 (measured 2026-12-25: 49 MB
  passes, 51 MB does not). Our PDFs reach about 130 MB. IT has to raise
  `client_max_body_size` for `/designapi/`, here and on UAT/PROD.
- The server clock is UTC, so the dated backups read 8 hours behind Hong Kong.

## Deploying a new version

You run every `ssh`/`scp` line yourself and type the SSH password. PowerShell, from the repo
root. If the release has a new `sql/` file, export a backup in phpMyAdmin and run it first.

1. **Test and package** (`build/` is gitignored; `.env` files never go in the package):
   ```powershell
   npm test --prefix server
   npm run build
   New-Item -ItemType Directory -Force build
   tar -czf build/api.tgz --exclude=node_modules --exclude=".env*" --exclude=test -C server .
   tar -czf build/web.tgz -C dist .
   ```
2. **Upload:**
   ```powershell
   scp -P 10222 build\api.tgz build\web.tgz design@apptest.kinwing.com.hk:
   ```
3. **Unpack beside the live version and check it.** The live site is not touched. The
   server's own `.env` is carried over:
   ```powershell
   ssh -p 10222 design@apptest.kinwing.com.hk 'cd ~/Design-Flow && rm -rf server_new dist_new && mkdir server_new dist_new && tar -xzf ~/api.tgz -C server_new && tar -xzf ~/web.tgz -C dist_new && cp -p server/.env server_new/.env && cd server_new && npm install --omit=dev && node src/preflight.js'
   ```
   Go on only if the last line is `READY`. `preflight.js` checks `.env`, MySQL, Nextcloud and
   the language model; it opens no port and changes nothing.
4. **Switch over** (a few seconds offline; the old version is kept with a date):
   ```powershell
   ssh -p 10222 design@apptest.kinwing.com.hk 'cd ~/Design-Flow && T=$(date +%Y%m%d_%H%M%S) && mv server server_old_$T && mv server_new server && mv dist dist_old_$T && mv dist_new dist && pm2 restart design-flow-api && sleep 5 && curl -s http://127.0.0.1:8787/designapi/health; echo; pm2 logs design-flow-api --lines 15 --nostream'
   ```
5. **Check from outside:** `/designapi/health` shows `db` and `dms` true, the site asks for the
   password, a project opens, and a PDF opens.

**Going back** to the version before (code only; it does not undo a database change):
```powershell
ssh -p 10222 design@apptest.kinwing.com.hk 'cd ~/Design-Flow && T=$(date +%Y%m%d_%H%M%S) && S=$(ls -d server_old_* | tail -1) && D=$(ls -d dist_old_* | tail -1) && mv server server_bad_$T && mv dist dist_bad_$T && mv $S server && mv $D dist && pm2 restart design-flow-api'
```

**The server's `.env`** (`~/Design-Flow/server/.env`) differs from a PC's: `DB_PORT=3306`, and
possibly its own `ACCESS_PASSWORD`. When a release needs a new key, add it to the server's copy
before step 3; preflight names whatever is missing. If you ever upload a whole `.env`, delete
the local copy afterwards.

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
