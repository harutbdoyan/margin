// Builds public/app.html + public/app.js + public/vendor/* from legacy/library-studies.html and its script, split by area
// into legacy/src/NN-area.js (joined back in name order first, so the patches and checks below see one script).
// - copies self-hosted PDF.js (pdf.min.mjs + pdf.worker.min.mjs + pdf-bridge.mjs) from node_modules/pdfjs-dist
// - moves the inline script into app.js so the page can run under a strict Content-Security-Policy
// - loads shim.js first (it provides window.claude, backed by this server), then personal.js (your timetable and
//   study program) and account.js; shim.js starts app.js once your account data and PDF.js are loaded
// - makes the wording provider-neutral ("the AI")
// Every patch must match exactly once; the build fails loudly if the source changed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { legacyHtml } from "./legacy-source.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let html = legacyHtml(root); // the page with legacy/src/*.js joined back into its inline script (scripts/legacy-source.mjs)

function patch(label, from, to) {
  const n = html.split(from).length - 1;
  if (n !== 1) throw new Error(`Patch "${label}" matched ${n} times (expected 1).`);
  html = html.replace(from, () => to);
}

// ---------- Subresource integrity for remaining CDN libraries ----------
const SRI = {
  "KaTeX/0.16.9/katex.min.js": "sha384-XjKyOOlGwcjNTAIQHIpgOno0Hl1YQqzUOEleOLALmuqehneUG+vnGctmUb0ZY0l8",
  "pdf-lib/1.17.1/pdf-lib.min.js": "sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI",
  "pako/2.1.0/pako.min.js": "sha384-rNlaE5fs9dGIjmxWDALQh/RBAaGRYT5ChrzHo6tRfgrZ36iRFAiquP5g41Jsv+0j"
};
patch("sri katex",
  `<script src="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.js"></script>`,
  `<script src="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.js" integrity="${SRI["KaTeX/0.16.9/katex.min.js"]}" crossorigin="anonymous"></script>`);
patch("sri loadLib",
  `const sc = document.createElement("script"); sc.src = LIBS[name];`,
  `const sc = document.createElement("script"); sc.src = LIBS[name]; sc.crossOrigin = "anonymous"; sc.integrity = ${JSON.stringify(Object.fromEntries(Object.entries(SRI).map(([k, v]) => ["https://cdnjs.cloudflare.com/ajax/libs/" + k, v])))}[LIBS[name]] || "";`);

// ---------- Inline script -> app.js ----------
const open = "<script>\n", close = "\n</script>\n</body>";
const a = html.indexOf(open), z = html.lastIndexOf(close);
if (a < 0 || z < a) throw new Error("Couldn't find the app's inline script.");
let js = html.slice(a + open.length, z);
// shim.js loads app.js itself, once your synced settings (chats) and PDF.js are in place
html = html.slice(0, a)
  + `<script src="/shim.js"></script>\n<script src="/personal.js"></script>\n<script src="/account.js"></script>`
  + html.slice(z + "\n</script>".length);

