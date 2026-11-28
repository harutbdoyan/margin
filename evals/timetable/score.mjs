// Scores one timetable the AI read (after the app's own cleaning) against the expected one.
// A slot counts as found when course, weekday, start and end all match (times within one minute).
// Room and session type are scored separately, on the slots that were found.

const MINUTE = 1 / 60 + 1e-6;
// letters and digits in any script (Armenian, Cyrillic, …); accents dropped, so "für" matches "fur"
const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const tokens = s => new Set(norm(s).split(" ").filter(Boolean));

// Same course if the names are equal, one contains the other, or most of their words are shared
export function sameName(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const A = tokens(a), B = tokens(b);
  const shared = [...A].filter(t => B.has(t)).length;
  return shared / Math.max(A.size, B.size) >= 0.6;
}

// The expected room is found if its words all appear in the AI's room (the AI may add the building)
export function sameRoom(expected, got) {
  const want = [...tokens(expected)], have = tokens(got);
  return want.length > 0 && want.every(t => have.has(t));
}

// got: the cleaned schedule ({ courses: { key: { name } }, slots: [{ c, day, s, e, room, what, only?, dates? }] })
export function scoreCase(expected, got) {
  const courses = got?.courses || {}, slots = got?.slots || [];
  // Which expected course each of the AI's course keys stands for
  const courseOf = {};
  for (const [k, c] of Object.entries(courses)) courseOf[k] = expected.courses.find(n => sameName(n, c.name)) || null;
  const invented = Object.entries(courses).filter(([k]) => !courseOf[k]).map(([, c]) => c.name);
  const missedCourses = expected.courses.filter(n => !Object.values(courseOf).includes(n));

  const used = new Set(), found = [], missed = [];
  for (const want of expected.slots) {
    const i = slots.findIndex((sl, j) => !used.has(j) && courseOf[sl.c] === want.course && sl.day === want.day &&
      Math.abs(sl.s - want.s) <= MINUTE && Math.abs(sl.e - want.e) <= MINUTE);
    if (i < 0) { missed.push(want); continue; }
    used.add(i);
    const sl = slots[i];
    found.push({
      want, got: sl,
      room: sameRoom(want.room, sl.room),
      what: !want.what || want.what.includes(sl.what),
      weekly: !want.notWeekly || !!(sl.only || (sl.dates && sl.dates.length))
    });
  }
  const extra = slots.filter((_, j) => !used.has(j));
  const precision = slots.length ? found.length / slots.length : expected.slots.length ? 0 : 1;
  const recall = expected.slots.length ? found.length / expected.slots.length : slots.length ? 0 : 1;
  const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
  const rate = k => found.length ? found.filter(f => f[k]).length / found.length : null;
  return {
    precision, recall, f1,
    room: rate("room"), what: rate("what"),
    notWeekly: found.some(f => f.want.notWeekly) ? found.filter(f => f.want.notWeekly).every(f => f.weekly) : null,
    counts: { expected: expected.slots.length, got: slots.length, found: found.length },
    invented, missedCourses,
    missed: missed.map(w => `${w.course} day ${w.day} ${w.s}-${w.e}`),
    extra: extra.map(sl => `${courses[sl.c]?.name || sl.c} day ${sl.day} ${sl.s}-${sl.e}`),
    wrongRoom: found.filter(f => !f.room).map(f => `${f.want.course}: expected "${f.want.room}", got "${f.got.room}"`),
    wrongType: found.filter(f => !f.what).map(f => `${f.want.course}: expected ${f.want.what.join(" or ")}, got "${f.got.what}"`)
  };
}

// A case is perfect only if every class, room, session type and every-other-week mark is right
export const isPerfect = r => !r.error && r.score.f1 === 1 && r.score.room !== 0 && (r.score.room ?? 1) === 1 &&
  (r.score.what ?? 1) === 1 && r.score.notWeekly !== false && r.score.invented.length === 0;

// Totals over all cases, and separately over the standard and the hard cases
export function summarize(results) {
  const all = totals(results);
  const std = results.filter(r => !r.hard), hard = results.filter(r => r.hard);
  return { ...all, ...(std.length && hard.length ? { standard: totals(std), hard: totals(hard) } : {}) };
}

// Slot scores are pooled (micro-averaged), so bigger timetables weigh more
function totals(results) {
  const sum = k => results.reduce((n, r) => n + r.score.counts[k], 0);
  const exp = sum("expected"), got = sum("got"), found = sum("found");
  const precision = got ? found / got : 1, recall = exp ? found / exp : 1;
  const pooled = k => {
    const xs = results.flatMap(r => r.score.counts.found ? [[r.score[k], r.score.counts.found]] : []);
    const n = xs.reduce((a, [, w]) => a + w, 0);
    return n ? xs.reduce((a, [v, w]) => a + v * w, 0) / n : null;
  };
  return {
    cases: results.length,
    perfect: results.filter(r => isPerfect(r)).length,
    notWeekly: (() => { const xs = results.map(r => r.score.notWeekly).filter(v => v != null); return xs.length ? xs.filter(Boolean).length / xs.length : null; })(),
    precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0,
    room: pooled("room"), what: pooled("what"),
    invented: results.reduce((n, r) => n + r.score.invented.length, 0),
    errors: results.filter(r => r.error).length,
    costUSD: results.reduce((n, r) => n + (r.cost || 0), 0),
    seconds: results.reduce((n, r) => n + (r.ms || 0), 0) / 1000
  };
}
