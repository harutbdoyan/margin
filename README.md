# Study Manager

A study workspace for university students: courses, readings, notes, flashcards, a weekly schedule and focus sessions, in one calm place.

> **This version runs in the browser only.** There is no sign-in, no AI and no syncing between devices yet. It starts with sample courses, and anything you add in the study workspace is saved in your browser's storage. The previous version, with accounts, a server and AI features, is kept on the [`old-version`](../../tree/old-version) branch.

## Features

- **Overview:** your courses, today's plan, a weekly goal and recent notes
- **My courses:** university and self-paced courses with their materials
- **Schedule:** a weekly timetable
- **My notes** and **Flashcards** with a quick review
- **Focus sessions:** a 25-minute timer that keeps running while you move around
- **Search** across your courses (⌘K / Ctrl K)
- **Study workspace:** the full reader for slides and exercise sheets, with zoom, an outline, split view, marks (**Unclear**, **Learn**, **Exam**), notes, a highlighter and a pen

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/harutbdoyan/studies-manager.git
cd studies-manager
npm install
npm run dev
```

Then open http://localhost:5178. Set `PORT` to use another port.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the development server with hot reload |
| `npm run build` | Builds the app into `dist/` |
| `npm run preview` | Serves the built app from `dist/` |

## How it's built

React 19, TypeScript and Tailwind CSS 4, built with Vite.

| Part | Where |
|---|---|
| Main interface (Overview, Courses, Schedule, Notes, Flashcards, search, dialogs) | `src/App.tsx` |
| Sample courses, notes and flashcards | `src/study-data.ts` |
| Styles | `src/index.css` |
| Study workspace (reader, marks, timetable and program pages), shown inside the main interface | `public/app.html`, `public/app.js` |
| Styles that match the study workspace to the main interface | `public/redesign.css` |
| Passes the sample courses to the study workspace | `public/preview-bridge.js` |

The study workspace opens at `/app.html` with optional `section`, `course`, `document` and `action` (`add`, `schedule`) parameters, so the main interface can link straight to a course, a reading or the Add course dialog.

## Your data

Everything you add is stored in this browser (local storage and IndexedDB) on this computer. It isn't backed up, and clearing the site's data in your browser deletes it.

## Using the previous version

```bash
git checkout old-version
npm install
npm start
```

Its README explains its setup: sign-in, connecting an AI provider, and running it on a server. Your data from it lives in the `data/` folder, which is never committed.

## Known limitations

- No sign-in, AI or sync (see the note at the top).
- Adding or replacing a timetable or study program in the study workspace needs the previous version's server, so it doesn't work yet.
- The dates, hours and weekly goal on the Overview and Schedule pages are sample values.
