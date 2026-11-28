// The quiz evaluation (evals/quiz): the mechanical checks and the grading arithmetic catch flawed questions,
// and the whole harness runs end to end against a stand-in AI and grader.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mechanical, scoreQuiz } from "../evals/quiz/score.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const q = (over = {}) => ({ question: "Q?", options: ["alpha", "beta", "gamma", "delta"], answer: 1, explanation: "Because (p. 2).", ...over });

test("quiz eval: mechanical checks catch format errors, banned options and giveaway lengths", () => {
  const m = mechanical({ questions: [
    q(),
    q({ options: ["a", "b", "c"] }),                                                  // three options
    q({ options: ["one", "two", "three", "All of the above"], answer: 3 }),           // banned
    q({ options: ["x", "the much longer and suspiciously precise answer", "y", "z"], answer: 1 }), // longest
    q({ answer: 7 })                                                                  // bad index
  ] });
  assert.deepEqual(m.per.map(p => p.formatOk), [true, false, true, true, false]);
  assert.equal(m.per[2].banned, true);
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

test("quiz eval: the harness runs end to end against a stand-in AI and grader", () => {
  const out = execFileSync(process.execPath, ["evals/quiz/run.mjs", "--mock"], { cwd: root, encoding: "utf8", env: { ...process.env, ANTHROPIC_API_KEY: "" } });
  assert.match(out, /10 quizzes · with card · mock/);
  assert.match(out, /good questions 100%/);
});
