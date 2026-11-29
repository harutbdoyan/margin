# Study Manager in Claude

Study Manager runs on your own computer and keeps your courses, PDFs, marks and flashcards there. Its MCP server (`/mcp`) lets Claude use them: pull a lecture PDF into a chat, quiz you on your due flashcards, explain a slide page, or add a file to a course. This page explains how the connection works, how to set it up, and what to do when it doesn't connect.

<!-- TODO: add docs/screenshots/claude-pull-file.gif: "pull my Numerics lecture 10 slides" → the PDF appears in the chat → "quiz me on it" -->
> Screenshot placeholder: a lecture PDF being pulled into a Claude chat.

## How it connects

```
Claude cloud session ──► Claude desktop app ──► mcp-remote (local stdio bridge) ──► http://localhost:5178/mcp ──► Study Manager
(linked to your Mac)      (on your Mac)          reads ~/.config/study-manager/token   Bearer smt_… token          (SQLite + your PDFs)
```

- The **Claude desktop app** starts the plugin's MCP server as a local process. That process is [`mcp-remote`](https://www.npmjs.com/package/mcp-remote): it speaks MCP over stdio to Claude and over HTTP to the app.
- The plugin's [`.mcp.json`](../claude-plugin/.mcp.json) runs it through `sh -c` and reads the token from `~/.config/study-manager/token` each time it starts, so the token never sits in the plugin or in a config file:
  ```json
  { "mcpServers": { "study-manager": { "command": "sh", "args": ["-c",
    "exec npx -y mcp-remote http://localhost:5178/mcp --header \"Authorization:Bearer $(cat \"$HOME/.config/study-manager/token\")\""] } } }
  ```
- **Claude cloud sessions** linked to your Mac reach the tools through the desktop app. Nothing on your Mac is opened to the internet: the app keeps listening on `127.0.0.1` only.
- The app checks the token on every request (it stores only a SHA-256 hash, compared in constant time) and gives the token's access level: **Read only** (list, search, read pages, `get_file`, download links, timetable, marks, due flashcards) or **Read and add** (also reviews, notes, flashcards, courses, uploads, renames and undo). Every change is logged and can be undone under **Account → AI apps**.

## Setup

1. With the app running, write a token to the file the plugin reads:
   ```bash
   npm run connect:claude -- you@example.com        # --read for a read-only token
   ```
   This creates `~/.config/study-manager/token` (folder `700`, file `600`) holding only the raw `smt_…` value: no `Bearer`, no trailing newline. To do it by hand, create a token under **Account → AI apps**, which shows the exact command.
2. Install the plugin: `npm run package:plugin`, then open `study-manager.plugin` with the Claude desktop app. The plugin source is in [`claude-plugin/`](../claude-plugin).
3. Make sure the server isn't also defined in `claude_desktop_config.json` (Settings → Developer → Edit config). Step 1 removes older entries such as `my-server` and keeps the old file as `.bak`.
4. Quit Claude completely (Cmd+Q) and reopen it.

Check everything at once:

```bash
npm run connect:claude -- --check
```

For Claude Code, add `--claude-code` to step 1: it registers the same bridge (reading the same file) for all your projects.

## The plugin

| Skill | What it does |
| --- | --- |
| `course-files` | Pulls slides, exercise sheets and notes into the chat with `get_file` (download links for files over 10 MB); uploads files into a course (the app refuses an exact duplicate and warns about the same kind and number); offers `update_item` for placeholder titles; reports which section an upload went into |
| `course-sections` | Suggests a section for each lecture in "No section yet" (an existing one, or a new one marked as new), shows them in one table, and sets only the ones you approve with `update_item` |
| `quiz-me` | Goes through due flashcards one at a time and records each grade with `record_review`; explains passages you marked as unclear |
| `exam-prep` | Writes exam-style problems with worked solutions as a PDF, weighted towards passages you marked for the exam |
| `explain-lecture` | Explains slide pages in a structured way with LaTeX, finds where a topic was covered with `search_materials`, and cites every claim (course · kind number “title”, page) with a Sources list |

`npm run check:plugin` (also run in CI) checks the plugin before it's packaged: every skill's `name` matches its folder, descriptions have no `<` or `>`, the JSON files are valid, and no file contains a token.

