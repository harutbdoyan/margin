# Evaluation

A snapshot of the repository's state in late November 2026, updated after a full security, frontend, data, docs and test hardening pass.

## Checks

| Check | Command | Result |
| --- | --- | --- |
| Tests | `npm test` | 63 / 63 tests (4 quiz eval, 8 timetable eval, 14 MCP, 6 netguard, 31 server; mock AI, throwaway data folders) |
| Types | `npm run typecheck` | clean |
| Build | `npm run build` | every patch applies; self-hosted PDF.js in `public/vendor/`; main interface built into `dist/` |
| Dependencies | `npm audit --omit=dev` | 0 vulnerabilities |
| AI quality | `npm run eval:timetable`, `npm run eval:quiz` | timetable import: 100% slot F1 on 16 cases; quiz: 97% good questions with the profession card (see README) |

`npm audit --omit=dev`, `npm run typecheck`, `npm run build`, and `npm test` run on every push to `main` and every pull request (`.github/workflows/ci.yml`, scoped to `permissions: { contents: read }` with concurrency cancellation).

## Scorecard

| Area | Score | Notes |
| --- | --- | --- |
| Security | 9/10 | Host allowlist against DNS rebinding, strict CSP, origin + CSRF check on every change, scrypt passwords, hashed session tokens, lockout and rate limits (sign-in, sign-up, password change, MCP), AES-256-GCM API keys, sandboxed uploads, per-account isolation, and connect-time SSRF/metadata blocking (IPv4, IPv4-mapped/compatible, NAT64, IPv4-translated, malformed IPs, redirects refused). Hardened static auth gate blocks URL-encoded/normalized bypasses (`/%61pp.html`, `//app.html`), `Object.hasOwn` guards prevent prototype-key routing/pricing bugs, and MCP read/write isolation, scope downgrade, token revocation, and `<material>` prompt-injection boundaries are covered end-to-end. |
| Correctness / tests | 9/10 | 70 end-to-end and unit tests against real server processes: auth, static gating, isolation, uploads (`QUOTA_GB`, 411/400/413/415, missing blob 404), providers, proxies, monthly spend cap (completed requests and `0` unlimited; mid-stream abort billing and concurrent `reserved` cap races are implemented in `server/claude.js` without dedicated concurrency tests yet), password-change CSRF rotation & SSE stream closure, full MCP read/write/upload/rename/sections/download/undo/SSE/rate-limit coverage, download-link expiry with a fake clock, a no-tokens-in-logs check, netguard, live backup script, the build, and both eval harnesses. No browser tests. |
| AI evaluation | 8/10 | The timetable import is measured on 16 cases with known answers, and the quiz on 10 course excerpts with a grader model's checklist, both through the real prompt and code. The quiz's profession card raised good questions from 92% to 97% and understanding questions from 65% to 88% (one run each), at more than double the cost. The tutor and explanations aren't measured yet. |
| Architecture | 7/10 | Small, readable server (`PRAGMA busy_timeout = 5000`, composite `assets(user_id, id)` PK). Legacy Shelf/books and Vocabulary UI removed, and PDF.js is self-hosted in `public/vendor/`. The client still spans two UI stacks (the React shell in `src/` and the patched single-page workspace, whose 6,500-line script is now split by area into `legacy/src/NN-area.js`; the build joins them back, byte-for-byte the old script). |
| Docs | 9/10 | README, `.env.example`, `.gitignore` and `EVALUATION.md` stay in sync with actual UI locations, all environment limits, self-hosted assets, live backups, security guarantees, and eval results. |
| Operations | 8/10 | One command to run, all state in `DATA_DIR`, WAL-safe live backups via `npm run backup` (`VACUUM INTO` + `assets/` + `secret.key` with `0o700`/`0o600` permissions), safe `--force`-guarded `npm run import`, and hardened CI. `node:sqlite` still prints an experimental warning on Node 22. |

## Strengths
- Security is designed in and verified end-to-end, not bolted on.
- The browser only names a task; the server picks the model (with `Object.hasOwn` validation), so a page can't run a costlier model, and the monthly spend cap is enforced on the server.
- Several AI providers behind one interface, with friendly, consistent error messages and SSRF/metadata protection at both save time and connect time.
- AI output quality is measured, and prompt changes are checked with repeated runs before they're trusted.
- An MCP server (`v2.0.0`) lets AI apps (Claude Code, Claude Desktop, Cursor) read, pull course PDFs into the chat (`get_file`, `study://file/<id>` resources, short-lived download links) and, per token, add to study data: **Read only** by default or **Read and add** (flashcard reviews, appended notes, new flashcards, new courses, file uploads by path on this computer (home folder only, no hidden folders or Library, loopback requests without proxies), Markdown, a public https link or a small base64 PDF; `npm run connect:claude` sets up Claude Desktop and Claude Code with a token, undo — never deleting or overwriting), with an atomic undoable change log, per-token hourly write limit (`MCP_WRITE_LIMIT`) and per-minute request limit (`MCP_RATE_LIMIT`), revocable hashed tokens (`MAX_TOKENS=10`), strict cross-account and cross-token isolation, SSE live-sync, and untrusted file text wrapped in `<material>` tags with escaped attributes.
- Live backups (`npm run backup`) work safely while the server is running.