// ---------- Every AI call must name its task (the server picks the model) ----------
{
  const untagged = js.split("\n").filter(l => /cache: false/.test(l) && !/task: ("|more \?)/.test(l));
  if (untagged.length) throw new Error("Untagged AI calls:\n" + untagged.join("\n"));
}

function patchJs(label, from, to) {
  const n = js.split(from).length - 1;
  if (n !== 1) throw new Error(`Patch "${label}" matched ${n} times (expected 1).`);
  js = js.replace(from, () => to);
}

if (/<script[\s>](?![^>]*\bsrc=)/i.test(html)) throw new Error("Another inline <script> is left in the page; CSP would block it.");
if (/University of [A-Z]/.test(html + js)) throw new Error("A university name is written into the app; use lsUniName() or data-uni.");
if (/\son[a-z]+\s*=\s*["']/i.test(html)) throw new Error("Inline event handler attributes found; CSP would block them.");

// ---------- Course details: automatic after picking files (skips quietly without AI), or the button (asks for a key) ----------
patchJs("course details: automatic",
  `if (fs.length && !$("cTitle").value.trim() && !cEditing) suggestCourse();`,
  `if (fs.length && !$("cTitle").value.trim() && !cEditing) suggestCourse(true);`);
patchJs("course details: signature",
  `async function suggestCourse() {`,
  `async function suggestCourse(auto) { auto = auto === true;`);
patchJs("course details: flag",
  `{ task: "courseDetails", cache: false }`,
  `{ task: "courseDetails", cache: false, background: auto }`);

// ---------- The new design: the main interface (src/) shows this page as its study workspace ----------
patch("new design fonts",
  `<link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,500;0,8..60,600;1,8..60,400&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600&display=swap" rel="stylesheet">`,
  `<link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400..700&family=Source+Serif+4:ital,opsz,wght@0,8..60,400..700;1,8..60,400..700&display=swap" rel="stylesheet">`);
patch("new design styles",
  `<link rel="stylesheet" href="/polish.css">`,
  `<link rel="stylesheet" href="/polish.css">\n<link rel="stylesheet" href="/redesign.css">`);

// The main interface opens or navigates the workspace to a course, a document or a task:
//   /app.html?course=<id>&document=<id>&action=add|schedule|program|account&tab=account|models|usage|apps
//   or via postMessage({ type: "ls-navigate", target }) when the iframe stays mounted.
patchJs("links from the main interface",
  `      if (!libLoaded) { libLoaded = true; await afterLibraryLoaded(); }\n`,
  `      if (!libLoaded) { libLoaded = true; await afterLibraryLoaded(); }
      const VALID_TABS = new Set(["account", "models", "usage", "apps"]);
      async function applyRoute(r) {
        const action = r.action || "";
        const tab = VALID_TABS.has(r.tab) ? r.tab : undefined;
        const reading = books.find(b => b.id === r.document && isCourseItem(b));
        const course = books.find(b => b.id === (r.course || (reading && reading.courseId)) && isCourse(b));
        if (action === "account") {
          showView("lib");
          if (window.lsAccount && lsAccount.openDialog) lsAccount.openDialog(tab);
          return;
        }
        if (action === "schedule" || action === "program") { showView("lib"); showLibSection(action); return; }
        if (reading) { try { await openBook(reading.id); return; } catch (e) {} }
        showView("lib");
        showLibSection(course && courseOrigin(course) === "own" ? "mycourses" : "courses");
        setOpenCourse(course ? course.id : null);
        if (action === "add") openCourseDialog(null);
      }
      window.addEventListener("message", e => {
        if (e.origin !== location.origin || e.source !== window.parent || !e.data || e.data.type !== "ls-navigate") return;
        applyRoute(e.data.target || {});
      });
      const route = new URLSearchParams(location.search);
      if (route.has("course") || route.has("document") || route.has("action")) {
        window.history.replaceState(null, "", location.pathname);
        await applyRoute({
          course: route.get("course") || "",
          document: route.get("document") || "",
          action: route.get("action") || "",
          tab: route.get("tab") || ""
        });
        return;
      }
`);

// The main interface hides its own sidebar and top bar while a document is open, so the reader gets the whole window
patchJs("tell the main interface which view is open",
  `$("libView").hidden = v !== "lib"; $("readView").hidden = v !== "read";`,
  `$("libView").hidden = v !== "lib"; $("readView").hidden = v !== "read";
    try { if (window.parent !== window) window.parent.postMessage({ type: "ls-view", view: v }, location.origin); } catch (e) {}`);

// ---------- Provider-neutral wording: the AI may be Claude, GPT, Gemini or a local model ----------
// Only display text and comments say "Claude" (no prompt sent to a model does); model ids are lowercase.
patchJs("theme names",
  `claude: "Claude", night: "Claude dark"`,
  `claude: "Lavender", night: "Lavender dark"`);
function neutral(s) {
  return s
    .replace(/\bAsk Claude\b/g, "Ask AI")
    .replace(/\bwith Claude\b/g, "with AI")
    .replace(/\bby Claude\b/g, "by the AI")
    .replace(/\bClaude (explanations?|chat)\b/g, "AI $1")
    .replace(/(^|["'>`]|[.!?]\s+|\n\s*)Claude\b/g, (m, p) => p + "The AI") // at the start of a sentence
    .replace(/\bClaude\b/g, "the AI");
}
html = neutral(html); js = neutral(js);
// Messages written for claude.ai (permission prompts, "open this page on claude.ai") don't apply here
js = js
  .replace(/ Open this page on claude\.ai while signed in\./g, " Reload the page and try again.")
  .replace(/The AI wasn't given permission to answer from this page\. (Ask|Try) again and allow it when prompted\./g, "The AI couldn't answer. $1 again.")
  .replace(/The AI wasn't given permission\. Allow it when prompted, or fill in the details yourself\./g, "The AI couldn't answer. Fill in the details yourself or try again.")
  .replace(/The AI wasn't given permission\. Try again and allow it when prompted\./g, "The AI couldn't answer. Try again.")
  .replace(/ in this view\./g, " right now.");
for (const [name, text] of [["app.html", html], ["app.js", js]]) {
  const left = text.match(/.{0,40}(\bClaude\b|claude\.ai|allow it when prompted).{0,40}/);
  if (left) throw new Error(`Claude-specific wording is still in ${name}: ${left[0]}`);
}

const OUT = process.env.BUILD_OUT || path.join(root, "public");
const VENDOR = path.join(OUT, "vendor");
fs.mkdirSync(VENDOR, { recursive: true });
const pdfSrcDir = path.join(root, "node_modules", "pdfjs-dist", "legacy", "build");
fs.copyFileSync(path.join(pdfSrcDir, "pdf.min.mjs"), path.join(VENDOR, "pdf.min.mjs"));
fs.copyFileSync(path.join(pdfSrcDir, "pdf.worker.min.mjs"), path.join(VENDOR, "pdf.worker.min.mjs"));
fs.writeFileSync(path.join(VENDOR, "pdf-bridge.mjs"),
  `import * as pdfjsLib from "/vendor/pdf.min.mjs";\n` +
  `pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";\n` +
  `window.pdfjsLib = pdfjsLib;\n` +
  `window.dispatchEvent(new Event("ls-pdfjs-ready"));\n`
);

fs.writeFileSync(path.join(OUT, "app.html"), html);
fs.writeFileSync(path.join(OUT, "app.js"), js);
console.log(`Built public/app.html (${(html.length / 1024).toFixed(0)} KB), public/app.js (${(js.length / 1024).toFixed(0)} KB), and public/vendor/ PDF.js.`);
