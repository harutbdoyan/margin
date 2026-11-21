# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Requires Node.js >= 22.13 (uses built-in `node:sqlite` and `--env-file-if-exists`; no native deps).

```bash
npm install
npm run build        # legacy/library-studies.html -> public/app.html + public/app.js
npm start            # build, run server at http://localhost:5178 (loads .env), open the browser (--open; OPEN_BROWSER=0 to skip)
npm run dev          # same, with node --watch on the server (does NOT rebuild the client on change)
npm run user:add -- you@example.com   # create an account (prompts for password)
npm run import -- you@example.com     # import data/export/ (from the old claude.ai artifact) into that account
npm test             # node --test test/*.test.mjs (mock Anthropic API, throwaway DATA_DIR, no cost)
node --test --test-name-pattern="<substring>" test/server.test.mjs   # single test
npm run check:docs   # README.md, CLAUDE.md, .env.example and package.json agree with the code
```

There is no linter or formatter configured. A Claude Code Stop hook (`.claude/settings.json`) runs `npm run check:docs` after every reply and sends any mismatch back to fix. When you change commands, settings (`process.env.*`), the Node version or file layout, update README.md, CLAUDE.md and .env.example in the same change.

## Architecture

Self-hosted port of a claude.ai artifact ("Library and Studies") into an Express 5 + SQLite app with login. The core idea: **the original single-file artifact is kept almost verbatim and patched at build time**, and a shim re-implements the artifact runtime API (`window.claude.use(...)`) on top of this server.

### Client build pipeline (`scripts/build-client.mjs`)
- Input: `legacy/library-studies.html` (~9k lines, the artifact source; treat as vendored input). Output: `public/app.html` and `public/app.js` — both **gitignored, generated**; never edit them. `server/index.js` refuses to start if `public/app.html` is missing.
- The build applies exact-match string patches (`patch` / `patchJs`); each must match **exactly once** or the build throws. If you edit `legacy/library-studies.html`, expect patches to need updating. Customizations to the app UI generally belong in a new build patch, or in `public/*.js|css` overlay files, not in the generated output.
- It extracts the inline `<script>` into `app.js` (strict CSP forbids inline scripts/handlers — the build fails if any remain), pins CDN scripts with SRI hashes, removes the "Shelf" (books) section, and loads `shim.js` then `account.js`. `shim.js` is what loads `app.js` (after synced settings are in place).
- Every Claude call in the legacy code must carry a `task:` tag (build fails on untagged `cache: false` calls) — see model routing below.

### Server (`server/`)
- `index.js`: all routes and middleware. Order matters: Host-header allowlist (anti DNS-rebinding) → helmet CSP → session lookup → CSRF (`/api` non-GET requires allowed Origin + `X-CSRF-Token`) → routes. `app.js`/`app.html` are only served to signed-in users. Binds to `127.0.0.1` by default.
- Storage: `db.js` (SQLite in `DATA_DIR`, default `./data`). Generic per-user document store `docs(user_id, collection, id, data JSON)` exposed as `/api/db/:col[/:id]`; binary files in `data/assets/<userId>/<id>` served via `/_blob/:id` under a sandbox CSP. **Every query must filter by `user_id`.** `/api/events` is an SSE stream that broadcasts doc changes to a user's other tabs (`X-Tab-Id` identifies the origin tab).
- `auth.js`: scrypt passwords, hashed session tokens in HttpOnly SameSite=Strict cookies, per-user API key encrypted with AES-256-GCM (key from `APP_SECRET` or generated `data/secret.key`).
- `claude.js` + `models.js`: Claude proxy at `POST /api/claude`. The browser sends only a prompt/messages/images and a **task name**; the server picks model + effort from `TASKS` in `models.js` (per-user overrides stored in `prefs`), adds the API key (user's own, else `ANTHROPIC_API_KEY`), enforces the monthly spend cap, streams text back, and logs cost to the `usage` table. Add new features by adding a task to `TASKS`, not by letting the client choose a model. Model IDs and prices live in `MODELS`.

### Browser-side overlay (`public/`)
- `shim.js`: implements `window.claude.use(...)` services the artifact expects (user, a Firestore-like `db` with `collection/doc/onSnapshot` mapped onto `/api/db`, assets, downloads, Claude calls). Collection names are derived from artifact-style paths like `data/users/<uid>/<name>` (see `colName`).
- `account.js`: Account / Models / Usage dialogs and the Stop button. `login.html|js|css` is the sign-in page. `features.css` / `polish.css` are style overlays.

### Tests (`test/`)
`server.test.mjs` spawns the real server as a child process with a temp `DATA_DIR`, random ports, and `mock-anthropic.mjs` standing in for the Anthropic API (the SDK base URL is redirected). It covers security rules (Host/Origin/CSRF, user isolation, upload type checks, rate limits), the Claude proxy, and the build.

## Notes
- Everything under `data/` that holds user content is gitignored and must never be committed: `data/export/` (the artifact export read by `npm run import`), `data/library.db*`, `data/assets/`, `data/secret.key`, plus `.env`. The repo is meant to be public.
- Vocabulary/Terms is removed from the UI by build patches (the legacy DOM ids stay so the legacy code doesn't break, and `public/features.css` also hides them). Saved `vocab` records are kept in the DB but never shown.
- With no API key, `public/account.js` shows a first-run "Connect Claude" screen. `PUT /api/settings/api-key` checks the key with a free `models.list` call before saving it. The test mock answers `/v1/models` and rejects keys containing `revoked`.
- Config is via `.env` (see `.env.example`): `ANTHROPIC_API_KEY`, `ALLOWED_EMAILS` (enables self-signup), `PORT`, `HOST`, `ALLOWED_HOSTS`, `COOKIE_SECURE`, `MONTHLY_CAP_USD`, `QUOTA_GB`, `APP_SECRET`. To expose beyond localhost, put HTTPS in front and set `HOST`, `ALLOWED_HOSTS`, `COOKIE_SECURE=1` (and `TRUST_PROXY` if proxied).
