// The workspace script is split by area into legacy/src/NN-area.js and joined back by scripts/legacy-source.mjs.
// What the build, server/study.js (ASSET_REMAP), scripts/import-data.mjs and the quiz eval read must still be there.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { legacyHtml, legacyScript, PLACEHOLDER } from "../scripts/legacy-source.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("legacy source: the split files join into one script the build and its readers can use", () => {
  const files = fs.readdirSync(path.join(root, "legacy/src")).filter(f => f.endsWith(".js")).sort();
  assert.ok(files.length >= 10 && files.every(f => /^\d\d-[\w-]+\.js$/.test(f)), "NN-area.js names, joined in name order");
  const js = legacyScript(root), html = legacyHtml(root);
  assert.ok(js.startsWith("(function () {\n  \"use strict\";"), "starts the workspace's one shared scope");
  assert.ok(html.includes("<script>\n" + js + "\n</script>"), "the page gets the script back inline, where the build expects it");
  assert.ok(!html.includes(PLACEHOLDER));
  const remap = js.match(/const ASSET_REMAP = (\{[^}]*\})/);
  assert.ok(remap && Object.keys(JSON.parse(remap[1])).length > 0, "ASSET_REMAP is readable (server/study.js, import-data)");
  assert.match(js, /const qp = "You are writing a quiz/, "the quiz prompt is there for evals/quiz");
  assert.match(js, /function partForNewDeck\(/, "the section helpers came along");
});
