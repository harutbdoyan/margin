# AGENTS.md

Rules for every AI coding agent working in this repository (Claude Code, Antigravity, Cursor, ...). Read this before any task.

Two agents work on this repo **at the same time**, each in its own folder (a git worktree) and on its own branches. To keep their work from colliding, each agent edits only the files it owns. If a task needs a file outside your list, **stop and say so** instead of editing it.

## Who owns what

| Agent | Folder | Owns |
| --- | --- | --- |
| Claude Code | `~/Desktop/studies-manager` | `server/`, `claude-plugin/`, `docs/`, `test/mcp.test.mjs`, `test/downloads.test.mjs`, `test/server.test.mjs`, `test/netguard.test.mjs`, new `evals/retrieval/` and `test/eval-retrieval.test.mjs`, `scripts/connect-claude.mjs`, `scripts/check-plugin.mjs`, `scripts/package-plugin.sh`, `.github/` |
| Antigravity | `~/Desktop/studies-manager-antigravity` | `legacy/`, `scripts/build-client.mjs`, `test/eval-quiz.test.mjs`, `test/eval-timetable.test.mjs`, `evals/quiz/`, `evals/timetable/`, `README.md` |

Shared files that nobody edits without asking first: `package.json`, `package-lock.json`, `AGENTS.md`, `.agent/`, `.gitignore`, `src/`, `public/`.

## Git

- Base branch for now: `claude-plugin-setup` (it will be merged into `main`). Make one branch per task from it, e.g. `fix-eval-flakes`, `split-workspace`, `readme-cleanup`.
- Never commit or push to `main`, never force-push, never rewrite another agent's commits.
- Small commits with clear messages, one logical step each.
- Before every commit, these must pass: `npm run build`, `npm run typecheck`, `npm test`, `npm run check:plugin`.

## Project rules

- **Local only.** The app runs on `127.0.0.1:5178` and is never hosted on the web. Don't add hosting, OAuth or public-address features.
- **Every database query filters by `user_id`.** Accounts must never see each other's data.
- **Never commit:** `data/`, `.env` / `.env.*` (except `.env.example`), `public/app.html`, `public/app.js`, `public/vendor/`, `dist/`, `study-manager.plugin`, `CLAUDE.md`, `.claude/`.
- **Tokens never go into files** in the repo. The Claude plugin reads its token from `~/.config/study-manager/token`.
- **Build (`scripts/build-client.mjs`):** it turns `legacy/library-studies.html` and its script in `legacy/src/NN-area.js` (joined in name order by `scripts/legacy-source.mjs`; the joined text must stay identical to the old inline script, so the built `public/app.js` only changes when you mean it to) into the generated `public/app.html` + `public/app.js`. Every `patch` / `patchJs` must match **exactly once** or the build fails, so move patches together with the code they target. Strict CSP: no inline scripts and no inline `on*=` handlers. The build rewrites "Claude" in app text to "the AI" and fails if any is left, so write new UI text as "the AI". Every AI call in the workspace needs a `task:` tag that exists in `server/models.js` `TASKS`. Don't remove the privacy guards (no personal timetable, no university name in the code).
- **Behavior first.** Refactors must not change what the app does. Keep the existing tests passing, and add tests for new behavior.
- **Writing style** in UI text and docs: short, concrete, plain English, no marketing.

## Commands

```bash
npm install
npm run build        # workspace + React app
npm start            # build and run at http://localhost:5178
npm run typecheck
npm test             # all tests (throwaway data dir, mock AI, no cost)
npm run check:plugin # validates claude-plugin/
```

Requires Node.js 22.13 or newer.
