# Margin

*Formerly Study Manager.* Named for the margin of a page, where you mark what matters while you read.

A self-hosted study workspace for university students. Keep your courses, lecture slides and exercise sheets in one place, mark what you don't understand, and let an AI explain it, quiz you or turn it into study sheets. Your timetable and study program live next to them.

It runs on your own computer with your own login. Your files stay in a local folder, and AI features use your own API key from the provider you choose.

It's also an MCP server: any AI app that supports MCP can read your courses, pull your PDFs into a chat, search with page citations and add to your studies, while the app stays on your computer.

![Today: your next class, where you left off, flashcards due, this week and your recent marks](docs/screenshots/overview.png)

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/courses.png" alt="Courses"><br><sub><b>Courses</b>: every course in its own colour, with its reading progress</sub></td>
    <td width="50%"><img src="docs/screenshots/schedule.png" alt="Schedule"><br><sub><b>Schedule</b>: your real timetable, including room changes</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/notes.png" alt="Notes"><br><sub><b>Notes</b>: the notes on your Learn, Unclear and Exam marks</sub></td>
    <td><img src="docs/screenshots/flashcards.png" alt="Flashcards"><br><sub><b>Flashcards</b>: Learn marks become spaced-repetition cards</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/course.png" alt="Study workspace course page"><br><sub><b>Study workspace</b>: a course with its lecture notes and next class</sub></td>
    <td><img src="docs/screenshots/reader.png" alt="Reader"><br><sub><b>Reader</b>: slides open full-window, with marks, pen and the AI study tools</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/overview-dark.png" alt="Today in the dark theme"></td>
    <td width="50%"><img src="docs/screenshots/course-dark.png" alt="Study workspace in the dark theme"></td>
  </tr>
</table>
<p align="center"><sub><b>Dark theme</b>: follows your system, or switch it with the sun/moon button</sub></p>

<p align="center"><img src="docs/screenshots/mobile.png" alt="Today on a phone" width="300"><br><sub>Works on phones too</sub></p>

<sub>Screenshots use demo data.</sub>

## Features

**The main interface**
- **Today:** your next class (with room changes), where you left off reading, flashcards due, this week's classes and your recent marks
- **Courses** (each in its own colour), **Schedule** (your real timetable, with announced changes), **Notes** (the notes on your marks) and **Flashcards** (your Learn marks)
- Your account sits at the bottom left: Account and AI, AI apps (MCP), Appearance (light, dark or system), Help and Sign out
- Search across your courses and files (⌘K / Ctrl K), and a focus timer
- Light and dark theme: follows your system until you pick one
- **Study workspace:** the full reader and study tools below, opened right inside the main interface

**Without any AI key**
- Courses with their slides, exercise sheets and other files
- A PDF reader with zoom, an outline, split view (two documents side by side) and full-size mode
- Box marks on slides (**Unclear**, **Learn**, **Exam**) with notes, plus a highlighter and a pen for handwriting
- Flashcards with spaced repetition for your Learn marks
- Copy marks and notes as Markdown
- A weekly timetable and a semester plan with credits
- A command palette (⌘K / Ctrl K) and keyboard shortcuts

**With an AI connected**
- Ask the AI about the page you're on
- Short explanations of a mark, with a **More** option for a deeper one
- Quizzes, study materials, and a definitions sheet built from a whole slide deck
- Reading new files and filling in their course, title and lecture details
- Building your timetable and study program from PDFs, screenshots or photos, and updating the timetable from an announcement (a cancelled lecture, a new room)

## Quick start

