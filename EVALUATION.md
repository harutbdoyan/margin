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
3. **No client tests.** A small Playwright smoke test (sign up, open a course, add a mark) would catch regressions the server suite can't see.
4. **Backups.** Add an `npm run backup` that copies `library.db` (via `VACUUM INTO`) and `assets/` with a timestamp.
5. **Stale notes.** `CLAUDE.md` is gitignored and still describes the client as framework-free; it no longer mentions `src/`, Vite or React.

## Design
The legacy CSS has a sound token system (type, space, radius, motion, six skins, focus-visible, reduced motion). The redesign layer (`public/redesign.css`, loaded last) mostly bypasses it with hard-coded values:
- It overrides every skin with one light palette and hides the skin button, so dark mode and high contrast are gone.
- Contrast regressed: field borders 1.35:1, focus ring 2.93:1, reader subtitle 2.41:1. `--text-3` equals `--text-2`.
- Buttons are 33px even on touch screens, and the visible search button is hidden.
- Reading text uses loose line heights (1.85–1.95) instead of `--lh-read`.
- Some copy still mentions books and vocabulary.

Fix order: scope the palette to a skin and add a dark variant, fix contrast, move `redesign.css` and `login.css` onto tokens, restore touch targets, then do a copy pass. Figma would help only for a one-off capture of key screens, colour variables (light/dark/contrast), and exploring the reader toolbar and mobile layouts. The fixes themselves are code work.
