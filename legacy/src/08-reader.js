  // ---------- Reader ----------
  const canvas = $("page"), imgDoc = $("imgDoc"), stage = $("stage"), empty = $("empty"), sheet = $("sheet");
  const jump = $("jump"), docSel = $("docSel"), pageNum = $("pageNum"), pageInfo = $("pageInfo");
  const prevB = $("prev"), nextB = $("next"), zIn = $("zoomIn"), zOut = $("zoomOut"), zFit = $("zoomFit");
  const side = $("side"), where = $("where"), log = $("log"), hint = $("hint");
  const form = $("askForm"), qBox = $("q"), sendB = $("send"), noSpoil = $("noSpoil");
  const convo = $("convo"), convoToggle = $("convoToggle"), ctx = $("ctx"), pagePill = $("pagePill");
  let pdf = null, current = 1, zoom = 1, renderTask = null, pending = null, numPages = 0, mdText = "";
  // Slides built up step by step (Beamer overlays): show every step, or only the final, complete slide of each frame
  let finalOnly = false, finals = null, frameEnd = null, fIdx = null, framesFor = null;
  const textCache = new Map();
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";

  // A language version of the main file (lang + its own sections) gets the slider, topics and outline like the main file
  function topicDoc() { return !!doc && (doc.role === "main" || !!(doc.lang && Array.isArray(doc.sections) && doc.sections.length)); }
  function applyDocTopics() {
    if (!book) return;
    const st = books.find(x => x.id === book.id) || book;
    const T = doc && doc.role !== "main" && doc.lang && Array.isArray(doc.sections) && doc.sections.length
      ? { sections: doc.sections, subsections: doc.subsections || [], merged: doc.merged || null }
      : { sections: st.sections, subsections: st.subsections, merged: st.merged };
    book.sections = T.sections; book.subsections = T.subsections; book.merged = T.merged;
  }
  const sectionFor = p => (book && book.sections && topicDoc()) ? book.sections.reduce((s, x) => (p >= x.start ? x : s), { name: "Front matter", start: 1 }) : null;
  const printed = p => (book && book.printedOffset && doc && doc.role === "main" && p > book.printedOffset) ? p - book.printedOffset : null;
  const docLabel = f => f.role === "main" ? "Book" : f.title ? f.title : f.name.replace(/\.(pdf|png|jpe?g|webp|gif|md)$/i, "");

  // Next / previous item of the same kind in the same course (slides → slides, sheets → sheets, notes → notes)
  function siblings(b) {
    if (!b || !isCourseItem(b) || !b.courseId) return [];
    return books.filter(x => x.courseId === b.courseId && x.kind === b.kind && !mergedHome(x)).sort(itemSort);
  }
  function neighbour(b, step) { const l = siblings(b), i = l.findIndex(x => x.id === b.id); return i < 0 ? null : l[i + step] || null; }
  const SEQ_WORD = { slides: "slides", exslides: "exercise slides", lecture: "notes", exercise: "sheet", doc: "document" };
  const seqName = x => (x.number != null && x.number !== "" ? (x.kind === "exercise" ? "Sheet " : "Lecture ") + x.number + ": " : "") + x.title;
  function updateSeqNav() {
    const nav = $("seqNav"); if (!nav) return;
    const on = !!book && isCourseItem(book) && !!book.courseId && siblings(book).length > 1 && doc && doc.role === "main";
    nav.hidden = !on; if (!on) return;
    const w = SEQ_WORD[book.kind] || "item";
    const l = siblings(book), i = l.findIndex(x => x.id === book.id), sel = $("seqSel");
    sel.textContent = "";
    l.forEach((x, k) => { const o = document.createElement("option"); o.value = x.id; o.textContent = (k + 1) + ". " + seqName(x); if (x.id === book.id) o.selected = true; sel.appendChild(o); });
    sel.title = "Switch " + w + " (" + (i + 1) + " of " + l.length + ")"; $("seqCnt").textContent = (i + 1) + "/" + l.length; sel.setAttribute("aria-label", sel.title);
  }
  $("seqSel").onchange = e => { const x = siblings(book).find(y => String(y.id) === e.target.value); if (x && x.id !== book.id) openBook(x.id); };
  function seqEndCard() {
    const nx = book && isCourseItem(book) && doc && doc.role === "main" ? neighbour(book, 1) : null; if (!nx) return null;
    const bt = document.createElement("button"); bt.type = "button"; bt.className = "seqend";
    const tx = document.createElement("div"); const sm = document.createElement("small"); sm.textContent = "Next " + (SEQ_WORD[nx.kind] || "item");
    const b2 = document.createElement("b"); b2.textContent = seqName(nx); tx.append(sm, b2);
    const go = document.createElement("span"); go.className = "go"; go.innerHTML = '<svg class="i"><use href="#i-next"/></svg>';
    bt.append(tx, go); bt.onclick = () => openBook(nx.id); return bt;
  }
  function refreshBookChrome() {
    updateSeqNav();
    { const ns = document.getElementById("noSpoilLbl"); if (ns) ns.hidden = !book || kindOf(book) !== "book"; }
    if (!book) return;
    if (doc) { const fr = (book.files || []).find(x => x.key === doc.key); if (fr) doc = fr; }
    applyDocTopics();
    $("bookTitle").textContent = book.title;
    docSel.textContent = "";
    (book.files || []).forEach(f => { const o = document.createElement("option"); o.value = f.key; o.textContent = f.role === "main" ? "Book: " + book.title : "Material: " + docLabel(f); docSel.appendChild(o); });
    docSel.hidden = (book.files || []).length < 2;
    if (doc) docSel.value = doc.key;
    jump.textContent = ""; const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "Go to…"; jump.appendChild(o0);
    if (isMerged(book)) {
      const g1 = document.createElement("optgroup"); g1.label = "Topics";
      (book.sections || []).forEach(s => { const o = document.createElement("option"); o.value = s.start; o.textContent = s.name; g1.appendChild(o); });
      const g2 = document.createElement("optgroup"); g2.label = "Lectures";
      book.merged.sources.forEach(sx => { const o = document.createElement("option"); o.value = sx.start; o.textContent = lecName(sx) + (sx.number != null ? ": " + sx.title : ""); g2.appendChild(o); });
      if (g1.children.length) jump.appendChild(g1); jump.appendChild(g2);
    } else
    (book.sections || []).forEach(s => { const o = document.createElement("option"); o.value = s.start; o.textContent = s.name; jump.appendChild(o); });
    jump.hidden = !(book.sections && book.sections.length && topicDoc());
    applyPanelMode();
    syncLangBtn();
  }

  async function openBook(id, key, page) {
    {
      const b0 = books.find(x => x.id === id), h = b0 && mergedHome(b0);
      if (h && (!key || key === (mainFile(b0) || {}).key)) {
        const mk = (mainFile(h.deck) || {}).key, cur = (h.deck.progress || {})[mk] || 0;
        const inside = cur >= h.src.start && cur < h.src.start + h.src.pages;
        return openBook(h.deck.id, null, page ? h.src.start + Math.min(h.src.pages, page) - 1 : inside ? undefined : h.src.start);
      }
    }
    const b = books.find(x => x.id === id); if (!b) return;
    book = Object.assign({}, b, { progress: Object.assign({}, b.progress || {}) });
    LS.set("tbr.lastBook", id);
    renderChat(); if (typeof paintGen === "function") { genExtra.value = ""; paintGen(); }
    showView("read");
    const f = (key && (book.files || []).find(x => x.key === key)) || mainFile(book);
    await openDoc(f, page);
    renderMarkList(); updateCounts();
    // remember when it was opened (one write)
    try { await libStore.save(Object.assign({}, b, { lastOpened: Date.now(), progress: book.progress })); } catch (e) {}
  }

  const LANG_TOPIC = { de: { "Intro": "Einführung", "Introduction": "Einführung", "Regular Languages": "Reguläre Sprachen", "Context-Free Languages": "Kontextfreie Sprachen", "Computability": "Berechenbarkeit", "Complexity": "Komplexität" } };
  const langTopicsBusy = new Set();
  async function buildLangTopics(f, myPdf) {
    if (!book || !f || !f.lang || f.role === "main" || (Array.isArray(f.sections) && f.sections.length) || langTopicsBusy.has(f.key)) return;
    langTopicsBusy.add(f.key);
    const bid = book.id, st = books.find(x => x.id === bid) || book, N = myPdf.numPages;
    const word = f.lang === "de" ? "Vorlesung " : "Lecture ", wkWord = f.lang === "de" ? "Woche" : "Week", tr = LANG_TOPIC[f.lang] || {};
    const say = t => { try { toast(t, 2600); } catch (e) {} };
    try {
      // 1) the text of every page: chapter title slides ("Teil B: …" + "8. Kellerautomaten") and the week in the footer ("2. Woche")
      say("Building the topics of this version for the slider…");
      const chapters = [], parts = [], weeks = [], tops = [];
      let lastWk = null;
      for (let n = 1; n <= N; n++) {
        if (myPdf !== pdf && !(p2 && p2.pdf === myPdf)) return; // the file was closed; try again next time
        const t = await textOf(myPdf, n), lines = t.split("\n").map(x => x.trim()).filter(Boolean);
        tops.push(n + ": " + lines.slice(0, 2).join(" | ").slice(0, 110));
        const part = t.match(/\b(?:Teil|Part)\s+([A-H])\s*[:：]\s*([^\n|]{3,60})/);
        if (part) {
          const pname = part[2].split(/\s+\d{1,2}\.\s/)[0].replace(/\s+/g, " ").trim();
          const ch = lines.find(l => /^(\d{1,2})\.\s+\p{L}/u.test(l) && l.length < 80 && !/Woche|Week/.test(l));
          const m = ch ? ch.match(/^(\d{1,2})\.\s+(.+)$/) : t.slice(part.index).match(/\s(\d{1,2})\.\s+(\p{L}[^\n|]{2,60})/u);
          if (m) chapters.push({ number: +m[1], title: m[2].replace(/\s+/g, " ").trim(), start: n });
          if (!parts.some(x => x.letter === part[1])) parts.push({ letter: part[1], name: pname, start: n });
        }
        const wk = t.match(/(\d{1,2})\.\s*(?:Woche|Week)\b/) || t.match(/\b(?:Woche|Week)\s+(\d{1,2})\b/);
        if (wk && +wk[1] !== lastWk) { lastWk = +wk[1]; if (!weeks.some(x => x.number === lastWk)) weeks.push({ number: lastWk, start: n }); }
        if (n % 12 === 0) await new Promise(r => setTimeout(r, 0));
      }
      const uniqNum = l => l.sort((x, y) => x.start - y.start).filter((x, i, a) => a.findIndex(y => y.number === x.number) === i);
      const chs = uniqNum(chapters), wks = uniqNum(weeks);
      let sources = null, sections = [], subsections = [];
      if (chs.length >= 3) {
        sources = chs.map((c, i) => ({ number: c.number, label: word + c.number, title: c.title, start: c.start, pages: (i + 1 < chs.length ? chs[i + 1].start : N + 1) - c.start }));
        subsections = chs.map(c => ({ name: c.title, start: c.start }));
      } else if (wks.length >= 2) {
        sources = wks.map((w, i) => ({ number: w.number, label: wkWord + " " + w.number, title: wkWord + " " + w.number, start: w.start, pages: (i + 1 < wks.length ? wks[i + 1].start : N + 1) - w.start }));
      }
      if (parts.length >= 2) {
        sections = parts.map(x => ({ name: x.name, start: x.start }));
        if (sections[0].start > 1) sections.unshift({ name: tr["Intro"] || "Intro", start: 1 });
      }
      // 2) no "Teil" title slides: Claude names the topics from the top line of every slide
      if (sections.length < 2) {
        try {
          const sample = await getSample();
          if (sample) {
            say("Asking Claude for the topics of this version…");
            const pr = "Below are the top lines of every slide of the " + (LANG_NAME[f.lang] || f.lang) + " version of the lecture slides of the university course \"" + ((courseOf(book) || {}).title || book.title) + "\": the page number, then the first lines of that slide. " +
              "The same course in English has these main topics, in order: " + ((st.sections || []).map(x => x.name).join("; ") || "unknown") + ".\n" +
              "Work out where each main topic starts in THIS version (3 to 10 topics), and where each chapter (a numbered lecture topic such as '8. Kellerautomaten') starts. Name them as on the slides, in the slides' language, without numbers for topics.\n" +
              "Return ONLY a JSON object: {\"topics\": [{\"name\": string, \"start\": page number}], \"chapters\": [{\"number\": number, \"name\": string, \"start\": page number}]}, both in page order; the first topic starts on page 1.\n\nSLIDES:\n" + tops.join("\n");
            let out;
            if (typeof sample.json === "function") out = await sample.json(pr, { task: "topics", cache: false, modelTier: "complex" });
            else { const r = await sample(pr, { task: "topics", cache: false, modelTier: "complex" }); const t = (r && r.text) || ""; out = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
            const secs = cleanTopics(out && out.topics, 1, N);
            if (secs.length >= 2) { secs[0].start = 1; sections = secs; }
            if (!sources) {
              const cl = (out && Array.isArray(out.chapters) ? out.chapters : []).map(x => ({ number: Math.round(+x.number), title: String(x.name || "").trim().slice(0, 90), start: Math.round(+x.start) })).filter(x => x.title && x.start >= 1 && x.start <= N);
              const c2 = uniqNum(cl);
              if (c2.length >= 3) { sources = c2.map((c, i) => ({ number: Number.isFinite(c.number) ? c.number : i, label: Number.isFinite(c.number) ? word + c.number : c.title, title: c.title, start: c.start, pages: (i + 1 < c2.length ? c2[i + 1].start : N + 1) - c.start })); subsections = c2.map(c => ({ name: c.title, start: c.start })); }
            }
          }
        } catch (e) {}
      }
      if (sections.length < 2 && sources && sources.length >= 2) sections = sources.map(x => ({ name: x.title, start: x.start }));
      if (sections.length < 2) { say("This version has no topics to show yet."); return; }
      if (!subsections.length && sources) subsections = sources.map(x => ({ name: x.title, start: x.start }));
      const add = { sections, subsections }; if (sources && sources.length >= 2) add.merged = { sources, at: Date.now(), lang: f.lang };
      const fresh = books.find(x => x.id === bid); if (!fresh) return;
      const files = (fresh.files || []).map(x => x.key === f.key ? Object.assign({}, x, add) : x);
      Object.assign(f, add);
      try { await libStore.save(Object.assign({}, fresh, { files })); } catch (e) {}
      if (book && book.id === bid) {
        book.files = (book.files || []).map(x => x.key === f.key ? Object.assign({}, x, add) : x);
        if (doc && doc.key === f.key) { doc = book.files.find(x => x.key === f.key) || doc; refreshBookChrome(); olGroupKey = ""; renderSlider(); updateChrome(); }
      }
      try { if (p2 && p2.key === f.key) renderP2Rail(); } catch (e) {}
      say("Topics ready: " + sections.length + " topics" + (add.merged ? ", " + sources.length + " lectures" : "") + ".");
    } finally { langTopicsBusy.delete(f.key); }
  }

  async function openDoc(f, page) {
    if (!f) return;
    { const ro = document.getElementById("retryOpen"); if (ro) ro.hidden = true; }
    doc = f; refreshBookChrome();
    if (book) LS.set("tbr.lastDoc", { book: book.id, key: f.key });
    if (pdf) { try { pdf.destroy(); } catch (e) {} pdf = null; }
    textCache.clear(); numPages = 0; zoom = 1;
    sheet.hidden = true; empty.hidden = true; $("loadErr").hidden = true; $("mdDoc").hidden = true; $("pagewrap").hidden = false; mdText = "";
    if (typeof renderMaterials === "function") renderMaterials();
    [pageNum, prevB, nextB, zIn, zOut, zFit, $("zoomPct"), $("markBtn"), $("penBtn")].forEach(el => el.disabled = true);
    pageCache.clear(); renderedZoom = 1; sheet.style.transform = ""; $("zoomPct").textContent = "100%";
    teardownScroll(); sdoc.hidden = true; $("viewMode").disabled = true;
    setFrames(null, null);
    if (f.assetId || (f.parts && f.parts.length)) { $("emptyTitle").textContent = "Downloading “" + f.name + "”…"; }
    const blob = await getFileBlob(f);
    if (!blob) {
      const why = lastFetchWhy;
      $("emptyTitle").textContent = why === "local" ? "“" + f.name + "” was only saved on the device where you added it" : why === "missing" ? "“" + f.name + "” is no longer in your account" : "“" + f.name + "” couldn't be downloaded";
      $("emptyText").textContent = why === "local" ? "It never reached your account, so other devices can't open it. Open this library once on the device where you added it: it uploads by itself. Or choose the PDF here to add it from this device. Your marks and words are safe." : why === "missing" ? "Choose the PDF again to put it back. Your marks and words are safe." : "Check your connection and tap Try again. Large files can take a while on mobile data.";
      $("retryOpen").hidden = why !== "network"; $("retryOpen").onclick = () => openDoc(f, page);
      empty.hidden = false; updateChrome(); return;
    }
    if (isMd(f)) {
      try { mdText = await blob.text(); } catch (e) { mdText = ""; }
      numPages = 1; current = 1; pageInfo.textContent = "/ 1";
      $("pagewrap").hidden = true;
      const inner = $("mdDocInner");
      if (isQuiz(f)) { let data = null; try { data = JSON.parse(mdText); } catch (e) {} renderQuiz(data, inner, { book, file: f }); mdText = data ? "QUIZ: " + (data.title || "") + "\n" + (data.questions || []).map((q, i) => (i + 1) + ". " + q.question + " Options: " + (q.options || []).join(" | ")).join("\n") : mdText; }
      else { inner.innerHTML = md(mdText || "*This document is empty.*"); }
      inner.querySelectorAll("img.mdimg, .mdfig img").forEach(img => img.onclick = () => zoomImg(img.src, img.alt));
      $("mdDoc").hidden = false; $("mdDoc").scrollTop = 0; renderSlider();
      updateChrome(); renderMaterials(); return;
    }
    if (isPdf(f)) {
      try {
        pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
        numPages = pdf.numPages;
        if (f.role === "main" && book.pages !== numPages) { book.pages = numPages; }
      } catch (e) {
        $("emptyTitle").textContent = "This file couldn't be opened"; $("retryOpen").hidden = false; $("retryOpen").onclick = async () => { await idbPut("blob:" + f.key, null); openDoc(f, page); };
        $("emptyText").textContent = isPhone() && (f.size || 0) > 15 * 1048576 ? "It may be too large for this phone's memory. Open it once on a computer: it's made smaller there automatically, and then it opens here too." : "The saved copy may be damaged. Tap Try again to download it fresh, or choose the PDF again to replace it.";
        empty.hidden = false; return;
      }
      imgDoc.hidden = true; canvas.hidden = false;
      current = page || (book.progress && book.progress[f.key]) || 1;
      if (current > numPages) current = 1;
      finalOnly = !!LS.get("tbr.finalOnly:" + f.key, false);
      if (isMerged(book) && f.role === "main") {
        if (Array.isArray(book.frames)) setFrames(f.key, book.frames);
        else { const bid = book.id, fk = f.key; mergedFrames(book).then(list => { if (list && book && book.id === bid && doc && doc.key === fk) { setFrames(fk, list); if (vis()) relayoutFrames(current); } }); }
      } else
      { const cached = LS.get("tbr.frames:" + f.key + ":" + numPages, null); if (Array.isArray(cached)) setFrames(f.key, cached); else if (isSlideish(book.kind) || numPages > 30) detectFrames(pdf, f.key); }
      if (vis()) current = shown(current);
      if (f.lang && f.role !== "main" && !(Array.isArray(f.sections) && f.sections.length)) { const mp = pdf; setTimeout(() => buildLangTopics(f, mp), 400); }
      [pageNum, prevB, nextB, zIn, zOut, zFit, $("zoomPct"), $("markBtn"), $("penBtn")].forEach(el => el.disabled = false);
      pageInfo.textContent = "/ " + numPages;
      sheet.hidden = false; $("viewMode").disabled = false;
      $("pagewrap").hidden = scrollMode; sdoc.hidden = !scrollMode;
      render();
    } else {
      numPages = 1; current = 1;
      canvas.hidden = true; imgDoc.hidden = false;
      try { if (imgDoc.dataset.url) URL.revokeObjectURL(imgDoc.dataset.url); } catch (e) {}
      const url = URL.createObjectURL(blob); imgDoc.dataset.url = url; imgDoc.src = url; imgDoc.alt = f.name;
      imgDoc.onload = () => { sizeImage(); renderMarks(); };
      pageInfo.textContent = "/ 1";
      [zIn, zOut, zFit, $("zoomPct")].forEach(el => el.disabled = false);
      sheet.hidden = false; updateChrome(); renderSlider();
    }
  }

  $("reattach").onclick = () => $("reattachFile").click();
  $("reattachFile").onchange = async () => {
    const f = $("reattachFile").files[0]; $("reattachFile").value = "";
    if (!f || !doc) return;
    await idbPut("blob:" + doc.key, f);
    let up = {};
    if (!doc.assetId && !(doc.parts && doc.parts.length)) up = await uploadFile(f, fileType(f) || doc.type);
    const files = (book.files || []).map(x => x.key === doc.key ? Object.assign({}, x, up, { size: f.size }) : x);
    book.files = files;
    try { await libStore.save(Object.assign({}, books.find(b => b.id === book.id) || book, { files })); } catch (e) {}
    openDoc(files.find(x => x.key === doc.key));
  };

  docSel.onchange = () => { const f = (book.files || []).find(x => x.key === docSel.value); if (f) { openDoc(f); renderMarkList(); } };

  let fitMode = LS.get("tbr.fit", "page");
  function fitScale(w0, h0) {
    const fm = document.body.classList.contains("focusmode");
    const mg = !fm && document.querySelector(".reader").classList.contains("has-margin") ? (parseFloat(getComputedStyle(document.querySelector(".reader")).getPropertyValue("--mw")) || 248) + 40 : 0;
    if (isPhone() && !fm && !p2) return Math.min(Math.max(80, stage.clientWidth - mg) / w0, 1400 / w0);
    const w = stage.clientWidth - (fm ? 16 : 32) - mg, h = stage.clientHeight - (fm ? 20 : 22 + 92);
    const fitW = w / w0, fitH = h / h0;
    if (fitMode === "width") return Math.min(fitW, 1400 / w0);
    return Math.min(fitW, Math.max(fitH, Math.min(fitW, 420 / w0)));
  }
  function sizeImage() {
    if (!imgDoc.naturalWidth) return;
    const s = fitScale(imgDoc.naturalWidth, imgDoc.naturalHeight) * zoom;
    imgDoc.style.width = Math.round(imgDoc.naturalWidth * s) + "px"; imgDoc.style.maxWidth = "none";
  }

  const reduceMotion = (() => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } })();
  const pageCache = new Map();
  let renderSeq = 0, renderedZoom = 1, prefetchBusy = false;
  async function paint(n) {
    const page = await pdf.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const scale = fitScale(v1.width, v1.height) * zoom;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const key = (doc ? doc.key : "") + ":" + n + "@" + (scale * dpr).toFixed(4);
    if (pageCache.has(key)) { const hit = pageCache.get(key); pageCache.delete(key); pageCache.set(key, hit); return hit; }
    const vp = page.getViewport({ scale: scale * dpr });
    const c = document.createElement("canvas"); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    const rec = { c, cssW: Math.floor(vp.width / dpr), cssH: Math.floor(vp.height / dpr) };
    pageCache.set(key, rec);
    while (pageCache.size > 6) pageCache.delete(pageCache.keys().next().value);
    return rec;
  }
  // Every redraw keeps the same spot of the same page in view (side panel, outline, notes, toolbar, window size)
  async function render(dir) {
    let k = null; try { k = keepSpot(); if (k) k.doc = doc && doc.key; } catch (e) {}
    const r = await render0(dir);
    try { if (k && doc && doc.key === k.doc) restoreSpot(k); } catch (e) {}
    return r;
  }
  async function render0(dir) {
    if (doc && isMd(doc)) return;
    if (doc && !isPdf(doc)) { sizeImage(); renderMarks(); return; }
    if (!pdf) return;
    if (scrollMode) return renderScroll();
    const seq = ++renderSeq, n = current, z = zoom, src = pdf;
    updateChrome();
    const wrap = $("pagewrap");
    const anim = !!dir && !reduceMotion && canvas.width > 0;
    wrap.classList.remove("out-next", "out-prev", "out-jump", "pre-next", "pre-prev", "pre-jump");
    const t0 = performance.now();
    if (anim) { void wrap.offsetWidth; wrap.classList.add("out-" + dir); }
    let r;
    try { r = await paint(n); } catch (e) { if (seq === renderSeq) wrap.classList.remove("out-" + dir); return; }
    if (seq !== renderSeq || src !== pdf) return;
    if (anim) { const wait = 130 - (performance.now() - t0); if (wait > 0) await new Promise(res => setTimeout(res, wait)); if (seq !== renderSeq) return; }
    canvas.width = r.c.width; canvas.height = r.c.height;
    canvas.style.width = r.cssW + "px"; canvas.style.height = r.cssH + "px";
    canvas.getContext("2d").drawImage(r.c, 0, 0);
    sheet.style.transform = ""; sheet.style.transformOrigin = ""; renderedZoom = z;
    renderMarks(); syncTouchAction();
    if (anim || wrap.style.transform) { wrap.style.transform = ""; wrap.style.opacity = ""; wrap.style.transition = ""; wrap.classList.remove("out-" + dir); wrap.classList.add("pre-" + (dir || "jump")); void wrap.offsetWidth; wrap.classList.remove("pre-" + (dir || "jump")); }
    prefetch(n);
  }
  function prefetch(n) {
    if (prefetchBusy || !pdf) return;
    prefetchBusy = true;
    const src = pdf;
    setTimeout(async () => {
      for (const t of [pageStep(n, 1), pageStep(n, -1), pageStep(pageStep(n, 1) || n, 1)]) { if (src !== pdf || !t || t < 1 || t > numPages) continue; try { await paint(t); } catch (e) {} }
      prefetchBusy = false;
    }, 60);
  }

  // ---------- Continuous scrolling: every page stacked, drawn as it nears the screen ----------
  let scrollMode = LS.get("tbr.scroll", true);
  const sdoc = $("scrollDoc");
  const spIndex = new Map(); // page number -> its entry in spages
  let spages = [], sScale = 0, sFor = null, sObserver = null, sActive = 0, sQueue = [], sTracking = false;
  const useScroll = () => scrollMode && pdf && doc && isPdf(doc);
  function syncViewModeBtn() {
    const vb = $("viewMode");
    vb.setAttribute("aria-pressed", String(scrollMode));
    vb.innerHTML = '<svg class="i"><use href="#' + (scrollMode ? "i-scroll" : "i-single") + '"/></svg>';
    vb.title = scrollMode ? "Continuous scrolling. Click to show one page at a time" : "One page at a time. Click for continuous scrolling";
  }
  syncViewModeBtn();
  $("viewMode").onclick = () => {
    scrollMode = !scrollMode; LS.set("tbr.scroll", scrollMode); syncViewModeBtn();
    if (!pdf) return;
    teardownScroll();
    $("pagewrap").hidden = scrollMode; sdoc.hidden = !scrollMode;
    if (!scrollMode) { canvas.width = 0; render(); stage.scrollTop = 0; } else render();
  };
  function teardownScroll() {
    if (sObserver) { sObserver.disconnect(); sObserver = null; }
    spages.forEach(sp => { sp.canvas.width = 0; sp.canvas.height = 0; });
    spages = []; spIndex.clear(); sdoc.textContent = ""; sFor = null; sQueue = [];
  }
  async function renderScroll() {
    $("pagewrap").hidden = true; sdoc.hidden = false;
    const p1 = await pdf.getPage(1), v1 = p1.getViewport({ scale: 1 });
    const sc = fitScale(v1.width, v1.height) * zoom;
    sdoc.style.transform = ""; sdoc.style.transformOrigin = ""; renderedZoom = zoom;
    if (sFor === pdf && spages.length && Math.abs(sc - sScale) < 1e-6) { updateChrome(); renderMarks(); return; }
    if (sFor === pdf && spages.length) {
      sScale = sc;
      for (const sp of spages) {
        sp.el.style.width = Math.floor(sp.w * sc) + "px"; sp.el.style.height = Math.floor(sp.h * sc) + "px";
        sp.done = false; // the stretched old picture stays until the sharp one replaces it
      }
      sQueue = [];
      for (const sp of spages) if (sp.near) queuePaint(sp);
      updateChrome(); return;
    }
    // keep the reader's place when rebuilding (zoom, resize)
    const keepN = shown(current);
    let frac = 0;
    const old = spages.find(x => x.n === keepN);
    if (old && sFor === pdf) frac = (stage.scrollTop - (sdoc.offsetTop + old.el.offsetTop)) / Math.max(1, old.el.offsetHeight);
    teardownScroll();
    sFor = pdf; sScale = sc;
    const W = Math.floor(v1.width * sc), H = Math.floor(v1.height * sc);
    const frag = document.createDocumentFragment();
    for (const n of pageList()) {
      const el = document.createElement("div"); el.className = "spage"; el.dataset.page = n;
      el.style.width = W + "px"; el.style.height = H + "px";
      const c = document.createElement("canvas"); c.width = 0; c.height = 0; c.setAttribute("aria-label", "Page " + n);
      const ly = document.createElement("div"); ly.className = "marklayer";
      const pn = document.createElement("span"); pn.className = "pno"; pn.textContent = n;
      const ik = document.createElement("canvas"); ik.className = "inklayer"; ik.width = 0; ik.height = 0;
      el.append(c, ly, ik, pn); frag.appendChild(el);
      const sp = { n, el, canvas: c, layer: ly, ink: ik, done: false, busy: false, w: v1.width, h: v1.height };
      bindMarkLayer(ly, () => sp.n); bindInk(ik, () => sp.n);
      spages.push(sp); spIndex.set(n, sp);
    }
    sdoc.appendChild(frag);
    { const endc = seqEndCard(); if (endc) sdoc.appendChild(endc); }
    sObserver = new IntersectionObserver(entries => {
      for (const en of entries) {
        const sp = spIndex.get(+en.target.dataset.page); if (!sp) continue;
        sp.near = en.isIntersecting;
        if (en.isIntersecting) queuePaint(sp); else releasePage(sp);
      }
    }, { root: stage, rootMargin: "1400px 0px" });
    spages.forEach(sp => sObserver.observe(sp.el));
    const target = spIndex.get(keepN) || spages[0];
    if (target) stage.scrollTop = sdoc.offsetTop + target.el.offsetTop - 12 - (frac > 0 ? 0 : phoneTopInset()) + Math.max(0, frac) * target.el.offsetHeight;
    updateChrome();
  }
  function queuePaint(sp) {
    if (sp.done || sp.busy || sQueue.includes(sp)) return;
    sQueue.push(sp); pumpPaint();
  }
  function pumpPaint() {
    while (sActive < 2 && sQueue.length) {
      sQueue.sort((a, b) => Math.abs(a.n - current) - Math.abs(b.n - current));
      const sp = sQueue.shift();
      if (!sp.near || sp.done) continue;
      sActive++; paintPage(sp).finally(() => { sActive--; pumpPaint(); });
    }
  }
  async function paintPage(sp) {
    const src = pdf, scale = sScale;
    sp.busy = true;
    try {
      const page = await src.getPage(sp.n);
      const v = page.getViewport({ scale: 1 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      if (Math.abs(v.width - sp.w) > 0.5 || Math.abs(v.height - sp.h) > 0.5) {
        sp.w = v.width; sp.h = v.height;
        sp.el.style.width = Math.floor(v.width * sScale) + "px"; sp.el.style.height = Math.floor(v.height * sScale) + "px";
      }
      const vp = page.getViewport({ scale: scale * dpr });
      const off = document.createElement("canvas"); off.width = Math.floor(vp.width); off.height = Math.floor(vp.height);
      await page.render({ canvasContext: off.getContext("2d"), viewport: vp }).promise;
      if (src !== pdf || !sp.near) return;
      if (scale !== sScale) { sp.redo = true; return; }
      sp.canvas.width = off.width; sp.canvas.height = off.height;
      sp.canvas.getContext("2d").drawImage(off, 0, 0);
      sp.done = true;
      drawMarks(sp.n, sp.layer);
      try { drawInk(sp.ink, sp.n); } catch (e) {}
    } catch (e) {} finally { sp.busy = false; if (sp.redo) { sp.redo = false; if (src === pdf && sp.near) queuePaint(sp); } }
  }
  function releasePage(sp) {
    if (!sp.done && !sp.canvas.width) return;
    sp.canvas.width = 0; sp.canvas.height = 0; sp.done = false; sp.layer.textContent = ""; try { clearInkCanvas(sp.ink); } catch (e) {}
  }
  // which page is being read: the one at the upper third of the screen
  stage.addEventListener("scroll", () => {
    if (!useScroll() || !spages.length || sTracking) return;
    sTracking = true;
    requestAnimationFrame(() => {
      sTracking = false;
      const y = stage.scrollTop - sdoc.offsetTop + stage.clientHeight * 0.33;
      let lo = 0, hi = spages.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (spages[mid].el.offsetTop <= y) lo = mid; else hi = mid - 1; }
      const n = spages[lo].n;
      if (n !== current) { current = n; updateChrome(); }
    });
  }, { passive: true });
  function scrollToPage(n, smooth) {
    const sp = spIndex.get(shown(n)); if (!sp) return;
    current = n; updateChrome();
    phoneQuietUntil = Date.now() + 900;
    stage.scrollTo({ top: sdoc.offsetTop + sp.el.offsetTop - 12 - phoneTopInset(), behavior: smooth && !reduceMotion ? "smooth" : "auto" });
  }

  // Zoom: buttons, percentage, Ctrl/⌘ + wheel, pinch, keys.
  // While zooming, the drawn page is scaled around the cursor (or the middle of the screen) so it follows at once;
  // when the gesture settles, the page is redrawn sharp and the same spot is kept under the cursor.
  const zPct = $("zoomPct");
  let zoomTimer = null, zAnchor = null, zAnim = 0;
  const zTarget = () => (useScroll() ? sdoc : sheet);
  function zoomAnchorAt(cx, cy) {
    const sr = stage.getBoundingClientRect();
    if (cx == null) { cx = sr.left + stage.clientWidth / 2; cy = sr.top + Math.min(stage.clientHeight / 2, stage.clientHeight * 0.4); }
    const el = zTarget();
    const tr = el.style.transform; el.style.transform = "";
    const base = el.getBoundingClientRect();
    el.style.transform = tr;
    // the page under the point, and where on that page the point is
    let pel = el;
    if (useScroll() && spages.length) {
      let best = null, bd = Infinity;
      for (const sp of spages) { const r = sp.el.getBoundingClientRect(); if (r.bottom < sr.top - 2000 || r.top > sr.bottom + 2000) continue; const d = cy < r.top ? r.top - cy : cy > r.bottom ? cy - r.bottom : 0; if (d < bd) { bd = d; best = sp.el; } if (d === 0) break; }
      if (best) pel = best;
    }
    return { cx, cy, ox: cx - base.left, oy: cy - base.top, pel };
  }
  function previewZoom() {
    const el = zTarget();
    if (!zAnchor) zAnchor = zoomAnchorAt();
    el.style.transformOrigin = zAnchor.ox + "px " + zAnchor.oy + "px";
    el.style.transform = "scale(" + (zoom / renderedZoom).toFixed(4) + ")";
  }
  async function commitZoom() {
    const a = zAnchor; zAnchor = null;
    let fx = 0.5, fy = 0, pel = null;
    if (a && a.pel && a.pel.isConnected) {
      const r = a.pel.getBoundingClientRect(); // includes the preview scale
      pel = a.pel; fx = (a.cx - r.left) / Math.max(1, r.width); fy = (a.cy - r.top) / Math.max(1, r.height);
    }
    await render();
    if (!pel || !pel.isConnected || zAnchor) return;
    const r2 = pel.getBoundingClientRect();
    stage.scrollLeft += (r2.left + fx * r2.width) - a.cx;
    stage.scrollTop += (r2.top + fy * r2.height) - a.cy;
    syncTouchAction();
  }
  function setZoom(z, now, cx, cy) {
    z = Math.max(0.4, Math.min(4, z));
    if (doc && !isPdf(doc) && !isMd(doc)) { zoom = z; zPct.textContent = Math.round(zoom * 100) + "%"; sizeImage(); renderMarks(); return; }
    if (!pdf) { zoom = z; zPct.textContent = Math.round(zoom * 100) + "%"; return; }
    if (cx != null && !zAnchor) zAnchor = zoomAnchorAt(cx, cy);
    if (now && !reduceMotion) return animateZoom(z);
    cancelAnimationFrame(zAnim); zAnim = 0;
    zoom = z; zPct.textContent = Math.round(zoom * 100) + "%";
    previewZoom();
    clearTimeout(zoomTimer); zoomTimer = setTimeout(commitZoom, now ? 0 : 260);
  }
  // buttons and keys glide to the new size instead of jumping
  function animateZoom(z1) {
    cancelAnimationFrame(zAnim); clearTimeout(zoomTimer);
    const z0 = zoom, t0 = performance.now(), D = 170;
    zPct.textContent = Math.round(z1 * 100) + "%";
    const step = now => {
      const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3);
      zoom = z0 * Math.pow(z1 / z0, e);
      previewZoom();
      if (k < 1) zAnim = requestAnimationFrame(step);
      else { zAnim = 0; zoom = z1; previewZoom(); zoomTimer = setTimeout(commitZoom, 120); }
    };
    zAnim = requestAnimationFrame(step);
  }
  const zoomGoal = () => (zAnim ? parseInt(zPct.textContent, 10) / 100 || zoom : zoom);
  // trackpad pinch arrives as Ctrl + wheel with small steps; a mouse wheel sends big ones
  stage.addEventListener("wheel", e => {
    if (!(e.ctrlKey || e.metaKey) || (!pdf && !(doc && !isMd(doc)))) return;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    const k = Math.max(-0.35, Math.min(0.35, -dy * (Math.abs(dy) < 30 ? 0.01 : 0.0022)));
    setZoom(zoom * Math.exp(k), false, e.clientX, e.clientY);
  }, { passive: false });
  const tdist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  let touch0 = null, pinch0 = null;
  stage.addEventListener("touchstart", e => {
    if (markMode || penBusy()) return;
    if (e.touches.length === 2) { pinch0 = { d: tdist(e.touches), z: zoom, x: (e.touches[0].clientX + e.touches[1].clientX) / 2, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 }; touch0 = null; }
    else if (e.touches.length === 1) touch0 = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  }, { passive: true });
  stage.addEventListener("touchmove", e => {
    if (pinch0 && e.touches.length === 2) { e.preventDefault(); setZoom(pinch0.z * tdist(e.touches) / pinch0.d, false, pinch0.x, pinch0.y); }
  }, { passive: false });
  stage.addEventListener("touchend", e => { if (pinch0 && e.touches.length < 2) pinch0 = null; touch0 = null; });

  // Swipe to turn pages: drag with finger or mouse (the page follows), or a two-finger trackpad swipe
  const fitsWidth = () => stage.scrollWidth <= stage.clientWidth + 4;
  function syncTouchAction() { stage.style.touchAction = fitsWidth() ? "pan-y" : "pan-x pan-y"; }
  let sw = null;
  stage.addEventListener("pointerdown", e => {
    if (!pdf || scrollMode || markMode || penBusy() || pinch0 || e.button > 0 || !e.isPrimary) return;
    if (e.target.closest && e.target.closest(".hl, button, a, input, textarea, select")) return;
    if (!fitsWidth()) return;
    sw = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), moved: false, type: e.pointerType };
  });
  stage.addEventListener("pointermove", e => {
    if (!sw || e.pointerId !== sw.id) return;
    if (pinch0) { cancelSwipe(); return; }
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (!sw.moved) {
      if (Math.abs(dx) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) { sw = null; return; }
      sw.moved = true;
      try { stage.setPointerCapture(e.pointerId); } catch (er) {}
      stage.classList.add("swiping");
    }
    const atEdge = (dx > 0 && isFirst()) || (dx < 0 && isLast());
    const wrap = $("pagewrap");
    wrap.style.transition = "none";
    wrap.style.transform = "translateX(" + (atEdge ? dx * 0.2 : dx * 0.85) + "px)";
    wrap.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / 700));
  });
  function cancelSwipe(turn) {
    const wrap = $("pagewrap");
    stage.classList.remove("swiping");
    wrap.style.transition = "";
    if (turn && !reduceMotion) { wrap.style.transform = "translateX(" + (turn > 0 ? -140 : 140) + "px)"; wrap.style.opacity = "0"; }
    else { wrap.style.transform = ""; wrap.style.opacity = ""; }
    sw = null;
    if (turn) step(turn);
  }
  function endSwipe(e) {
    if (!sw || e.pointerId !== sw.id) return;
    if (!sw.moved) { sw = null; return; }
    const dx = e.clientX - sw.x, dt = Math.max(1, Date.now() - sw.t);
    const fast = Math.abs(dx) / dt > 0.5 && Math.abs(dx) > 30;
    let turn = 0;
    if (Math.abs(dx) > Math.min(140, stage.clientWidth * 0.18) || fast) turn = dx < 0 ? 1 : -1;
    if ((turn > 0 && isLast()) || (turn < 0 && isFirst())) turn = 0;
    cancelSwipe(turn);
    if (sw === null && e.pointerType === "mouse") { suppressClick = true; setTimeout(() => (suppressClick = false), 50); }
  }
  let suppressClick = false;
  stage.addEventListener("click", e => { if (suppressClick) { e.stopPropagation(); e.preventDefault(); } }, true);
  stage.addEventListener("pointerup", endSwipe);
  stage.addEventListener("pointercancel", e => { if (sw && e.pointerId === sw.id) cancelSwipe(); });

  let wheelAcc = 0, wheelLock = null, wheelReset = null;
  stage.addEventListener("wheel", e => {
    if (!pdf || scrollMode || e.ctrlKey || e.metaKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.2 || !fitsWidth()) return;
    e.preventDefault();
    if (wheelLock) { clearTimeout(wheelLock); wheelLock = setTimeout(() => (wheelLock = null), 260); return; }
    wheelAcc += e.deltaX;
    clearTimeout(wheelReset); wheelReset = setTimeout(() => (wheelAcc = 0), 200);
    if (Math.abs(wheelAcc) > 70) {
      const turn = wheelAcc > 0 ? 1 : -1; wheelAcc = 0;
      if ((turn > 0 && !isLast()) || (turn < 0 && !isFirst())) step(turn);
      wheelLock = setTimeout(() => (wheelLock = null), 260);
    }
  }, { passive: false });

  // Page slider
  const slider = $("pageSlider"), pbTip = $("pbTip"), pagebar = $("pagebar");
  const sliderN = () => (vis() ? finals.length : numPages);
  const sliderVal = p => stepOf(p) + 1; // slider position of page p
  const sliderPage = v => (vis() ? finals[Math.max(0, Math.min(finals.length - 1, v - 1))] : v);
  function sliderPct(v) { const N = sliderN(); return N > 1 ? ((v - 1) / (N - 1)) * 100 : 0; }
  function renderSlider() {
    const show = !!pdf && numPages > 1 && !$("readView").hidden;
    const rdr = document.querySelector(".reader"), hadBar = rdr.classList.contains("has-bar");
    pagebar.hidden = !show; rdr.classList.toggle("has-bar", show);
    if (hadBar !== show) setTimeout(() => window.dispatchEvent(new Event("resize")), 0);
    if (!show) return;
    slider.max = sliderN(); if (!sliderDragging) slider.value = sliderVal(current);
    slider.style.setProperty("--pct", sliderPct(+slider.value) + "%");
    $("pbStart").textContent = "1"; $("pbEnd").textContent = sliderN();
    const ticks = $("pbTicks"); ticks.textContent = "";
    const topicsOn = paintTopics();
    if (topicsOn) {
      for (const x of book.subsections || []) { if (x.start <= 1 || x.start > numPages) continue; const t = document.createElement("i"); t.className = "tk sub"; t.style.top = sliderPct(sliderVal(x.start)) + "%"; ticks.appendChild(t); }
      for (const sx of isMerged(book) ? book.merged.sources : []) {
        if (sx.start <= 1 || sx.start > numPages) continue;
        const t = document.createElement("i"); t.className = "tk lec"; t.style.top = sliderPct(sliderVal(sx.start)) + "%";
        const lb = document.createElement("span"); lb.textContent = sx.number != null ? "L" + sx.number : ""; t.appendChild(lb); ticks.appendChild(t);
      }
    } else
    if (book && book.sections && topicDoc()) {
      for (const sct of book.sections) {
        if (sct.start <= 1 || sct.start > numPages) continue;
        const t = document.createElement("i"); t.className = "tk"; t.style.top = sliderPct(sliderVal(sct.start)) + "%";
        const lb = document.createElement("span"); lb.textContent = sct.name; t.appendChild(lb); ticks.appendChild(t);
      }
    }
    const seen = new Set();
    for (const m of marks) {
      if (m.bookId !== (book && book.id) || m.docKey !== (doc && doc.key)) continue;
      const k = m.page + (m.color || "yellow"); if (seen.has(k)) continue; seen.add(k);
      const d = document.createElement("i"); d.className = "dot c-" + (m.color || "yellow"); d.style.top = sliderPct(sliderVal(m.page)) + "%"; ticks.appendChild(d);
    }
    try { renderOutline(); } catch (e) {}
    try { if (rdrEl.classList.contains("dock-mini")) placeFab(); } catch (e) {}
  }
  // The topic column beside the slider: one block per topic, the current one filled in
  function paintTopics() {
    const bar = $("pbTopics");
    const on = !!(book && isCourseItem(book) && topicDoc() && pdf && (book.sections || []).filter(x => x.start <= numPages).length >= 1 && (isMerged(book) || book.sections.length >= 2));
    bar.hidden = !on; pagebar.classList.toggle("has-topics", on); document.querySelector(".reader").classList.toggle("has-topics", on);
    bar.textContent = "";
    if (!on) return false;
    const secs = book.sections.filter(x => x.start <= numPages).slice().sort((a, b) => a.start - b.start);
    if (secs[0].start > 1) secs.unshift({ name: "", start: 1 });
    const pos = p => sliderPct(sliderVal(Math.max(1, Math.min(numPages, p))));
    secs.forEach((x, i) => {
      const end = i + 1 < secs.length ? secs[i + 1].start - 1 : numPages;
      const b = document.createElement("button"); b.type = "button"; b.className = "tp"; b.dataset.start = x.start; b.dataset.end = end;
      const l = i === 0 ? 0 : pos(x.start), r = i + 1 < secs.length ? pos(secs[i + 1].start) : 100;
      b.style.top = l + "%"; b.style.height = Math.max(0, r - l) + "%"; b.style.setProperty("--tc", x.name ? topicTone(book.sections.indexOf(x)) : "var(--muted)");
      const tx = document.createElement("span"); tx.textContent = x.name; b.appendChild(tx); b.title = (x.name || "Before the first topic") + " · pages " + x.start + "–" + end;
      b.onclick = () => go(x.start);
      bar.appendChild(b);
    });
    const here = document.createElement("i"); here.className = "here"; bar.appendChild(here);
    markTopic();
    return true;
  }
  function markTopic() {
    const bar = $("pbTopics"); if (!bar || bar.hidden) return;
    bar.querySelectorAll(".tp").forEach(b => { const on = current >= +b.dataset.start && current <= +b.dataset.end; b.classList.toggle("on", on); if (on) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
    const here = bar.querySelector(".here"); if (here) here.style.top = sliderPct(sliderVal(current)) + "%";
  }
  { const zeroIt = el => el.classList.toggle("zero", el.textContent.trim() === "0");
    const cs = document.querySelectorAll("#readView .btn .count, .side .tab .n");
    const mo = new MutationObserver(ms => ms.forEach(m => { const el = m.target.nodeType === 1 ? m.target : m.target.parentElement; if (el) zeroIt(el); }));
    cs.forEach(el => { zeroIt(el); mo.observe(el, { childList: true, characterData: true, subtree: true }); }); }
  const pbFold = $("pbFold"), pbUnfold = $("pbUnfold");
  function setRailMin(min, save) {
    document.querySelector(".reader").classList.toggle("rail-min", min);
    pbFold.setAttribute("aria-expanded", String(!min)); pbUnfold.setAttribute("aria-expanded", String(!min));
    if (save) { try { localStorage.setItem("tbr.outlineMin", min ? "1" : "0"); } catch (e) {} setTimeout(() => window.dispatchEvent(new Event("resize")), 0); }
    if (!min) { olGroupKey = ""; try { renderOutline(); } catch (e) {} }
  }
  pbFold.addEventListener("click", () => { setRailMin(true, true); pbUnfold.focus(); });
  pbUnfold.addEventListener("click", () => { setRailMin(false, true); pbFold.focus(); });

  // ---------- Outline: topics, sections and page thumbnails of the current section ----------
  const pbOList = $("pbOList");
  let olGroupKey = "", olCur = 0, thumbObs = null, thumbQ = [], thumbBusy = 0, thumbPdf = null;
  const thumbCache = new Map();
  // ---------- Smart chapters for books: the PDF's own table of contents, else chapter headings found on the pages ----------
  const autoCh = new Map(), autoChBusy = new Set();
  const chKey = () => doc ? "tbr.chap2:" + doc.key + ":" + numPages : "";
  function autoChapters() {
    if (!pdf || !doc || !isPdf(doc) || numPages < 8) return null;
    if (book && Array.isArray(book.sections) && book.sections.length && topicDoc()) return null;
    const k = chKey();
    if (autoCh.has(k)) return autoCh.get(k);
    const saved = LS.get(k, null);
    if (saved && Array.isArray(saved.top)) { autoCh.set(k, saved); return saved; }
    if (!autoChBusy.has(k)) { autoChBusy.add(k); findChapters(pdf, k).then(r => { autoCh.set(k, r); LS.set(k, r); }).catch(() => autoCh.set(k, { top: [], sub: [] })).finally(() => { autoChBusy.delete(k); olGroupKey = ""; try { renderOutline(); } catch (e) {} }); }
    return null;
  }
  async function findChapters(myPdf, k) {
    const N = myPdf.numPages;
    // 1) The PDF's own bookmarks
    try {
      const ol = await myPdf.getOutline();
      if (ol && ol.length) {
        const pageOf = async it => {
          try { let d = it.dest; if (typeof d === "string") d = await myPdf.getDestination(d); if (!Array.isArray(d) || !d[0]) return null;
            return typeof d[0] === "number" ? d[0] + 1 : (await myPdf.getPageIndex(d[0])) + 1; } catch (e) { return null; }
        };
        let lvl = ol;
        while (lvl.length === 1 && lvl[0].items && lvl[0].items.length > 1) lvl = lvl[0].items; // skip a lone book-title entry
        const top = [], sub = [];
        for (const it of lvl.slice(0, 300)) {
          const p = await pageOf(it); if (!p || p > N) continue;
          top.push({ name: String(it.title || "").trim().slice(0, 120) || "Untitled", start: p });
          for (const c of (it.items || []).slice(0, 80)) { const q = await pageOf(c); if (q && q <= N && q >= p) sub.push({ name: String(c.title || "").trim().slice(0, 120) || "Untitled", start: q }); }
        }
        const uniq = a => a.sort((x, y) => x.start - y.start).filter((x, i, arr) => !i || x.start !== arr[i - 1].start || x.name !== arr[i - 1].name);
        if (top.length >= 2) return { top: uniq(top), sub: uniq(sub), from: "toc" };
      }
    } catch (e) {}
    // 2) Headings on the pages: "Chapter 3", "Kapitel 2", "Part I", or a large title at the top of a page
    const RX = /^\s*(chapter|kapitel|part|teil|book|buch|lecture|vorlesung|act|section)\s+([0-9]+|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i;
    const pages = [], hs = [];
    const lim = Math.min(N, 1500);
    for (let n = 1; n <= lim; n++) {
      if (myPdf !== pdf) throw new Error("document changed");
      try {
        const pg = await myPdf.getPage(n), H = pg.view[3] - pg.view[1], tc = await pg.getTextContent();
        const items = tc.items.filter(it => it.str && it.str.trim()).map(it => ({ s: it.str.trim(), h: Math.hypot(it.transform[2], it.transform[3]) || it.height || 10, y: (H - (it.transform[5] - pg.view[1])) / H }));
        pages.push(items);
        if (n <= 40) for (const it of items) for (let i = 0; i < Math.min(it.s.length, 40); i++) hs.push(it.h);
      } catch (e) { pages.push([]); }
      if (n % 8 === 0) await new Promise(r => setTimeout(r, 0));
    }
    hs.sort((a, b) => a - b); const body = hs.length ? hs[Math.floor(hs.length / 2)] : 10;
    const found = [], big = [];
    pages.forEach((items, i) => {
      const n = i + 1, topItems = items.filter(it => it.y < 0.5);
      const lines = []; for (const it of topItems) { const L = lines.find(l => Math.abs(l.y - it.y) < 0.008 && Math.abs(l.h - it.h) < 0.5); if (L) L.s += " " + it.s; else lines.push({ s: it.s, h: it.h, y: it.y }); }
      lines.sort((a, b) => a.y - b.y);
      const m = lines.find(l => RX.test(l.s) && l.s.length < 90 && l.h >= body * 1.05);
      if (m) { const nx = lines.find(l => l.y > m.y && l.h >= body * 1.3 && l.s.length < 90 && !RX.test(l.s)); found.push({ name: (m.s + (nx && !/[:.]\s*\S/.test(m.s.replace(RX, "")) ? ": " + nx.s : "")).replace(/\s+/g, " ").slice(0, 120), start: n }); return; }
      const t = lines.find(l => l.h >= body * 1.8 && l.s.length >= 3 && l.s.length < 70 && /\p{L}/u.test(l.s));
      if (t && t.y < 0.35) big.push({ name: t.s.replace(/\s+/g, " "), start: n });
    });
    let top = found.length >= 2 ? found : (big.length >= 2 && big.length <= Math.max(6, N / 6) ? big : []);
    top = top.filter((x, i, a) => !i || x.start !== a[i - 1].start);
    return { top, sub: [], from: "pages" };
  }

  function olSections() {
    if (!(book && topicDoc() && Array.isArray(book.sections) && book.sections.length)) {
      const ac = autoChapters(); if (!ac || !ac.top.length) return [];
      const secs = ac.top.filter(x => x.start <= numPages).map(x => ({ name: x.name, start: x.start, auto: true }));
      if (secs.length && secs[0].start > 1) secs.unshift({ name: "Opening pages", start: 1, lead: true });
      return secs;
    }
    const secs = book.sections.filter(x => x.start <= numPages).slice().sort((a, b) => a.start - b.start);
    if (secs.length && secs[0].start > 1) secs.unshift({ name: "Opening pages", start: 1, lead: true });
    return secs;
  }
  function olPages(a, b) { const fs = vis(), out = []; if (fs) { for (const p of fs) if (p >= a && p <= b) out.push(p); } else for (let p = a; p <= b; p++) out.push(p); return out; }
  const olNum = p => String(vis() ? stepOf(p) + 1 : p);
  function olRow(cls, name, p, on) {
    const b = document.createElement("button"); b.type = "button"; b.className = cls + (on ? " on" : "");
    if (cls === "ol-topic") { const d = document.createElement("span"); d.className = "dotc"; b.appendChild(d); }
    const n = document.createElement("span"); n.className = "nm"; n.textContent = name; b.appendChild(n);
    const g = document.createElement("span"); g.className = "pg"; g.textContent = olNum(p); b.appendChild(g);
    b.title = name + " · page " + p; if (on) b.setAttribute("aria-current", "true");
    b.onclick = () => go(p); return b;
  }
  function olThumbs(a, b, flat) {
    const box = document.createElement("div"); box.className = "ol-thumbs" + (flat ? " flat" : "");
    const mk = new Map();
    for (const m of marks) { if (m.bookId !== (book && book.id) || m.docKey !== (doc && doc.key)) continue; if (!mk.has(m.page)) mk.set(m.page, m.color || "yellow"); }
    for (const p of olPages(a, b)) {
      const t = document.createElement("button"); t.type = "button"; t.className = "ol-th"; t.dataset.p = p; t.setAttribute("aria-label", "Page " + p);
      const pv = document.createElement("span"); pv.className = "pv"; t.appendChild(pv);
      const c = thumbCache.get(doc.key + ":" + p); if (c) { pv.appendChild(c); pv.style.aspectRatio = c.dataset.ar; t.dataset.done = "1"; }
      const l = document.createElement("span"); l.textContent = olNum(p); t.appendChild(l);
      if (mk.has(p)) { const d = document.createElement("i"); d.className = "mk c-" + mk.get(p); t.appendChild(d); }
      t.onclick = () => go(p); box.appendChild(t);
    }
    return box;
  }
  function pumpThumbs() {
    while (thumbBusy < 2 && thumbQ.length) {
      const t = thumbQ.shift(); if (!t.isConnected || t.dataset.done) continue;
      t.dataset.done = "1"; thumbBusy++;
      const p = +t.dataset.p, pv = t.querySelector(".pv"), myPdf = pdf, key = doc.key + ":" + p;
      myPdf.getPage(p).then(pg => {
        if (myPdf !== pdf) return;
        const v1 = pg.getViewport({ scale: 1 }), w = Math.max(120, Math.round((pv.clientWidth || 100) * Math.min(2, window.devicePixelRatio || 1)));
        const vp = pg.getViewport({ scale: w / v1.width }), c = document.createElement("canvas");
        c.width = Math.round(vp.width); c.height = Math.round(vp.height); c.dataset.ar = v1.width + " / " + v1.height;
        pv.style.aspectRatio = c.dataset.ar; pv.appendChild(c);
        if (thumbCache.size > 160) thumbCache.delete(thumbCache.keys().next().value);
        thumbCache.set(key, c);
        return pg.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      }).catch(() => {}).finally(() => { thumbBusy--; pumpThumbs(); });
    }
  }
  function renderOutline() {
    if (!pdf || !book || !doc || pagebar.hidden || document.querySelector(".reader").classList.contains("rail-min")) return;
    if (thumbPdf !== pdf) { thumbPdf = pdf; thumbCache.clear(); olGroupKey = ""; }
    const secs = olSections();
    const ac = secs.length && secs[secs.length - 1].auto ? autoCh.get(chKey()) : null;
    const subs = (ac ? ac.sub || [] : isMerged(book) ? (book.subsections || []) : []).filter(x => x.start <= numPages).slice().sort((a, b) => a.start - b.start);
    const ti = secs.reduce((r, x, i) => (current >= x.start ? i : r), -1);
    let gA = 1, gB = numPages;
    if (ti >= 0) { gA = secs[ti].start; gB = ti + 1 < secs.length ? secs[ti + 1].start - 1 : numPages; }
    const tsubs = subs.filter(x => x.start >= gA && x.start <= gB);
    const sub = lastAt(tsubs, current);
    if (sub) { const nx = tsubs.find(x => x.start > sub.start); gA = sub.start; gB = nx ? nx.start - 1 : gB; }
    else if (tsubs.length && tsubs[0].start > gA) gB = tsubs[0].start - 1;
    const nMarks = marks.filter(m => m.docKey === doc.key && m.bookId === book.id).length;
    const key = [book.id, doc.key, numPages, vis() ? vis().length : 0, secs.map(x => x.start + x.name).join("|"), tsubs.map(x => x.start + x.name).join("|"), gA, gB, nMarks].join("#");
    if (key !== olGroupKey) {
      olGroupKey = key; olCur = 0;
      if (thumbObs) thumbObs.disconnect(); thumbQ = [];
      pbOList.textContent = "";
      $("pbOTitle").textContent = secs.length ? (secs[secs.length - 1].auto ? "Chapters" : "Outline") : (autoChBusy.has(chKey()) ? "Pages · finding chapters…" : "Pages");
      if (!secs.length) pbOList.appendChild(olThumbs(1, numPages, true));
      secs.forEach((x, i) => {
        const r = olRow("ol-topic", x.name, x.start, i === ti);
        if (!x.lead) r.style.setProperty("--tc", x.auto ? topicTone(i) : topicTone(book.sections.indexOf(x)));
        pbOList.appendChild(r);
        if (i !== ti) return;
        let placed = false;
        if (!sub) { pbOList.appendChild(olThumbs(gA, gB)); placed = true; }
        for (const y of tsubs) { pbOList.appendChild(olRow("ol-sec", y.name, y.start, y === sub)); if (y === sub) { pbOList.appendChild(olThumbs(gA, gB)); placed = true; } }
        if (!placed) pbOList.appendChild(olThumbs(gA, gB));
      });
      thumbObs = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { thumbObs.unobserve(e.target); thumbQ.push(e.target); } pumpThumbs(); }, { root: pbOList, rootMargin: "300px 0px" });
      pbOList.querySelectorAll(".ol-th:not([data-done])").forEach(t => thumbObs.observe(t));
    }
    if (olCur !== current) {
      olCur = current;
      let cur = null;
      pbOList.querySelectorAll(".ol-th").forEach(t => { const on = +t.dataset.p === current; t.classList.toggle("on", on); if (on) { t.setAttribute("aria-current", "page"); cur = t; } else t.removeAttribute("aria-current"); });
      const tgt = cur || pbOList.querySelector(".ol-sec.on, .ol-topic.on");
      if (tgt) { const lr = pbOList.getBoundingClientRect(), r = tgt.getBoundingClientRect(); if (r.top < lr.top + 40 || r.bottom > lr.bottom - 40) pbOList.scrollTop += r.top - lr.top - lr.height / 3; }
    }
  }
  { let m = false; try { m = localStorage.getItem("tbr.outlineMin") === "1"; } catch (e) {} setRailMin(m, false); }
  let sliderDragging = false;
  function sliderTip() {
    const sv = +slider.value, v = sliderPage(sv), sct = sectionFor(v), pp = printed(v);
    pbTip.textContent = (vis() ? "slide " + sv + " of " + finals.length + " · " : "") + "p. " + v + (pp ? " (book " + pp + ")" : "") + (lectureAt(book, v) ? " · " + lecName(lectureAt(book, v)) : "") + (sct && sct.start <= v ? " · " + sct.name : "") + (isMerged(book) && lastAt(book.subsections, v) && sct && lastAt(book.subsections, v).start >= sct.start ? " › " + lastAt(book.subsections, v).name : "");
    pbTip.style.top = "calc(7px + (100% - 14px) * " + (sliderPct(sv) / 100).toFixed(4) + ")";
    pbTip.hidden = false;
    slider.style.setProperty("--pct", sliderPct(v) + "%");
  }
  slider.addEventListener("input", () => { sliderDragging = true; sliderTip(); });
  slider.addEventListener("change", () => { sliderDragging = false; pbTip.hidden = true; go(sliderPage(+slider.value)); });
  slider.addEventListener("pointerup", () => setTimeout(() => { if (!sliderDragging) pbTip.hidden = true; }, 50));
  slider.addEventListener("blur", () => { sliderDragging = false; pbTip.hidden = true; });
  slider.addEventListener("keydown", e => e.stopPropagation());

  let progTimer = null;
  function updateChrome() {
    try { syncDlBtn(); } catch (e) {}
    if (!book || !doc) return;
    pageNum.value = numPages ? current : "—";
    prevB.disabled = !pdf || isFirst(); nextB.disabled = !pdf || isLast();
    if (vis()) { pageNum.value = stepOf(current) + 1; pageInfo.textContent = "/ " + finals.length; pageInfo.title = "Slide " + (stepOf(current) + 1) + " of " + finals.length + " (page " + current + " of " + numPages + " with every step)"; pageNum.setAttribute("aria-label", "Slide number"); }
    else if (pdf) { pageInfo.textContent = "/ " + numPages; pageInfo.title = ""; pageNum.setAttribute("aria-label", "Page number"); }
    const s = sectionFor(current), pp = printed(current);
    markTopic();
    const docPart = doc.role === "main" ? "" : docLabel(doc) + " · ";
    const crs = courseOf(book);
    const lecNow = topicDoc() ? lectureAt(book, current) : null, subNow = topicDoc() && isMerged(book) ? lastAt(book.subsections, current) : null;
    where.textContent = docPart + (lecNow
      ? [lecName(lecNow), s && s.start <= current ? s.name + (subNow && subNow.start >= s.start ? " › " + subNow.name : "") : ""].filter(Boolean).join(" · ")
      : isCourseItem(book)
      ? [crs && crs.title, book.number != null && book.number !== "" ? ({ slides: "Slides ", exslides: "Exercise slides ", exercise: "Sheet " }[book.kind] || "Lecture ") + book.number : "", book.author].filter(Boolean).join(" · ")
      : [book.author, s && s.name, pp ? "book p. " + pp : ""].filter(Boolean).join(" · "));
    ctx.textContent = "";
    const b = document.createElement("b"); b.textContent = doc.role === "main" ? (s ? s.name : book.title) : docLabel(doc);
    ctx.append("Talking about ", b, " · page " + current + (pp ? " (book p. " + pp + ")" : ""));
    pagePill.textContent = "p. " + current;
    phoneChrome();
    renderSlider();
    qBox.placeholder = "Ask Claude about page " + current + "…";
    jump.value = "";
    if (!$("marksPanel").hidden) renderMarkList();
    // save reading position (one write per pause)
    if (pdf && book.progress[doc.key] !== current) {
      book.progress[doc.key] = current;
      clearTimeout(progTimer);
      const id = book.id, prog = Object.assign({}, book.progress), pages = book.pages;
      progTimer = setTimeout(() => { const b = books.find(x => x.id === id); if (b) libStore.save(Object.assign({}, b, { progress: prog, pages })).catch(() => {}); }, 1500);
    }
  }

  // ---- final slides only ----
  function vis() { return finalOnly && finals && pdf && doc && framesFor === doc.key && finals.length < numPages ? finals : null; }
  function shown(n) { return vis() && frameEnd[n] ? frameEnd[n] : n; } // the page that shows page n
  function stepOf(n) { return vis() ? fIdx[shown(n)] : n - 1; } // 0-based position among the visible pages
  function pageList() { return vis() ? finals.slice() : Array.from({ length: numPages }, (_, i) => i + 1); }
  function pageStep(n, d) { const v = vis(); if (!v) { const m = n + d; return m >= 1 && m <= numPages ? m : 0; } const i = fIdx[shown(n)] + d; return i >= 0 && i < v.length ? v[i] : 0; }
  const isFirst = () => !pageStep(current, -1), isLast = () => !pageStep(current, 1);
  function step(d) { const m = pageStep(current, d); if (m) go(m); }
  function setFrames(key, list) {
    framesFor = key; finals = null; frameEnd = null; fIdx = null;
    if (key && Array.isArray(list) && list.length) {
      finals = list.filter(n => n >= 1 && n <= numPages).sort((a, b) => a - b);
      if (!finals.length || finals[finals.length - 1] !== numPages) finals.push(numPages);
      frameEnd = new Int32Array(numPages + 2); fIdx = new Int32Array(numPages + 2);
      let j = 0;
      for (let n = 1; n <= numPages; n++) { while (finals[j] < n) j++; frameEnd[n] = finals[j]; fIdx[n] = j; }
    }
    syncFramesBtn();
    if (key) { try { syncGenUnits(); } catch (e) {} }
  }
  // Which pages end a frame: from the PDF's page labels (Beamer gives every step of a frame the same label),
  // otherwise from the text (a step's text is all contained in the next step's)
  async function detectFrames(src, key) {
    let out = null;
    try {
      const labels = await src.getPageLabels();
      if (labels && labels.length === src.numPages) {
        const f = [];
        for (let i = 0; i < labels.length; i++) if (i === labels.length - 1 || labels[i + 1] !== labels[i]) f.push(i + 1);
        if (f.length < labels.length && f.length >= 2) out = f;
      }
    } catch (e) {}
    if (!out && src.numPages <= 700) {
      try {
        const toks = async n => { const t = await textOf(src, n); return t.toLowerCase().split(/\s+/).filter(Boolean); };
        const f = []; let a = await toks(1);
        for (let n = 1; n <= src.numPages; n++) {
          if (src !== pdf) return;
          const b = n < src.numPages ? await toks(n + 1) : null;
          let cont = false;
          if (b && a.length && b.length >= a.length) { const bag = new Map(); for (const w of b) bag.set(w, (bag.get(w) || 0) + 1); cont = a.every(w => { const c = bag.get(w) || 0; if (!c) return false; bag.set(w, c - 1); return true; }); }
          if (!cont) f.push(n);
          a = b;
        }
        if (f.length < src.numPages * 0.85) out = f;
      } catch (e) {}
    }
    if (src !== pdf || !doc || doc.key !== key) return;
    LS.set("tbr.frames:" + key + ":" + src.numPages, out || []);
    setFrames(key, out || []);
    if (vis()) relayoutFrames(current);
  }
  function syncFramesBtn() {
    const b = $("framesBtn"); if (!b) return;
    const has = !!(finals && pdf && doc && framesFor === doc.key && finals.length < numPages);
    b.hidden = !has;
    if (!has) return;
    b.setAttribute("aria-pressed", String(finalOnly));
    $("framesLbl").textContent = finalOnly ? "Final slides" : "All steps";
    b.title = finalOnly
      ? "Showing only the final version of each slide (" + finals.length + " of " + numPages + " pages). Click to show every build-up step"
      : "Showing every build-up step (" + numPages + " pages). Click to show only the final version of each slide (" + finals.length + ")";
    b.setAttribute("aria-label", b.title);
  }
  function relayoutFrames(keep) {
    current = shown(keep);
    syncFramesBtn();
    if (useScroll()) { teardownScroll(); render(); }
    else if (canvas.width) render();
    renderSlider(); updateChrome();
  }
  $("framesBtn").onclick = () => {
    if (!pdf || !doc || !finals) return;
    finalOnly = !finalOnly; LS.set("tbr.finalOnly:" + doc.key, finalOnly);
    relayoutFrames(current);
    try { syncGenUnits(); } catch (e) {}
    toast(finalOnly ? "Final slides only: " + finals.length + " slides, without the build-up steps." : "Every build-up step: all " + numPages + " pages.");
  };

  function go(n) {
    if (!pdf) return;
    n = Math.max(1, Math.min(numPages, n | 0));
    n = shown(n);
    if (useScroll()) { scrollToPage(n, Math.abs(stepOf(n) - stepOf(current)) <= 3); return; }
    if (n === current && canvas.width) return;
    const dir = n === pageStep(current, 1) ? "next" : n === pageStep(current, -1) ? "prev" : "jump";
    current = n; stage.scrollTop = 0; render(dir);
  }
  function goTo(bookId, key, page) {
    if (book && book.id === bookId && doc && doc.key === key) go(page);
    else openBook(bookId, key, page);
  }

  prevB.onclick = () => step(-1);
  nextB.onclick = () => step(1);
  const typedPage = () => { const v = parseInt(pageNum.value, 10); if (!v) return current; return vis() ? finals[Math.max(1, Math.min(finals.length, v)) - 1] : v; };
  pageNum.onchange = () => go(typedPage());
  pageNum.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go(typedPage()); pageNum.blur(); } };
  jump.onchange = () => { if (jump.value) go(parseInt(jump.value, 10)); jump.value = ""; };
  zIn.onclick = () => setZoom(zoomGoal() * 1.25, true);
  zOut.onclick = () => setZoom(zoomGoal() / 1.25, true);
  zPct.onclick = () => setZoom(1, true);
  function fitLabel() { $("fitLabel").textContent = fitMode === "width" ? "Fit page" : "Fit width"; }
  fitLabel();
  zFit.onclick = () => { cancelAnimationFrame(zAnim); zAnim = 0; clearTimeout(zoomTimer); zAnchor = null; fitMode = fitMode === "width" ? "page" : "width"; LS.set("tbr.fit", fitMode); fitLabel(); renderedZoom = 1; zoom = 1; zPct.textContent = "100%"; sheet.style.transform = ""; render(); };