## Risks and recommendations
1. **Two UI stacks.** The React shell (`src/`) and the patched legacy workspace duplicate styles and navigation. Pick one direction and move screens over one at a time.
2. **Patch fragility.** Every `patch()` must match exactly once, but the final provider-neutral rewording passes in `scripts/build-client.mjs` aren't counted. Fold old patches into the legacy file over time.
3. **Duplicated domain rules.** `occurrencesOn` and `cleanSchedule` are duplicated between `server/study.js` and `src/data.ts`, and `srsNext` is duplicated across `server/edits.js`, `src/data.ts`, and `legacy/library-studies.html`. Move them into one shared module.
4. **Profession cards for the other AI features.** The quiz has a server-side system prompt with its professional standards and an evaluation; the tutor and the explanations should get the same, measured the same way.
5. **No browser tests.** A small Playwright smoke test (sign up, open a course, add a mark, review flashcards, switch theme) would catch what the server suite can't. Dedicated concurrency tests for mid-stream abort billing and parallel spend-cap reservations would also close the remaining AI-proxy test gap.
6. **Smaller items still open:** uploads are still read into memory (bounded to 200 MB, two at a time per account, `inflate: false`); colour variables are named after their light-mode hex value; `node:sqlite` prints an experimental warning in Node 22.

## Fixed after the review
- **Security & reliability (round 1):** `TRUST_PROXY` parsing, metadata-address checks by resolved IP pinned via `undici`'s connect-time lookup, a rate limit on password changes, per-account asset delete filtering, stopped and parallel AI requests counted against the monthly cap (with `0` meaning no limit), SSE streams closing on sign-out or password change (re-checking sessions and capped per account), and pre-read upload quota/size/concurrency gating.
- **Security & backend hardening (round 2):** gated `express.static(PUBLIC)` behind authentication with a normalized login-asset allowlist (closing `/%61pp.html` and `//app.html` bypasses); fixed `GET /_blob/:id` missing-file crash via `fs.statSync` + `stream.pipeline`; returned fresh `{ ok: true, csrf }` from `POST /api/settings/password`; guarded all task/model/grade/remap lookups with `Object.hasOwn`/`Object.create(null)`; blocked NAT64 (`64:ff9b::/96`), IPv4-translated (`::ffff:0:0:0/96`), and malformed IPv4/IPv6 addresses in `server/netguard.js`; tightened `uploadGate` (`Content-Type`, positive integer `Content-Length`, `inflate: false`, orphan cleanup); added `PRAGMA busy_timeout = 5000` and migrated `assets` to composite `PRIMARY KEY (user_id, id)`; hardened `scripts/import-data.mjs` (collection allowlist, Shelf/orphan filtering, `--force` timestamp protection, referenced-only asset copy, `page_text` invalidation).
- **MCP hardening:** atomic `BEGIN IMMEDIATE` writes/undos with `user_id` scoping and 1-hour log-pruning guard; whitespace-trimmed inputs and actual page-count upper bounds; `get_pages` inverted-range rejection; escaped `<material>` attributes and `MATERIAL_NOTE` boundaries across `list_courses`, `get_timetable`, and `get_pages`; PDF parsing concurrency limit and cleanup; aligned `due_flashcards` filter and server version (`2.0.0`); `404` vs `400` on `PATCH /api/settings/tokens/:id`.
- **Frontend & build:** removed legacy Shelf/books and Vocabulary UI; self-hosted PDF.js in `public/vendor/` with same-origin worker (removing the render-blocking CDN worker script); propagated rotated CSRF token after password change; persisted 4-grade SRS reviews in the React flashcard modal; fixed Account → AI apps rollback/in-flight/mobile/ARIA issues; improved iframe persistence, popover dismissal, focus timer wall-clock accuracy, and login page keyboard/theme polish.
- **Operations, CI & tests:** added `npm run backup` (`scripts/backup.mjs`); hardened `.github/workflows/ci.yml` (`permissions`, `concurrency`, `npm audit --omit=dev`); updated `.env.example`, `.gitignore`, `README.md`, and expanded the test suite from 44 to 60 tests covering every new security, MCP, netguard, backup, and eval case.

## Design
- **Headings:** Source Serif 4 semibold instead of a condensed single-weight display face, in the main interface, the sign-in page and the study workspace.
- **Tokens:** `public/redesign.css` uses only design tokens.
- **Contrast:** field borders 3.4:1, focus ring 5.6:1, secondary text at least 4.7:1.
- **Touch and keyboard:** 40px controls on touch screens, a visible search button, a focus ring on the chat box.
- **Appearance:** Light, Dark or System (the default, which follows the computer). The workspace and sign-in page follow the same choice.
- **Reader:** an open document takes the whole window; the sidebar comes back when you return to the library.
- **Redesign ("Paper and moss"):** designed in Figma first (design system, screens in light and dark, mobile, handoff notes), then built: no top bar, search and the account menu in the sidebar, a Today page, one colour per course, and the study workspace on the same colour tokens. Every text colour pair measured against WCAG AA in both themes.

Still open: the old high-contrast skin isn't available in the new look.
