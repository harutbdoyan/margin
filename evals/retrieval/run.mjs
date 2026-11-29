// Retrieval evaluation for search_materials (server/study.js searchMaterials): a small made-up Numerics course
// (cases.json) with queries whose right answer is known (file and page). It loads the page texts straight into
// the page-text cache of a throwaway database (no PDFs, no AI, no cost, under a second) and scores:
//   hit@1  the first result is a right page        hit@3  a right page is in the top 3
//   MRR    mean of 1/rank of the first right page   cite   the first right result's citation names its file and page
// It also scores the old ranking (count matches, no word forms, no per-file cap) on the same data, for comparison.
//
//   node evals/retrieval/run.mjs            print the table
//   node evals/retrieval/run.mjs --check    exit 1 if the new ranking falls below the thresholds (used by the tests)
//   node evals/retrieval/run.mjs --json     machine-readable results
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cases = JSON.parse(fs.readFileSync(path.join(here, "cases.json"), "utf8"));
const args = process.argv.slice(2);
const THRESHOLDS = { hit1: 0.8, hit3: 0.95, mrr: 0.85, cite: 1 };

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "sm-retrieval-"));
process.env.DATA_DIR = DATA;
const { db } = await import("../../server/db.js");
const { searchMaterials } = await import("../../server/study.js");

const user = "u-eval";
db.prepare("INSERT INTO users (id, email, pw_hash, created) VALUES (?, 'eval@example.com', 'x', ?)").run(user, Date.now());
const put = (id, data) => db.prepare("INSERT INTO docs (user_id, collection, id, data, updated) VALUES (?, 'library', ?, ?, ?)").run(user, id, JSON.stringify({ id, ...data }), Date.now());
put("c", { kind: "course", title: cases.course });
for (const f of cases.files) {
  const file = { key: "k-" + f.id, name: f.id + ".pdf", type: "application/pdf", role: "main", assetId: "a-" + f.id };
  put(f.id, { kind: f.kind, courseId: "c", title: f.title, number: f.number, ...(f.section ? { part: f.section } : {}), pages: f.pages.length, files: [file] });
  db.prepare("INSERT INTO page_text (user_id, file_key, pages) VALUES (?, ?, ?)").run(user, file.key + ":" + file.assetId, JSON.stringify(f.pages));
}

// the ranking search_materials used before (for comparison): exact substring counts, sorted by terms matched, then count
const fold = s => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const terms = q => [...new Set(fold(q).match(/[\p{L}\p{N}]{2,}/gu) || [])].slice(0, 12);
function oldSearch(q, { kind, section } = {}) {
  const ts = terms(q), hits = [];
  for (const f of cases.files) {
    if (kind && f.kind !== kind) continue;
    if (section && f.section !== section) continue;
    f.pages.forEach((text, i) => {
      const t = fold(text); let matched = 0, score = 0;
      for (const term of ts) { let at = t.indexOf(term), n = 0; if (at >= 0) matched++; while (at >= 0 && n < 5) { n++; at = t.indexOf(term, at + term.length); } score += n; }
      if (matched) hits.push({ itemId: f.id, page: i + 1, matched, score });
    });
  }
  return hits.sort((a, b) => b.matched - a.matched || b.score - a.score).slice(0, 8);
}

function score(results, c) {
  const right = new Set(c.expect.map(([f, p]) => f + ":" + p));
  const rank = results.findIndex(r => right.has(r.itemId + ":" + r.page)) + 1;
  const hit = rank ? results[rank - 1] : null, file = hit && cases.files.find(f => f.id === hit.itemId);
  const cite = hit && hit.cite != null ? hit.cite.includes(`“${file.title}”`) && hit.cite.endsWith(`p. ${hit.page}`) : null;
  return { rank, hit1: rank === 1, hit3: rank > 0 && rank <= 3, rr: rank ? 1 / rank : 0, cite };
}
const rows = [];
for (const c of cases.queries) {
  const f = c.filter || {};
  const now = (await searchMaterials(user, c.q, { courseId: "c", kind: f.kind || null, section: f.section || null })).results;
  rows.push({ q: c.q, note: c.note || "", now: score(now, c), old: score(oldSearch(c.q, f), c), top: now[0] ? now[0].cite : "(nothing)" });
}
const mean = (k, side) => rows.reduce((s, r) => s + (k === "mrr" ? r[side].rr : r[side][k] ? 1 : 0), 0) / rows.length;
const cites = rows.filter(r => r.now.cite != null);
const summary = {
  queries: rows.length,
  now: { hit1: mean("hit1", "now"), hit3: mean("hit3", "now"), mrr: mean("mrr", "now"), cite: cites.length ? cites.filter(r => r.now.cite).length / cites.length : 0 },
  old: { hit1: mean("hit1", "old"), hit3: mean("hit3", "old"), mrr: mean("mrr", "old") }
};
fs.rmSync(DATA, { recursive: true, force: true });

if (args.includes("--json")) console.log(JSON.stringify({ summary, rows }, null, 1));
else {
  const pct = x => (x * 100).toFixed(0).padStart(4) + "%";
  console.log("query".padEnd(42) + "old rank  new rank  top result now");
  for (const r of rows) console.log((r.q + (r.note ? ` (${r.note})` : "")).slice(0, 41).padEnd(42) + String(r.old.rank || "-").padStart(8) + String(r.now.rank || "-").padStart(10) + "  " + r.top);
  console.log(`\n${rows.length} queries      hit@1  hit@3   MRR   cite`);
  console.log(`old ranking   ${pct(summary.old.hit1)} ${pct(summary.old.hit3)} ${pct(summary.old.mrr)}     -`);
  console.log(`new ranking   ${pct(summary.now.hit1)} ${pct(summary.now.hit3)} ${pct(summary.now.mrr)} ${pct(summary.now.cite)}`);
}
if (args.includes("--check")) {
  const low = Object.entries(THRESHOLDS).filter(([k, v]) => summary.now[k] < v);
  if (low.length) { console.error("Below threshold: " + low.map(([k, v]) => `${k} ${summary.now[k].toFixed(2)} < ${v}`).join(", ")); process.exit(1); }
}
