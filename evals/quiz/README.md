# Quiz evaluation

Scores the quizzes the AI writes from course material, with and without the quiz's profession card (`server/prompts.js`).

- `cases.json`: ten short course excerpts written for this evaluation (linear algebra, algorithms, databases, machine learning, analysis in German, thermodynamics, statistics, operating systems, microeconomics, calculus), each split into pages and with its main topics listed.
- `run.mjs`: starts the app on a throwaway data folder and asks it for a quiz on each case through the real `/api/claude` route. The prompt is built from the study workspace's own quiz prompt in `legacy/library-studies.html`, so the evaluation tests what users get. `--no-card` runs the server with `PROMPT_CARDS=off`.
- `score.mjs`: mechanical checks in code (format, "all/none of the above", where the right answer sits, whether it's the longest option, page references) and a per-question checklist answered by a grader model (Claude Opus 5.5, called directly): is the marked answer right, is it the only right one, can it be answered from the material, does it test understanding, how many wrong options are plausible, is the explanation right, and which main topics are covered. A question is **good** if it has no flaw that matters: right key, single answer, grounded, at least two plausible wrong options, correct format.
- `results/`: one JSON report per run, with every quiz and every verdict.

```bash
ANTHROPIC_API_KEY=sk-ant-... npm run eval:quiz              # with the card, as the app runs
ANTHROPIC_API_KEY=sk-ant-... npm run eval:quiz -- --no-card # without it
npm run eval:quiz -- --mock                                  # a stand-in AI and grader: checks the harness for free
```

A run with Opus costs about $1–2 (the quizzes plus the grading). The grader is from the same model family as the quiz writer, which can make it lenient towards its own style; the per-question notes in the reports are there so a person can check its judgement.
