  // ---------- Materials ----------
  const matList = $("matList"), matStatus = $("matStatus");
  const setMatStatus = (t, err) => { matStatus.textContent = t || ""; matStatus.classList.toggle("err", !!err); };
  const plain = t => (t || "").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/[#*_>`|-]+/g, " ").replace(/\s+/g, " ").trim();
  const fmtDate = ts => { try { return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return ""; } };
  function fmtSize2(n) { return !n ? "" : n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  function zoomImg(src, alt) {
    const z = document.createElement("div"); z.className = "zoom"; z.setAttribute("role", "dialog"); z.setAttribute("aria-label", alt || "Image");
    const im = document.createElement("img"); im.src = src; im.alt = alt || ""; z.appendChild(im);
    z.onclick = () => z.remove(); document.addEventListener("keydown", function k(e) { if (e.key === "Escape") { z.remove(); document.removeEventListener("keydown", k); } });
    document.body.appendChild(z);
  }
  function freshBook() { return book ? (books.find(b => b.id === book.id) || book) : null; }
  async function saveBookFiles(files) {
    const b = freshBook(); if (!b) return;
    const rec = Object.assign({}, b, { files, progress: Object.assign({}, b.progress || {}, book.progress || {}) });
    book = Object.assign({}, rec); await libStore.save(rec); refreshBookChrome(); renderMaterials(); renderLibrary();
    renderMarks(); // page tags follow the materials: a removed one disappears at once
  }
  function renderMaterials() {
    updateCounts();
    if (typeof renderStudy === "function" && studyPanel && !studyPanel.hidden) renderStudy();
    if (!matPanel || matPanel.hidden || !book) return;
    genKinds.hidden = false; $("genGo").lastChild.textContent = "Create";
    $("matHeadLbl").textContent = book.kind === "slides" ? "Attached to these slides" : book.kind === "exslides" ? "Attached to these exercise slides" : book.kind === "doc" ? "Attached to this document" : book.kind === "lecture" ? "Attached to these lecture notes" : book.kind === "exercise" ? "Attached to this exercise sheet" : "Attached to this book";
    syncGen();
    matList.textContent = "";
    for (const f of book.files || []) matList.appendChild(materialRow(f, msg => setMatStatus(msg, !!msg)));
    if ((book.files || []).length < 2) {
      const h = document.createElement("div"); h.className = "hint"; h.style.fontSize = "14px";
      h.textContent = "Nothing attached yet. Add your own PDFs or graphs, or create study material with Claude below.";
      matList.appendChild(h);
    }
  }
  const STYPES = {
    squiz: { kind: "s-quiz", head: "Your quizzes", create: "Create quiz", match: f => !!f.quiz, empty: "No quizzes yet. Create one below: 10 questions on the part you choose, answered right here with explanations." },
    snotes: { kind: "s-cheat", choose: ["s-cheat", "s-summary"], head: "Your notes", create: "Create", match: f => !f.quiz && !f.visual && !f.example && !f.practice, files: true, empty: "No notes yet. Create a cheat sheet or a summary with Claude below, or add your own files." },
    svis: { kind: "s-visual", head: "Your visuals", create: "Create visualisation", match: f => !!f.visual, empty: "No visuals yet. Claude can draw diagrams, algorithm flowcharts and plots of what you're studying." },
    sex: { kind: "s-examples", head: "Your examples", create: "Create examples", match: f => !!f.example, empty: "No examples yet. Claude can write worked examples step by step, in the style of your course." },
    sprac: { kind: "s-similar", head: "Similar exercises", create: "Generate similar exercises", scope: "book", match: f => !!f.practice, empty: "Claude writes new exercises like the ones on this sheet, same topics and difficulty with different numbers, each with a step-by-step solution you can reveal when you're ready." }
  };
  function materialRow(f, onRemoved) {
    const row = document.createElement("div"); row.className = "matitem" + (doc && doc.key === f.key ? " on" : "");
    const ic = document.createElement("span");
    ic.className = "ic " + (f.role === "main" ? "book" : f.quiz ? "qz" : f.visual ? "vis" : (f.example || f.practice) ? "ex" : f.generated ? "ai" : isPdf(f) ? "pdf" : isMd(f) ? "doc" : "img");
    ic.textContent = f.role === "main" ? (isSlideish(book.kind) ? "SLIDES" : book.kind === "doc" ? "DOC" : book.kind === "lecture" ? "NOTES" : book.kind === "exercise" ? "SHEET" : "BOOK") : f.quiz ? "QUIZ" : f.visual ? "VIS" : f.practice ? "PRAC" : f.example ? "EX" : f.generated ? "AI" : isPdf(f) ? "PDF" : isMd(f) ? "DOC" : "IMG";
    const nm = document.createElement("button"); nm.type = "button"; nm.className = "nm";
    const b = document.createElement("b"); b.textContent = f.role === "main" ? book.title : docLabel(f);
    const sm = document.createElement("small");
    sm.textContent = [f.role === "main" ? (book.kind === "slides" ? "The slides" : book.kind === "exslides" ? "The exercise slides" : book.kind === "doc" ? "The document" : book.kind === "lecture" ? "The lecture notes" : book.kind === "exercise" ? "The exercise sheet" : "The book") : f.generated ? "Made with Claude" : isPdf(f) ? "PDF" : isMd(f) ? "Document" : "Image", fmtSize2(f.size), f.created > 1e12 ? fmtDate(f.created) : "", doc && doc.key === f.key ? "open now" : ""].filter(Boolean).join(" · ");
    nm.append(b, sm);
    nm.onclick = () => { openDoc(f); if (isPhone()) openSide(false); };
    row.append(ic, nm);
    if (f.role !== "main") {
      const del = document.createElement("button"); del.type = "button"; del.className = "del"; del.textContent = "×"; del.setAttribute("aria-label", "Remove " + docLabel(f));
      let armed = false;
      del.onclick = async () => {
        if (!armed) { armed = true; del.classList.add("armed"); del.textContent = "Remove?"; setTimeout(() => { armed = false; del.classList.remove("armed"); del.textContent = "×"; }, 4000); return; }
        const assets = await getAssets();
        await deleteStored(f, assets);
        const wasOpen = doc && doc.key === f.key;
        try { await saveBookFiles((freshBook().files || []).filter(x => x.key !== f.key)); onRemoved && onRemoved(""); } catch (e) { onRemoved && onRemoved("That couldn't be removed. Try again."); }
        if (wasOpen) openDoc(mainFile(book));
      };
      row.appendChild(del);
    } else row.appendChild(document.createElement("span"));
    const sz = sizeControls(f, book); if (sz) row.appendChild(sz);
    return row;
  }
  function renderStudy() {
    updateCounts();
    if (!book || studyPanel.hidden || !STUDY_TABS.includes(sideTab)) return;
    const T = STYPES[sideTab];
    $("stHead").textContent = T.head; $("stAdd").hidden = !T.files; $("stDefs").hidden = sideTab !== "snotes"; if (!defBusy.has(book.id)) $("stStatus").textContent = "";
    const list = $("stList"); list.textContent = "";
    if (T.files) { const mf = mainFile(book); if (mf) list.appendChild(materialRow(mf)); }
    const items = (book.files || []).filter(f => f.role !== "main" && T.match(f)).sort((a, b) => (b.created || 0) - (a.created || 0));
    items.forEach(f => list.appendChild(materialRow(f, msg => ($("stStatus").textContent = msg))));
    if (!items.length) { const h = document.createElement("div"); h.className = "hint"; h.style.fontSize = "14px"; h.textContent = T.empty; list.appendChild(h); }
    const sec = $("genSec"); if (sec.parentNode !== $("stGenSlot")) $("stGenSlot").appendChild(sec);
    syncGen();
    genKind = T.choose && T.choose.includes(LS.get("tbr.genKindS", "")) ? LS.get("tbr.genKindS", "") : T.kind; genKinds.hidden = !T.choose;
    genKinds.querySelectorAll("button").forEach(b => (b.hidden = !!T.choose && !T.choose.includes(b.dataset.k)));
    genKinds.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", String(b.dataset.k === genKind)));
    $("genGo").lastChild.textContent = T.create;
    $("genExtraLbl").textContent = "Anything to focus on? (optional)";
    if (T.scope && genScope.querySelector('option[value="' + T.scope + '"]')) { genScope.value = T.scope; syncGen(); }
  }
  $("stAdd").onclick = () => $("matFile").click();
  // ---------- Definitions sheet: pictures of every definition in the PDF, on as few pages as possible ----------
  const defBusy = new Set();
  async function pdfItems(d, n) {
    try {
      const page = await d.getPage(n), vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(), out = [];
      for (const it of tc.items) { if (!it.str || !it.str.trim()) continue; const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]); const h = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10; out.push({ s: it.str, l: x / vp.width, r: (x + it.width) / vp.width, t: (y - h) / vp.height, b: y / vp.height }); }
      return out;
    } catch (e) { return []; }
  }
  async function cropJpeg(d, n, box, pxW) {
    const pg = await d.getPage(n), v1 = pg.getViewport({ scale: 1 });
    const [x0, y0, x1, y1] = box, w = Math.max(0.02, x1 - x0), h = Math.max(0.02, y1 - y0);
    const sc = Math.min(5, Math.max(1, (pxW || 1600) / (w * v1.width))), vp = pg.getViewport({ scale: sc });
    const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(w * vp.width)); cv.height = Math.max(1, Math.round(h * vp.height));
    const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
    await withTimeout(pg.render({ canvasContext: g, viewport: vp, transform: [1, 0, 0, 1, -x0 * vp.width, -y0 * vp.height] }).promise, 30000);
    const bl = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.9)); const out = { bytes: new Uint8Array(await bl.arrayBuffer()), w: cv.width, h: cv.height }; cv.width = 0; return out;
  }
  async function makeDefSheet(b, say) {
    say = say || (() => {});
    const sample = await getSample(); if (!sample) throw { code: "no_claude" };
    const mf = mainFile(b); const blob = mf && await getFileBlob(mf); if (!blob) throw { code: "no_file" };
    const N = Math.min(8, await imageSlots(sample)); if (!N) throw { code: "no_images" };
    const d = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    try {
      // 1) pages that may hold a definition: the text layer first, every page if there is none
      say("Looking for definitions…");
      const items = [], cand = []; let textual = 0;
      for (let n = 1; n <= d.numPages; n++) { const it = await pdfItems(d, n); items[n] = it; const t = it.map(x => x.s).join(" "); if (t.replace(/\s/g, "").length > 40) textual++; if (/\bdef(inition|\.|iniert|inieren)|\bwe (call|define|say)|\bis called\b|\bheißt\b|\bnennen\b/i.test(t)) cand.push(n); }
      const pages = textual >= d.numPages / 2 ? cand : Array.from({ length: d.numPages }, (_, i) => i + 1);
      if (!pages.length) return null;
      // 2) Claude marks each definition on the page images
      const found = [];
      for (let i = 0; i < pages.length; i += N) {
        const bt = pages.slice(i, i + N), imgs = [];
        say("Claude is finding the definitions… " + Math.min(pages.length, i + bt.length) + " of " + pages.length + " pages");
        for (const n of bt) imgs.push(await pageJpeg(d, n));
        const pr = "These are " + bt.length + " pages of " + bookLine(b) + " (images in order, image 1 to " + bt.length + "). Find every DEFINITION on them: a block or paragraph that defines a term or notion, often titled 'Definition' or 'Def.' (also German 'Definition'/'heißt'). Do not include theorems, lemmas, examples, remarks, exercises or plain bullet points that only mention a term. " +
          "For each definition give a bounding box that tightly covers ALL of it, including its title bar or label and every line and formula of its body, and nothing below it, as fractions of the image: [left, top, right, bottom] with 0,0 at the top-left and 1,1 at the bottom-right. " +
          "Return ONLY JSON: {\"definitions\": [{\"image\": <image number>, \"title\": \"<the term it defines>\", \"box\": [left, top, right, bottom]}]}, with an empty list if there are none.";
        try {
          const r = await sample.json(pr, Object.assign({ task: "defSheet", cache: false, images: imgs }, STUDY_MODEL));
          for (const x of (r && r.definitions) || []) {
            const n = bt[(+x.image || 0) - 1], bx = Array.isArray(x.box) ? x.box.map(Number) : null;
            if (!n || !bx || bx.length !== 4 || bx.some(v => !(v >= -0.05 && v <= 1.05)) || bx[2] <= bx[0] || bx[3] <= bx[1]) continue;
            found.push({ n, title: String(x.title || "").trim(), box: bx });
          }
        } catch (e) { if (e && (e.code === "not_granted" || e.code === "rate_limited" || e.code === "sampling_disabled")) throw e; }
      }
      if (!found.length) return null;
      // 3) tighten the top edge with the text layer, add a little margin, drop repeats from slide overlays (keep the fullest)
      for (const f of found) {
        const it = (items[f.n] || []).filter(x => /^\s*def(inition|\.)/i.test(x.s) && x.t > f.box[1] - 0.08 && x.t < f.box[1] + 0.08 && x.l < f.box[2]);
        if (it.length) f.box[1] = Math.min(f.box[1], it[0].t - 0.012);
        f.box = [Math.max(0, f.box[0] - 0.015), Math.max(0, f.box[1] - 0.015), Math.min(1, f.box[2] + 0.015), Math.min(1, f.box[3] + 0.03)];
      }
      const keep = [];
      for (const f of found) {
        const k = f.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        const prev = keep.findIndex(x => x.key && x.key === k && f.n - x.n <= 3);
        if (prev >= 0) { if ((f.box[3] - f.box[1]) >= (keep[prev].box[3] - keep[prev].box[1]) - 0.02) keep[prev] = Object.assign(f, { key: k }); }
        else keep.push(Object.assign(f, { key: k }));
      }
      // 4) cut them out and lay them on A4 pages, no text
      say("Cutting out " + keep.length + " definition" + (keep.length === 1 ? "" : "s") + "…");
      await loadLib("pdflib"); const P = window.PDFLib, out = await P.PDFDocument.create();
      const W = 595.28, H = 841.89, M = 28, G = 12, avail = W - 2 * M;
      let page = null, y = 0;
      for (const f of keep) {
        const c = await cropJpeg(d, f.n, f.box, 1700), img = await out.embedJpg(c.bytes);
        let w = avail, h = c.h * avail / c.w;
        if (h > H - 2 * M) { h = H - 2 * M; w = c.w * h / c.h; }
        if (!page || y - h < M) { page = out.addPage([W, H]); y = H - M; }
        page.drawImage(img, { x: M + (avail - w) / 2, y: y - h, width: w, height: h });
        page.drawRectangle({ x: M + (avail - w) / 2, y: y - h, width: w, height: h, borderColor: P.rgb(0.85, 0.83, 0.78), borderWidth: 0.6 });
        y -= h + G;
      }
      const bytes = await out.save();
      return { file: new File([bytes], "Definitions – " + b.title + ".pdf", { type: "application/pdf" }), count: keep.length, pages: out.getPageCount(), anchor: { page: keep[0].n, phrase: "" } };
    } finally { try { d.destroy(); } catch (e) {} }
  }
  async function addDefSheet(b, say) {
    const r = await makeDefSheet(b, say);
    if (!r) return { none: true };
    say("Saving…");
    const rec = Object.assign(await storeFile(r.file, "extra"), { created: Date.now(), generated: true, defsheet: true, title: "Definitions – " + b.title, anchor: r.anchor });
    if (book && book.id === b.id) await saveBookFiles((freshBook().files || []).concat([rec]));
    else { const fb = books.find(x => x.id === b.id) || b; await libStore.save(Object.assign({}, fb, { files: (fb.files || []).concat([rec]) })); }
    return { rec, count: r.count, pages: r.pages };
  }
  const defErr = e => e && e.code === "no_file" ? "This PDF isn't on this device yet. Open it once, then try again." : e && e.code === "no_images" ? "Claude can't look at pictures in this view." : e && e.code === "no_claude" ? "Claude isn't available in this view." : e && e.code === "not_granted" ? "Claude wasn't given permission. Try again and allow it when prompted." : e && e.code === "rate_limited" ? "Too many requests just now. Wait a minute, then try again." : "Couldn't make the sheet this time. Try again.";
  $("stDefs").onclick = async () => {
    if (!book || defBusy.has(book.id)) return;
    const b = book, here2 = () => book && book.id === b.id && sideTab === "snotes";
    defBusy.add(b.id); $("stDefs").disabled = true;
    const say = t => { if (here2()) $("stStatus").textContent = t; };
    try {
      const r = await addDefSheet(b, say);
      if (r.none) say("No definitions found in this PDF.");
      else { toast("Definitions sheet added to “" + b.title + "”: " + r.count + " definitions on " + r.pages + (r.pages === 1 ? " page" : " pages") + ".", 5000); say(""); if (here2()) { const f = (book.files || []).find(x => x.key === r.rec.key); if (f) openDoc(f); } }
    } catch (e) { say(defErr(e)); }
    defBusy.delete(b.id); $("stDefs").disabled = false;
  };
  $("matAdd").onclick = () => $("matFile").click();
  $("matFile").onchange = async () => {
    const fs = Array.from($("matFile").files).filter(f => fileType(f)); $("matFile").value = "";
    if (!fs.length || !book) return;
    let files = (freshBook().files || []).slice(), done = 0;
    for (const f of fs) { setMatStatus("Saving " + (++done) + " of " + fs.length + "…"); files.push(Object.assign(await storeFile(f, "extra", t => setMatStatus(t)), { created: Date.now() })); }
    try { await saveBookFiles(files); setMatStatus("Added " + fs.length + (fs.length === 1 ? " file." : " files.")); } catch (e) { setMatStatus("Couldn't save the files. Try again.", true); }
  };

  async function makeMdFile(title, text, extra) {
    if (extra && extra.quiz) {
      const blob = new Blob([text], { type: "application/json" }); const key = rid("f-");
      await idbPut("blob:" + key, blob);
      const assetId = await uploadBlob(blob, "application/json");
      const safe = (title || "Quiz").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
      return Object.assign({ key, name: safe + ".quiz.json", title: String(title || "Quiz").slice(0, 160), type: "application/json", size: blob.size, role: "extra", assetId, created: Date.now() }, extra);
    }
    const blob = new Blob([text], { type: "text/markdown" });
    const key = rid("f-");
    await idbPut("blob:" + key, blob);
    const assetId = await uploadBlob(blob, "text/markdown");
    const safe = (title || "Study guide").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    return Object.assign({ key, name: safe + ".md", title: String(title || "Study guide").slice(0, 160), type: "text/markdown", size: blob.size, role: "extra", assetId, created: Date.now() }, extra || {});
  }

  // Create with Claude
  const GEN_KINDS = [
    { id: "summary", label: "Summary", ask: "a clear summary: the main points in order under short headings, then a brief 'Why it matters' section" },
    { id: "outline", label: "Chapter outline", ask: "a chapter-by-chapter (or scene-by-scene) outline, with 2 to 4 bullet points for each chapter or scene" },
    { id: "ideas", label: "Key ideas map", ask: "a map of the key ideas: group related ideas under headings, show opposites with ↔ and cause and effect with →, and finish with a compact table of the ideas (idea, meaning, where it appears)" },
    { id: "people", label: "People & places", ask: "a guide to the people, gods, places and groups: a table with name, who or what, and role here; then a few lines on how the main figures relate to each other" },
    { id: "timeline", label: "Timeline", ask: "a timeline of events (in the story, or the history behind the text) as a table with when, what happens, and why it matters" },
    { id: "glossary", label: "Glossary", ask: "a glossary of difficult words, names and terms as a table with term, meaning in this book, and Eastern Armenian translation" },
    { id: "quiz", label: "Quiz", ask: "a quiz of 10 questions (a mix of multiple choice and short answer), then an 'Answers' section with one-line explanations" },
    { id: "quotes", label: "Key quotes", ask: "8 to 12 key short quotations (one line each, taken exactly from the text provided), each followed by a plain-language explanation" },
    { id: "lessons", label: "Lessons for today", ask: "practical lessons for modern life, each with where it comes from (chapter or page) and one concrete way to apply it" },
    { id: "custom", label: "Something else", ask: "" }
  ];
  const MATH = "Write all mathematics in LaTeX: $...$ inline and $$...$$ for displayed formulas (it will be typeset). ";
  const STUDY_KINDS = [
    { id: "s-quiz", label: "Quiz", type: "quiz" },
    { id: "s-cheat", label: "Cheat sheet", ask: "a one-page cheat sheet made only of tables, no prose: '## Definitions' (term | precise statement), '## Theorems and formulas' (name | statement in LaTeX | conditions), '## Methods' (name | steps, numbered inside the cell). Keep it to about one A4 page per 15 slides. Use the notation and language of the material" },
    { id: "s-summary", label: "Summary", ask: "a summary of at most 300 words: 5 to 8 bullet points in the order the material teaches them, then '## What to remember' with exactly 3 one-line points" },
    { id: "s-similar", label: "Practice", ask: "a new practice sheet of exercises similar to the ones in the material: for each exercise in it, write one new exercise of the same type, topic and difficulty that practises the same skill, but with different numbers, functions, matrices, data or setting. Number them to match the original (for example '## Exercise 1′' or '## Aufgabe 1′') and keep the same sub-parts (a), (b), … Under each exercise put its complete step-by-step solution under a '### Solution' heading (or '### Lösung' if the material is in German) so it stays hidden until the student opens it. Make sure every new exercise is solvable and every solution is correct: check the arithmetic and any results you state. If the material has no exercises, write 4 to 6 exercises on its main topics in the same way" },
    { id: "s-visual", label: "Visual", type: "visual", ask: "1 to 3 visualisations that make the key ideas easy to see: for example a diagram of how concepts relate, a flowchart of an algorithm, a plot of a function or of an error behaviour, or a geometric picture. For each one write a ## heading, then a ```svg code block containing ONE complete standalone SVG (with xmlns and a viewBox about 720 wide; white or transparent background; dark text of at least 14px; clear colours; labelled axes and parts; no scripts, no external links or images, no foreignObject; put formulas in <text> using plain Unicode such as x², ε, ‖A‖, √), then 2 to 4 sentences explaining what it shows. Compute plotted points carefully so curves are correct" }
  ];
  let genKind = LS.get("tbr.genKind", "summary"), genMode = null;
  const GS = {}; // "Create with Claude" jobs, one per item
  const genKinds = $("genKinds"), genScope = $("genScope"), genFrom = $("genFrom"), genTo = $("genTo"), genExtra = $("genExtra"), genStatus = $("genStatus"), genPreview = $("genPreview");
  const studyMode = () => !!book && isCourseItem(book);
  const kindList = () => (studyMode() ? STUDY_KINDS : GEN_KINDS);
  function buildKinds() {
    const mode = studyMode() ? "study-" + book.kind + (courseOf(book) ? "-c" : "") : "book";
    if (mode === genMode) return;
    genMode = mode; genKinds.textContent = "";
    kindList().forEach(k => {
      const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "radio"); b.dataset.k = k.id; b.textContent = k.label;
      b.onclick = () => { genKind = k.id; LS.set(studyMode() ? "tbr.genKindS" : "tbr.genKind", genKind); syncGen(); };
      genKinds.appendChild(b);
    });
    genKind = LS.get(studyMode() ? "tbr.genKindS" : "tbr.genKind", kindList()[0].id);
    if (!kindList().some(k => k.id === genKind)) genKind = kindList()[0].id;
    // the "covering" choices
    const st = studyMode(), unit = book && isSlideish(book.kind) ? "slide" : "page";
    genScope.textContent = "";
    const isDeck = st && isSlideish(book.kind);
    [["section", "This topic"], ["page", isDeck ? "This slide" : "This page"], ["range", "Pages I choose"], ["book", st ? (isDeck ? (book.kind === "exslides" ? "These exercise slides" : "This slide deck") : book.kind === "exercise" ? "The whole sheet" : book.kind === "doc" ? "The whole document" : "All of these notes") : "The whole book"], ["items", isDeck ? "Slide decks I choose" : "Items I choose from the course"], ["course", "The whole course"]]
      .forEach(([v, l]) => { if ((v === "course" || v === "items") && !(st && courseOf(book))) return; const o = document.createElement("option"); o.value = v; o.textContent = l; (v === "range" || v === "items" || v === "course" ? (genScope._more || (genScope._more = Object.assign(document.createElement("optgroup"), { label: "Choose…" }))) : genScope).appendChild(o); });
    if (genScope._more) { genScope.appendChild(genScope._more); genScope._more = null; }
    if (book && book.sections && book.sections.length) genScope.value = "section";
    $("genFromL").querySelector("span").textContent = "From page"; $("genToL").querySelector("span").textContent = "To page";
    $("genHy").closest("label").hidden = st; if (st) $("genHy").checked = false;
  }
  // Final slides only: the last page of each built-up slide, for any deck whose steps are known
  function framesOfBook(b) {
    const mf = b && mainFile(b); if (!mf) return null;
    if (pdf && doc && doc.key === mf.key && framesFor === mf.key && finals) return finals.length < numPages ? finals : null;
    if (isMerged(b)) return Array.isArray(b.frames) && b.frames.length && b.frames.length < (b.pages || 0) ? b.frames : null;
    const l = LS.get("tbr.frames:" + mf.key + ":" + (b.pages || 0), null);
    return Array.isArray(l) && l.length && l.length < (b.pages || 0) ? l : null;
  }
  const slideOfPage = (l, p) => { for (let i = 0; i < l.length; i++) if (l[i] >= p) return i + 1; return l.length; };
  const genSlides = () => { const fl = studyMode() && framesOfBook(book); return fl && $("genFinal").checked && !$("genFinalL").hidden ? fl : null; };
  function syncGenUnits() {
    const fl = studyMode() && framesOfBook(book);
    const lab = $("genFinalL"); lab.hidden = !fl;
    if (fl) {
      if (lab.dataset.for !== book.id) { lab.dataset.for = book.id; const k = "tbr.genFinal:" + mainFile(book).key; const pref = LS.get(k, null); $("genFinal").checked = pref == null ? !!LS.get("tbr.finalOnly:" + mainFile(book).key, true) : !!pref; }
      $("genFinalTxt").textContent = "Final slides only (" + fl.length + " slides instead of " + (book.pages || numPages) + " pages with every step)";
    }
    const sl = fl && $("genFinal").checked ? fl : null, unit = sl ? "slide" : "page";
    $("genFromL").querySelector("span").textContent = sl ? "From slide" : "From page"; $("genToL").querySelector("span").textContent = sl ? "To slide" : "To page";
    if (genFrom.dataset.unit && genFrom.dataset.unit !== unit && genFrom.dataset.auto === "1" && pdf) {
      // the range was never changed by hand: start it again from where the reader is
      if (sl) { const i = slideOfPage(sl, current); genFrom.value = i; genTo.value = Math.min(sl.length, i + 9); }
      else { genFrom.value = current; genTo.value = Math.min(numPages || current, current + 9); }
    } else if (genFrom.dataset.unit && genFrom.dataset.unit !== unit && fl && genFrom.value) {
      const conv = v => { v = parseInt(v, 10) || 1; return unit === "slide" ? slideOfPage(fl, v) : fl[Math.max(1, Math.min(fl.length, v)) - 1]; };
      genFrom.value = conv(genFrom.value); if (genTo.value) genTo.value = conv(genTo.value);
    }
    { const ro = genScope.querySelector('option[value="range"]'); if (ro) ro.textContent = sl ? "Slides I choose" : "Pages I choose"; }
    genFrom.dataset.unit = unit;
    genFrom.max = genTo.max = sl ? sl.length : (numPages || "");
  }
  $("genFinal").onchange = () => { if (book) LS.set("tbr.genFinal:" + mainFile(book).key, $("genFinal").checked); syncGen(); };
  function syncGen() {
    buildKinds(); paintGen(); syncGenUnits();
    genKinds.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", String(b.dataset.k === genKind)));
    $("genExtraLbl").textContent = genKind === "custom" ? "What should Claude make?" : "Anything to focus on? (optional)";
    genExtra.placeholder = "";
    const sc = genScope.value;
    $("genFromL").hidden = $("genToL").hidden = sc !== "range";
    renderGenItems(sc === "items");
    const sec = genScope.querySelector('option[value="section"]');
    if (sec) { sec.hidden = !(book && book.sections && book.sections.length); if (sec.hidden && sc === "section") genScope.value = "page"; }
    if (!genFrom.value && pdf) {
      const sl = genSlides();
      if (sl) { const i = slideOfPage(sl, current); genFrom.value = i; genTo.value = Math.min(sl.length, i + 9); }
      else { genFrom.value = current; genTo.value = Math.min(numPages || current, current + 9); }
      genFrom.dataset.unit = sl ? "slide" : "page"; genFrom.dataset.auto = "1";
    }
  }
  genFrom.addEventListener("input", () => { genFrom.dataset.auto = ""; });
  genTo.addEventListener("input", () => { genFrom.dataset.auto = ""; });
  genScope.onchange = syncGen;
  // "Slide decks I choose": a checklist of the course's slides (and notes and sheets)
  let genItemsFor = null;
  function renderGenItems(show) {
    const box = $("genItems"); box.hidden = !show; if (!show || !book) return;
    const crs = courseOf(book); if (!crs) { box.hidden = true; return; }
    if (genItemsFor === book.id + ":" + books.length) return;
    genItemsFor = book.id + ":" + books.length;
    const its = books.filter(x => isCourseItem(x) && x.courseId === crs.id && mainFile(x)).sort(itemSort);
    box.textContent = "";
    const top = document.createElement("div"); top.className = "gi-all";
    const mk = (t, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "linkbtn"; b.textContent = t; b.onclick = fn; return b; };
    top.append(mk("All slide decks", () => box.querySelectorAll("input").forEach(i => (i.checked = i.dataset.kind === "slides" || i.dataset.kind === "exslides"))), mk("Everything", () => box.querySelectorAll("input").forEach(i => (i.checked = true))), mk("None", () => box.querySelectorAll("input").forEach(i => (i.checked = false))));
    box.appendChild(top);
    for (const [kd, lbl] of [["slides", "Slide decks"], ["exslides", "Exercise slides"], ["lecture", "Lecture notes"], ["exercise", "Exercise sheets"], ["doc", "Documents"]]) {
      const l = its.filter(x => x.kind === kd); if (!l.length) continue;
      const h = document.createElement("h5"); h.textContent = lbl; box.appendChild(h);
      l.forEach(x => {
        const lab = document.createElement("label"); const cb = document.createElement("input"); cb.type = "checkbox"; cb.value = x.id; cb.dataset.kind = x.kind; cb.checked = x.id === book.id;
        const t = document.createElement("span"); t.textContent = (x.number != null && x.number !== "" ? x.number + " · " : "") + x.title;
        const sm = document.createElement("small"); sm.textContent = x.pages ? x.pages + " p." : "";
        lab.append(cb, t, sm); box.appendChild(lab);
      });
    }
  }

  async function mainPdfDoc(b, ownCopy) {
    const mf = mainFile(b || book);
    if (!ownCopy && pdf && doc && doc.key === mf.key) return { d: pdf, own: false };
    const blob = await getFileBlob(mf); if (!blob) return null;
    try { return { d: await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise, own: true }; } catch (e) { return null; }
  }
  // Study mode (slides, lecture notes, exercise sheets) always asks Claude Opus 5.5; if it can't answer, the most capable tier is used
  const STUDY_MODEL = { model: "claude-opus-5-5", modelTier: "complex" };
  const modelFor = b => (b && isCourseItem(b) ? STUDY_MODEL : {});
  // The Ask Claude chat (books and courses) always asks Opus 5.5 with high effort
  const CHAT_MODEL = { model: "claude-opus-5-5", modelTier: "complex", effort: "high" };
  // ---------- Claude reads the real pages ----------
  async function pageJpeg(d, n) {
    const pg = await d.getPage(n), v1 = pg.getViewport({ scale: 1 });
    const sc = Math.min(3, Math.max(0.6, Math.sqrt(1.3e6 / Math.max(1, v1.width * v1.height))));
    const vp = pg.getViewport({ scale: sc });
    const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
    await withTimeout(pg.render({ canvasContext: g, viewport: vp }).promise, 30000);
    const bl = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.82)); cv.width = 0; return bl;
  }
  async function imageSlots(sample) { try { const l = sample.limits ? await sample.limits() : null; return l && l.images ? Math.max(1, l.images.maxCount || 1) : 0; } catch (e) { return 0; } }
  // plan: [{ f: file, from, to (null = to the end), lbl }]. Returns { images, labels } when every page fits in one request,
  // otherwise { text } made by Claude reading the pages in small batches and writing down exactly what is on each (kept on this device for next time)
  async function readPages(plan, sample, say, forBook) {
    const N = Math.min(20, await imageSlots(sample)); if (!N) return null;
    const docs = [];
    try {
      const pages = [];
      for (const p of plan) {
        const blob = p.f && await getFileBlob(p.f); if (!blob) continue;
        const d = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise; docs.push(d);
        const a = Math.max(1, p.from || 1), b = Math.min(d.numPages, p.to || d.numPages);
        const ns = Array.isArray(p.only) && p.only.length ? p.only.filter(n => n >= a && n <= b) : Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
        for (const n of ns) pages.push({ d, f: p.f, n, lbl: (p.lbl ? p.lbl + ", " : "") + "page " + n });
      }
      if (!pages.length) return null;
      if (pages.length <= N) {
        const images = [], labels = [];
        for (const x of pages) { say("Looking at " + x.lbl + "…"); const bl = await pageJpeg(x.d, x.n); if (bl) { images.push(bl); labels.push("image " + images.length + " = " + x.lbl); } }
        return images.length ? { images, labels } : null;
      }
      const txt = new Map();
      for (const x of pages) { const t = await idbGet("tx:" + x.f.key + ":" + x.n); if (typeof t === "string" && t) txt.set(x, t); }
      const todo = pages.filter(x => !txt.has(x)), B = Math.min(N, 8), batches = [];
      for (let i = 0; i < todo.length; i += B) batches.push(todo.slice(i, i + B));
      let done = pages.length - todo.length;
      const prog = () => say("Claude is reading the pages… " + done + " of " + pages.length);
      prog();
      const runBatch = async bt => {
        const imgs = []; for (const x of bt) { const bl = await pageJpeg(x.d, x.n); if (bl) imgs.push(bl); }
        const pr = "Transcribe these " + bt.length + " pages of " + bookLine(forBook) + " exactly as they are. For each attached image, in order, first write a line '=== PAGE k ===' (k = 1 to " + bt.length + "), then everything on that page: all text in its original language; every formula in LaTeX ($...$ inline, $$...$$ displayed); tables as Markdown pipe tables; code as code blocks; and each figure, diagram or plot as [Figure: what it shows, its labels, and any values or curve shapes]. Keep headings and numbering (Definition 2.3, Satz 4.1, Aufgabe 2, slide titles). Do not summarise, skip, explain, correct or add anything. For an empty page write (empty page).";
        try {
          const res = await sample(pr, Object.assign({ task: "readPages", cache: false, images: imgs }, modelFor(forBook)));
          const parts = String((res && res.text) || "").split(/^\s*=+\s*PAGE\s+(\d+)\s*=+\s*$/mi);
          for (let i = 1; i < parts.length; i += 2) { const x = bt[+parts[i] - 1], t = (parts[i + 1] || "").trim(); if (x && t) { txt.set(x, t); idbPut("tx:" + x.f.key + ":" + x.n, t); } }
        } catch (e) { if (e && (e.code === "not_granted" || e.code === "rate_limited" || e.code === "sampling_disabled")) throw e; }
        for (const x of bt) if (!txt.has(x)) txt.set(x, "(text extracted from the PDF, formulas may be garbled) " + await textOf(x.d, x.n));
        done += bt.length; prog();
      };
      let qi = 0; const worker = async () => { while (qi < batches.length) await runBatch(batches[qi++]); };
      await Promise.all([worker(), worker()]);
      const LIM = 180000; let total = 0; for (const x of pages) total += (txt.get(x) || "").length + x.lbl.length + 4;
      const per = total > LIM ? Math.max(300, Math.floor(LIM / pages.length)) : Infinity;
      let text = ""; for (const x of pages) { const t = txt.get(x) || ""; text += "\n[" + x.lbl + "]\n" + (t.length > per ? t.slice(0, per) + " …" : t); }
      return { text, shortened: total > LIM };
    } finally { for (const d of docs) { try { d.destroy(); } catch (e) {} } }
  }
  async function textOf(d, n) { try { const tc = await (await d.getPage(n)).getTextContent(); return tc.items.map(i => i.str + (i.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim(); } catch (e) { return ""; } }

  async function generate() {
    if (!book) return;
    const gb = book;
    if (GS[gb.id] && GS[gb.id].busy) return;
    const kind = kindList().find(k => k.id === genKind) || kindList()[0];
    const st = studyMode();
    const extra = genExtra.value.trim();
    const pickedIds = genScope.value === "items" ? [...document.querySelectorAll("#genItems input:checked")].map(i => i.value) : null;
    if (pickedIds && !pickedIds.length) { genStatus.textContent = "Tick at least one slide deck, notes or sheet."; return; }
    const scopeV = genScope.value, fromV = genFrom.value, toV = genTo.value, hyV = $("genHy").checked, spoilV = noSpoil.checked;
    const mk0 = mainFile(gb).key, pos = (doc && doc.key === mk0 && pdf) ? current : ((gb.progress || {})[mk0] || 1);
    if (kind.id === "custom" && !extra) { genStatus.textContent = "Say what Claude should make."; genExtra.focus(); return; }
    const sample = await getSample();
    if (!sample) { genStatus.textContent = "Claude isn't available in this view. Open this page on claude.ai while signed in."; return; }
    // this job belongs to the item it was started in, whatever is open when it finishes
    const S = GS[gb.id] = { id: gb.id, busy: true, status: "", html: "", quiz: null, text: "", title: "", isQuiz: false, isVisual: false, kind: kind.id, actions: false, ver: Date.now() };
    const here = () => !!book && book.id === gb.id;
    const say = t => { S.status = t; if (here()) genStatus.textContent = t; };
    const show = html => { S.html = html; S.ver++; if (here()) { genPreview.hidden = !html; genPreview.innerHTML = html; genPreview.dataset.for = S.id + ":" + S.ver; genPreview.scrollTop = genPreview.scrollHeight; } };
    const finish = () => { S.busy = false; if (here()) paintGen(); };
    if (here()) paintGen();
    say("Reading the pages…");
    let courseText = null, courseDesc = "";
    let loadCourseText = null;
    let multiItems = null;
    if (st && (scopeV === "course" || scopeV === "items") && courseOf(gb)) {
      const crs = courseOf(gb);
      const its = books.filter(x => isCourseItem(x) && x.courseId === crs.id && (scopeV === "course" ? !isMerged(x) : pickedIds.includes(x.id))).sort(itemSort);
      multiItems = its;
      courseText = "";
      courseDesc = scopeV === "course" ? "the whole course \"" + crs.title + "\" (" + its.length + " slide decks, lecture notes and sheets)" : its.length + " chosen item" + (its.length === 1 ? "" : "s") + " of the course \"" + crs.title + "\": " + its.map(x => (KIND_LABEL[x.kind] || "") + (x.number != null && x.number !== "" ? " " + x.number : "") + " “" + x.title + "”").join(", ");
      loadCourseText = async () => {
      const per = Math.max(1500, Math.floor(60000 / Math.max(1, its.length)));
      let k = 0;
      for (const it of its) {
        say("Reading the course… " + (++k) + " of " + its.length);
        const mf = mainFile(it); const blob = mf && await getFileBlob(mf);
        if (!blob) { courseText += "\n\n[" + (KIND_CAPS[it.kind] || "LECTURE NOTES") + (it.number != null ? " " + it.number : "") + ": " + it.title + "] (file not on this device)"; continue; }
        try {
          const dd = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
          let t = "";
          for (let n = 1; n <= dd.numPages && t.length < per; n++) { const pt = await textOf(dd, n); if (pt) t += "\n[p. " + n + "] " + pt; }
          dd.destroy();
          courseText += "\n\n[" + (KIND_CAPS[it.kind] || "LECTURE NOTES") + (it.number != null ? " " + it.number : "") + ": " + it.title + "]\n" + t.slice(0, per);
        } catch (e) {}
      }
      };
    }
    const md0 = courseText !== null ? { d: null, own: false } : await mainPdfDoc(gb, true);
    if (!md0) { say("The book's PDF isn't on this device, so Claude can't read it. Open the book first."); finish(); return; }
    const d = md0.d, total = d ? d.numPages : 0;
    const mainKey = mainFile(gb).key;
    const unitW = isSlideish(gb.kind) ? "slide" : "page";
    const flist = st ? genSlides() : null; // final slides only
    let only = null;
    let from = 1, to = total, scopeDesc = st ? (gb.kind === "slides" ? "the whole slide deck" : gb.kind === "exslides" ? "all of these exercise-class slides" : gb.kind === "doc" ? "the whole document" : gb.kind === "exercise" ? "the whole exercise sheet" : "all of these lecture notes") : "the whole book";
    if (flist && (scopeV === "page" || scopeV === "range" || scopeV === "book")) {
      const K = flist.length, cur = slideOfPage(flist, pos);
      let a = 1, b = K;
      if (scopeV === "page") a = b = cur;
      else if (scopeV === "range") { a = Math.max(1, Math.min(K, parseInt(fromV, 10) || cur)); b = Math.max(a, Math.min(K, parseInt(toV, 10) || a)); }
      only = flist.slice(a - 1, b).filter(n => n <= total);
      from = only[0] || 1; to = only[only.length - 1] || total;
      scopeDesc = (scopeV === "book" ? scopeDesc : a === b ? "slide " + a : "slides " + a + "–" + b) + " (the final, complete version of each slide: " + only.length + " of the deck's " + K + " slides; the build-up steps are left out)";
    }
    else if (scopeV === "page") { from = to = pos; scopeDesc = unitW + " " + pos; }
    else if (scopeV === "range") { from = Math.max(1, parseInt(fromV, 10) || pos); to = Math.min(total, Math.max(from, parseInt(toV, 10) || from)); scopeDesc = unitW + "s " + from + "–" + to; }
    else if (scopeV === "section" && gb.sections) {
      const secs = gb.sections.slice().sort((a, b) => a.start - b.start);
      const i = secs.reduce((k, s, j) => (pos >= s.start ? j : k), 0);
      from = secs[i].start; to = (secs[i + 1] ? secs[i + 1].start - 1 : total); scopeDesc = secs[i].name + " (pages " + from + "–" + to + ")";
    }
    const BUDGET = 48000, count = only ? Math.max(1, only.length) : to - from + 1, per = Math.max(400, Math.floor(BUDGET / count));
    let text = "";
    const isCourseScope = courseText !== null;
    if (isCourseScope) { from = 1; to = 0; scopeDesc = courseDesc; }
    // Claude reads the actual pages: as images when they fit in one request, otherwise from its own page-by-page transcription
    let srcImages = null, srcLabels = null, viaPages = false, txShort = false;
    try {
      const plan = [];
      if (isCourseScope) {
        for (const it of multiItems || []) { const mf = mainFile(it); if (mf && isPdf(mf)) plan.push({ f: mf, from: 1, to: null, only: $("genFinal").checked && !$("genFinalL").hidden ? framesOfBook(it) : null, lbl: (KIND_LABEL[it.kind] || "Item") + (it.number != null && it.number !== "" ? " " + it.number : "") + " “" + it.title + "”" }); }
      } else plan.push({ f: mainFile(gb), from, to, only, lbl: "" });
      const r = await readPages(plan, sample, say, gb);
      if (r) { viaPages = true; if (r.images) { srcImages = r.images; srcLabels = r.labels; } else { text = r.text; txShort = r.shortened; } }
    } catch (e) { if (e && (e.code === "not_granted" || e.code === "rate_limited")) { say(e.code === "rate_limited" ? "Too many requests just now. Wait a minute, then try again." : "Claude wasn't given permission. Try again and allow it when prompted."); if (md0.own && d) { try { d.destroy(); } catch (e2) {} } finish(); return; } }
    if (!viaPages) {
      if (isCourseScope) { await loadCourseText(); text = courseText; }
      else for (const n of (only || Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i))) {
        const t = await textOf(d, n);
        if (t) text += "\n[page " + n + "]\n" + (t.length > per ? t.slice(0, per) + " …" : t);
        if (n % 20 === 0) say("Reading the pages… " + (only ? only.indexOf(n) + 1 : n - from + 1) + " of " + count);
      }
    }
    // For similar exercises, Claude also sees the sheet itself, so it can copy its exact layout
    let simImages = srcImages;
    if (kind.id === "s-similar" && d && !simImages && !viaPages) {
      try {
        const lim = sample.limits ? await sample.limits() : null;
        if (lim && lim.images) {
          simImages = [];
          for (let n = from; n <= to && simImages.length < 6; n++) {
            say("Looking at the sheet… page " + n);
            const pg = await d.getPage(n), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(2, 1300 / Math.max(1, v1.width)) });
            const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
            const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
            await withTimeout(pg.render({ canvasContext: g, viewport: vp }).promise, 30000);
            const bl = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.85)); cv.width = 0;
            if (bl) simImages.push(bl);
          }
          if (!simImages.length) simImages = null;
        }
      } catch (e) { simImages = null; }
    }
    if (md0.own && d) { try { d.destroy(); } catch (e) {} }
    const shortened = viaPages ? txShort : isCourseScope ? text.length >= 58000 : count * 2600 > BUDGET;
    const srcSentence = srcImages ? "The pages are attached as images (" + srcLabels.join("; ") + "): read them directly, including formulas, tables and figures." : viaPages ? "Base it on the transcription of the pages below, made by reading an image of every page (formulas in LaTeX, figures described as [Figure: …])" + (shortened ? "; it was shortened to fit, so fill small gaps with standard knowledge without contradicting it" : "") + "." : "";
    const textBlock = label => (text ? label + ":\n\"\"\"" + text + "\n\"\"\"" : "(The pages are the attached images.)");
    const spoil = !st && spoilV && scopeV !== "book" ? "Do not reveal or hint at events after page " + to + " of the book.\n" : "";
    const anchorAsk = isCourseScope ? "" : "\nLAST LINE: after everything else, on its own line, write ANCHOR: <page> | <phrase> where <page> is the page number (as labelled, between " + from + " and " + to + ") where the main topic of what you wrote is found, and <phrase> is 4 to 8 words copied exactly from the text of that page where it starts. This line is removed before the student sees it.";
    const prompt = (st && kind.id === "s-similar" ?
      "You are writing practice exercises for a university student, from " + bookLine(gb) + ". " + (simImages ? "Images of the sheet's pages are attached (" + (srcLabels || []).join("; ") + "): use them to see the exact layout, numbering, wording, tables, figures and formulas.\n" : srcSentence ? srcSentence + "\n" : "Its extracted text is below (formulas in the text may be garbled; reconstruct them from context).\n") +
      (extra ? "The student asks: \"" + extra + "\". Follow this exactly: if it names particular exercises (for example 'like Question 4'), write new versions of ONLY those exercises, as many as it asks for (one each if it doesn't say).\n" : "Write one new version of every exercise on the sheet, in the same order.\n") +
      "STRICT FORMAT RULE: each new exercise must look exactly like the original exercise it copies, as if it came from the same sheet. Keep identical: the label and numbering style (e.g. 'Question 4', 'Aufgabe 4', 'Exercise 2.3', 'Problem 1'), any title after the label, point values, the order and labels of sub-parts ((a), (b) / i), ii) / 1., 2.), the wording pattern of the instructions ('Show that…', 'Compute…', 'Begründen Sie…', 'Implement…'), how given data is presented (formulas, tables, matrices, code skeletons, figure descriptions, multiple-choice options), units and notation, and the type of answer expected. Write in the sheet's language. " +
      "Change ONLY the concrete content (numbers, functions, matrices, data, names, the scenario) so that it practises exactly the same skill at the same difficulty and needs the same solution steps. Do not add hints, remarks, extra sub-parts, '′' marks, 'similar to' notes or explanations that the original does not have, and do not drop anything it has.\n" +
      "Every new exercise must be solvable with the information given. After each exercise, write its complete step-by-step solution under a '### " + "Solution' heading, or '### Lösung' if the sheet is in German (this heading folds the solution away until the student opens it). Check every calculation and result before you write it.\n" + MATH +
      "Format as Markdown: first one line '# Practice: <the sheet's title or number>', then each exercise starting with a '## ' heading that is exactly its label as the original writes it (for example '## Question 4 (6 points)'), followed by the exercise text and its solution. Use pipe tables and code blocks where the original has tables or code. No preamble and no closing remarks.\n\n" +
      textBlock("TEXT OF THE SHEET")
      : st ?
      "You are making study material for a university student, from " + bookLine(gb) + ".\n" +
      "Make " + (kind.id === "custom" ? "this: " + extra : kind.ask) + ".\n" +
      (kind.id !== "custom" && extra ? "The student asks you to: " + extra + "\n" : "") +
      "It covers " + scopeDesc + ". " + (srcSentence || "Base it on the extracted text below (from slides, exercise-class slides, lecture notes or an exercise sheet, so formulas may be garbled; reconstruct them correctly from context" + (shortened ? ", and the text was shortened to fit, so fill gaps with standard knowledge of the subject without contradicting it" : "") + ").") + " Follow the notation and terminology of the material. Refer to " + (gb.kind === "slides" ? "slide" : "page") + " numbers where helpful.\n" + MATH +
      "Write in the language of the material. Format as Markdown: start with one '# ' title line naming the material and what it covers (for example '# Formula sheet: LU factorization, slides 1–28'), then use ## headings, lists and pipe tables where they help. No preamble and no closing remarks.\n\n" +
      textBlock("TEXT")
      :
      "You are making a study material for a reader of " + bookLine(gb) + ".\n" +
      "Make " + (kind.id === "custom" ? "this: " + extra : kind.ask) + ".\n" +
      (kind.id !== "custom" && extra ? "The reader asks you to: " + extra + "\n" : "") +
      "It covers " + scopeDesc + ". " + (srcSentence || "Base it on the OCR text below, which may contain misread characters" + (shortened ? " and has been shortened to fit, so use your knowledge of this book to fill gaps, without contradicting the text" : "") + ".") + " Mention page numbers where helpful.\n" + spoil +
      (hyV || kind.id === "glossary" ? "Give Eastern Armenian translations (in Armenian script) for key terms, in brackets after the term.\n" : "") +
      "Write in English. Format as Markdown: start with one '# ' title line that names the material and what it covers (for example '# Summary: Antigone, pages 25–40'), then use ## headings, bullet lists and pipe tables where they help. No preamble and no closing remarks.\n\n" +
      textBlock("TEXT")) + anchorAsk;
    const anchorOf = (pg, phrase) => { let n = parseInt(pg, 10); if (!(n >= from && n <= to)) n = isCourseScope ? 1 : from; return { page: Math.max(1, n || 1), phrase: String(phrase || "").trim().slice(0, 120) }; };
    const splitAnchor = t => { const m = String(t || "").match(/\n?[ \t]*\**ANCHOR:?\**\s*(?:page\s*)?(\d+)\s*[|·-]\s*([^\n]*)\s*$/i); return m ? { text: t.slice(0, m.index).trimEnd(), anchor: anchorOf(m[1], m[2].replace(/^["“]|["”]$/g, "")) } : { text: String(t || "").replace(/\n[ \t]*ANCHOR:?[^\n]*$/i, ""), anchor: null }; };
    if (st && kind.type === "quiz") {
      say("Claude is writing the quiz…");
      show('<p class="hint">Writing questions…</p>');
      const qp = "You are writing a quiz for a university student, from " + bookLine(gb) + ". It covers " + scopeDesc + ".\n" +
        (extra ? "The student asks: " + extra + "\n" : "") +
        "Write 10 multiple-choice questions that test understanding (concepts, definitions, which method or formula applies, short calculations, common mistakes), not trivia. Each has 4 options with exactly one correct. Vary the position of the correct option. " + MATH +
        (srcSentence || "Base it on the extracted text below (formulas may be garbled; reconstruct them from context" + (shortened ? "; it was shortened to fit" : "") + ").") + " Write in the language of the material.\n" +
        "Return ONLY a JSON object: {\"title\": \"Quiz: <topic>\", \"questions\": [{\"question\": string, \"options\": [4 strings], \"answer\": index of the correct option (0-3), \"explanation\": one or two sentences on why it is right}], \"anchor\": {\"page\": the page number (from the [page N] markers) where the quiz's main topic is found, \"phrase\": 4 to 8 words copied exactly from that page where it starts}}.\n\n" + textBlock("TEXT");
      try {
        let data;
        const qo = Object.assign({ task: "quiz", cache: false, modelTier: "complex" }, modelFor(gb), srcImages ? { images: srcImages } : {});
        if (typeof sample.json === "function") data = await sample.json(qp, qo);
        else { const r = await sample(qp, qo); const t = (r && r.text) || ""; data = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
        if (!data || !Array.isArray(data.questions) || !data.questions.length) throw { code: "empty" };
        S.anchor = data.anchor && !isCourseScope ? anchorOf(data.anchor.page, data.anchor.phrase) : anchorOf(from, "");
        S.isQuiz = true; S.quiz = data; S.html = ""; S.ver++; S.text = JSON.stringify(data); S.title = String(data.title || "Quiz").slice(0, 160);
        S.actions = true; if (here()) genExtra.value = ""; say("Done. Try it here, or save it to keep it with " + (isSlideish(gb.kind) ? "these slides." : gb.kind === "exercise" ? "this sheet." : "these notes."));
      } catch (e) {
        const code = e && e.code;
        S.html = ""; S.quiz = null; S.ver++;
        say(code === "not_granted" ? "Claude wasn't given permission. Try again and allow it when prompted." : code === "rate_limited" ? "Too many requests just now. Wait a minute, then try again." : "Couldn't create the quiz this time. Try again, or choose fewer pages.");
      }
      finish(); return;
    }
    if (st && kind.type === "visual") S.isVisual = true;
    say("Claude is writing…");
    show("");
    S.ctl = typeof AbortController === "function" ? new AbortController() : null;
    try {
      const res = await sample(prompt, Object.assign({ task: "materials", cache: false, modelTier: "complex", onText: ({ text }) => { if (text && text !== "Thinking...") show(md(splitAnchor(text).text)); } }, modelFor(gb), simImages ? { images: simImages } : {}, S.ctl ? { signal: S.ctl.signal } : {}));
      const sp0 = splitAnchor(((res && res.text) || "").trim());
      S.text = sp0.text.trim(); S.anchor = sp0.anchor || anchorOf(from, "");
      if (!S.text) throw { code: "empty" };
      S.html = md(S.text); S.ver++;
      const tm = S.text.match(/^\s*#\s+(.+)$/m);
      S.title = tm ? tm[1].replace(/[*_`]/g, "").trim() : kind.label + " – " + scopeDesc;
      S.actions = true; if (here()) genExtra.value = "";
      say(res && res.truncated ? "Done, but it was cut short. Try a smaller range for the full version." : "Done. Save it to keep it with " + (st ? (isSlideish(gb.kind) ? "these slides." : gb.kind === "exercise" ? "this sheet." : "these notes.") : "the book."));
    } catch (e) {
      const code = e && e.code;
      say(code === "not_granted" ? "Claude wasn't given permission. Try again and allow it when prompted." : code === "rate_limited" ? "Too many requests just now. Wait a minute, then try again." : "Couldn't create it this time. Try again, or choose fewer pages.");
      if (!S.text) { S.html = ""; S.ver++; }
    }
    finish();
  }
  // Show the "Create with Claude" state of the item that is open now
  function paintGen() {
    const S = book && GS[book.id];
    $("genGo").disabled = !!(S && S.busy);
    $("genActions").hidden = !(S && S.actions);
    genStatus.textContent = S ? S.status || "" : "";
    if (!S || (!S.html && !S.quiz)) { genPreview.hidden = true; genPreview.innerHTML = ""; genPreview.dataset.for = ""; return; }
    genPreview.hidden = false;
    const tag = S.id + ":" + S.ver;
    if (genPreview.dataset.for === tag) return;
    genPreview.dataset.for = tag;
    if (S.quiz) renderQuiz(S.quiz, genPreview, { book: books.find(b => b.id === S.id) || book, anchor: S.anchor });
    else { genPreview.innerHTML = S.html; genPreview.scrollTop = S.busy ? genPreview.scrollHeight : 0; genPreview.querySelectorAll(".mdfig img").forEach(img => img.onclick = () => zoomImg(img.src, img.alt)); }
  }
  $("genGo").onclick = generate;
  $("genAgain").onclick = generate;
  $("genDiscard").onclick = () => { if (book) delete GS[book.id]; paintGen(); };
  $("genSave").onclick = async () => {
    const S = book && GS[book.id];
    if (!S || !S.text || S.busy) return;
    const bid = S.id, st = studyMode();
    $("genSave").disabled = true; genStatus.textContent = "Saving…";
    try {
      const rec = await makeMdFile(S.title, S.text, Object.assign({ generated: true }, S.isQuiz ? { quiz: true } : {}, S.isVisual ? { visual: true } : {}, S.kind === "s-examples" ? { example: true } : {}, S.kind === "s-similar" ? { practice: true } : {}, S.anchor ? { anchor: S.anchor } : {}));
      // save to the item the material was made for
      if (book && book.id === bid) await saveBookFiles((freshBook().files || []).concat([rec]));
      else { const tb = books.find(x => x.id === bid); if (tb) await libStore.save(Object.assign({}, tb, { files: (tb.files || []).concat([rec]) })); }
      delete GS[bid];
      if (book && book.id === bid) { paintGen(); genStatus.textContent = st ? "Saved." : "Saved to Materials."; const f = (book.files || []).find(x => x.key === rec.key); if (f) openDoc(f); }
    } catch (e) { if (book && book.id === bid) genStatus.textContent = e && e.code === "quota_exceeded" ? "Your storage is full. Remove some materials first." : "Couldn't save it. Try again."; }
    $("genSave").disabled = false;
  };


  // "Create a similar quiz": same topics and level as the quiz on screen, new questions
  async function makeSimilarQuiz(data, ctx, say) {
    const gb = (ctx.book && (books.find(b => b.id === ctx.book.id) || ctx.book)) || book;
    if (!gb || !data) return { msg: "Open the slides or notes this quiz belongs to first." };
    const sample = await getSample();
    if (!sample) return { msg: "Claude isn't available in this view. Open this page on claude.ai while signed in." };
    const anchor = ctx.anchor || (ctx.file ? anchorFor(ctx.file) : null);
    let text = "";
    try {
      say("Reading the pages the quiz is about…");
      const m0 = await mainPdfDoc(gb, true);
      if (m0 && m0.d) {
        const tot = m0.d.numPages, p = anchor && anchor.page ? anchor.page : 1;
        const fl = framesOfBook(gb);
        const list = fl ? (i => fl.slice(Math.max(0, i - 4), i + 7))(slideOfPage(fl, p)) : Array.from({ length: Math.min(tot, p + 8) - Math.max(1, p - 3) + 1 }, (_, i) => Math.max(1, p - 3) + i);
        for (const n of list) { if (text.length >= 16000 || n > tot) break; const t = await textOf(m0.d, n); if (t) text += "\n[page " + n + "]\n" + t.slice(0, 2200); }
        if (m0.own) { try { m0.d.destroy(); } catch (e) {} }
      }
    } catch (e) {}
    const qs = (data.questions || []).filter(q => q && q.question);
    const nQ = Math.max(5, Math.min(15, qs.length || 10));
    const base = String(data.title || "Quiz").replace(/\s*\((?:set|Set)\s*\d+\)\s*$/, "");
    const mset = String(data.title || "").match(/\((?:set|Set)\s*(\d+)\)\s*$/);
    const title = base + " (set " + (mset ? +mset[1] + 1 : 2) + ")";
    const qp = "You are writing a quiz for a university student, from " + bookLine(gb) + ".\n" +
      "The student just took the quiz below and wants a SIMILAR one: the same topics, the same difficulty and the same kind of questions (concepts, definitions, which method or formula applies, short calculations, common mistakes), but every question must be new. Do not repeat or lightly reword any question below; use different examples, numbers, words and cases, and vary which option is correct.\n" +
      (Array.isArray(data.missed) && data.missed.length ? "The student got questions " + data.missed.join(", ") + " wrong. Make about 60% of the new questions target the concepts behind those.\n" : "") +
      "Write " + nQ + " multiple-choice questions. Each has 4 options with exactly one correct. Check every answer before you write it. " + MATH +
      "Write in the language of the quiz below.\n" +
      "Return ONLY a JSON object: {\"title\": string, \"questions\": [{\"question\": string, \"options\": [4 strings], \"answer\": index of the correct option (0-3), \"explanation\": one or two sentences on why it is right}]}\n\n" +
      "THE QUIZ THE STUDENT TOOK:\n\"\"\"" + JSON.stringify({ title: data.title, questions: qs.map(q => ({ question: q.question, options: q.options, answer: q.answer })) }) + "\n\"\"\"" +
      (text ? "\n\nTEXT OF THE PAGES IT IS ABOUT (formulas may be garbled; reconstruct them from context):\n\"\"\"" + text + "\n\"\"\"" : "");
    say("Claude is writing a similar quiz…");
    try {
      let out;
      const qo = Object.assign({ task: "similarQuiz", cache: false, modelTier: "complex" }, modelFor(gb));
      if (typeof sample.json === "function") out = await sample.json(qp, qo);
      else { const r = await sample(qp, qo); const t = (r && r.text) || ""; out = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
      if (!out || !Array.isArray(out.questions) || !out.questions.length) throw { code: "empty" };
      out.title = title;
      return { data: out, anchor };
    } catch (e) {
      const code = e && e.code;
      return { msg: code === "not_granted" ? "Claude wasn't given permission. Try again and allow it when prompted." : code === "rate_limited" ? "Too many requests just now. Wait a minute, then try again." : "Couldn't write a similar quiz this time. Try again." };
    }
  }
  async function saveSimilarQuiz(data, ctx) {
    const bid = ctx.book ? ctx.book.id : book && book.id;
    const tb = books.find(x => x.id === bid) || (book && book.id === bid ? book : null);
    if (!tb) throw { code: "no_book" };
    const rec = await makeMdFile(String(data.title || "Quiz"), JSON.stringify(data), Object.assign({ generated: true, quiz: true }, ctx.anchor ? { anchor: ctx.anchor } : {}));
    if (book && book.id === bid) await saveBookFiles((freshBook().files || []).concat([rec]));
    else await libStore.save(Object.assign({}, tb, { files: (tb.files || []).concat([rec]) }));
    return rec;
  }
  function renderQuiz(data, into, ctx) {
    ctx = ctx || {};
    into.textContent = "";
    const qs = (data && Array.isArray(data.questions) ? data.questions : []).filter(q => q && q.question && Array.isArray(q.options) && q.options.length >= 2);
    const wrap = document.createElement("div"); wrap.className = "quiz";
    const head = document.createElement("div"); head.className = "qhead";
    const h = document.createElement("h1"); h.className = "mdt"; h.innerHTML = md(String(data && data.title || "Quiz")).replace(/^<p>|<\/p>$/g, "");
    const sc = document.createElement("span"); sc.className = "score";
    head.append(h, sc);
    if (ctx.fresh) {
      // a quiz Claude just wrote from another one: keep it or go back
      const bar = document.createElement("div"); bar.className = "qnew";
      const t = document.createElement("span"); t.className = "t";
      const sv = document.createElement("button"); sv.type = "button"; sv.className = "btn sm"; sv.textContent = "Save quiz";
      const bk = document.createElement("button"); bk.type = "button"; bk.className = "btn outline sm"; bk.textContent = "Back to the original";
      const paintBar = () => { t.textContent = ctx.saved ? "Saved with the other quizzes. It also gets its own tag on the page." : "New quiz on the same topics, with different questions. It isn't saved yet."; sv.hidden = !!ctx.saved; };
      sv.onclick = async () => {
        sv.disabled = true; t.textContent = "Saving…";
        try { const rec = await saveSimilarQuiz(data, ctx); ctx.saved = true; ctx.file = rec; } catch (e) { t.textContent = e && e.code === "quota_exceeded" ? "Your storage is full. Remove some materials first." : "Couldn't save it. Try again."; sv.disabled = false; return; }
        sv.disabled = false; paintBar();
      };
      bk.onclick = () => renderQuiz(ctx.fresh.data, into, ctx.fresh.ctx);
      bk.hidden = !ctx.fresh.data;
      paintBar(); bar.append(t, sv, bk); wrap.appendChild(bar);
    }
    wrap.appendChild(head);
    let answered = 0, right = 0; const missed = [];
    const upd = () => { sc.textContent = answered ? right + " of " + answered + " right" + (answered === qs.length ? " · " + Math.round(right / qs.length * 100) + "%" : "") : qs.length + " questions"; };
    qs.forEach((q, i) => {
      const box = document.createElement("div"); box.className = "qz";
      const n = document.createElement("div"); n.className = "qn"; n.textContent = "Question " + (i + 1);
      const qq = document.createElement("div"); qq.className = "qq"; qq.innerHTML = md(String(q.question));
      const opts = document.createElement("div"); opts.className = "opts";
      const ans = Math.max(0, Math.min(q.options.length - 1, +q.answer || 0));
      const btns = q.options.map((o, j) => {
        const b = document.createElement("button"); b.type = "button"; b.className = "opt";
        const k = document.createElement("span"); k.className = "k"; k.textContent = "ABCDEFG"[j] || "";
        const t = document.createElement("span"); t.innerHTML = md(String(o)).replace(/^<p>|<\/p>$/g, "");
        b.append(k, t); opts.appendChild(b); return b;
      });
      const why = document.createElement("div"); why.className = "why"; why.hidden = true;
      btns.forEach((b, j) => b.onclick = () => {
        btns.forEach(x => (x.disabled = true));
        btns[ans].classList.add("right"); if (j !== ans) b.classList.add("wrong");
        answered++; if (j === ans) right++; else missed.push(i + 1); upd();
        why.innerHTML = '<span class="verdict ' + (j === ans ? "ok\">Right." : "no\">Not quite.") + "</span> " + md(String(q.explanation || "")).replace(/^<p>|<\/p>$/g, "");
        why.hidden = false;
        if (answered === qs.length) again.hidden = false;
      });
      box.append(n, qq, opts, why); wrap.appendChild(box);
    });
    const tools = document.createElement("div"); tools.className = "qtools";
    const again = document.createElement("button"); again.type = "button"; again.className = "btn outline"; again.textContent = "Try again"; again.hidden = true;
    again.onclick = () => renderQuiz(data, into, ctx);
    const sim = document.createElement("button"); sim.type = "button"; sim.className = "btn"; sim.innerHTML = '<svg class="i"><use href="#i-spark"/></svg> New questions';
    sim.title = "Claude writes new questions on the same topics; the ones you missed get more weight";
    const stat = document.createElement("span"); stat.className = "qstat";
    sim.onclick = async () => {
      sim.disabled = true; stat.textContent = "Claude is writing a similar quiz…";
      if (missed.length) sim.dataset.missed = missed.join(",");
      const r = await makeSimilarQuiz(Object.assign({}, data, { missed: missed.slice() }), ctx, t2 => { stat.textContent = t2; });
      if (!into.isConnected || !wrap.isConnected) return;
      sim.disabled = false;
      if (r && r.data) { renderQuiz(r.data, into, { book: ctx.book, anchor: r.anchor, fresh: { data, ctx } }); into.scrollTop = 0; const sp = into.closest(".mdpage, #mdDoc, .p2body"); if (sp) sp.scrollTop = 0; }
      else stat.textContent = (r && r.msg) || "Couldn't write a similar quiz this time. Try again.";
    };
    tools.append(again, sim, stat);
    wrap.appendChild(tools);
    upd(); into.appendChild(wrap);
    into.querySelectorAll("img.mdimg, .mdfig img").forEach(img => img.onclick = () => zoomImg(img.src, img.alt));
  }

  // Notes from the earlier version become Materials documents (one per note)
  async function migrateNotes() {
    if (LS.get("tbr.notesMigrated", false)) return;
    const c = await dbReady; await libReady;
    let items = LS.get("tbr.notes", []).map(n => ({ n, col: null }));
    let col = null;
    if (c) { try { col = c.db.doc("data/users/" + c.uid + "/notes").collection("items"); const snap = await col.get(); items = items.concat(snap.docs.map(d => ({ n: Object.assign({ id: d.id }, d.data()), col }))); } catch (e) { return; } }
    if (!items.length) { LS.set("tbr.notesMigrated", true); return; }
    const byBook = new Map();
    items.forEach(x => { const k = x.n.bookId; if (!byBook.has(k)) byBook.set(k, []); byBook.get(k).push(x); });
    let left = 0, moved = 0, target = null;
    for (const [bid, list] of byBook) {
      const b = books.find(x => x.id === bid);
      if (!b) { left += list.length; continue; }
      list.sort((a, z) => ((a.n.order ?? 1e9) - (z.n.order ?? 1e9)) || ((a.n.created || 0) - (z.n.created || 0)));
      let files = (b.files || []).slice();
      for (const { n } of list) {
        if (files.some(f => f.fromNote === n.id)) continue;
        const text = "# " + (n.title || "Note") + "\n\n" + (n.source ? "*" + n.source + "*\n\n" : "") + (n.body || "");
        files.push(await makeMdFile(n.title || "Note", text, { fromNote: n.id, created: n.created || Date.now() }));
        moved++;
      }
      try { await libStore.save(Object.assign({}, books.find(x => x.id === bid) || b, { files })); target = b; } catch (e) { left += list.length; continue; }
      for (const x of list) { if (x.col) { try { await x.col.doc(x.n.id).delete(); } catch (e) {} } }
    }
    LS.set("tbr.notes", []);
    if (!left) LS.set("tbr.notesMigrated", true);
    if (moved && target) { const msg = "Your " + moved + " notes are now in Materials for “" + target.title + "”."; if (!$("libView").hidden) toastLib(msg); else toast(msg, 4000); }
  }

