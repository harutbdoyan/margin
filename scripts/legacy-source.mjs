// The study workspace's source: the page in legacy/library-studies.html, and its script split by area into
// legacy/src/NN-area.js. Joined in name order, the files are exactly the script the page used to hold inline, so
// everything that reads the source (the build and its patches, server/study.js for ASSET_REMAP, the import script,
// the quiz eval) sees the same text as before the split.
import fs from "node:fs";
import path from "node:path";

export const PLACEHOLDER = "/* The study workspace script lives in legacy/src/*.js; scripts/build-client.mjs joins the files here, in name order. */";

export function legacyScript(root) {
  const dir = path.join(root, "legacy", "src");
  const files = fs.readdirSync(dir).filter(f => /^\d\d-[\w-]+\.js$/.test(f)).sort();
  if (!files.length) throw new Error("No legacy/src/NN-*.js files.");
  return files.map(f => fs.readFileSync(path.join(dir, f), "utf8")).join("").replace(/\n$/, "");
}

// the page with its script back inline, as one HTML document
export function legacyHtml(root) {
  const html = fs.readFileSync(path.join(root, "legacy", "library-studies.html"), "utf8");
  if (html.split(PLACEHOLDER).length !== 2) throw new Error("legacy/library-studies.html must contain the legacy/src placeholder exactly once.");
  return html.replace(PLACEHOLDER, () => legacyScript(root));
}
