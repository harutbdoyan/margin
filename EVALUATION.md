# Evaluation

A snapshot of the repository's state in late November 2026, updated after an independent review.

## Checks

| Check | Command | Result |
| --- | --- | --- |
| Tests | `npm test` | 44 / 44 pass (mock AI, throwaway data folders) |
| Types | `npm run typecheck` | clean |
| Build | `npm run build` | every patch applies; main interface 265 kB JS / 34 kB CSS |
| Dependencies | `npm audit --omit=dev` | 0 vulnerabilities |
| AI quality | `npm run eval:timetable`, `npm run eval:quiz` | timetable import: 100% slot F1 on 16 cases; quiz: 97% good questions with the profession card (see README) |

Tests, type check and build run on every push to `main` and every pull request (`.github/workflows/ci.yml`). In November CI was failing because `package-lock.json` was out of sync for npm 10 (Node 22); that's fixed.

## Scorecard

| Area | Score | Notes |
| --- | --- | --- |
| Security | 8/10 | Host allowlist against DNS rebinding, strict CSP, origin + CSRF check on every change, scrypt passwords, hashed session tokens, lockout and rate limits, AES-256-GCM API keys, sandboxed uploads, per-account isolation, all covered by end-to-end tests. The review found three real gaps, now fixed and tested: `TRUST_PROXY=1` didn't trust the proxy (so behind one, every visitor shared a single login limit), cloud metadata addresses could be reached through IPv4-mapped IPv6 or a trailing dot, and the spend cap didn't count stopped requests. A follow-up closed the rest: the metadata check now runs on the address each connection uses, live-update streams end with their session and are capped per account, and oversized or parallel uploads are refused before they're read. |
| Correctness / tests | 8/10 | End-to-end suite against a real server process: auth, isolation, uploads, providers, proxies, the spend cap, the MCP endpoint, the build and the evaluation harness. No browser tests. |
| AI evaluation | 8/10 | The timetable import is measured on 16 cases with known answers, and the quiz on 10 course excerpts with a grader model's checklist, both through the real prompt and code. The quiz's profession card raised good questions from 92% to 97% and understanding questions from 65% to 88% (one run each), at more than double the cost. The tutor and explanations aren't measured yet. |
| Architecture | 6/10 | Small, readable server. The client is an 8.9k-line legacy file changed through exact-string patches, plus a React shell in `src/`: two UI stacks and a patch layer that breaks when the source moves. |
| Docs | 8/10 | README covers setup, AI providers, configuration, security, the evaluation and its results. |
| Operations | 7/10 | One command to run, all state in `DATA_DIR`. `node:sqlite` still prints an experimental warning; there is no backup command. |

## Strengths
- Security is designed in and tested, not bolted on.
- The browser only names a task; the server picks the model, so a page can't run a costlier model, and the monthly spend cap is enforced on the server.
- Several AI providers behind one interface, with friendly, consistent error messages.
- AI output quality is measured, and prompt changes are checked with repeated runs before they're trusted.
- An MCP server lets AI apps (Claude Code, Claude Desktop, Cursor) read and, per token, add to the study data: **Read only** by default or **Read and add** (flashcard reviews, appended notes, new flashcards, undo — never deleting or overwriting), with an undoable change log, hourly write limit (`MCP_WRITE_LIMIT`), revocable hashed tokens, account isolation, and file text kept in a wrapper against prompt injection, all tested through the official MCP client.

## Risks and recommendations
1. **Two UI stacks.** The React shell (`src/`) and the patched legacy workspace duplicate styles and navigation. Pick one direction and move screens over one at a time.
2. **Patch fragility.** Every `patch()` must match exactly once, but the final provider-neutral rewording passes in `scripts/build-client.mjs` aren't counted. Fold old patches into the legacy file over time.
3. **Duplicated timetable rules.** `server/study.js` (for MCP) repeats `occurrencesOn` from `src/data.ts`. Move them into one shared module.
4. **Profession cards for the other AI features.** The quiz has a server-side system prompt with its professional standards and an evaluation; the tutor and the explanations should get the same, measured the same way.
5. **No browser tests.** A small Playwright smoke test (sign up, open a course, add a mark, switch theme) would catch what the server suite can't.
6. **Backups.** Add an `npm run backup` that copies `library.db` (via `VACUUM INTO`) and `assets/` with a timestamp.
7. **Smaller items still open:** uploads are still read into memory (bounded now: 200 MB, two at a time per account); the sign-in page's tabs have no arrow-key navigation; colour variables are named after their light-mode hex value.

## Fixed after the review
- **Security:** `TRUST_PROXY` parsing, metadata-address checks by resolved IP, a rate limit on password changes, the asset delete query filtered by account, and stopped or parallel AI requests counted against the monthly cap (priced at the model that answered). An account's own cap of 0 now really means no limit, and Models shows the cap that applies.
- **Correctness:** sign-out works even before your account has loaded; a failed document read in the workspace raises an error instead of returning the error as data; every-other-week classes without dates are labelled as such in the main interface.
- **Evaluation:** a case only counts as perfect if rooms, session types and every-other-week marks are right too; the every-other-week score is reported; reports no longer overwrite each other; the README's room-change claim was checked with an A/B test and corrected.
- **Security follow-up:** connections to your own AI server are pinned to the checked address (via `undici`'s connect-time lookup; TLS still checks the hostname); live-update streams close on sign-out or a password change, re-check their session every 25 seconds and are limited to 20 per account; uploads are checked against the quota and a 200 MB limit before they're read, and limited to two at a time per account (the browser queues the rest). The review's "quota race" wasn't real: the check and the save run in one synchronous step, so nothing can slip between them.
- **Accessibility:** the search field has a label and a visible focus state.

## Design
- **Headings:** Source Serif 4 semibold instead of a condensed single-weight display face, in the main interface, the sign-in page and the study workspace.
- **Tokens:** `public/redesign.css` uses only design tokens.
- **Contrast:** field borders 3.4:1, focus ring 5.6:1, secondary text at least 4.7:1.
- **Touch and keyboard:** 40px controls on touch screens, a visible search button, a focus ring on the chat box.
- **Appearance:** Light, Dark or System (the default, which follows the computer). The workspace and sign-in page follow the same choice.
- **Reader:** an open document takes the whole window; the sidebar comes back when you return to the library.
- **Redesign ("Paper and moss"):** designed in Figma first (design system, screens in light and dark, mobile, handoff notes), then built: no top bar, search and the account menu in the sidebar, a Today page, one colour per course, and the study workspace on the same colour tokens. Every text colour pair measured against WCAG AA in both themes.

Still open: the old high-contrast skin isn't available in the new look.
