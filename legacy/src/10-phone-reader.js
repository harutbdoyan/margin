  // ---------- Phone reader: like the iPhone's PDF viewer ----------
  // Tap the page to hide or show the toolbar and buttons; the "2 of 55" pill opens every page;
  // round buttons find words in the document and share the file.
  const rdView = $("readView"), rdBar = rdView.querySelector(":scope > header.bar"), rPill = $("rPill"), rPillTxt = $("rPillTxt");
  const rFind = $("rFind"), rShare = $("rShare"), findBar = $("findBar"), findQ = $("findQ"), findN = $("findN");
  function phoneTopInset() { return isPhone() && !document.body.classList.contains("imm") && !document.body.classList.contains("focusmode") ? rdBar.offsetHeight : 0; }
  let pillT = 0;
  function wakePill() { // show the pill now, fade it a moment after things go still
    rPill.classList.remove("idle"); clearTimeout(pillT);
    if (document.body.classList.contains("imm")) pillT = setTimeout(() => rPill.classList.add("idle"), 1600);
  }
  function setImm(on) {
    on = !!on && isPhone();
    if (on === document.body.classList.contains("imm")) return;
    document.body.classList.toggle("imm", on);
    wakePill();
    if (on && document.activeElement && rdBar.contains(document.activeElement)) document.activeElement.blur();
  }
  function phoneLabel() {
    if (!pdf) return ["", ""];
    return vis() ? [stepOf(current) + 1, finals.length] : [current, numPages];
  }
  function phoneTopic() {
    if (!book || !doc || !topicDoc()) return "";
    try {
      const lec = lectureAt(book, current); if (lec) return lecName(lec);
      const s = sectionFor(current); return s && book.sections && book.sections.length > 1 ? s.name : "";
    } catch (e) { return ""; }
  }
  function phoneChrome() {
    const phone = isPhone(), isP = !!(pdf && doc && isPdf(doc));
    if (phone && rdBar.offsetHeight) rdView.style.setProperty("--barh", rdBar.offsetHeight + "px");
    if (!phone) { setImm(false); }
    if (phone && document.body.classList.contains("barmin")) document.body.classList.remove("barmin");
    if (phone && isP && !scrollMode) { scrollMode = true; if (typeof syncViewModeBtn === "function") syncViewModeBtn(); }
    rPill.hidden = !phone || !isP;
    { const [a, b] = phoneLabel(), ring = $("rPillRing"); if (ring) ring.style.strokeDashoffset = String(87.96 * (1 - (b ? Math.min(1, a / b) : 0))); rPillTxt.textContent = ""; if (a !== "") { const x = document.createElement("b"), y = document.createElement("em"); x.textContent = a; y.textContent = "/ " + b; rPillTxt.append(x, y); } }
    $("rPillSub").textContent = phone && isP ? phoneTopic() : "";
    rFind.hidden = !phone || !isP;
    rShare.hidden = !phone || !doc;
    if (fnd.q && fnd.hits.length) paintFind();
  }
  try {
    const ro = new ResizeObserver(() => { rdView.style.setProperty("--barh", rdBar.offsetHeight + "px"); const dk = $("dock"); if (dk) rdView.style.setProperty("--dockh", dk.offsetHeight + "px"); });
    ro.observe(rdBar); ro.observe($("dock"));
  } catch (e) {}
  window.addEventListener("resize", () => { if (!isPhone()) { setImm(false); closeFind(); } });

  // a quick tap (not a scroll, pinch, mark or button) toggles the chrome
  { let tp = null, nPtr = 0;
    stage.addEventListener("pointerdown", e => {
      nPtr++;
      tp = isPhone() && nPtr === 1 && e.isPrimary && !(e.button > 0) ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
    }, true);
    stage.addEventListener("pointercancel", () => { nPtr = Math.max(0, nPtr - 1); tp = null; }, true);
    stage.addEventListener("pointerup", e => {
      nPtr = Math.max(0, nPtr - 1);
      const t = tp; tp = null;
      if (!t || nPtr || !isPhone() || markMode || drawMode || pinch0) return;
      if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10 || Date.now() - t.t > 400) return;
      if (e.target.closest && e.target.closest(".hl, .pbadge, .mcard, .seqend, button, a, input, textarea, select, label, summary")) return;
      try { if (String(window.getSelection() || "").trim()) return; } catch (err) {}
      if (document.body.classList.contains("finding")) { findQ.blur(); return; }
      setTimeout(() => setImm(!document.body.classList.contains("imm")), 0);
    }, true);
  }

  // ---- every page at a glance ----
  let thumbs = null;
  function openThumbs() {
    if (!pdf || thumbs) return;
    const list = pageList(), lab = n => vis() ? stepOf(n) + 1 : n;
    const ov = document.createElement("div"); ov.className = "thumbs"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "All pages");
    const head = document.createElement("div"); head.className = "th-head";
    const tt = document.createElement("b"); tt.textContent = doc.role === "main" ? book.title : docLabel(doc);
    const cnt = document.createElement("span"); cnt.textContent = (vis() ? finals.length + " slides" : numPages + " pages");
    const done = document.createElement("button"); done.type = "button"; done.textContent = "Done";
    head.append(tt, cnt, done);
    const grid = document.createElement("div"); grid.className = "th-grid";
    ov.append(head, grid);
    const st = { ov, items: new Map(), q: [], active: 0, alive: true, obs: null };
    thumbs = st;
    const sp1 = spages[0], ar = sp1 ? sp1.h / sp1.w : 0.75;
    const marked = new Map();
    (marks || []).filter(m => m.docKey === doc.key && m.bookId === book.id && m.page).forEach(m => { const k = shown(m.page); if (!marked.has(k)) marked.set(k, new Set()); marked.get(k).add(m.color || "green"); });
    const tools = document.createElement("div"); tools.className = "th-tools";
    const fAll = document.createElement("button"), fMk = document.createElement("button"), fHit = document.createElement("button");
    [fAll, fMk, fHit].forEach(x => (x.type = "button"));
    fAll.textContent = "All"; fMk.textContent = "Marked (" + marked.size + ")";
    const hitPages = new Set(fnd.hits.map(h => h.n)); fHit.textContent = "Matches (" + hitPages.size + ")";
    fMk.disabled = !marked.size; fHit.hidden = !fnd.q || !hitPages.size;
    tools.append(fAll, fMk, fHit);
    const setFilter = f => {
      [[fAll, "all"], [fMk, "mk"], [fHit, "hit"]].forEach(([x, k]) => x.setAttribute("aria-pressed", String(k === f)));
      let any = false;
      grid.querySelectorAll(".th-it").forEach(it => { const n = +it.dataset.page, ok = f === "all" || (f === "mk" ? marked.has(n) : hitPages.has(n)); it.hidden = !ok; any = any || ok; });
      grid.querySelectorAll(".th-sec").forEach(h => (h.hidden = f !== "all"));
      grid.scrollTop = 0;
    };
    fAll.onclick = () => setFilter("all"); fMk.onclick = () => setFilter("mk"); fHit.onclick = () => setFilter("hit");
    fAll.setAttribute("aria-pressed", "true"); fMk.setAttribute("aria-pressed", "false"); fHit.setAttribute("aria-pressed", "false");
    let lastSec = null;
    for (const n of list) {
      const s = sectionFor(n), sk = s ? s.start + "|" + s.name : null;
      if (s && sk !== lastSec && s.name && book.sections.length > 1) { const h = document.createElement("div"); h.className = "th-sec"; h.textContent = s.name; grid.appendChild(h); }
      if (s) lastSec = sk;
      const it = document.createElement("button"); it.type = "button"; it.className = "th-it" + (n === shown(current) ? " on" : ""); it.dataset.page = n;
      it.setAttribute("aria-label", (vis() ? "Slide " : "Page ") + lab(n));
      const pv = document.createElement("div"); pv.className = "th-pv";
      const spn = spIndex.get(n); pv.style.aspectRatio = spn ? spn.w + " / " + spn.h : "1 / " + ar;
      const cv = document.createElement("canvas"); pv.appendChild(cv);
      if (marked.has(n)) { const mk = document.createElement("span"); mk.className = "th-mks"; marked.get(n).forEach(c => { const d = document.createElement("i"); d.className = "c-" + c; mk.appendChild(d); }); pv.appendChild(mk); }
      const nl = document.createElement("span"); nl.textContent = lab(n);
      it.append(pv, nl); grid.appendChild(it);
      st.items.set(n, { it, cv, done: false, busy: false, near: false });
      it.onclick = () => { closeThumbs(); go(n); };
    }
    const pump = () => {
      while (st.alive && st.active < 2 && st.q.length) {
        const n = st.q.shift(), rec = st.items.get(n);
        if (!rec || rec.done || rec.busy || !rec.near) continue;
        rec.busy = true; st.active++;
        (async () => {
          try {
            const pg = await pdf.getPage(n), v = pg.getViewport({ scale: 1 });
            const w = Math.max(60, rec.cv.parentNode.clientWidth || 110), dpr = Math.min(window.devicePixelRatio || 1, 2);
            const vp = pg.getViewport({ scale: (w * dpr) / v.width });
            const off = document.createElement("canvas"); off.width = Math.floor(vp.width); off.height = Math.floor(vp.height);
            await pg.render({ canvasContext: off.getContext("2d"), viewport: vp }).promise;
            if (!st.alive || !rec.near) return;
            rec.cv.width = off.width; rec.cv.height = off.height; rec.cv.getContext("2d").drawImage(off, 0, 0); rec.done = true;
          } catch (e) {} finally { rec.busy = false; st.active--; pump(); }
        })();
      }
    };
    st.obs = new IntersectionObserver(ents => {
      for (const en of ents) {
        const n = +en.target.dataset.page, rec = st.items.get(n); if (!rec) continue;
        rec.near = en.isIntersecting;
        if (rec.near) { if (!rec.done && !st.q.includes(n)) st.q.push(n); }
        else if (rec.done) { rec.cv.width = 0; rec.cv.height = 0; rec.done = false; }
      }
      const c = shown(current); st.q.sort((a, b) => Math.abs(a - c) - Math.abs(b - c));
      pump();
    }, { root: grid, rootMargin: "600px 0px" });
    ov.insertBefore(tools, grid);
    st.items.forEach(r => st.obs.observe(r.it));
    done.onclick = closeThumbs;
    ov.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); closeThumbs(); } });
    document.body.appendChild(ov);
    const cur = st.items.get(shown(current));
    if (cur) cur.it.scrollIntoView({ block: "center" });
    done.focus({ preventScroll: true });
  }
  function closeThumbs() {
    if (!thumbs) return;
    thumbs.alive = false; if (thumbs.obs) thumbs.obs.disconnect();
    thumbs.items.forEach(r => { r.cv.width = 0; r.cv.height = 0; });
    thumbs.ov.remove(); thumbs = null;
    rPill.focus({ preventScroll: true });
  }
  rPill.onclick = openThumbs;
  rPill.title = "Every page at a glance";

  // scrolling down tucks the toolbar away, scrolling back up brings it back
  var phoneQuietUntil = 0; // jumps (page grid, page number, links) don't count as scrolling
  { let lastY = 0, acc = 0;
    stage.addEventListener("scroll", () => {
      if (isPhone() && document.body.classList.contains("imm")) wakePill();
      if (Date.now() < phoneQuietUntil) { lastY = stage.scrollTop; acc = 0; return; }
      if (!isPhone() || document.body.classList.contains("finding") || markMode || drawMode || sliderDragging || thumbs) { lastY = stage.scrollTop; acc = 0; return; }
      const y = stage.scrollTop, d = y - lastY; lastY = y;
      if (Math.sign(d) !== Math.sign(acc)) acc = 0;
      acc += d;
      if (y < 40) { if (document.body.classList.contains("imm") && acc < 0) setImm(false); return; }
      if (acc > 140) { setImm(true); acc = 0; }
      else if (acc < -90) { setImm(false); acc = 0; }
    }, { passive: true });
  }

  // ---- find in the document ----
  const fnd = { q: "", hits: [], i: -1, seq: 0, busy: false };
  function clearFindMarks() { sdoc.querySelectorAll(".findlayer").forEach(el => el.remove()); }
  function openFind() {
    if (!pdf) return;
    document.body.classList.add("finding"); setImm(false);
    findBar.hidden = false; findQ.focus(); findQ.select();
    if (fnd.q) paintFind();
  }
  function closeFind() {
    if (findBar.hidden) return;
    fnd.seq++; findBar.hidden = true; document.body.classList.remove("finding");
    fnd.q = ""; fnd.hits = []; fnd.i = -1; findQ.value = ""; findN.textContent = ""; clearFindMarks();
    findQ.blur();
  }
  async function hitsOn(n, ql) {
    const out = [], items = await pageItems(n);
    for (const it of items) {
      const sl = it.s.toLocaleLowerCase(); let k = sl.indexOf(ql);
      while (k >= 0) {
        const L = Math.max(1, sl.length), w = it.r - it.l;
        out.push({ n, l: it.l + w * k / L, r: it.l + w * Math.min(L, k + ql.length) / L, t: it.t, b: it.b });
        k = sl.indexOf(ql, k + Math.max(1, ql.length));
      }
    }
    if (!out.length) { // the words run across two pieces of text: one hit for the page
      const t = (await pageText(n)).toLocaleLowerCase().replace(/\s+/g, " ");
      if (t.includes(ql.replace(/\s+/g, " "))) out.push({ n, l: 0, r: 0, t: 0, b: 0, whole: true });
    }
    return out;
  }
  async function runFind(q) {
    const seq = ++fnd.seq;
    q = q.trim(); fnd.q = q; fnd.hits = []; fnd.i = -1; clearFindMarks();
    if (!q || !pdf) { findN.textContent = ""; syncFindBtns(); return; }
    const ql = q.toLocaleLowerCase(), list = pageList(), from = shown(current);
    let jumped = false;
    findN.textContent = "…";
    for (let j = 0; j < list.length; j++) {
      const n = list[j];
      const hs = await hitsOn(n, ql);
      if (seq !== fnd.seq) return;
      if (hs.length) {
        fnd.hits.push(...hs);
        if (!jumped && n >= from) { jumped = true; fnd.i = fnd.hits.length - hs.length; showHit(); }
      }
      if (j % 8 === 7) { findN.textContent = fnd.hits.length ? (jumped ? (fnd.i + 1) + " of " + fnd.hits.length + "…" : fnd.hits.length + "…") : "…"; await new Promise(r => setTimeout(r, 0)); if (seq !== fnd.seq) return; }
    }
    if (!fnd.hits.length) { findN.textContent = "No matches"; syncFindBtns(); return; }
    if (!jumped) { fnd.i = 0; showHit(); }
    paintFind();
  }
  function syncFindBtns() { const none = !fnd.hits.length; $("findPrev").disabled = none; $("findNext").disabled = none; }
  function paintFind() {
    if (!fnd.hits.length) return;
    findN.textContent = (fnd.i + 1) + " of " + fnd.hits.length;
    syncFindBtns();
    const want = new Set(); fnd.hits.forEach(h => want.add(h.n));
    for (const n of want) {
      const sp = spIndex.get(n); if (!sp) continue;
      let ly = sp.el.querySelector(".findlayer");
      if (!ly) { ly = document.createElement("div"); ly.className = "findlayer"; sp.el.appendChild(ly); }
      ly.textContent = "";
      fnd.hits.forEach((h, i) => {
        if (h.n !== n || h.whole) return;
        const d = document.createElement("i"); d.className = "fhl" + (i === fnd.i ? " on" : "");
        d.style.left = (h.l * 100) + "%"; d.style.width = (Math.max(0.004, h.r - h.l) * 100) + "%";
        d.style.top = (h.t * 100 - 0.3) + "%"; d.style.height = (Math.max(0.006, h.b - h.t) * 100 + 0.6) + "%";
        ly.appendChild(d);
      });
    }
  }
  function showHit() {
    const h = fnd.hits[fnd.i]; if (!h) return;
    paintFind();
    const sp = spIndex.get(h.n);
    if (useScroll() && sp) {
      current = h.n;
      const top = sdoc.offsetTop + sp.el.offsetTop, y = h.whole ? top - 12 - findBar.offsetHeight : top + h.t * sp.el.offsetHeight - stage.clientHeight * 0.38;
      stage.scrollTo({ top: Math.max(0, y), behavior: reduceMotion ? "auto" : "smooth" });
      updateChrome();
    } else go(h.n);
  }
  function stepFind(d) { if (!fnd.hits.length) return; fnd.i = (fnd.i + d + fnd.hits.length) % fnd.hits.length; showHit(); }
  { let ft = null;
    findQ.addEventListener("input", () => { clearTimeout(ft); ft = setTimeout(() => runFind(findQ.value), 260); });
    findQ.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); clearTimeout(ft); if (findQ.value.trim() !== fnd.q) runFind(findQ.value); else stepFind(e.shiftKey ? -1 : 1); }
      else if (e.key === "Escape") { e.preventDefault(); closeFind(); }
    });
  }
  $("findNext").onclick = () => stepFind(1);
  $("findPrev").onclick = () => stepFind(-1);
  $("findDone").onclick = closeFind;
  rFind.onclick = openFind;
  syncFindBtns();

  // ---- Download the slides you are in: this lecture, its final slides, this topic, the whole deck or this page ----
  const dlBtn = $("dlBtn"), dlMenu = $("dlMenu");
  const safeName = t => String(t || "slides").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "slides";
  function syncDlBtn() { dlBtn.disabled = !doc; }
  async function saveBlob(blob, name) {
    let dl = null;
    try { dl = window.claude && window.claude.use ? await window.claude.use("downloads") : null; } catch (e) {}
    if (dl) {
      try { await dl.save({ filename: name, data: blob }); return true; }
      catch (e) { const c = e && e.code; if (c === "declined") return false; toast(c === "rate_limited" ? "One moment, then try again." : c === "too_large" ? "This file is too large to download from here. Try a smaller part, such as one lecture." : "Downloading isn't available here."); return false; }
    }
    const file = new File([blob], name, { type: blob.type || "application/pdf" });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; } } catch (e) { if (e && e.name === "AbortError") return false; }
    toast("Downloading isn't available here.");
    return false;
  }
  // a new PDF made of some pages of the open one
  async function pagesPdf(pages) {
    const blob = await getFileBlob(doc); if (!blob) throw { code: "missing" };
    await loadLib("pdflib"); const P = window.PDFLib;
    const src = await P.PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false });
    const out = await P.PDFDocument.create();
    const N = src.getPageCount(), idx = pages.filter(n => n >= 1 && n <= N).map(n => n - 1);
    (await out.copyPages(src, idx)).forEach(pg => out.addPage(pg));
    return new Blob([await out.save({ useObjectStreams: true })], { type: "application/pdf" });
  }
  function dlChoices() {
    const L = [];
    if (!doc) return L;
    const isP = isPdf(doc) && pdf;
    const crs = courseOf(book), base = safeName((crs ? crs.title + " - " : "") + (doc.role === "main" ? book.title : doc.name.replace(/\.[a-z0-9]+$/i, "")));
    const fin = isP && finals && framesFor === doc.key && finals.length < numPages ? finals : null;
    const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    const lec = isP && doc.role === "main" ? lectureAt(book, current) : null;
    if (lec) {
      const a = lec.start, b = lec.start + lec.pages - 1, nm = safeName((crs ? crs.title + " - " : "") + (lec.number != null ? "Lecture " + String(lec.number).padStart(2, "0") + " - " : "") + lec.title);
      L.push({ g: "This lecture", t: lecName(lec) + (lec.number != null ? ": " + lec.title : ""), s: "Pages " + a + "–" + b + " · " + lec.pages + " pages", pages: range(a, b), name: nm + ".pdf" });
      const lf = fin && fin.filter(n => n >= a && n <= b);
      if (lf && lf.length && lf.length < lec.pages) L.push({ g: "This lecture", t: "Final slides only", s: lf.length + " slides, without the build-up steps", pages: lf, name: nm + " (final slides).pdf" });
      const tp = lastAt(book.sections, current);
      if (tp) {
        const i = book.sections.indexOf(tp), end = (book.sections[i + 1] ? book.sections[i + 1].start : numPages + 1) - 1;
        if (!(tp.start === a && end === b) && !(tp.start <= 1 && end >= numPages)) {
          L.push({ g: "This topic", t: tp.name, s: "Pages " + tp.start + "–" + end + " · " + (end - tp.start + 1) + " pages, across lectures", pages: range(tp.start, end), name: safeName((crs ? crs.title + " - " : "") + tp.name) + ".pdf" });
          const tf = fin && fin.filter(n => n >= tp.start && n <= end);
          if (tf && tf.length && tf.length < end - tp.start + 1) L.push({ g: "This topic", t: "Final slides only", s: tf.length + " slides", pages: tf, name: safeName((crs ? crs.title + " - " : "") + tp.name) + " (final slides).pdf" });
        }
      }
    }
    const ext = (String(doc.name || "").match(/\.[a-z0-9]+$/i) || [isP ? ".pdf" : ""])[0];
    L.push({ g: lec ? "Whole deck" : "This file", t: lec ? "All lectures" : doc.role === "main" ? book.title : doc.name, s: (isP ? numPages + " pages" : "") + (doc.size ? (isP ? " · " : "") + fmtSize(doc.size) : ""), whole: true, name: base + ext });
    if (fin) L.push({ g: lec ? "Whole deck" : "This file", t: "Final slides only", s: fin.length + " slides instead of " + numPages + " pages", pages: fin, name: base + " (final slides).pdf" });
    if (isP) L.push({ g: "This page", t: "Page " + current + " only", s: "One page as a PDF", pages: [current], name: base + " - page " + current + ".pdf" });
    return L;
  }
  function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
  function closeDl() { dlMenu.hidden = true; dlBtn.setAttribute("aria-expanded", "false"); }
  async function runDl(c) {
    closeDl();
    try {
      if (c.whole) { const blob = await getFileBlob(doc); if (!blob) { toast("This file isn't saved on this device yet."); return; } await saveBlob(blob, c.name); return; }
      toast("Preparing " + c.pages.length + " page" + (c.pages.length === 1 ? "" : "s") + "…", 20000);
      const blob = await pagesPdf(c.pages);
      const el = $("toast"); if (el) el.hidden = true;
      await saveBlob(blob, c.name);
    } catch (e) { toast(e && e.code === "missing" ? "This file isn't saved on this device yet." : "The PDF couldn't be made this time. Try again."); }
  }
  dlBtn.onclick = e => {
    e.stopPropagation();
    if (!dlMenu.hidden) { closeDl(); return; }
    const L = dlChoices(); if (!L.length) return;
    dlMenu.textContent = "";
    let g = null;
    for (const c of L) {
      if (c.g !== g) { g = c.g; const h = document.createElement("h4"); h.textContent = g; dlMenu.appendChild(h); }
      const b = document.createElement("button"); b.type = "button"; b.className = "opt"; b.setAttribute("role", "menuitem");
      const ic = document.createElement("span"); ic.className = "kd"; ic.textContent = c.whole ? "FILE" : "PDF";
      const tx = document.createElement("span"); tx.textContent = c.t; const sm = document.createElement("small"); sm.textContent = c.s; tx.appendChild(sm);
      b.append(ic, tx); b.onclick = () => runDl(c); dlMenu.appendChild(b);
    }
    const r = dlBtn.getBoundingClientRect();
    dlMenu.hidden = false; dlBtn.setAttribute("aria-expanded", "true");
    const w = dlMenu.offsetWidth;
    dlMenu.style.top = Math.round(r.bottom + 6) + "px";
    dlMenu.style.left = Math.round(Math.max(10, Math.min(window.innerWidth - w - 10, r.right - w))) + "px";
    const first = dlMenu.querySelector(".opt"); if (first) first.focus();
  };
  document.addEventListener("click", e => { if (!dlMenu.hidden && !dlMenu.contains(e.target) && e.target !== dlBtn) closeDl(); });
  dlMenu.addEventListener("keydown", e => {
    const os = [...dlMenu.querySelectorAll(".opt")], i = os.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeDl(); dlBtn.focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); (os[i + 1] || os[0]).focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); (os[i - 1] || os[os.length - 1]).focus(); }
  });

  // ---- share the file (the phone's share sheet, or a download where sharing isn't allowed) ----
  rShare.onclick = async () => {
    if (!doc) return;
    let blob = null;
    try { blob = await getFileBlob(doc); } catch (e) {}
    if (!blob) { toast("This file isn't saved on this device yet."); return; }
    const type = blob.type || doc.type || "application/pdf";
    let name = String(doc.name || (book && book.title) || "document").replace(/[\\/:*?"<>|]+/g, " ").trim() || "document";
    if (/pdf/.test(type) && !/\.pdf$/i.test(name)) name += ".pdf";
    // In the Claude app this opens the phone's share sheet; in a browser it saves a copy
    let dl = null;
    try { dl = window.claude && window.claude.use ? await window.claude.use("downloads") : null; } catch (e) {}
    if (dl) {
      try { await dl.save({ filename: name, data: blob }); }
      catch (e) {
        const c = e && e.code;
        if (c === "declined") return;
        toast(c === "rate_limited" ? "One moment, then try again." : c === "too_large" ? "This file is too large to share from here." : "Sharing isn't available here.");
      }
      return;
    }
    const file = new File([blob], name, { type });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    toast("Sharing isn't available here.");
  };
  $("toLib").onclick = () => { setImm(false); closeFind(); closeThumbs(); showView("lib"); };
  $("addBookBtn").onclick = () => openCourseDialog(null, libSection === "mycourses" ? "own" : "uni");

  async function pageText(n) {
    if (!pdf || n < 1 || n > numPages) return "";
    if (textCache.has(n)) return textCache.get(n);
    try {
      const tc = await (await pdf.getPage(n)).getTextContent();
      const t = tc.items.map(i => i.str + (i.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      textCache.set(n, t); return t;
    } catch (e) { return ""; }
  }
  const pageItemsCache = new Map();
  async function pageItems(n) {
    const k = (doc ? doc.key : "") + ":" + n;
    if (pageItemsCache.has(k)) return pageItemsCache.get(k);
    const out = [];
    try {
      const page = await pdf.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
        const h = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
        out.push({ s: it.str, l: x / vp.width, r: (x + it.width) / vp.width, t: (y - h) / vp.height, b: y / vp.height });
      }
    } catch (e) {}
    pageItemsCache.set(k, out);
    if (pageItemsCache.size > 40) pageItemsCache.delete(pageItemsCache.keys().next().value);
    return out;
  }

  // ---------- Keyboard ----------
  document.addEventListener("keydown", e => {
    if ($("readView").hidden || !dlg.hidden) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "textarea" || tag === "input" || tag === "select") return;
    if (e.target.getAttribute && e.target.getAttribute("role") === "separator") return;
    if (e.key === "Escape" && document.body.classList.contains("focusmode")) { e.preventDefault(); setFocusMode(false); return; }
    if ((e.key === "f" || e.key === "F") && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setFocusMode(!document.body.classList.contains("focusmode")); return; }
    if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); step(-1); }
    else if (e.key === "/") { e.preventDefault(); expandDock(true); }
    else if ((e.key === "+" || e.key === "=") && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setZoom(zoomGoal() * 1.25, true); }
    else if ((e.key === "-" || e.key === "_") && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setZoom(zoomGoal() / 1.25, true); }
    else if (e.key === "0" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setZoom(1, true); }
    else if (e.key === "Escape") { if (markMode) setMarkMode(false); else toggleMenu(false); }
    else if ((e.key === "m" || e.key === "M") && !e.metaKey && !e.ctrlKey && !e.altKey && pdf) setMarkMode(!markMode);
    else if (["1", "2", "3", "4"].includes(e.key) && pdf) { setColor(["blue", "green", "yellow", "pink"][+e.key - 1]); setMarkMode(true); }
  });

  // ---------- Toast ----------
  let toastT = null;
  function toast(t, ms) { const el = $("toast"); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (el.hidden = true), ms || 2600); }

