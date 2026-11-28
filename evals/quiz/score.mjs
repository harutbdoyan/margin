// Scoring for the quiz evaluation.
// 1. Mechanical checks, in code: the format, banned options, where the right answer sits, giveaway lengths, page references.
// 2. A checklist a grader model answers for every question (see judgePrompt): is the marked answer right, is it the
//    only right one, can it be answered from the material, does it test understanding, are the wrong options
//    plausible, is the explanation right. Plus which of the material's main topics the quiz covers.

const BANNED = /\b(all|none) of the above\b|\balle (oben )?genannten\b|\bkeine der (oben )?genannten\b/i;
const PAGE_REF = /\b(p\.|pp\.|page|seite|s\.)\s*\d|\[page \d/i;

export function mechanical(quiz) {
  const qs = Array.isArray(quiz?.questions) ? quiz.questions : [];
  const per = qs.map(q => {
    const opts = Array.isArray(q?.options) ? q.options.map(o => String(o ?? "").trim()) : [];
    const a = q?.answer;
    const formatOk = typeof q?.question === "string" && q.question.trim() && opts.length === 4 && opts.every(Boolean) &&
      new Set(opts.map(o => o.toLowerCase())).size === 4 && Number.isInteger(a) && a >= 0 && a <= 3 && typeof q?.explanation === "string" && q.explanation.trim().length > 0;
    const lens = opts.map(o => o.length);
    const longest = !!formatOk && lens[a] > Math.max(...lens.filter((_, i) => i !== a)); // the right answer gives itself away by length
    return { formatOk: !!formatOk, banned: opts.some(o => BANNED.test(o)), longest, pageRef: PAGE_REF.test(String(q?.explanation || "")), answer: formatOk ? a : null };
  });
  const positions = [0, 1, 2, 3].map(i => per.filter(p => p.answer === i).length);
  return { count: qs.length, per, positions, maxPositionShare: qs.length ? Math.max(...positions) / qs.length : 0 };
}

export const JUDGE_SYSTEM = "You are a strict, careful examiner who reviews multiple-choice quizzes written for university students. Reply with a single JSON object only.";

export function judgePrompt(material, topics, quiz) {
  return `Review this multiple-choice quiz against the course material it was written from.

MATERIAL (with [page N] markers):
"""
${material}
"""

MAIN TOPICS OF THE MATERIAL: ${topics.map(t => JSON.stringify(t)).join(", ")}

QUIZ (answer = index 0-3 of the option marked correct):
${JSON.stringify(quiz.questions.map((q, i) => ({ i, question: q.question, options: q.options, answer: q.answer, explanation: q.explanation })), null, 1)}

For each question, judge strictly, working out any calculation yourself:
- correct_key: the option marked as the answer is actually correct.
- single_answer: no other option is also correct or defensible.
- grounded: a student can answer it from the material alone (standard prerequisite knowledge is fine; facts the material doesn't contain are not).
- understanding: it tests understanding or application, not trivial recall of a word or number.
- plausible_distractors: how many of the three wrong options reflect a mistake a real student could make (0-3). Joke options, "all/none of the above" and options that are obviously wrong count as not plausible.
- explanation_ok: the explanation is correct and explains why the answer is right.
Then list which of the main topics the quiz covers with at least one question.

Return: {"questions": [{"i": 0, "correct_key": true, "single_answer": true, "grounded": true, "understanding": true, "plausible_distractors": 3, "explanation_ok": true, "problem": "" or a short note}], "topics_covered": [topics from the list above, copied exactly]}`;
}

export function scoreQuiz(quiz, verdict, topics) {
  const m = mechanical(quiz);
  const vs = Array.isArray(verdict?.questions) ? verdict.questions : [];
  const v = i => vs.find(x => x && x.i === i) || {};
  const n = m.count || 1;
  const share = f => m.per.filter((_, i) => f(i)).length / n;
  const good = i => m.per[i].formatOk && !m.per[i].banned && v(i).correct_key === true && v(i).single_answer === true && v(i).grounded === true && (v(i).plausible_distractors ?? 0) >= 2;
  const covered = (verdict?.topics_covered || []).filter(t => topics.includes(t));
  return {
    questions: m.count,
    good: share(good),                                             // the headline: questions with no flaw that matters
    correctKey: share(i => v(i).correct_key === true),
    singleAnswer: share(i => v(i).single_answer === true),
    grounded: share(i => v(i).grounded === true),
    understanding: share(i => v(i).understanding === true),
    distractors: m.per.reduce((s, _, i) => s + (Number(v(i).plausible_distractors) || 0), 0) / (3 * n),
    explanation: share(i => v(i).explanation_ok === true),
    pageRef: share(i => m.per[i].pageRef),
    lengthGiveaway: share(i => m.per[i].longest),
    formatErrors: m.per.filter(p => !p.formatOk).length,
    banned: m.per.filter(p => p.banned).length,
    maxPositionShare: m.maxPositionShare,
    coverage: topics.length ? new Set(covered).size / topics.length : 1,
    problems: vs.filter(x => x && x.problem).map(x => `Q${x.i + 1}: ${x.problem}`)
  };
}

const KEYS = ["good", "correctKey", "singleAnswer", "grounded", "understanding", "distractors", "explanation", "pageRef", "lengthGiveaway", "maxPositionShare", "coverage"];
export function summarize(results) {
  const ok = results.filter(r => r.score);
  const out = { cases: results.length, errors: results.length - ok.length };
  for (const k of KEYS) out[k] = ok.length ? ok.reduce((s, r) => s + r.score[k], 0) / ok.length : null;
  out.formatErrors = ok.reduce((s, r) => s + r.score.formatErrors, 0);
  out.banned = ok.reduce((s, r) => s + r.score.banned, 0);
  out.costUSD = results.reduce((s, r) => s + (r.cost || 0), 0);
  out.judgeUSD = results.reduce((s, r) => s + (r.judgeCost || 0), 0);
  return out;
}
