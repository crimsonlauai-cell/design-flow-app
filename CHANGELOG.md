# Changelog — Design Flow

This repo (`crimsonlauai-cell/design-flow-app`) holds **Design Flow v1.x**. Everything
before it — the private repo `crimsonlauai-cell/Design-Flow` — counts as **v0** and is
archived, read-only.

## Versioning

[Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`.

- The single source of truth is `version` in `package.json`. The browser tab title,
  the header badge and the welcome screen read it at build time, so what users see
  always matches.
- MAJOR for a change that breaks stored data or the Apps Script contract, MINOR for a
  new feature, PATCH for a fix. Pre-releases may use `-beta.N` (e.g. `1.1.0-beta.1`
  for UAT).
- To release: bump `package.json`, add a section below, commit, then tag the commit
  `vX.Y.Z` and push the tag (`git tag -a v1.0.1 -m "..." && git push origin v1.0.1`).

## [Unreleased]

- Moved to the CKW IT 用家體驗場 architecture: a Node.js API (`server/`, routes under
  `/designapi`) keeps state documents in MySQL and files in Nextcloud. Google Apps Script,
  Google Drive, the browser-direct Drive upload and the Cloudflare deployment are gone.
  Site served under `/design/`. New `sql/` folder for database changes; `docs/TESTENV.md`.
- `.env.example` (front end) and `server/.env.example` (API) replace `.env.template`.

- Design Calendar (`/#/calendar`, Design Team and Admin only): targets, 入則,
  statutory deadlines and authority outcomes of every submission on a month grid,
  with a next-30-days list. Read-only, derived from the record streams.

## [1.0.0] — 2026-12-15

- First version in the new public repo, with history cleaned of `.env.production`.
  Build-time values now live in the Cloudflare build variables.
- Version shown in the tab title, the header and the welcome screen.
