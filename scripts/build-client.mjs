// Builds public/app.html + public/app.js from the original artifact (legacy/library-studies.html).
// - moves the inline script into app.js so the page can run under a strict Content-Security-Policy
// - loads shim.js first (it provides window.claude, backed by this server), then personal.js (your timetable and
//   study program) and account.js; shim.js starts app.js once your account data is loaded
// - leaves out the Shelf (books) section and Vocabulary, and makes the wording provider-neutral ("the AI")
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
  `libSection = ["courses", "mycourses", "schedule", "program"].includes(sec) ? sec : "courses";`);
patch("words tab",
  `libSection === "words" ? (LS.get("tbr.lastLibSection", "shelf") === "courses" ? "shelf" : LS.get("tbr.lastLibSection", "shelf")) : libSection;`,
  `libSection === "words" ? "" : libSection;`);
patch("vocab button visible",
  `$("vocabNav").hidden = !(libSection === "shelf" || libSection === "words");`,
  `$("vocabNav").hidden = true;`);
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

// ---------- No Vocabulary / Terms ----------
// The DOM stays (the app looks these elements up), but every way in is hidden and the word list stays empty.
// Saved words are kept in the database, just not shown.
patch("meta description",
  `review your vocabulary with flashcards, `, ``);
patch("vocab tab hidden",
  `tabVocab.hidden = false;`, `tabVocab.hidden = true;`);
patch("vocab button hidden",
  `wordsBtn.hidden = false;`, `wordsBtn.hidden = true;`);
patch("default side tab",
  `let sideTab = LS.get("tbr.tab", "vocab"); if (!["vocab", "marks", "mat"].concat(STUDY_TABS).includes(sideTab)) sideTab = "vocab";`,
  `let sideTab = LS.get("tbr.tab", "marks"); if (!["marks", "mat"].concat(STUDY_TABS).includes(sideTab)) sideTab = "marks";`);
patch("book side tab",
  `else if (!st && STUDY_TABS.includes(sideTab)) showTab("vocab");`,
  `else if (!st && STUDY_TABS.includes(sideTab)) showTab("marks");`);
patch("empty word list",
  `makeStore("vocab", "tbr.vocab", items => { words = items;`,
  `makeStore("vocab", "tbr.vocab", items => { words = [];`);
patch("no Term choice",
  `      { const b = document.createElement("button"); b.type = "button"; b.className = "ip ip-term"; b.innerHTML = '<i class="dotc"></i><span>Term</span><kbd>4</kbd>'; b.title = "A technical word: look it up with its English and Armenian equivalents";
        b.onclick = e => { e.stopPropagation(); finish("term"); }; pop.appendChild(b); }
`, ``);
patch("no Term key",
  `        else if (e.key === "4") { e.preventDefault(); e.stopPropagation(); finish("term"); }
`, ``);
patch("no Add to Vocabulary",
  `toVocab.hidden = !m.text || m.text.length > 60 || (book && isCourseItem(book));`,
  `toVocab.hidden = true;`);
patch("palette: go to vocabulary",
  `      { g: "Go to", t: "Vocabulary", s: words.length + " words from every book", ic: "words", run: nav("words") },
`, ``);
patch("palette: review",
  `t: "Review vocabulary", s: dueWords().length + " due now`,
  `t: "Review flashcards", s: dueWords().length + " due now`);
patch("review dialog label",
  `ov.setAttribute("aria-label", "Review vocabulary");`,
  `ov.setAttribute("aria-label", "Review flashcards");`);
patch("palette: mark hint",
  `then choose Unclear, Learn, Exam or Term"`,
  `then choose Unclear, Learn or Exam"`);
patch("palette: open terms",
  `        { g: "This document", t: "Open Terms", s: "Technical words with English and Armenian", ic: "words", run: () => openSide(true, "vocab") },
`, ``);
patch("palette: anki",
  `      { g: "Study", t: "Copy vocabulary for Anki", s: "Tab-separated, imports straight into Anki", ic: "words", k: "export", run: () => rdCopy(ankiText(words), "Copied " + words.length + " words for Anki. In Anki: File › Import, paste into a .txt file first.") },
`, ``);

patch("hint: lecture notes",
  `Read them with Claude beside you, mark what matters by colour and build your vocabulary.`,
  `Read them with Claude beside you and mark what matters by colour.`);
patch("hint: slides",
  `Go through it slide by slide with Claude beside you, mark key points and build your vocabulary.`,
  `Go through it slide by slide with Claude beside you and mark key points.`);
patch("hint: first course",
  `Read them with Claude beside you, mark what matters and build your vocabulary.";`,
  `Read them with Claude beside you and mark what matters.";`);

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
  + `<script src="/shim.js"></script>\n<script src="/personal.js"></script>\n<script src="/account.js"></script>`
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
if (/University of [A-Z]/.test(html + js)) throw new Error("A university name is written into the app; use lsUniName() or data-uni.");
if (/\son[a-z]+="/i.test(html)) throw new Error("Inline event handler attributes found; CSP would block them.");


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
// The main interface opens the workspace at a course, a document or a task:
//   /app.html?course=<id>&document=<id>&action=add|schedule|program|account
patchJs("links from the main interface",
  `      if (!libLoaded) { libLoaded = true; await afterLibraryLoaded(); }\n`,
  `      if (!libLoaded) { libLoaded = true; await afterLibraryLoaded(); }
      const route = new URLSearchParams(location.search);
      if (route.has("course") || route.has("document") || route.has("action")) {
        window.history.replaceState(null, "", location.pathname);
        const action = route.get("action") || "";
        const reading = books.find(b => b.id === route.get("document") && isCourseItem(b));
        const course = books.find(b => b.id === (route.get("course") || (reading && reading.courseId)) && isCourse(b));
        if (action === "account") { if (window.lsAccount && lsAccount.openDialog) lsAccount.openDialog(route.get("tab") === "apps" ? "apps" : undefined); }
        else if (action === "schedule" || action === "program") { showView("lib"); showLibSection(action); return; }
        else if (reading) { try { await openBook(reading.id); return; } catch (e) {} }
        showView("lib");
        showLibSection(course && courseOrigin(course) === "own" ? "mycourses" : "courses");
        setOpenCourse(course ? course.id : null);
        if (action === "add") openCourseDialog(null);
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
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "app.html"), html);
fs.writeFileSync(path.join(OUT, "app.js"), js);
console.log(`Built public/app.html (${(html.length / 1024).toFixed(0)} KB) and public/app.js (${(js.length / 1024).toFixed(0)} KB).`);
