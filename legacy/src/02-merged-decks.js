  // ---------- One deck for a whole course: its slide decks merged, with the topics on the page slider ----------
  function isMerged(b) { return !!(b && b.merged && Array.isArray(b.merged.sources)); }
  function mergedOf(courseId) { return books.find(b => b.courseId === courseId && b.kind === "slides" && isMerged(b)) || null; }
  // the merged deck a single lecture is part of
  function mergedHome(b) {
    if (!b || b.kind !== "slides" || isMerged(b) || !b.courseId) return null;
    const m = mergedOf(b.courseId); if (!m) return null;
    const src = m.merged.sources.find(x => x.id === b.id);
    return src ? { deck: m, src } : null;
  }
  function lastAt(list, p) { return (list || []).reduce((r, x) => (p >= x.start ? x : r), null); }
  function lectureAt(b, p) { return isMerged(b) ? lastAt(b.merged.sources, p) : null; }
  function lecName(sx) { if (sx.label) return sx.label; return sx.number != null && sx.number !== "" ? "Lecture " + sx.number : sx.title; }
  function topicTone(i) { const T = ["#2f5d8a", "#8a4b2f", "#2f7a5b", "#6b3f86", "#8a7a22", "#96405a", "#33708a", "#5b6b2a"]; return T[((i % T.length) + T.length) % T.length]; }
  function cleanTopics(list, from, to) {
    const seen = new Set(), out = [];
    for (const x of Array.isArray(list) ? list : []) {
      const start = Math.round(+(x && x.start)), name = String((x && x.name) || "").replace(/\s+/g, " ").trim().slice(0, 90);
      if (!name || !Number.isFinite(start) || start < from || start > to || seen.has(start)) continue;
      seen.add(start); out.push({ name, start });
    }
    return out.sort((a, b) => a.start - b.start);
  }
  function topicsToText(b) {
    const rows = (b.sections || []).map(x => ({ p: x.start, t: x.start + " " + x.name, o: 0 })).concat((b.subsections || []).map(x => ({ p: x.start, t: "- " + x.start + " " + x.name, o: 1 })));
    return rows.sort((a, c) => a.p - c.p || a.o - c.o).map(r => r.t).join("\n");
  }
  function topicsFromText(text, maxPage) {
    const secs = [], subs = [];
    for (const raw of String(text || "").split("\n")) {
      const m = raw.trim().match(/^(-\s*)?(?:p(?:age|\.)?\s*)?(\d{1,5})\s*[:.)\-–]?\s*(.+)$/i); if (!m) continue;
      (m[1] ? subs : secs).push({ name: m[3], start: +m[2] });
    }
    return { sections: cleanTopics(secs, 1, maxPage), subsections: cleanTopics(subs, 1, maxPage) };
  }
  // Where each chapter (topic) and section starts, read off the top lines of the slides
  async function detectTopics(blob, from, to, sources, course, prev) {
    let d = null, lines = [];
    try {
      d = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      for (let n = from; n <= to; n++) {
        const t = (await textOf(d, n)).split("\n").map(x => x.trim()).filter(Boolean).slice(0, 2).join(" | ").slice(0, 150);
        lines.push(n + ": " + t);
      }
    } catch (e) {} finally { try { d && d.destroy(); } catch (e) {} }
    const lecs = sources.filter(x => x.start + x.pages - 1 >= from);
    const fallback = () => ({ sections: prev && prev.length ? [] : lecs.map(x => ({ name: String(x.title || lecName(x)).slice(0, 90), start: Math.max(from, x.start) })), subsections: [], auto: false });
    const sample = await getSample();
    if (!sample || !lines.length) return fallback();
    const last = prev && prev.length ? prev[prev.length - 1].name : "";
    const pr = "Below are the top lines of consecutive lecture slides from the university course \"" + course.title + "\": the page number, then the text at the top of that slide. " +
      "On slides like these the top line usually names the chapter the slide belongs to, often followed by the section inside that chapter. A table-of-contents slide lists every chapter of the course. A \"Review\" or recap slide at the start of a lecture belongs to the chapter named in its top line.\n" +
      "The lectures start on these pages: " + lecs.map(x => "page " + Math.max(from, x.start) + " = " + lecName(x) + " (" + x.title + ")").join("; ") + ". One lecture can continue the chapter of the lecture before it and then start a new chapter in the middle.\n" +
      (last ? "The chapters found on the pages before these are: " + prev.map(x => x.name).join("; ") + ". The last one, \"" + last + "\", may simply continue here; list a chapter only where a NEW one starts.\n" : "") +
      "Work out the course's chapters (its main topics, typically 3 to 10 for a whole course) and the sections inside them, and the page where each one starts" + (last ? "" : "; the first chapter starts on page " + from) + ". Use the names as they appear on the slides, without numbers.\n" +
      "Return ONLY a JSON object: {\"topics\": [{\"name\": string, \"start\": page number}], \"sections\": [{\"name\": string, \"start\": page number}]}, both in page order.\n\nSLIDES:\n" + lines.join("\n");
    try {
      let out;
      if (typeof sample.json === "function") out = await sample.json(pr, { task: "topics", cache: false, modelTier: "complex" });
      else { const r = await sample(pr, { task: "topics", cache: false, modelTier: "complex" }); const t = (r && r.text) || ""; out = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
      let secs = cleanTopics(out && out.topics, from, to);
      if (last) secs = secs.filter((x, i) => !(i === 0 && x.name.toLowerCase() === last.toLowerCase()));
      else if (secs.length && secs[0].start > from) secs[0].start = from;
      if (!secs.length && !last) return fallback();
      return { sections: secs, subsections: cleanTopics(out && out.sections, from, to), auto: true };
    } catch (e) { return fallback(); }
  }
  // Final slides of one lecture PDF (the last step of each built-up slide), from its slide numbers or its text
  async function finalsOfPdf(blob) {
    let d = null;
    try {
      d = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      const N = d.numPages;
      try {
        const labels = await d.getPageLabels();
        if (labels && labels.length === N) {
          const f = []; for (let i = 0; i < N; i++) if (i === N - 1 || labels[i + 1] !== labels[i]) f.push(i + 1);
          if (f.length < N) return f;
        }
      } catch (e) {}
      if (N > 700) return null;
      const toks = async n => (await textOf(d, n)).toLowerCase().split(/\s+/).filter(Boolean);
      const f = []; let a = await toks(1);
      for (let n = 1; n <= N; n++) {
        const b = n < N ? await toks(n + 1) : null; let cont = false;
        if (b && a.length && b.length >= a.length) { const bag = new Map(); for (const w of b) bag.set(w, (bag.get(w) || 0) + 1); cont = a.every(w => { const c = bag.get(w) || 0; if (!c) return false; bag.set(w, c - 1); return true; }); }
        if (!cont) f.push(n); a = b;
      }
      return f.length < N * 0.85 ? f : null;
    } catch (e) { return null; } finally { try { d && d.destroy(); } catch (e) {} }
  }
  // the merged deck's final slides, made from its lectures once and saved with it
  const mergedFramesBusy = new Map();
  function mergedFrames(deck) {
    if (mergedFramesBusy.has(deck.id)) return mergedFramesBusy.get(deck.id);
    const p = (async () => {
      const out = [];
      for (const sx of deck.merged.sources) {
        let list = null;
        const lb = books.find(b => b.id === sx.id), mf = lb && mainFile(lb);
        if (mf && mf.key === sx.key) { const bl = await getFileBlob(mf); if (bl) list = await finalsOfPdf(bl); }
        if (!list) list = Array.from({ length: sx.pages }, (_, i) => i + 1);
        for (const n of list) if (n >= 1 && n <= sx.pages) out.push(sx.start + n - 1);
      }
      const cur = books.find(b => b.id === deck.id) || deck;
      try { await libStore.save(Object.assign({}, cur, { frames: out })); } catch (e) {}
      return out;
    })();
    mergedFramesBusy.set(deck.id, p); p.finally(() => mergedFramesBusy.delete(deck.id));
    return p;
  }

  let mergeState = null; // { courseId, text }
  function mergeSay(courseId, text) {
    mergeState = text == null ? null : { courseId, text };
    const el = document.getElementById("mergeStat-" + courseId); if (el) el.textContent = text || "";
  }
  // Puts the course's slide decks into one PDF (or adds the new ones to it), moves marks and materials along
  async function mergeCourse(courseId, justAdded) {
    if (mergeState) return;
    const course = books.find(b => b.id === courseId); if (!course) return;
    const say = t => mergeSay(courseId, t);
    try {
      const deck = mergedOf(courseId);
      const have = new Set(deck ? deck.merged.sources.map(x => x.id) : []);
      const pool = books.concat((justAdded || []).filter(x => !books.some(b => b.id === x.id)));
      const fresh = pool.filter(b => b.courseId === courseId && b.kind === "slides" && !isMerged(b) && !have.has(b.id) && mainFile(b) && isPdf(mainFile(b))).sort(itemSort);
      if (!fresh.length) { say(null); return; }
      say("Getting ready…");
      await loadLib("pdflib"); const P = window.PDFLib;
      let out, total = 0;
      const oldMain = deck ? mainFile(deck) : null;
      if (deck) {
        const bl = await getFileBlob(oldMain); if (!bl) throw { code: "missing", title: deck.title };
        out = await P.PDFDocument.load(await bl.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false }); total = out.getPageCount();
      } else out = await P.PDFDocument.create();
      const sources = deck ? deck.merged.sources.slice() : [];
      const firstNew = total + 1, added = [];
      for (const b of fresh) {
        say("Adding " + seqName(b) + "…");
        const bl = await getFileBlob(mainFile(b)); if (!bl) throw { code: "missing", title: b.title };
        const src = await P.PDFDocument.load(await bl.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false });
        const fin = await finalsOfPdf(bl);
        const pages = await out.copyPages(src, src.getPageIndices());
        pages.forEach(pg => out.addPage(pg));
        const sx = { id: b.id, key: mainFile(b).key, title: b.title, number: b.number != null && b.number !== "" ? b.number : null, start: total + 1, pages: pages.length };
        sources.push(sx); added.push({ b, sx, fin }); total += pages.length;
      }
      say("Saving the merged deck (" + total + " pages)…");
      out.setTitle(course.title + ": all lectures");
      const blob = new Blob([await out.save({ useObjectStreams: true })], { type: "application/pdf" });
      const key = rid("f-");
      await idbPut("blob:" + key, blob);
      const up = await uploadFile(blob, "application/pdf");
      const fr = Object.assign({ key, name: course.title.replace(/[\\/:*?"<>|]+/g, " ").trim() + " - all lectures.pdf", type: "application/pdf", size: blob.size, role: "main", assetId: null }, up);
      say("Finding the topics…");
      const tp = await detectTopics(blob, firstNew, total, sources, course, deck ? deck.sections || [] : null);
      const sections = (deck && deck.sections ? deck.sections : []).concat(tp.sections), subsections = (deck && deck.subsections ? deck.subsections : []).concat(tp.subsections);
      // materials (quizzes, notes, summaries) of the lectures move into the merged deck, at their new pages
      const extras = [];
      for (const { b, sx } of added) for (const f of (b.files || []).filter(f => f.role !== "main")) {
        const a = anchorFor(f);
        extras.push(Object.assign({}, f, f.anchor || f.generated ? { anchor: Object.assign({}, a, { page: Math.min(sx.pages, a.page || 1) + sx.start - 1 }) } : {}, { fromLecture: b.id }));
      }
      const rec = deck ? Object.assign({}, deck) : { id: rid("b-"), kind: "slides", courseId, title: "All lectures", author: course.author || "", year: course.year || "", number: null, themes: [], period: "", edition: "", progress: {}, added: Date.now() };
      const prog = Object.assign({}, rec.progress || {});
      if (deck) { if (prog[oldMain.key]) prog[key] = prog[oldMain.key]; delete prog[oldMain.key]; }
      else {
        const lastRead = added.filter(x => x.b.lastOpened).sort((x, y) => y.b.lastOpened - x.b.lastOpened)[0];
        if (lastRead) prog[key] = lastRead.sx.start - 1 + Math.max(1, Math.min(lastRead.sx.pages, (lastRead.b.progress || {})[lastRead.sx.key] || 1));
      }
      let frames = deck ? (Array.isArray(deck.frames) ? deck.frames.slice() : await mergedFrames(deck)) : [];
      for (const { sx, fin } of added) for (const n of (fin || Array.from({ length: sx.pages }, (_, i) => i + 1))) if (n >= 1 && n <= sx.pages) frames.push(sx.start + n - 1);
      rec.frames = frames;
      Object.assign(rec, { files: [fr].concat((rec.files || []).filter(f => f.role !== "main"), extras), pages: total, progress: prog, sections, subsections, themes: sections.map(x => x.name).slice(0, 8), merged: { sources, at: Date.now() } });
      delete rec.part;
      await libStore.save(rec);
      // marks follow their slides
      const moves = [];
      for (const m of marks) {
        if (deck && m.bookId === deck.id && m.docKey === oldMain.key) moves.push(Object.assign({}, m, { docKey: key }));
        const hit = added.find(x => x.b.id === m.bookId); if (!hit) continue;
        if (m.docKey === hit.sx.key) { const np = m.page + hit.sx.start - 1; moves.push(Object.assign({}, m, { bookId: rec.id, docKey: key, page: np, bookTitle: rec.title, section: (lastAt(sections, np) || {}).name || "", from: { bookId: m.bookId, docKey: m.docKey, page: m.page } })); }
        else moves.push(Object.assign({}, m, { bookId: rec.id, bookTitle: rec.title, from: { bookId: m.bookId, docKey: m.docKey, page: m.page } }));
      }
      let mi = 0;
      for (const upd of moves) { say("Moving your marks and notes… " + (++mi) + " of " + moves.length); try { await markStore.save(upd); marks = marks.map(x => (x.id === upd.id ? upd : x)); } catch (e) {} }
      for (const { b } of added) if ((b.files || []).some(f => f.role !== "main")) { try { await libStore.save(Object.assign({}, b, { files: (b.files || []).filter(f => f.role === "main") })); } catch (e) {} }
      if (oldMain) { try { await deleteStored(oldMain, await getAssets()); } catch (e) {} }
      say(null);
      toast((deck ? "Added " + added.length + " lecture" + (added.length === 1 ? "" : "s") + " to the merged deck: " : "Merged " + added.length + " lectures into one deck: ") + total + " pages, " + sections.length + " topic" + (sections.length === 1 ? "" : "s") + ".", 6000);
    } catch (e) {
      say(null);
      toast(e && e.code === "missing" ? "“" + (e.title || "A deck") + "” couldn't be loaded, so nothing was merged. Open it once, then try again." : e && e.code === "quota_exceeded" ? "Your storage is full. Remove some materials first." : "The slides couldn't be merged this time. Try again.", 7000);
    }
    renderLibrary();
  }
  // Removing the merged deck puts marks and materials back on the single lectures that still exist
  async function unmergeBack(deck) {
    const srcOf = p => { const sx = lectureAt(deck, p); const b = sx && books.find(x => x.id === sx.id); return b ? { sx, b } : null; };
    const mainKey = (mainFile(deck) || {}).key;
    for (const m of marks.filter(m => m.bookId === deck.id)) {
      const h = m.docKey === mainKey ? srcOf(m.page) : (m.from && books.find(x => x.id === m.from.bookId) ? { b: books.find(x => x.id === m.from.bookId) } : null);
      if (!h) continue;
      const upd = Object.assign({}, m, { bookId: h.b.id, bookTitle: h.b.title }, m.docKey === mainKey ? { docKey: h.sx.key, page: m.page - h.sx.start + 1, section: "" } : {});
      delete upd.from;
      try { await markStore.save(upd); marks = marks.map(x => (x.id === upd.id ? upd : x)); } catch (e) {}
    }
    const back = new Map();
    for (const f of (deck.files || []).filter(f => f.role !== "main")) {
      const a = anchorFor(f), h = srcOf(a.page) || (f.fromLecture && books.find(x => x.id === f.fromLecture) ? { b: books.find(x => x.id === f.fromLecture), sx: deck.merged.sources.find(x => x.id === f.fromLecture) } : null);
      if (!h || !h.sx) continue;
      const g = Object.assign({}, f, f.anchor ? { anchor: Object.assign({}, f.anchor, { page: Math.max(1, a.page - h.sx.start + 1) }) } : {}); delete g.fromLecture;
      if (!back.has(h.b.id)) back.set(h.b.id, []); back.get(h.b.id).push(g);
    }
    for (const [id, list] of back) { const b = books.find(x => x.id === id); if (b) { try { await libStore.save(Object.assign({}, b, { files: (b.files || []).concat(list) })); } catch (e) {} } }
    return new Set([].concat(...back.values()).map(f => f.key));
  }
  // "Add new lecture" on a merged deck: choose the PDF, and it is saved as a lecture and added to the deck in one go
  let lecAdding = false;
  const lecPicker = document.createElement("input"); lecPicker.type = "file"; lecPicker.accept = "application/pdf,.pdf"; lecPicker.multiple = true; lecPicker.hidden = true; lecPicker.id = "lecPicker";
  document.body.appendChild(lecPicker);
  let lecTarget = null;
  function pickLectures(courseId) { if (lecAdding || mergeState) return; lecTarget = courseId; lecPicker.value = ""; lecPicker.click(); }
  lecPicker.onchange = () => { const fs = Array.from(lecPicker.files || []); const c = lecTarget; lecPicker.value = ""; if (fs.length && c) addLectures(c, fs); };
  async function addLectures(courseId, files) {
    const course = books.find(b => b.id === courseId); if (!course || lecAdding || mergeState) return;
    const stat = t => { const el = document.getElementById("mergeStat-" + courseId); if (el) el.textContent = t || ""; };
    const lock = on => { lecAdding = on; const b = document.getElementById("addLec-" + courseId); if (b) b.disabled = on; };
    files = files.filter(f => /\.pdf$/i.test(f.name) || f.type === "application/pdf").sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!files.length) { toast("Choose the lecture's PDF."); return; }
    lock(true);
    const made = [];
    try {
      await libReady;
      const mine = () => books.concat(made).filter(b => b.courseId === courseId && b.kind === "slides" && !isMerged(b));
      const sample = await getSample();
      let n = 0, dup = 0;
      for (const f of files) {
        n++;
        const tag = files.length > 1 ? "Lecture " + n + " of " + files.length + ": " : "";
        if (mine().some(b => { const mf = mainFile(b); return mf && mf.name === f.name && Math.abs((mf.size || 0) - f.size) < 1024; })) { dup++; continue; }
        stat(tag + "reading “" + f.name + "”…");
        const used = mine().map(b => +b.number).filter(Number.isFinite);
        const fromName = (f.name.replace(/\.pdf$/i, "").match(/(\d{1,3})(?!.*\d)/) || [])[1];
        let number = fromName != null && !used.includes(+fromName) ? +fromName : (used.length ? Math.max(...used) : 0) + 1;
        let title = f.name.replace(/\.pdf$/i, "").replace(/[-_]+/g, " ").trim(), themes = [], year = "", suggested = "";
        const ft = await firstPagesText(f, 10);
        if (sample) {
          try {
            const pr = "A student is adding the slides of a new lecture of the course \"" + course.title + "\" to their study library. From the file name and the text of its first pages, give the lecture's details.\nFile name: " + f.name + "\n\nFirst pages:\n\"\"\"\n" + String(ft.text || "").slice(0, 9000) + "\n\"\"\"\n\n" +
              "Return ONLY a JSON object with keys: \"title\" (the topic of this lecture, short, in the language of the slides; not the course name), \"year\" (the date of this lecture if the slides show it, else \"\"), \"themes\" (array of 3 to 5 short topics covered)." + sectionsPrompt(courseId, "slides", made);
            let m;
            if (typeof sample.json === "function") m = await sample.json(pr, { task: "lectureDetails", cache: false });
            else { const r = await sample(pr, { task: "lectureDetails", cache: false }); const t = (r && r.text) || ""; m = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
            if (m && m.title) title = String(m.title).slice(0, 160);
            if (m && m.year) year = String(m.year).slice(0, 60);
            if (m && Array.isArray(m.themes)) themes = m.themes.slice(0, 6).map(String);
            if (m && typeof m.section === "string") suggested = m.section;
          } catch (e) {}
        }
        const fr = await storeFile(f, "main", t => stat(tag + t));
        const rec = { id: rid("b-"), kind: "slides", courseId, title, author: course.author || "", year, number, themes, period: "", edition: "", files: [fr], pages: ft.pages || 0, progress: {}, added: Date.now() + n };
        const part = partForNewDeck(courseId, "slides", number, suggested, title, made); if (part) rec.part = part;
        await libStore.save(rec); made.push(rec);
      }
      lock(false);
      if (made.length) await mergeCourse(courseId, made);
      else { stat(""); toast(dup ? (dup === 1 ? "That lecture is already in this course." : "Those lectures are already in this course.") : "Nothing was added."); }
    } catch (e) {
      lock(false); stat("");
      toast(e && e.code === "quota_exceeded" ? "Your storage is full. Remove some materials first." : made.length ? "The lecture was saved but couldn't be added to the merged deck. Use “Add it” to try again." : "The lecture couldn't be added this time. Try again.", 7000);
      renderLibrary();
    }
  }

  function mergedRow(deck, tone, courseId, pending) {
    const row = document.createElement("div"); row.className = "mergedrow";
    const info = document.createElement("div"); info.className = "mergedinfo";
    const n = deck.merged.sources.length;
    const l1 = document.createElement("div"); l1.textContent = n + " lecture" + (n === 1 ? "" : "s") + " in one deck · " + (deck.pages || 0) + " pages. The column beside the page slider shows the topic you are in.";
    info.appendChild(l1);
    if ((deck.sections || []).length) {
      const mt = document.createElement("div"); mt.className = "mt";
      deck.sections.forEach((x, i) => { const b = document.createElement("button"); b.type = "button"; b.style.setProperty("--tc", topicTone(i)); b.textContent = x.name; b.title = "Open at “" + x.name + "” (page " + x.start + ")"; b.onclick = () => openBook(deck.id, null, x.start); mt.appendChild(b); });
      info.appendChild(mt);
    }
    if (pending.length) {
      const nl = document.createElement("div"); nl.className = "newlec";
      const t = document.createElement("span"); t.textContent = pending.length === 1 ? "“" + seqName(pending[0]) + "” isn't in the merged deck yet." : pending.length + " lectures aren't in the merged deck yet.";
      const b = document.createElement("button"); b.type = "button"; b.className = "btn sm"; b.textContent = pending.length === 1 ? "Add it" : "Add them"; b.disabled = !!mergeState || lecAdding; b.onclick = () => { b.disabled = true; mergeCourse(courseId); };
      nl.append(t, b); info.appendChild(nl);
    }
    {
      const ar = document.createElement("div"); ar.className = "addlec";
      const b = document.createElement("button"); b.type = "button"; b.className = "btn sm"; b.id = "addLec-" + courseId; b.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add new lecture';
      b.title = "Choose the PDF of a new lecture: it is added to the end of this deck and its topics go on the slider";
      b.disabled = !!mergeState || lecAdding; b.onclick = () => pickLectures(courseId);
      const st = document.createElement("span"); st.className = "mergestat"; st.id = "mergeStat-" + courseId; st.textContent = mergeState && mergeState.courseId === courseId ? mergeState.text : "";
      ar.append(b, st); info.appendChild(ar);
    }
    row.append(bookCard(deck, tone), info);
    return row;
  }

