// The timetable evaluation (evals/timetable): the scorer catches each kind of mistake, and the whole harness
// runs end to end against a stand-in AI that answers with the expected timetables (so it must score 100%).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scoreCase, sameName, sameRoom } from "../evals/timetable/score.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const expected = {
  courses: ["Linear Algebra", "Database Systems"],
  slots: [
    { course: "Linear Algebra", day: 1, s: 8, e: 10, room: "MI HS 1", what: ["Lecture"] },
    { course: "Linear Algebra", day: 3, s: 10.25, e: 11.75, room: "00.08.038", what: ["Tutorial", "Exercise session"] },
    { course: "Database Systems", day: 4, s: 14, e: 17, room: "Lab 2", what: ["Practical"], notWeekly: true }
  ]
};
const answer = slots => ({ courses: { la: { name: "Linear Algebra" }, db: { name: "Database Systems (DBS)" } }, slots });

test("timetable eval: a perfect answer scores 100%", () => {
  const s = scoreCase(expected, answer([
    { c: "la", day: 1, s: 8, e: 10, room: "MI HS 1 (Main building)", what: "Lecture" },
    { c: "la", day: 3, s: 10.25, e: 11.75, room: "00.08.038", what: "Exercise session" },
    { c: "db", day: 4, s: 14, e: 17, room: "Lab 2", what: "Practical", only: "Every 2 weeks" }
  ]));
  assert.equal(s.f1, 1); assert.equal(s.room, 1); assert.equal(s.what, 1); assert.equal(s.notWeekly, true);
  assert.deepEqual(s.invented, []);
});

test("timetable eval: wrong times, extra slots, rooms, types and invented courses are all caught", () => {
  const s = scoreCase(expected, {
    courses: { la: { name: "Linear Algebra" }, db: { name: "Database Systems" }, x: { name: "Office hours" } },
    slots: [
      { c: "la", day: 1, s: 8, e: 10, room: "HS 2", what: "Lecture" },              // wrong room
      { c: "la", day: 3, s: 10, e: 11.75, room: "00.08.038", what: "Tutorial" },    // 10:00 instead of 10:15
      { c: "db", day: 4, s: 14, e: 17, room: "Lab 2", what: "Lecture" },            // wrong type, not marked every-other-week
      { c: "x", day: 1, s: 15, e: 16, room: "", what: "Seminar" }                   // not a class
    ]
  });
  assert.equal(s.counts.found, 2); assert.equal(s.recall, 2 / 3); assert.equal(s.precision, 2 / 4);
  assert.equal(s.room, 1 / 2); assert.equal(s.what, 1 / 2); assert.equal(s.notWeekly, false);
  assert.deepEqual(s.invented, ["Office hours"]);
  assert.equal(s.missed.length, 1); assert.equal(s.extra.length, 2);
});

test("timetable eval: an empty timetable is right only when nothing was expected", () => {
  assert.equal(scoreCase({ courses: [], slots: [] }, { courses: {}, slots: [] }).f1, 1);
  assert.equal(scoreCase({ courses: [], slots: [] }, answer([{ c: "la", day: 1, s: 8, e: 10, room: "", what: "Lecture" }])).f1, 0);
  assert.equal(scoreCase(expected, { courses: {}, slots: [] }).f1, 0);
});

test("timetable eval: course names and rooms match loosely, but not too loosely", () => {
  assert.ok(sameName("Mathematik für Informatiker", "Mathematik fur Informatiker"));
  assert.ok(sameName("Analysis I", "Analysis I (Vorlesung)"));
  assert.ok(!sameName("Linear Algebra", "Database Systems"));
  assert.ok(sameRoom("H 12", "Hörsaal H 12 (Hauptgebäude)"));
  assert.ok(!sameRoom("H 12", "H 15"));
});

test("timetable eval: the harness runs end to end against a stand-in AI and scores 100%", () => {
  const out = execFileSync(process.execPath, ["evals/timetable/run.mjs", "--mock", "--min-f1", "1"], { cwd: root, encoding: "utf8", env: { ...process.env, ANTHROPIC_API_KEY: "" } });
  assert.match(out, /16 cases, 16 perfect · slot F1 100\.0%/);
});

test("timetable eval: names and rooms in other scripts are compared, not dropped", () => {
  assert.ok(sameName("Մաթեմատիկական անալիզ", "Մաթեմատիկական անալիզ (դասախոսություն)"));
  assert.ok(!sameName("Մաթեմատիկական անալիզ", "Անգլերեն"));
  assert.ok(sameRoom("304", "304 լսարան"));
});

test("timetable eval: a case with a wrong session type is not counted as perfect", async () => {
  const { isPerfect } = await import("../evals/timetable/score.mjs");
  const ok = scoreCase(expected, answer([
    { c: "la", day: 1, s: 8, e: 10, room: "MI HS 1", what: "Lecture" },
    { c: "la", day: 3, s: 10.25, e: 11.75, room: "00.08.038", what: "Course" },
    { c: "db", day: 4, s: 14, e: 17, room: "Lab 2", what: "Practical", only: "Every 2 weeks" }
  ]));
  assert.equal(ok.f1, 1);
  assert.equal(isPerfect({ score: ok }), false);
});
