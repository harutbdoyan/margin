# Evaluation

Snapshot of the repository as of November 2026 (commit `8d6985b`).

## Checks

| Check | Command | Result |
| --- | --- | --- |
| Tests | `npm test` | 20 / 20 pass (~3 s, mock AI, throwaway data dir) |
| Types | `npm run typecheck` | clean |
| Build | `npm run build` | patches apply; Vite bundle 266 kB JS / 52 kB CSS (82 / 12 kB gzip) |
| Dependencies | `npm audit --omit=dev` | 0 vulnerabilities |

These now run on every push to `main` and every pull request (`.github/workflows/ci.yml`).

## Scorecard

| Area | Score | Notes |
| --- | --- | --- |
| Security | 9/10 | Host allowlist against DNS rebinding, strict CSP via helmet, origin + CSRF check on every mutation, scrypt passwords, hashed session tokens, lockout and rate limits, AES-256-GCM API keys, sandboxed uploads, metadata IPs refused for custom providers. Each rule has a test. |
| Correctness / tests | 8/10 | End-to-end suite against a real server process covers auth, isolation, uploads, providers and the build. No client-side tests. |
| Architecture | 6/10 | Small, readable server (~1.2k lines). The client is a 8.9k-line legacy file changed through exact-string patches, plus a separate React/Tailwind shell in `src/`: two UI stacks and a patch layer that breaks when the source moves. |
| Maintainability | 6/10 | Few dependencies, ESM, built-in SQLite. The patch-based build and the single huge HTML file are the main cost of every UI change. |
| Docs | 8/10 | README covers setup, AI providers, config and security. |
| Operations | 7/10 | One command to run, all state in `DATA_DIR`. `node:sqlite` still prints an experimental warning; there is no backup command. |

## Strengths
- Security model is deliberate and tested, not bolted on.
- The browser only names a task; the server picks the model, so a page can't run a costlier model, and a monthly spend cap is enforced server-side.
- Several AI providers behind one interface, with friendly, consistent error messages.
- Tests are fast, free and never touch real data.

## Risks and recommendations
1. **Two UI stacks.** The React shell (`src/`) and the patched legacy workspace (`legacy/library-studies.html`) duplicate styles and navigation. Pick one direction and move screens over one at a time.
2. **Patch fragility.** Every `patch()` must match exactly once. As more changes go straight into the legacy file, fold old patches into it and delete them so the build script shrinks rather than grows.
3. **AI quality is now measured for one feature.** `npm run eval:timetable` scores the timetable import on sixteen cases with known answers, eight of them deliberately hard (slot F1, rooms, session types, invented courses). The first round's only misses were the German c.t./s.t. time convention; after one sentence was added to the prompt, all three models scored 100% slot F1 in two runs each. The remaining gap is room changes: Sonnet and Haiku keep the old room, Opus doesn't. The other AI features (explanations, quizzes) have no evaluation yet; they are open-ended and would need rubric or model-graded scoring.
4. **No client tests.** A small Playwright smoke test (sign up, open a course, add a mark) would catch regressions the server suite can't see.
5. **Backups.** Add an `npm run backup` that copies `library.db` (via `VACUUM INTO`) and `assets/` with a timestamp.
6. **Stale notes.** `CLAUDE.md` is gitignored and still describes the client as framework-free; it no longer mentions `src/`, Vite or React.

## Design
Fixed since the first evaluation:
- **Headings:** Source Serif 4 semibold replaces the condensed, single-weight Instrument Serif in the main interface, the sign-in page and the study workspace. AI notes are back in a serif reading face at a 1.65 line height.
- **Tokens:** `public/redesign.css` now uses only design tokens (no hard-coded colours in components).
- **Contrast:** field borders 3.4:1, focus ring 5.6:1, secondary text at least 4.7:1. The reader subtitle, the lecture labels and the low-contrast captions are fixed.
- **Touch and keyboard:** 40px controls on touch screens, the search button is visible again, and the chat box has a focus ring.

- **Dark theme:** every colour in `src/index.css` is now a variable with a light and a dark value, and the workspace and sign-in page have matching dark tokens. It follows the system until you pick light or dark with the switch in the top bar, and the workspace frame follows that choice.

- **Reader:** an open document takes the whole window; the main sidebar and top bar come back when you return to the library.

Still open: the old high-contrast skin isn't available in the new look.
