# Study Manager

Your university courses, slides, exercise sheets and study tools, with Claude beside you. It runs on your own Mac, behind your own login.

It started as the claude.ai artifact "Library and Studies". This version keeps your data in a local database and folder. Claude calls go through your own Anthropic API key, which never reaches the browser.

## Setup

Requires Node.js 22.13 or newer.

```bash
npm install
cp .env.example .env          # then add ANTHROPIC_API_KEY (or add the key in the app later)
npm run user:add -- you@example.com
npm start                     # http://localhost:5178
```

To bring in your data exported from the artifact (in `data/export/`):

```bash
npm run import -- you@example.com
```

## What's inside

| Part | Where |
|---|---|
| Web server, login, database, files, Claude proxy | `server/` |
| Which Claude model each feature uses | `server/models.js` (you can change them in the app: Account → Models) |
| The app itself (single page) | `legacy/library-studies.html`, built into `public/app.html` and `public/app.js` by `npm run build` |
| Bridge from the app to the server | `public/shim.js` |
| Account, Models, Usage dialog and Stop button | `public/account.js` |
| Styles for newer features and the polish pass | `public/features.css`, `public/polish.css` |
| Tests (security rules, Claude proxy, build) | `test/`; run with `npm test` (uses a mock API, costs nothing) |

## Claude models

Each feature names a task, and the server picks its model:

- **Opus 5.5:** chat, study materials and quizzes, and the "More" part of an explanation.
- **Sonnet 5.5:** short explanations of marks, terms, topics, definitions sheets, the timetable and page transcription.
- **Haiku 5.5:** reading file and course details.

Under **Account → Models** you can change any of these. You can also set a monthly spending limit and see what each feature cost this month.

## Security

- The server listens on `127.0.0.1` only, and refuses requests with unknown `Host` headers, which blocks DNS-rebinding attacks.
- Passwords are hashed with scrypt.
- Sessions use random tokens stored hashed, in HttpOnly, SameSite=Strict cookies.
- Logins are rate-limited per IP, and an account locks after repeated wrong passwords.
- Every state-changing request needs a CSRF token and this site's Origin.
- A strict Content-Security-Policy is set: no inline scripts, and CDN scripts are pinned with integrity hashes.
- Uploaded files are checked against an allowlist of types and served with a sandbox CSP, so a file can never run script.
- Every record and file belongs to one user, and every query is limited to that user.
- Your API key is encrypted at rest with AES-256-GCM. The browser only sends prompts; the server adds the key.

To reach the app from other devices, put it behind HTTPS, for example with a reverse proxy. Then set `HOST`, `ALLOWED_HOSTS` and `COOKIE_SECURE=1` in `.env`.

## Backups

Everything lives in `data/`:

- `library.db`: your records
- `assets/`: your files
- `secret.key`: encrypts your stored API key

Copy that folder to back up. It is not committed to git.
