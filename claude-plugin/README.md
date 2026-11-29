# Study Manager plugin

Connects Claude to your locally hosted Study Manager app (http://localhost:5178/mcp) and adds five skills.

| Skill | What it does |
|---|---|
| course-files | Pull slides/sheets/notes into the chat; upload files into a course (checks for duplicates) |
| course-sections | Suggests a section for lectures in "Not in a part" (an existing one, or a new one), and sets it only after you approve |
| quiz-me | Runs due flashcards one by one, records grades; explains "unclear" marks |
| exam-prep | Exam-style practice problems + worked solutions as a PDF, weighted by your exam marks |
| explain-lecture | Explains lecture pages in structured LaTeX; searches across course material |

## Setup

1. Save your Study Manager token (the `smt_…` value, without "Bearer") in a file on your Mac. From the app's folder, `npm run connect:claude -- you@example.com` does this (and step 2) for you; by hand:

   ```
   mkdir -p ~/.config/study-manager
   printf '%s' 'smt_YOUR_TOKEN' > ~/.config/study-manager/token
   chmod 600 ~/.config/study-manager/token
   ```

   The plugin reads it from there, so the token is never stored in the plugin files.
   After you rotate the token in the app, update this file and restart Claude.

2. Remove the old `my-server` / `study-manager` entry from `claude_desktop_config.json` (Settings → Developer → Edit config), so the connection isn't defined twice.

3. Keep Study Manager running and restart the Claude desktop app (Cmd+Q, reopen).

Requires Node.js (`npx`) on the Mac. The plugin starts `mcp-remote` as a local bridge to the app.

If it doesn't connect, run `npm run connect:claude -- --check` in the app's folder. More: [docs/claude-integration.md](../docs/claude-integration.md).
