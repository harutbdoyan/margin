// The quiz evaluation (evals/quiz): the mechanical checks and the grading arithmetic catch flawed questions,
// and the whole harness runs end to end against a stand-in AI and grader.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mechanical, scoreQuiz, summarize } from "../evals/quiz/score.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const q = (over = {}) => ({ question: "Q?", options: ["alpha", "beta", "gamma", "delta"], answer: 1, explanation: "Because (p. 2).", ...over });

test("quiz eval: mechanical checks catch format errors, duplicate/banned options and giveaway lengths", () => {
  const m = mechanical({ questions: [
    q(),
    q({ options: ["a", "b", "c"] }),                                                  // three options
    q({ options: ["one", "two", "three", "All of the above"], answer: 3 }),           // banned (EN)
    q({ options: ["x", "the much longer and suspiciously precise answer", "y", "z"], answer: 1 }), // longest
    q({ answer: 7 }),                                                                 // bad index
    q({ options: ["eins", "zwei", "Alle oben genannten", "vier"], answer: 2 }),       // banned (DE)
    q({ options: ["Alpha", "alpha", "gamma", "delta"], answer: 0 })                   // duplicate options
  ] });
  assert.deepEqual(m.per.map(p => p.formatOk), [true, false, true, true, false, true, false]);
  assert.equal(m.per[2].banned, true);
  assert.equal(m.per[5].banned, true);
  assert.equal(m.per[3].longest, true); assert.equal(m.per[0].longest, false);
  assert.equal(m.per[0].pageRef, true);
});

test("quiz eval: a question is only 'good' when the grader finds no flaw that matters", () => {
  const quiz = { questions: [q(), q(), q(), q()] };
  const verdict = { questions: [
    { i: 0, correct_key: true, single_answer: true, grounded: true, understanding: true, plausible_distractors: 3, explanation_ok: true },
    { i: 1, correct_key: false, single_answer: true, grounded: true, understanding: true, plausible_distractors: 3, explanation_ok: true, problem: "wrong key" },
    { i: 2, correct_key: true, single_answer: false, grounded: true, understanding: true, plausible_distractors: 2, explanation_ok: true },
    { i: 3, correct_key: true, single_answer: true, grounded: true, understanding: false, plausible_distractors: 1, explanation_ok: false }
  ], topics_covered: ["a", "not a listed topic"] };
  const s = scoreQuiz(quiz, verdict, ["a", "b"]);
  assert.equal(s.good, 0.25); assert.equal(s.correctKey, 0.75); assert.equal(s.singleAnswer, 0.75);
  assert.equal(s.distractors, 9 / 12); assert.equal(s.coverage, 0.5);
  assert.deepEqual(s.problems, ["Q2: wrong key"]);
});

test("quiz eval: summarize averages scored cases, totals errors and costs", () => {
  const mk = (good, fmt, ban) => ({
    good, correctKey: 1, singleAnswer: 1, grounded: 1, understanding: good,
    distractors: 1, explanation: 1, pageRef: 1, lengthGiveaway: 0, maxPositionShare: 0.25,
    coverage: 1, formatErrors: fmt, banned: ban
  });
  const s = summarize([
    { score: mk(1, 0, 0), cost: 0.1, judgeCost: 0.05 },
    { score: mk(0.5, 1, 2), cost: 0.2, judgeCost: 0.15 },
    { error: "timeout", cost: 0.01, judgeCost: 0 }
  ]);
  assert.equal(s.cases, 3);
  assert.equal(s.errors, 1);
  assert.equal(s.good, 0.75);
  assert.equal(s.formatErrors, 1);
  assert.equal(s.banned, 2);
  assert.ok(Math.abs(s.costUSD - 0.31) < 1e-9);
  assert.ok(Math.abs(s.judgeUSD - 0.2) < 1e-9);
  assert.equal(summarize([{ error: "boom" }]).good, null);
});

test("quiz eval: the harness runs end to end with and without the profession card", () => {
  const out = execFileSync(process.execPath, ["evals/quiz/run.mjs", "--mock"], { cwd: root, encoding: "utf8", env: { ...process.env, ANTHROPIC_API_KEY: "" } });
  assert.match(out, /10 quizzes · with card · mock/);
  assert.match(out, /good questions 100%/);
  const noCard = execFileSync(process.execPath, ["evals/quiz/run.mjs", "--mock", "--no-card"], { cwd: root, encoding: "utf8", env: { ...process.env, ANTHROPIC_API_KEY: "" } });
  assert.match(noCard, /10 quizzes · no card · mock/);
  assert.match(noCard, /good questions 100%/);
});
