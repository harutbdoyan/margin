# Timetable import evaluation

Scores how well the AI turns a timetable (text or screenshot) into the app's weekly schedule. Cases marked `"hard": true` are built around a trap (c.t. times, tutorial groups, a programme filter, a room change, a block seminar, Armenian, scrambled PDF text, a phone photo) and are reported separately.

- `cases.json`: the cases, each with its input and the expected courses and classes. Times are hours with decimals (10.25 = 10:15); `day` is 0 = Sunday … 6 = Saturday; `what` lists the session types that count as right.
- `images/`: screenshot cases, made from the `.html` next to each image.
- `score.mjs`: the scoring (pure functions, unit-tested in `test/eval-timetable.test.mjs`).
- `run.mjs`: starts the app on a throwaway data folder and sends every case through the real `/api/claude` route with the prompt and cleaning from `public/personal.js`, so the evaluation always tests what users get.
- `results/`: one JSON report per run.

```bash
ANTHROPIC_API_KEY=sk-ant-... npm run eval:timetable
npm run eval:timetable -- --model claude-sonnet-5-5 --effort medium --only us-ampm,biweekly
npm run eval:timetable -- --mock    # a stand-in AI that returns the expected answers: should score 100%
```

To add a case, append it to `cases.json`. Good cases are formats that went wrong for real users.
