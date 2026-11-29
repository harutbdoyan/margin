// The retrieval eval (evals/retrieval) runs with every test run: search_materials must keep finding the right page
// for each known query (thresholds in evals/retrieval/run.mjs), and must stay at least as good as the old ranking.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("retrieval eval: right pages found and cited, better than the old ranking", () => {
  const out = execFileSync(process.execPath, ["--no-warnings", "evals/retrieval/run.mjs", "--check", "--json"], { cwd: root, encoding: "utf8" });
  const { summary, rows } = JSON.parse(out);
  assert.ok(summary.queries >= 20);
  assert.equal(summary.now.cite, 1, "every right result is cited with its file and page");
  assert.ok(summary.now.mrr >= summary.old.mrr, "no worse than the old ranking");
  for (const r of rows.filter(r => /word form|plural/.test(r.note))) assert.ok(r.now.rank > 0, `finds "${r.q}" by its word forms`);
});