## Searching a course, with citations

`search_materials` searches one course or all of them and returns the best pages with a snippet and a citation such as `Numerics · Slides 10 “Newton Interpolation” (Interpolation), p. 12`.

- **Ranking:** BM25 over the searched pages, so a word that's rare in the course counts for more than one that's on every slide. Long words also match their other forms ("interpolating" finds "interpolation"). The exact phrase, words in a slide's first line, and words in the file's title or section rank higher.
- **Spread:** at most 2 pages per file by default (`per_file`), so an answer draws on the whole course instead of one deck.
- **Filters:** `course_id`, `section` (e.g. "Interpolation") and `kind` (e.g. only exercise sheets).
- **Measured:** [`evals/retrieval`](../evals/retrieval) has 21 queries with known right pages and runs with `npm test`. The old ranking found the right page first in 86% of them (MRR 0.88). The new one finds it first in all 21 and cites it correctly.

## Checking the connection

Ask Claude "are you connected to Study Manager?". It calls `whoami`, which answers with the account, the token's name, its access level (Read only, or Read and add), how many changes are left this hour, and whether uploads by path work. That's the quickest check when a tool fails.

## Local bridge or claude.ai custom connector?

| | Local bridge (this setup) | claude.ai custom connector |
| --- | --- | --- |
| Who connects to the app | `mcp-remote` on your Mac | Anthropic's servers, over the internet |
| Address the app needs | `http://localhost:5178` | A public `https://` address |
| Sign-in | A personal access token in a file | OAuth 2.1 (authorization server, PKCE, dynamic client registration) |
| Works in | Claude desktop app, and cloud sessions linked to your Mac | claude.ai on any device, mobile apps |
| Your files | Never leave your Mac except what you pull into a chat | The app must be hosted where Anthropic can reach it |
| Uploading a file by its path | Yes | No (the server isn't your computer) |

The local bridge needs neither a public address nor OAuth and keeps the app off the internet. That's why it's the only supported way (see [Local only, by design](#local-only-by-design)).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Installing the plugin fails with "description cannot contain XML tags" | A skill's frontmatter `description` contains `<` or `>` (e.g. `<course>`, `<n>`). Write "COURSE" or "the course" instead. `npm run check:plugin` catches this. |
| The server shows "Connection closed" | The token is missing or wrong. `mcp-remote` then falls back to an OAuth sign-in the app doesn't offer, and gives up. Fix the token file (`npm run connect:claude -- --check`), then restart Claude. |
| A `~/.mcp-auth` folder appeared | Left behind by that OAuth attempt. Safe to delete: `rm -rf ~/.mcp-auth`. |
| Tools appear twice, or the server conflicts with itself | The server is defined both in `claude_desktop_config.json` and by the plugin. Remove the config entry (step 3) and restart Claude. |
| It stopped working after you changed the token or your password | A password change revokes all tokens. Write the new token to `~/.config/study-manager/token` (or run `npm run connect:claude -- you@example.com --new`), then restart Claude with Cmd+Q; closing the window isn't enough. |
| "Token isn't valid" although it's the right value | The file starts with `Bearer` or ends with a newline. Keep only the `smt_…` value and write it with `printf '%s'`, not `echo`. |
| A tool fails, or Claude can't change anything | Ask Claude to call `whoami`. A **Read only** token can't change anything: switch it to **Read and add** under **Account → AI apps**. After 60 changes in an hour (`MCP_WRITE_LIMIT`), changes wait until the hour is over. |
| No tools at all | Study Manager isn't running (`npm start`), or `npx` isn't on the PATH Claude starts with (install Node.js 22+). |
| A claude.ai custom connector can't reach `localhost` | Expected: connectors are reached from Anthropic's servers. Use the plugin in the desktop app. |

## Local only, by design

Study Manager isn't meant to be hosted on the web. It listens on `127.0.0.1` (it warns at startup if `HOST` is set to anything else), and Claude reaches it only through the local bridge above, so your files and the app never face the internet. A claude.ai custom connector would need public HTTPS hosting and an OAuth sign-in, and isn't planned.
