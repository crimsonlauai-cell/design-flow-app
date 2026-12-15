# Changelog — Design Flow 2

This repo (`crimsonlauai-cell/design-flow-app`) is **Design Flow 2**. The earlier
generation, `crimsonlauai-cell/Design-Flow` (v0.x), is archived and read-only.

## Versioning

[Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`, with a pre-release
tag while the app is not yet in UAT.

- The single source of truth is `version` in `package.json`. The header badge and
  the welcome screen read it at build time, so what users see always matches.
- Pre-release stages: `2.0.0-alpha.N` (internal changes) → `2.0.0-beta.N` (UAT) →
  `2.0.0` (production).
- To release: bump `package.json`, add a section below, commit, then tag the commit
  `vX.Y.Z` (e.g. `git tag v2.0.0-alpha.2 && git push origin v2.0.0-alpha.2`).
- MAJOR for a change that breaks stored data or the Apps Script contract, MINOR for
  a new feature, PATCH for a fix.

## [2.0.0-alpha.1] — 2026-12-15

- Design Flow 2 begins: new public repo with history cleaned of `.env.production`.
  Build-time values now live in the Cloudflare build variables.
- Version shown in the header and on the welcome screen; title reads "Design Flow 2".