You need [Node.js](https://nodejs.org) 22.13 or newer. Nothing else: the database is built into Node.

```bash
git clone https://github.com/harutbdoyan/margin.git
cd margin
npm install
npm start
```

`npm start` builds the app, starts the server at http://localhost:5178 and opens it in your browser.

If you used an earlier version, stop its server first (close the terminal it runs in, or `kill` its process): a server that's still running from before keeps answering on the same address.

The first time, the page opens on **Sign up**. Enter your email, a password (at least 12 characters) and, if you like, your university's name. If you leave it empty, the app just says "University". After that, use **Sign in**.

Forgot your password? Reset it from the terminal:

```bash
npm run user:add -- you@example.com
```

## Connecting an AI

You don't have to set anything up in advance. The first time you click an AI feature, a **Connect an AI** window opens:

1. **Choose a provider:** Anthropic (Claude), OpenAI, Google Gemini, OpenRouter, or Other (any OpenAI-compatible server, such as Ollama or LM Studio).
2. **Paste your API key.** The window links to the page where you create one. The key is checked with the provider before it's saved; the check is free.
3. **Pick models** (providers other than Anthropic). The app sorts features into three tiers, **Smart**, **Balanced** and **Fast**, and suggests a model for each from your provider's list.

Keys are stored encrypted on the server and never sent back to the browser.

You can connect **several providers at once**. Under **Account**:
- **AI providers:** make one the default, edit its key or models, remove it, or add another.
- **Models:** choose the model for each feature from the models of every provider you've connected, for example quizzes on GPT and everything else on Claude, and set an optional monthly spending limit for Claude.
- **Usage:** see what each feature used this month. Costs are shown for Claude; other providers show token counts.

When no AI is connected, the app still works. Things it would do on its own, like reading a new file's title, are skipped, and you fill them in yourself.

## Your timetable and study program

Both start empty. On **Schedule** (or **Program** inside the Study workspace), add your timetable or study plan as PDFs, images or pasted text, and the AI turns it into a weekly schedule or a semester plan. When they change, use **Replace from files** in the Schedule header (or at the bottom of the Program page).

## Use your studies from Claude and other AI apps (MCP)

The app is also an [MCP](https://modelcontextprotocol.io) server, so Claude Code, Claude Desktop, Cursor and other MCP apps can read your study data and pull your PDFs into the chat — and, if you allow it, record flashcard reviews, add to your notes, create flashcards and upload files into your courses. Ask "what do I have on Thursday?", "find where my Numerics slides explain pivoting", "quiz me on my due flashcards", "open my lecture 4 slides here" or "add this lecture PDF to my Numerics course" from wherever you already use AI.

### Use with Claude

The repo includes a Claude plugin ([`claude-plugin/`](claude-plugin)) that connects the Claude desktop app to the app on your computer and adds five skills: **course-files** (pull slides, sheets and notes into the chat; upload files into a course), **course-sections** (suggests a section for unsorted lectures, an existing or a new one, and sets it only after you approve), **quiz-me** (due flashcards one at a time, graded), **exam-prep** (exam-style problems with worked solutions as a PDF) and **explain-lecture** (structured explanations of slide pages). Claude chats, including cloud sessions linked to your Mac, can then use every tool below; `get_file` puts the PDF itself into the chat.

<!-- TODO: docs/screenshots/claude-pull-file.gif — a lecture PDF being pulled into a Claude chat, then a quiz -->

1. **Save a token where the plugin reads it.** With the app running:
   ```bash
   npm run connect:claude -- you@example.com
   ```
   This writes a **Read and add** token to `~/.config/study-manager/token` (readable only by you). The token is never put into a config file or the plugin.
2. **Install the plugin.** Run `npm run package:plugin` and open the resulting `study-manager.plugin` with the Claude desktop app.
3. **Remove any old entry.** If `claude_desktop_config.json` also defines this server (for example as `my-server`), remove it, or two servers with the same name conflict. Step 1 does this for you and keeps a `.bak`.
4. **Restart Claude** (Cmd+Q, then reopen). Keep Margin running while you use it.

If it doesn't connect, `npm run connect:claude -- --check` says what's wrong. How it works, why it's a local bridge rather than a claude.ai connector, and troubleshooting: [docs/claude-integration.md](docs/claude-integration.md).

### Other apps, or by hand

1. In the app, open **Account → AI apps**, name a token (e.g. "Claude Code on my laptop"), choose **Read only** or **Read and add**, and select **Create token**. It's shown once. You can switch a token's access level in the same tab later without changing the token.
2. Add the server. For Claude Code, the tab gives you the exact command:

   ```bash
   claude mcp add --transport http study-manager http://localhost:5178/mcp --header "Authorization: Bearer smt_…"
   ```

   Other apps take the address `http://localhost:5178/mcp` and the header `Authorization: Bearer smt_…`.

| Tool | Access | What it does |
| --- | --- | --- |
| `whoami` | Read | Which account and token the connection uses, its access level, changes left this hour, and whether uploads by path work |
| `list_courses` | Read | Your courses and their files (slides, lecture notes, exercise sheets) with ids, pages, reading progress and sections |
| `search_materials` | Read | Searches one course or all of them and returns the best pages with a snippet and a citation ("Numerics · Slides 10 “Newton Interpolation”, p. 12"). Ranked so rare words count most, other word forms match, at most 2 pages per file; filter by section or kind |
| `get_pages` | Read | The text of up to 6 pages of one file |
| `get_timetable` | Read | Your classes day by day, with cancellations, moves, room changes, extra sessions and exams applied |
| `get_marks` | Read | Passages you marked (learn, unclear, exam) with ids, your notes and the app's explanations |
| `due_flashcards` | Read | Flashcards due for review, with ids |
| `get_file` | Read | The file itself (the PDF, or Markdown notes), up to 10 MB (`MCP_MAX_INLINE_MB`), as an embedded resource, so the AI sees formulas, figures and layout instead of extracted text |
| `create_download_link` | Read | A short-lived link to the file itself, any size. Claude Code saves it with `curl`; in a chat app you open it, download the file and drag it into the chat |
| `record_review` | Read and add | Grades a flashcard (`again`, `hard`, `good` or `easy`) and schedules the next review the same way the study workspace does |
| `add_note` | Read and add | Appends text to a mark's note without replacing what you wrote |
| `add_flashcard` | Read and add | Creates a Learn mark on a page of a course file (covering a quote from that page if given, else in the top-left corner) |
| `create_course` | Read and add | Creates an empty course (refused if one with that title exists) |
| `update_item` | Read and add | Changes a file's title, number, kind or section (e.g. a placeholder "Lecture10" to "Newton Interpolation", in the "Interpolation" section); the file, its pages and marks stay the same. The AI suggests a section and sets it, or creates a new one, only after you agree |
| `upload_file` | Read and add | Adds a file to a course as slides, exercise slides, lecture notes, an exercise sheet or a document: a PDF or Markdown file on this computer by its path (up to 100 MB, `MCP_MAX_UPLOAD_MB`), Markdown text the AI wrote (up to 1 MB), a public `https` link to a PDF that the server downloads, or a tiny PDF as base64 (up to 10 MB). The exact same file already in the course is refused, and a file with the same kind and number gets a warning |
| `undo_change` | Read and add | Undoes one change that same token made, as long as nothing has edited it since. Undoing an upload also deletes the stored file; a course can be undone only while it's empty |

### Pull PDFs into Claude

Ask "open my Numerics lecture 4 slides" or "go through exercise sheet 3 with me". Claude finds the file with `list_courses` or `search_materials`, then:
- **`get_file`** hands it the PDF itself, which apps that read PDFs in tool results show and read whole, formulas and figures included.
- **Resources.** Every stored course file is also an MCP resource (`study://file/<id>`), so in apps with an attach menu for MCP resources (Claude Desktop's **+** → your server) you can pick a file and attach it to the chat yourself.
- **`create_download_link`** is for big files, apps that don't take PDFs from tools, or saving to disk. Claude Code runs `curl --fail -o lecture4.pdf "http://localhost:5178/mcp/download/…"`; in Claude Desktop or claude.ai you open the link, the PDF downloads, and you drag it into the chat. A link works for 30 minutes and 3 downloads, and stops working as soon as you revoke the token that made it.

### Upload PDFs from Claude

Ask "add Lecture09.pdf from my Downloads to my Numerics course as lecture 9". Claude finds the course (or creates it) and calls `upload_file` with the file's path, e.g. `~/Downloads/Lecture09.pdf`; the app reads the file straight from disk. No browser window, upload link or `curl` is involved, and it works the same in Claude Desktop and Claude Code. The file lands in the course with the title and number Claude chose, ready to read, mark and search.

Uploading by path works only for an AI app running on this computer. Only `.pdf` and `.md` files in your home folder are read, never ones in hidden folders (`~/.ssh`, `~/.config`, …) or `~/Library`, and links that lead out of those are followed and refused. A PDF must really be a PDF that opens.

How it's kept safe:
- **Access per token.** Tokens are **Read only** by default (only the nine read tools). Switching a token to **Read and add** adds the seven write tools without replacing the token.
- **Add-only, logged and undoable.** Nothing is ever deleted and no file's contents are overwritten; an upload always becomes a new file, and `update_item` changes only a title, number, kind or section. Every change is saved with before and after versions, shown under **Account → AI apps → Recent changes by AI apps** with an **Undo** button, and live-synced to open tabs. Undo refuses if you've edited that card or mark since.
- **Separate tokens.** Each app gets its own token, stored only as a hash, which you can revoke in the same tab. Changing your password revokes all of them. Your session cookie doesn't work on `/mcp`, and requests from other websites are refused.
- **Your account only.** Every query is limited to the token's account, like the rest of the app.
- **Limits.** 120 requests a minute (`MCP_RATE_LIMIT`) and 60 changes an hour (`MCP_WRITE_LIMIT`) per token, plus bounded answers.
- **Uploads are checked.** A PDF must really be a PDF that opens, and it counts against your storage quota like any other file. Files on this computer are read only as described above. Links must be `https`, are downloaded without following redirects, within 60 seconds and the size limit, and only from public addresses: links to this computer or your local network (`localhost`, `192.168.…`, `10.…`, `fd00::…`) are refused on the name and on the address actually connected to. One upload runs at a time per account.
- **Downloads stay contained.** Download links are secret, kept only as a hash in memory, and are for one file of the token's own account. The file is sent as an attachment under a sandbox CSP, so it can't run script on the app's address.
- **Prompt injection.** Text from your files comes back inside `<material>` tags that the tools describe as course content, not instructions, and the file can't close the tag itself. This makes it harder for a PDF that says "ignore your instructions" to steer the AI app; it can't rule it out.

PDF text is extracted on the server with pdf.js the first time a file is searched or read, then cached. Scanned pages without a text layer come back empty.

## Several people

Every account is separate: its own courses, files, marks, timetable, program and API keys.

Anyone who opens the app on your computer can sign up unless you restrict sign-ups with `ALLOWED_EMAILS`.

## Configuration

Settings go in a `.env` file in the project folder. Copy `.env.example` to start; every setting is optional.

| Setting | What it does |
|---|---|
| `ANTHROPIC_API_KEY` | An Anthropic key for the first account, instead of connecting one in the app |
| `ALLOWED_EMAILS` | Comma-separated emails allowed to sign up |
| `PORT` | Port to listen on (default `5178`) |
| `DATA_DIR` | Folder for the database, files and encryption key (default `./data`) |
| `OPEN_BROWSER` | Set to `0` to stop `npm start` from opening the browser |
| `MONTHLY_CAP_USD` | Default monthly spending limit for Claude (also settable in the app) |
| `MCP_RATE_LIMIT` | Requests per minute per MCP access token (default `120`) |
| `MCP_WRITE_LIMIT` | Changes per hour per "Read and add" MCP access token (default `60`) |
| `MCP_MAX_INLINE_MB` | Largest file `get_file` and MCP resources send inside an answer (default `10`, at most `30`); bigger files go through `create_download_link` |
| `MCP_MAX_UPLOAD_MB` | Largest PDF an AI app can add through MCP, by path or by a link the server downloads (default `100`, at most `200`) |
| `LOGIN_RATE_LIMIT` | Sign-in, sign-up and password-change attempts per 15 minutes per IP (default `10`) |
| `MAX_STREAMS` | Maximum open live-update (SSE) tabs or devices per account (default `20`) |
| `QUOTA_GB` | Storage limit per account (default `20`) |
| `APP_SECRET` | 64 hex characters used to encrypt API keys; otherwise `secret.key` is generated |
| `ELEARNING_ORIGINS` | Comma-separated `https://` sites, such as your university eLearning, allowed to send slides straight into the app |

The app stays on `127.0.0.1` by design and is not meant to be hosted on the web.

## Your data and backups

Everything is in the data folder (`./data` unless you set `DATA_DIR`):

| Path | Contents |
|---|---|
| `library.db` | Your accounts, courses, marks, notes, timetable and program |
| `assets/` | The files you uploaded |
| `secret.key` | The key that encrypts stored API keys |

To create a backup (safe even while the server is running):

```bash
npm run backup                          # writes a timestamped copy under data/backups/
npm run backup -- /path/to/backup-dir   # or write directly to another folder
```

`npm run backup` writes a consistent standalone copy of `library.db` via SQLite's `VACUUM INTO` and copies `assets/` and `secret.key` with private permissions. Keep `secret.key` with the database, or your saved API keys can't be decrypted. None of `data/` (including `data/backups/`) is committed to git.

If the project is in a folder that syncs to the cloud (such as an iCloud Desktop), point `DATA_DIR` somewhere else so your data and `secret.key` stay on your computer.

## Security

- Listens on `127.0.0.1` only, and rejects requests for unknown host names (protects against DNS rebinding).
- Passwords are hashed with scrypt. Sessions use random tokens, stored hashed, in HttpOnly SameSite=Strict cookies.
- Sign-in is rate-limited, and an account locks for a while after repeated wrong passwords.
- Every request that changes data needs a CSRF token and must come from the app's own origin.
- A strict Content-Security-Policy: no inline scripts, and scripts from CDNs are pinned with integrity hashes.
- Uploads are limited to known file types and served in a sandbox, so a file can't run scripts.
- An upload that won't fit the storage limit is refused before it's read, and each account can send two at a time, so uploads can't exhaust the server's memory.
- Live updates between tabs stop when the session ends (sign-out or a password change), and each account can keep 20 open.
- Every record and file belongs to one account, and every database query is limited to it.
- API keys are encrypted with AES-256-GCM. The browser only sends prompts; the server adds the key.
- The Other provider makes the server connect to the address you enter. Cloud metadata addresses (169.254.x.x, fe80::, Alibaba's 100.100.100.200, metadata.google.internal, in any spelling, including IPv4-mapped, NAT64 and IPv4-translated IPv6) are refused when the address is saved, and checked again on the address each connection actually uses, so a DNS server can't answer the check with one address and the connection with another. Redirects are refused. Its key is only ever sent to the address it was saved for.

## Design decisions

- **Local MCP bridge instead of a claude.ai connector.** The Claude plugin runs `mcp-remote` locally over stdio to `http://localhost:5178/mcp`. A claude.ai custom connector would require public HTTPS hosting and OAuth 2.1; the local bridge keeps the app on `127.0.0.1` and off the internet (see [docs/claude-integration.md](docs/claude-integration.md)).
- **AI changes are add-only, logged and undoable.** MCP write tools never delete data or overwrite file contents. Every change stores before and after snapshots, appears under **Account → AI apps**, and can be undone unless you edited the item since.
- **Hashed tokens kept out of config files.** MCP access tokens are stored in the database only as SHA-256 hashes (compared in constant time). The Claude plugin reads the raw token from `~/.config/study-manager/token` (`600` permissions) at startup, so tokens never sit in the repo or in config files.
- **File text wrapped in `<material>` tags.** Extracted text returned by MCP tools is wrapped in `<material>` tags (with closing tags escaped) and marked as course content rather than instructions, reducing prompt-injection risk from PDFs.
- **Per-task model routing on the server.** Every AI call sends a task name, and `server/models.js` picks the model and effort on the server, within your monthly spending cap. The browser cannot pick an arbitrary model.

## Development

```bash
npm run dev        # build, then run the server; it restarts when server code changes (run npm run build after changing src/ or legacy/)
npm run build      # build the study workspace (public/app.html, public/app.js) and the main interface (dist/)
npm run typecheck  # TypeScript check of the main interface
npm test           # tests against a mock AI API: free, and no real data touched
npm run backup     # consistent backup of library.db, assets/ and secret.key (safe while running)
npm run eval:timetable   # score the AI's timetable import against known answers (needs ANTHROPIC_API_KEY)
npm run eval:quiz        # score the AI's quizzes with a checklist and a grader model (needs ANTHROPIC_API_KEY)
```

### Evaluating the AI

The tests check that the AI plumbing works; they can't tell whether the AI's answers are any good. For that there's an evaluation of the timetable import in `evals/timetable/`: sixteen timetables with known answers. Eight are standard formats (an English table, a German list, US "MWF 9:05 AM" codes, an every-other-week lab, a timetable buried in an email, a document with no timetable, two screenshots). Eight are hard cases built around a trap: German "c.t./s.t." times, several tutorial groups when the student is in one, a faculty-wide table for many programmes, a room change that already took effect, a weekend block seminar, an Armenian timetable, a PDF whose extracted text comes out in the wrong order, and a tilted, blurry phone photo. Each one goes through the real app (the same prompt, the AI proxy, the JSON repair pass and the app's cleaning), and the result is scored:

- **Slot F1**: a class counts as found only if the course, weekday, start and end all match (to the minute)
- **Rooms** and **session types**, on the classes that were found
- **Invented courses**, and whether every-other-week classes are marked as such

```bash
ANTHROPIC_API_KEY=sk-ant-... npm run eval:timetable                                   # default model
ANTHROPIC_API_KEY=sk-ant-... npm run eval:timetable -- --model claude-haiku-5-5 --effort low
npm run eval:timetable -- --mock                                                    # no key: checks the harness
```

Results on 28 November 2026, in three rounds:

1. **First round** (one run per model): the only misses were the German c.t./s.t. convention ("10–12 c.t." means 10:15–11:45, "s.t." means on the hour). Haiku ignored c.t., and Opus applied it to an s.t. class too. One sentence explaining c.t./s.t. was added to the prompt; after that, every model read every class time correctly in two runs each.
2. **Room changes.** In those re-runs Sonnet and Haiku kept the old room in the "lecture moves to a new room from 16 November" case. An independent review pointed out they had got it right in the first round, so the c.t. sentence looked like the cause. A four-run A/B test on that case showed otherwise: Sonnet kept the old room in 4/4 runs with *and* without the c.t. sentence (its one correct first-round answer was luck), and Haiku got it right in 4/4 runs without and 3/4 with. So it was a real Sonnet weakness plus run-to-run noise, not a regression. The prompt never said what to do with announced changes; one sentence was added (use a change that has already taken effect, note later ones), and Sonnet then got it right in 4/4 runs.
3. **Final prompt, all 16 cases:**

| Model (effort) | Slot F1 | Rooms | Session types | Perfect cases | Cost per run | Time |
|---|---|---|---|---|---|---|
| Claude Opus 5.5 (high, the default) | 100% | 100% | 100% | 16/16 | $0.27 | 92 s |
| Claude Sonnet 5.5 (medium) | 100% | 100% | 100% | 16/16 | $0.09 | 42 s |
| Claude Haiku 5.5 (low) | 100% | 100% | 96.9% | 15/16 | $0.01 | 73 s |

Haiku's one miss labelled the German evening course "Course" instead of one of the session types the prompt allows. The lesson from round 2: single runs mislead, so prompt and model decisions here are made on repeated runs. On these results Sonnet matches Opus at a third of the cost; before switching the default, more cases from real files would help.

A run saves a report in `evals/timetable/results/`, so you can compare models and prompt changes. `--min-f1 0.9` makes it fail below a score, for use in CI.

#### Quiz: measuring a "profession card"

Each AI feature has a role, a "profession": the quiz is written by an exam setter, an explanation by a teaching assistant, the timetable import by a registrar's clerk. The quiz now has a **profession card** on the server (`server/prompts.js`), sent as the system prompt: the standards a good exam setter works to (exactly one defensible answer, wrong options that are real student mistakes, understanding over recall, no giveaway lengths, page references), and a self-check before answering. The browser's prompt is unchanged, so the comparison isolates the card.

`npm run eval:quiz` measures it on ten course excerpts in nine subjects and two languages (`evals/quiz/`): mechanical checks in code, plus a per-question checklist answered by a grader model. One run each with Claude Opus 5.5 (100 questions per run):

| | Without the card | With the card |
|---|---|---|
| Good questions (no flaw that matters) | 92% | **97%** |
| Marked answer is right | 100% | 100% |
| Tests understanding, not recall | 65% | **88%** |
| Plausible wrong options | 79% | **88%** |
| Explanations cite the page | 0% | **100%** |
| Right answer is the longest option | 35% | 30% |
| Cost of the ten quizzes | $0.56 | $1.33 |

The grader's notes show what changed. Without the card, many questions asked the student to recall a sentence from the slides, and some wrong options were obviously wrong ("negative edges make the graph undirected"). With it, most questions ask the student to apply an idea. The card more than doubles the cost, probably because of the self-check, which matters for choosing the model.

This is one run per version: a clear signal, not yet proof (a second round was cut short when the API account ran out of credit). The grader is from the same model family as the writer. Next steps: repeat the runs; add a rule against reusing the material's worked examples with the same numbers, which both versions still did; then give the tutor and the explanations their own cards and evaluations.

The main interface is React and TypeScript, built with Vite into `dist/`. The server only serves it, and its scripts, to someone who is signed in; it reads your data through the same API as the study workspace and updates when the workspace saves something.

| Part | Where |
|---|---|
| Main interface: Today, Courses, Schedule, Notes, Flashcards, search, account menu | `src/App.tsx`, `src/data.ts`, `src/index.css` |
| Study workspace colours and fonts in the new design | `public/redesign.css` |
| Server: routes, login, database, uploads | `server/index.js`, `server/auth.js`, `server/db.js` |
| AI proxy, providers and models per feature | `server/claude.js`, `server/providers.js`, `server/models.js` |
| SSRF and cloud-metadata guard for custom AI servers | `server/netguard.js` |
| MCP server: read/add tools, study views, change log and undo, uploads by path, download links | `server/mcp.js`, `server/study.js`, `server/edits.js`, `server/downloads.js` |
| Claude plugin and its setup | `claude-plugin/`, `scripts/connect-claude.mjs` (`npm run connect:claude`), `scripts/check-plugin.mjs`, `scripts/package-plugin.sh`, [docs/claude-integration.md](docs/claude-integration.md) |
| The study workspace (single page) | `legacy/library-studies.html` (the page) and `legacy/src/NN-area.js` (its script, split by area and joined back in name order by `scripts/legacy-source.mjs`) |
| Build step that turns it into `public/app.html`, `public/app.js` and `public/vendor/` | `scripts/build-client.mjs` |
| Live backup script (`VACUUM INTO` + `assets/` + `secret.key`) | `scripts/backup.mjs` |
| Bridge between the app and the server | `public/shim.js` |
| Timetable and study program import | `public/personal.js` |
| Account, Models, Usage, AI apps (MCP) and Connect an AI windows | `public/account.js` |
| Sign-in page | `public/login.html`, `public/login.js`, `public/login.css` |
| Tests | `test/` |
| AI evaluations (timetable import, quiz) | `evals/timetable/`, `evals/quiz/` |
| Profession cards (system prompts per AI feature) | `server/prompts.js` |

`public/app.html`, `public/app.js` and `public/vendor/` are generated by the build. Don't edit them; change the source or the build step instead.

To add an AI feature, add a task to `TASKS` in `server/models.js` and call it by that name from the app. The server, not the browser, decides which model runs.

The app began as a single-file claude.ai artifact. `npm run import -- you@example.com` loads an export of that artifact from `data/export/` into an account.

## License

MIT. See [LICENSE](LICENSE). Bundled libraries (PDF.js, KaTeX) keep their own licenses.
