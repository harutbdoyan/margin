// Builds public/app.html + public/app.js from the original artifact (legacy/library-studies.html).
// - moves the inline script into app.js so the page can run under a strict Content-Security-Policy
// - loads shim.js first (it provides window.claude, backed by this server) and account.js last
// - leaves out the Shelf (books) section for now
// Every patch must match exactly once; the build fails loudly if the source changed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let html = fs.readFileSync(path.join(root, "legacy", "library-studies.html"), "utf8");

function patch(label, from, to) {
  const n = html.split(from).length - 1;
  if (n !== 1) throw new Error(`Patch "${label}" matched ${n} times (expected 1).`);
  html = html.replace(from, () => to);
}

// ---------- No Shelf (books) for now ----------
patch("shelf tab",
  `<button data-lv="shelf" role="tab" aria-selected="true">Shelf</button>\n      <button data-lv="courses" role="tab" aria-selected="false">`,
  `<button data-lv="courses" role="tab" aria-selected="true">`);
patch("default section",
  `let libSection = LS.get("tbr.libSection", "shelf");`,
  `let libSection = LS.get("tbr.libSection", "courses"); if (libSection === "shelf") libSection = "courses";`);
patch("section whitelist",
  `libSection = ["shelf", "courses", "mycourses", "words", "schedule", "program"].includes(sec) ? sec : "shelf";`,
  `libSection = ["courses", "mycourses", "words", "schedule", "program"].includes(sec) ? sec : "courses";`);
patch("words tab",
  `libSection === "words" ? (LS.get("tbr.lastLibSection", "shelf") === "courses" ? "shelf" : LS.get("tbr.lastLibSection", "shelf")) : libSection;`,
  `libSection === "words" ? "" : libSection;`);
patch("vocab button visible",
  `$("vocabNav").hidden = !(libSection === "shelf" || libSection === "words");`,
  `$("vocabNav").hidden = false;`);
patch("words fallback",
  `if (libSection === "words" && LS.get("tbr.lastLibSection", "shelf") === "courses") libSection = "shelf";`,
  ``);
patch("vocab toggle",
  `showLibSection(libSection === "words" ? "shelf" : "words")`,
  `showLibSection(libSection === "words" ? (LS.get("tbr.lastLibSection", "courses") || "courses") : "words")`);
patch("palette: go to shelf",
  `      { g: "Go to", t: "Shelf", s: "Your books", ic: "shelf", run: nav("shelf") },\n`,
  ``);
patch("palette: add book",
  `      { g: "Add", t: "Add a book", ic: "add", run: () => { nav("shelf")(); openDialog(null); } },\n`,
  ``);
patch("after adding a book",
  `const want = dlgKind === "book" ? "shelf" :`,
  `const want = dlgKind === "book" ? "courses" :`);

// ---------- Subresource integrity: a tampered CDN file is refused ----------
const SRI = {
  "pdf.js/3.11.174/pdf.min.js": "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e",
  "KaTeX/0.16.9/katex.min.js": "sha384-XjKyOOlGwcjNTAIQHIpgOno0Hl1YQqzUOEleOLALmuqehneUG+vnGctmUb0ZY0l8",
  "pdf.js/3.11.174/pdf.worker.min.js": "sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2",
  "pdf-lib/1.17.1/pdf-lib.min.js": "sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI",
  "pako/2.1.0/pako.min.js": "sha384-rNlaE5fs9dGIjmxWDALQh/RBAaGRYT5ChrzHo6tRfgrZ36iRFAiquP5g41Jsv+0j"
};
for (const f of ["pdf.js/3.11.174/pdf.min.js", "KaTeX/0.16.9/katex.min.js", "pdf.js/3.11.174/pdf.worker.min.js"]) {
  patch("sri " + f, `<script src="https://cdnjs.cloudflare.com/ajax/libs/${f}"></script>`,
    `<script src="https://cdnjs.cloudflare.com/ajax/libs/${f}" integrity="${SRI[f]}" crossorigin="anonymous"></script>`);
}
patch("sri loadLib",
  `const sc = document.createElement("script"); sc.src = LIBS[name];`,
  `const sc = document.createElement("script"); sc.src = LIBS[name]; sc.crossOrigin = "anonymous"; sc.integrity = ${JSON.stringify(Object.fromEntries(Object.entries(SRI).map(([k, v]) => ["https://cdnjs.cloudflare.com/ajax/libs/" + k, v])))}[LIBS[name]] || "";`);

// ---------- Inline script -> app.js ----------
const open = "<script>\n", close = "\n</script>\n</body>";
const a = html.indexOf(open), z = html.lastIndexOf(close);
if (a < 0 || z < a) throw new Error("Couldn't find the app's inline script.");
let js = html.slice(a + open.length, z);
// shim.js loads app.js itself, once your synced settings (chats) are in place
html = html.slice(0, a)
  + `<script src="/shim.js"></script>\n<script src="/account.js"></script>`
  + html.slice(z + "\n</script>".length);

// ---------- Every Claude call must name its task (the server picks the model) ----------
{
  const untagged = js.split("\n").filter(l => /cache: false/.test(l) && !/task: ("|more \?)/.test(l));
  if (untagged.length) throw new Error("Untagged Claude calls:\n" + untagged.join("\n"));
}

// ---------- Page transcripts live in your account, not just this browser ----------
function patchJs(label, from, to) {
  const n = js.split(from).length - 1;
  if (n !== 1) throw new Error(`Patch "${label}" matched ${n} times (expected 1).`);
  js = js.replace(from, () => to);
}
patchJs("idbPut transcripts",
  `async function idbPut(key, val) {`,
  `async function idbPut(key, val) { if (typeof key === "string" && key.startsWith("tx:") && typeof val === "string" && window.lsAccount) lsAccount.putText(key, val);`);
patchJs("idbGet transcripts",
  `async function idbGet(key) {`,
  `async function idbGet(key) { if (typeof key === "string" && key.startsWith("tx:") && window.lsAccount) { const v = await lsAccount.getText(key); if (v != null) return v; }`);
if (/<script>(?!\s*<\/script>)/.test(html)) throw new Error("Another inline <script> is left in the page; CSP would block it.");
if (/\son[a-z]+="/i.test(html)) throw new Error("Inline event handler attributes found; CSP would block them.");


const OUT = process.env.BUILD_OUT || path.join(root, "public");
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "app.html"), html);
fs.writeFileSync(path.join(OUT, "app.js"), js);
console.log(`Built public/app.html (${(html.length / 1024).toFixed(0)} KB) and public/app.js (${(js.length / 1024).toFixed(0)} KB).`);
