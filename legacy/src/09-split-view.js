  // ---------- Split view: a second document beside the main one ----------
  const reader = document.querySelector(".reader"), pane2 = $("pane2"), p2Body = $("p2Body"), splitter = $("splitter"), splitMenu = $("splitMenu");
  var p2 = null; // { bookId, key, pdf, pages: [], obs, w }
  let splitDir = LS.get("tbr.splitDir", null), splitRatio = +LS.get("tbr.splitRatio", 0.5) || 0.5;
  const dirNow = () => splitDir || (isPhone() ? "v" : "h");
  function applySplitLayout() {
    const on = !!p2;
    reader.classList.toggle("split", on); reader.classList.toggle("sh", on && dirNow() === "h"); reader.classList.toggle("sv", on && dirNow() === "v");
    reader.classList.remove("flip");
    reader.style.setProperty("--sp", String(1 - splitRatio));
    pane2.hidden = !on; splitter.hidden = !on;
    $("splitBtn").setAttribute("aria-pressed", String(on));
    $("p2Layout").innerHTML = '<svg class="i"><use href="#i-' + (dirNow() === "h" ? "split" : "splitv") + '"/></svg>';
    syncLangBtn();
  }
  // ---------- Language versions: a file with lang "de" next to the same lectures with lang "en" ----------
  var LANG_NAME = { en: "English", de: "Deutsch" };
  function syncLangBtn() {
    const pl = $("p2Lang"), pf = p2 && books.find(x => x.id === p2.bookId), pfile = pf && (pf.files || []).find(x => x.key === p2.key);
    if (pl) { pl.hidden = !(pfile && pfile.lang); pl.textContent = pfile && pfile.lang ? pfile.lang.toUpperCase() : ""; }
  }
  let relayT = null;
  function relayout(soon) {
    clearTimeout(relayT);
    relayT = setTimeout(() => { if (!$("readView").hidden) render(); layoutP2(); }, soon ? 30 : 160);
  }
  function setSplit(dir, ratio) {
    if (dir) { splitDir = dir; LS.set("tbr.splitDir", dir); }
    if (ratio) { splitRatio = Math.min(0.8, Math.max(0.2, ratio)); LS.set("tbr.splitRatio", splitRatio); }
    applySplitLayout(); relayout(true);
  }
  // what can go in the second pane: this item's other files and the other items of its course (or other books)
  function splitChoices() {
    const out = [];
    if (!book) return out;
    const mine = (book.files || []).filter(f => !doc || f.key !== doc.key);
    if (mine.length) out.push({ head: "From “" + book.title + "”", items: mine.map(f => ({ bookId: book.id, key: f.key, label: f.role === "main" ? book.title : docLabel(f), kd: f.role === "main" ? (KIND_LABEL[book.kind] || "Book") : f.quiz ? "Quiz" : f.visual ? "Visual" : f.practice ? "Practice" : f.example ? "Example" : isPdf(f) ? "PDF" : isMd(f) ? "Notes" : "Image" })) });
    if (isCourseItem(book) && book.courseId) {
      const sib = books.filter(x => x.courseId === book.courseId && x.id !== book.id && isCourseItem(x)).sort(itemSort);
      for (const [kd, lbl] of [["slides", "Slides"], ["exslides", "Exercise slides"], ["lecture", "Lecture notes"], ["exercise", "Exercise sheets"], ["doc", "Documents"]]) {
        const l = sib.filter(x => x.kind === kd && mainFile(x));
        if (l.length) out.push({ head: lbl, items: l.map(x => ({ bookId: x.id, key: mainFile(x).key, label: (x.number != null && x.number !== "" ? x.number + " · " : "") + x.title, kd: KIND_LABEL[x.kind] })) });
      }
    } else {
      const others = books.filter(x => kindOf(x) === "book" && x.id !== book.id && mainFile(x));
      if (others.length) out.push({ head: "Other books", items: others.map(x => ({ bookId: x.id, key: mainFile(x).key, label: x.title, kd: "Book" })) });
    }
    return out;
  }
  function placeMenu(anchor) {
    splitMenu.hidden = false;
    const r = anchor.getBoundingClientRect(), mw = splitMenu.offsetWidth, mh = splitMenu.offsetHeight;
    splitMenu.style.left = Math.max(10, Math.min(window.innerWidth - mw - 10, r.right - mw)) + "px";
    splitMenu.style.top = Math.max(10, Math.min(window.innerHeight - mh - 10, r.bottom + 6)) + "px";
  }
  function closeSplitMenu() { splitMenu.hidden = true; }
  function layoutControls(into) {
    const h = document.createElement("h4"); h.textContent = "Layout"; into.appendChild(h);
    const r1 = document.createElement("div"); r1.className = "row";
    [["h", "split", "Side by side"], ["v", "splitv", "Top and bottom"]].forEach(([d, ic, l]) => { const b = document.createElement("button"); b.type = "button"; b.innerHTML = '<svg class="i"><use href="#i-' + ic + '"/></svg>'; b.appendChild(document.createTextNode(l)); b.setAttribute("aria-pressed", String(dirNow() === d)); b.onclick = () => { setSplit(d, null); showLayoutMenu(); }; r1.appendChild(b); });
    into.appendChild(r1);
    const h2 = document.createElement("h4"); h2.textContent = "Size of the main document"; into.appendChild(h2);
    const r2 = document.createElement("div"); r2.className = "row";
    [0.7, 0.6, 0.5, 0.4, 0.3].forEach(v => { const b = document.createElement("button"); b.type = "button"; b.textContent = Math.round(v * 100) + " / " + Math.round((1 - v) * 100); b.setAttribute("aria-pressed", String(Math.abs(splitRatio - v) < 0.026)); b.onclick = () => { setSplit(null, v); showLayoutMenu(); }; r2.appendChild(b); });
    into.appendChild(r2);
    const n = document.createElement("p"); n.className = "note"; n.textContent = "Or drag the divider between the two documents."; into.appendChild(n);
  }
  function showLayoutMenu() { splitMenu.textContent = ""; layoutControls(splitMenu); placeMenu($("p2Layout")); }
  function showSplitPicker(anchor) {
    splitMenu.textContent = "";
    const groups = splitChoices();
    if (!groups.length) { const n = document.createElement("p"); n.className = "note"; n.textContent = "Nothing else to open yet. Add materials, or more slides, notes or sheets to this course."; splitMenu.appendChild(n); }
    groups.forEach(g => {
      const h = document.createElement("h4"); h.textContent = g.head; splitMenu.appendChild(h);
      g.items.forEach(it => {
        const b = document.createElement("button"); b.type = "button"; b.className = "opt"; b.setAttribute("role", "menuitemradio");
        b.setAttribute("aria-checked", String(!!p2 && p2.key === it.key));
        const k = document.createElement("span"); k.className = "kd"; k.textContent = it.kd;
        const t = document.createElement("span"); t.textContent = it.label;
        b.append(k, t); b.onclick = () => { closeSplitMenu(); openSecond(it.bookId, it.key); };
        splitMenu.appendChild(b);
      });
    });
    if (p2) layoutControls(splitMenu);
    placeMenu(anchor);
  }
  document.addEventListener("pointerdown", e => { if (!splitMenu.hidden && !splitMenu.contains(e.target) && !e.target.closest("#splitBtn, #p2Pick, #p2Layout")) closeSplitMenu(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !splitMenu.hidden) closeSplitMenu(); });
  function closeSecond() {
    if (p2) { try { if (p2.obs) p2.obs.disconnect(); if (p2.pdf) p2.pdf.destroy(); if (p2.imgUrl) URL.revokeObjectURL(p2.imgUrl); } catch (e) {} }
    p2 = null; p2Body.textContent = ""; try { renderP2Rail(); } catch (e) {} applySplitLayout(); relayout(true);
  }
  async function openSecond(bookId, key, page) {
    const b = books.find(x => x.id === bookId), f = b && (b.files || []).find(x => x.key === key);
    if (!f) return;
    if (p2) { try { if (p2.obs) p2.obs.disconnect(); if (p2.pdf) p2.pdf.destroy(); if (p2.imgUrl) URL.revokeObjectURL(p2.imgUrl); } catch (e) {} }
    const startAt = page || (book && book.id === bookId && book.progress && book.progress[key]) || (b.progress || {})[key] || 1;
    p2 = { bookId, key, pdf: null, pages: [], obs: null, w: 0, startAt, imgUrl: null };
    const mine = p2;
    $("p2Title").textContent = f.role === "main" ? b.title : docLabel(f); $("p2Page").textContent = "";
    p2Body.innerHTML = '<p class="hint" style="padding:16px">Opening…</p>'; try { renderP2Rail(); } catch (e) {}
    applySplitLayout(); relayout(true);
    const blob = await getFileBlob(f);
    if (p2 !== mine) return;
    if (!blob) { p2Body.innerHTML = '<p class="hint" style="padding:16px">This file couldn\'t be loaded on this device.</p>'; return; }
    p2Body.textContent = "";
    if (isMd(f)) {
      const t = await blob.text(); const d = document.createElement("div"); d.className = "p2md mdbody";
      if (isQuiz(f)) { let data = null; try { data = JSON.parse(t); } catch (e) {} renderQuiz(data, d, { book: b, file: f }); } else d.innerHTML = md(t);
      p2Body.appendChild(d); return;
    }
    if (!isPdf(f)) { const im = document.createElement("img"); im.className = "p2img"; im.alt = docLabel(f); mine.imgUrl = URL.createObjectURL(blob); im.src = mine.imgUrl; p2Body.appendChild(im); return; }
    try { mine.pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise; } catch (e) { p2Body.innerHTML = '<p class="hint" style="padding:16px">This PDF couldn\'t be opened.</p>'; return; }
    if (p2 !== mine) { try { mine.pdf.destroy(); } catch (e) {} return; }
    layoutP2();
    if (f.lang && f.role !== "main" && !(Array.isArray(f.sections) && f.sections.length) && book && book.id === bookId) { const mp = mine.pdf; setTimeout(() => buildLangTopics(f, mp), 400); }
  }
  async function layoutP2() {
    if (!p2 || !p2.pdf) return;
    const mine = p2, W = Math.max(120, p2Body.clientWidth - 22);
    if (Math.abs(W - mine.w) < 2 && mine.pages.length) return;
    let keepN = p2Current();
    if (mine.startAt) { keepN = Math.min(mine.pdf.numPages, Math.max(1, mine.startAt)); mine.startAt = 0; }
    const first = await mine.pdf.getPage(1), v1 = first.getViewport({ scale: 1 });
    if (p2 !== mine) return;
    mine.w = W; if (mine.obs) mine.obs.disconnect();
    const wrap = document.createElement("div"); wrap.className = "p2pages";
    mine.pages = [];
    for (let n = 1; n <= mine.pdf.numPages; n++) {
      const el = document.createElement("div"); el.className = "p2pg"; el.dataset.n = n;
      el.style.width = W + "px"; el.style.height = Math.round(W * v1.height / v1.width) + "px";
      const c = document.createElement("canvas"); c.width = 0; c.height = 0; el.appendChild(c);
      const ink = document.createElement("canvas"); ink.className = "p2ink"; ink.width = 0; ink.height = 0; el.appendChild(ink);
      const mk = document.createElement("div"); mk.className = "p2mk"; el.appendChild(mk);
      wrap.appendChild(el); mine.pages.push({ n, el, c, ink, mk, done: false, busy: false });
    }
    p2Body.textContent = ""; p2Body.appendChild(wrap);
    mine.obs = new IntersectionObserver(ents => { for (const en of ents) { const pg = mine.pages[+en.target.dataset.n - 1]; if (!pg) continue; pg.near = en.isIntersecting; if (en.isIntersecting) paintP2(mine, pg); else if (pg.done) { pg.c.width = 0; pg.c.height = 0; pg.ink.width = 0; pg.ink.height = 0; pg.mk.textContent = ""; pg.done = false; } } }, { root: p2Body, rootMargin: "900px 0px" });
    mine.pages.forEach(pg => mine.obs.observe(pg.el));
    if (keepN > 1 && mine.pages[keepN - 1]) p2Body.scrollTop = mine.pages[keepN - 1].el.offsetTop - 10;
    renderP2Rail(); updP2Page();
  }
  async function paintP2(mine, pg) {
    if (pg.done || pg.busy) return; pg.busy = true;
    try {
      const page = await mine.pdf.getPage(pg.n), v = page.getViewport({ scale: 1 });
      const W = pg.el.clientWidth, dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      pg.el.style.height = Math.round(W * v.height / v.width) + "px";
      const vp = page.getViewport({ scale: W / v.width * dpr });
      const off = document.createElement("canvas"); off.width = Math.floor(vp.width); off.height = Math.floor(vp.height);
      await page.render({ canvasContext: off.getContext("2d"), viewport: vp }).promise;
      if (p2 !== mine || !pg.near) return;
      pg.c.width = off.width; pg.c.height = off.height; pg.c.getContext("2d").drawImage(off, 0, 0); pg.done = true;
      p2Overlay(mine, pg);
    } catch (e) {} finally { pg.busy = false; }
  }
  // the second document shows its own marks and handwriting too (to change them, swap it into the main pane)
  function p2Overlay(mine, pg) {
    if (!pg || !pg.mk) return;
    pg.mk.textContent = "";
    const b = books.find(x => x.id === mine.bookId), cm = !!b && isCourseItem(b);
    for (const m of marks) {
      if (m.bookId !== mine.bookId || m.docKey !== mine.key || m.page !== pg.n) continue;
      const c = m.color || "green";
      const d = addHl("cm c-" + c, m, null, (CCATS[c] || CCATS.green).label + (m.note ? " · " + m.note : ""), null, pg.mk);
      const tg = document.createElement("span"); tg.className = "ctag"; tg.textContent = (CCATS[c] || CCATS.green).short + (m.note ? " ✎" : ""); d.appendChild(tg);
    }
    try {
      const r = inks.find(x => x.id === inkId(mine.bookId, mine.key, pg.n)), cv = pg.ink;
      if (!r || !r.strokes.length) { cv.width = 0; cv.height = 0; return; }
      const W = pg.el.clientWidth, H = pg.el.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const s of r.strokes) paintStroke(ctx, s, W, H);
    } catch (e) {}
  }
  function p2Remark() { if (p2 && p2.pages) for (const pg of p2.pages) if (pg.done) p2Overlay(p2, pg); }
  function p2Current() {
    if (!p2 || !p2.pages.length) return 1;
    const top = p2Body.scrollTop + 40; let n = 1;
    for (const pg of p2.pages) { if (pg.el.offsetTop <= top) n = pg.n; else break; }
    return n;
  }
  function updP2Page() { if (p2 && p2.pdf) { $("p2Page").textContent = "p. " + p2Current() + " / " + p2.pdf.numPages; updP2Rail(); } }
  // ---------- The second document's own slider: its topics, lecture ticks and position ----------
  function p2TopicsOf() {
    const none = { sections: [], subs: [], lecs: [] };
    if (!p2) return none;
    const b = books.find(x => x.id === p2.bookId), f = b && (b.files || []).find(x => x.key === p2.key);
    if (!b || !f) return none;
    if (f.role === "main") return { sections: b.sections || [], subs: b.subsections || [], lecs: isMerged(b) ? b.merged.sources : [] };
    if (f.lang && Array.isArray(f.sections) && f.sections.length) return { sections: f.sections, subs: f.subsections || [], lecs: f.merged && Array.isArray(f.merged.sources) ? f.merged.sources : [] };
    return none;
  }
  const p2N = () => (p2 && p2.pdf ? p2.pdf.numPages : 1);
  const p2Pct = n => { const N = p2N(); return N > 1 ? Math.min(100, Math.max(0, (n - 1) / (N - 1) * 100)) : 0; };
  function p2Label(n) {
    const T = (p2 && p2.rail) || p2TopicsOf(), sec = lastAt(T.sections, n), lec = lastAt(T.lecs, n);
    return [sec && sec.name, lec && lecName(lec)].filter(Boolean).join(" › ");
  }
  function renderP2Rail() {
    const rail = $("p2Rail"); if (!rail) return;
    const show = !!(p2 && p2.pdf && p2.pdf.numPages > 1);
    rail.hidden = !show;
    if (!show) { $("p2Topic").textContent = ""; $("p2Ol").hidden = true; $("p2Unfold").hidden = true; p2OlKey = ""; return; }
    const N = p2N(), T = p2TopicsOf(); p2.rail = T; p2OlKey = "";
    const tps = $("p2Tps"), tks = $("p2Tks"); tps.textContent = ""; tks.textContent = "";
    const secs = T.sections.filter(x => x.start <= N).slice().sort((a, b) => a.start - b.start);
    if (secs.length && secs[0].start > 1) secs.unshift({ name: "", start: 1 });
    secs.forEach((x, i) => {
      const end = i + 1 < secs.length ? secs[i + 1].start : N + 1, e = document.createElement("i");
      const top = i === 0 ? 0 : p2Pct(x.start), bot = i + 1 < secs.length ? p2Pct(end) : 100;
      e.style.top = top + "%"; e.style.height = Math.max(0, bot - top) + "%";
      e.style.setProperty("--tc", x.name ? topicTone(T.sections.indexOf(x)) : "var(--muted)");
      e.dataset.s = x.start; e.dataset.e = end - 1; e.title = (x.name || "Before the first topic") + " · pages " + x.start + "–" + (end - 1);
      tps.appendChild(e);
    });
    for (const sx of T.lecs) { if (sx.start <= 1 || sx.start > N) continue; const t = document.createElement("i"); t.style.top = p2Pct(sx.start) + "%"; tks.appendChild(t); }
    $("p2Track").setAttribute("aria-valuemax", String(N));
    updP2Rail();
  }
  function updP2Rail() {
    if (!p2 || !p2.pdf || $("p2Rail").hidden) return;
    const n = p2Current();
    $("p2Thumb").style.top = p2Pct(n) + "%";
    $("p2Tps").querySelectorAll("i").forEach(e => e.classList.toggle("on", n >= +e.dataset.s && n <= +e.dataset.e));
    const lbl = p2Label(n); $("p2Topic").textContent = lbl ? "· " + lbl : "";
    const tr = $("p2Track"); tr.setAttribute("aria-valuenow", String(n)); tr.setAttribute("aria-valuetext", "Page " + n + (lbl ? ", " + lbl : ""));
    try { renderP2Outline(); } catch (e) {}
  }
  // ---------- The second document's outline: topics, lectures of the current topic, slides of the current lecture ----------
  let p2OlKey = "", p2OlCur = 0, p2ThObs = null, p2ThQ = [], p2ThBusy = 0;
  const p2ThCache = new Map();
  function p2Finals() {
    if (!p2) return null;
    const b = books.find(x => x.id === p2.bookId), f = b && (b.files || []).find(x => x.key === p2.key), N = p2N();
    let l = f && f.role === "main" && Array.isArray(b.frames) && b.frames.length ? b.frames : (f && Array.isArray(f.frames) ? f.frames : LS.get("tbr.frames:" + p2.key + ":" + N, null));
    return Array.isArray(l) && l.length && l.length < N ? l.filter(x => x >= 1 && x <= N) : null;
  }
  function setP2OlMin(m, save) {
    if (save) LS.set("tbr.p2olMin", m);
    pane2.classList.toggle("ol-min", m);
    $("p2Fold").setAttribute("aria-expanded", String(!m));
    p2OlKey = ""; renderP2Outline(); setTimeout(layoutP2, 0);
  }
  function p2OlRow(cls, name, p, on, num) {
    const b = document.createElement("button"); b.type = "button"; b.className = cls + (on ? " on" : "");
    if (cls === "ol-topic") { const d = document.createElement("span"); d.className = "dotc"; b.appendChild(d); }
    const n = document.createElement("span"); n.className = "nm"; n.textContent = name; b.appendChild(n);
    const g = document.createElement("span"); g.className = "pg"; g.textContent = num(p); b.appendChild(g);
    b.title = name + " · page " + p; if (on) b.setAttribute("aria-current", "true");
    b.onclick = () => p2Goto(p); return b;
  }
  function pumpP2Thumbs() {
    while (p2ThBusy < 2 && p2ThQ.length) {
      const t = p2ThQ.shift(); if (!t.isConnected || t.dataset.done || !p2 || !p2.pdf) continue;
      t.dataset.done = "1"; p2ThBusy++;
      const pnum = +t.dataset.p, pv = t.querySelector(".pv"), mine = p2, key = mine.key + ":" + pnum;
      mine.pdf.getPage(pnum).then(pg => {
        if (p2 !== mine) return;
        const v1 = pg.getViewport({ scale: 1 }), w = Math.max(120, Math.round((pv.clientWidth || 100) * Math.min(2, window.devicePixelRatio || 1)));
        const vp = pg.getViewport({ scale: w / v1.width }), c = document.createElement("canvas");
        c.width = Math.round(vp.width); c.height = Math.round(vp.height); c.dataset.ar = v1.width + " / " + v1.height;
        pv.style.aspectRatio = c.dataset.ar; pv.appendChild(c);
        if (p2ThCache.size > 160) p2ThCache.delete(p2ThCache.keys().next().value);
        p2ThCache.set(key, c);
        return pg.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      }).catch(() => {}).finally(() => { p2ThBusy--; pumpP2Thumbs(); });
    }
  }
  function renderP2Outline() {
    const ol = $("p2Ol"), list = $("p2OList"), un = $("p2Unfold"), rail = $("p2Rail");
    const T = (p2 && p2.rail) || p2TopicsOf(), N = p2N();
    const want = !!(p2 && p2.pdf && T.sections.filter(x => x.start <= N).length >= 2 && !isPhone() && pane2.clientWidth > 420);
    if (ol.hidden === want) { ol.hidden = !want; setTimeout(layoutP2, 0); }
    const min = pane2.classList.contains("ol-min");
    un.hidden = !(want && min); rail.classList.toggle("has-unfold", !un.hidden);
    if (!want || min) { p2OlKey = ""; return; }
    const n = p2Current(), fin = p2Finals();
    const num = fin ? (p => { const i = fin.findIndex(x => x >= p); return String((i < 0 ? fin.length - 1 : i) + 1); }) : (p => String(p));
    const secs = T.sections.filter(x => x.start <= N).slice().sort((a, b) => a.start - b.start);
    if (secs[0].start > 1) secs.unshift({ name: "Opening pages", start: 1, lead: true });
    const subs = (T.subs || []).filter(x => x.start <= N).slice().sort((a, b) => a.start - b.start);
    const ti = secs.reduce((r, x, i) => (n >= x.start ? i : r), -1);
    let gA = 1, gB = N;
    if (ti >= 0) { gA = secs[ti].start; gB = ti + 1 < secs.length ? secs[ti + 1].start - 1 : N; }
    const tsubs = subs.filter(x => x.start >= gA && x.start <= gB), sub = lastAt(tsubs, n);
    if (sub) { const nx = tsubs.find(x => x.start > sub.start); gA = sub.start; gB = nx ? nx.start - 1 : gB; }
    else if (tsubs.length && tsubs[0].start > gA) gB = tsubs[0].start - 1;
    const nMarks = marks.filter(m => m.bookId === p2.bookId && m.docKey === p2.key).length;
    const key = [p2.bookId, p2.key, N, fin ? fin.length : 0, secs.map(x => x.start + x.name).join("|"), tsubs.map(x => x.start + x.name).join("|"), gA, gB, nMarks].join("#");
    if (key !== p2OlKey) {
      p2OlKey = key; p2OlCur = 0;
      if (p2ThObs) p2ThObs.disconnect(); p2ThQ = [];
      list.textContent = "";
      const mk = new Map();
      for (const m of marks) { if (m.bookId !== p2.bookId || m.docKey !== p2.key) continue; if (!mk.has(m.page)) mk.set(m.page, m.color || "green"); }
      const thumbs = (a, b) => {
        const box = document.createElement("div"); box.className = "ol-thumbs";
        const pages = fin ? fin.filter(x => x >= a && x <= b) : Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
        for (const pg of pages.slice(0, 400)) {
          const t = document.createElement("button"); t.type = "button"; t.className = "ol-th"; t.dataset.p = pg; t.setAttribute("aria-label", "Page " + pg);
          const pv = document.createElement("span"); pv.className = "pv"; t.appendChild(pv);
          const c = p2ThCache.get(p2.key + ":" + pg); if (c) { pv.appendChild(c); pv.style.aspectRatio = c.dataset.ar; t.dataset.done = "1"; }
          const l = document.createElement("span"); l.textContent = num(pg); t.appendChild(l);
          if (mk.has(pg)) { const d = document.createElement("i"); d.className = "mk c-" + mk.get(pg); t.appendChild(d); }
          t.onclick = () => p2Goto(pg); box.appendChild(t);
        }
        return box;
      };
      secs.forEach((x, i) => {
        const r = p2OlRow("ol-topic", x.name, x.start, i === ti, num);
        if (!x.lead) r.style.setProperty("--tc", topicTone(T.sections.indexOf(x)));
        list.appendChild(r);
        if (i !== ti) return;
        let placed = false;
        if (!sub) { list.appendChild(thumbs(gA, gB)); placed = true; }
        for (const y of tsubs) { list.appendChild(p2OlRow("ol-sec", y.name, y.start, y === sub, num)); if (y === sub) { list.appendChild(thumbs(gA, gB)); placed = true; } }
        if (!placed) list.appendChild(thumbs(gA, gB));
      });
      p2ThObs = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { p2ThObs.unobserve(e.target); p2ThQ.push(e.target); } pumpP2Thumbs(); }, { root: list, rootMargin: "300px 0px" });
      list.querySelectorAll(".ol-th:not([data-done])").forEach(t => p2ThObs.observe(t));
    }
    if (p2OlCur !== n) {
      p2OlCur = n;
      const show = fin ? (fin.find(x => x >= n) || fin[fin.length - 1]) : n;
      let cur = null;
      list.querySelectorAll(".ol-th").forEach(t => { const on = +t.dataset.p === show; t.classList.toggle("on", on); if (on) { t.setAttribute("aria-current", "page"); cur = t; } else t.removeAttribute("aria-current"); });
      const tgt = cur || list.querySelector(".ol-sec.on, .ol-topic.on");
      if (tgt) { const lr = list.getBoundingClientRect(), r = tgt.getBoundingClientRect(); if (r.top < lr.top + 40 || r.bottom > lr.bottom - 40) list.scrollTop += r.top - lr.top - lr.height / 3; }
    }
  }
  $("p2Fold").onclick = () => { setP2OlMin(true, true); $("p2Unfold").focus(); };
  $("p2Unfold").onclick = () => { setP2OlMin(false, true); $("p2Fold").focus(); };
  pane2.classList.toggle("ol-min", !!LS.get("tbr.p2olMin", false));
  function p2Goto(n) { if (!p2 || !p2.pages.length) return; const pg = p2.pages[Math.min(p2.pages.length, Math.max(1, n)) - 1]; if (pg) p2Body.scrollTop = pg.el.offsetTop - 10; }
  { const tr = $("p2Track"), tip = $("p2Tip"); let down = false;
    const at = e => { const r = tr.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height))); return Math.round(1 + f * (p2N() - 1)); };
    const showTip = n => { const l = p2Label(n); tip.textContent = "p. " + n + (l ? " · " + l : ""); tip.style.top = p2Pct(n) + "%"; tip.hidden = false; };
    tr.addEventListener("pointerdown", e => { if (!p2 || !p2.pdf) return; e.preventDefault(); down = true; try { tr.setPointerCapture(e.pointerId); } catch (x) {} const n = at(e); p2Goto(n); showTip(n); });
    tr.addEventListener("pointermove", e => { if (!p2 || !p2.pdf) return; const n = at(e); showTip(n); if (down) p2Goto(n); });
    const up = () => { down = false; tip.hidden = true; };
    tr.addEventListener("pointerup", up); tr.addEventListener("pointercancel", up); tr.addEventListener("pointerleave", () => { if (!down) tip.hidden = true; });
    tr.addEventListener("keydown", e => {
      if (!p2 || !p2.pdf) return;
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 10, PageUp: -10 }[e.key];
      if (e.key === "Home" || e.key === "End") { e.preventDefault(); p2Goto(e.key === "Home" ? 1 : p2N()); return; }
      if (d == null) return; e.preventDefault(); p2Goto(p2Current() + d);
    });
  }
  let p2ProgT = null;
  p2Body.addEventListener("scroll", () => {
    requestAnimationFrame(updP2Page);
    if (!p2 || !p2.pdf || !book || p2.bookId !== book.id) return;
    clearTimeout(p2ProgT);
    p2ProgT = setTimeout(() => {
      if (!p2 || !book || p2.bookId !== book.id) return;
      const n = p2Current(); if (book.progress[p2.key] === n) return;
      book.progress[p2.key] = n;
      const b = books.find(x => x.id === book.id); if (b) libStore.save(Object.assign({}, b, { progress: Object.assign({}, b.progress || {}, book.progress) })).catch(() => {});
    }, 1500);
  }, { passive: true });
  $("splitBtn").onclick = () => { if (!splitMenu.hidden) return closeSplitMenu(); showSplitPicker($("splitBtn")); };
  $("p2Pick").onclick = () => { if (!splitMenu.hidden) return closeSplitMenu(); showSplitPicker($("p2Pick")); };
  $("p2Layout").onclick = () => { if (!splitMenu.hidden) return closeSplitMenu(); showLayoutMenu(); };
  $("p2Close").onclick = () => closeSecond();
  async function swapPanes() {
    if (!p2 || !book || !doc) return;
    const other = { bookId: p2.bookId, key: p2.key, page: p2.pdf ? p2Current() : 0 }, cur = { bookId: book.id, key: doc.key, page: current };
    if (other.bookId === cur.bookId) { const f = (book.files || []).find(x => x.key === other.key); if (f) { await openDoc(f, other.page || undefined); renderMarkList(); updateCounts(); } }
    else await openBook(other.bookId, other.key, other.page || undefined);
    openSecond(cur.bookId, cur.key, cur.page);
  }
  $("p2Swap").onclick = () => swapPanes();
  // dragging the divider
  splitter.addEventListener("pointerdown", e => {
    e.preventDefault(); splitter.setPointerCapture(e.pointerId); splitter.classList.add("drag");
    const r = reader.getBoundingClientRect();
    const move = ev => {
      let v = dirNow() === "h" ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height;
      if (dirNow() === "h" && reader.classList.contains("flip")) v = 1 - v;
      splitRatio = Math.min(0.8, Math.max(0.2, v)); reader.style.setProperty("--sp", String(1 - splitRatio));
    };
    const up = () => { splitter.classList.remove("drag"); splitter.removeEventListener("pointermove", move); LS.set("tbr.splitRatio", splitRatio); relayout(true); };
    splitter.addEventListener("pointermove", move); splitter.addEventListener("pointerup", up, { once: true }); splitter.addEventListener("pointercancel", up, { once: true });
  });
  splitter.addEventListener("keydown", e => {
    const d = dirNow() === "h" ? { ArrowLeft: -0.05, ArrowRight: 0.05 } : { ArrowUp: -0.05, ArrowDown: 0.05 };
    if (d[e.key] == null) return; e.preventDefault(); setSplit(null, splitRatio + d[e.key]);
  });
  window.addEventListener("resize", () => { if (p2) relayout(); });

  // ---------- Full size: nothing but the document ----------
  let focusFs = false, focusT = null;
  function pokeFocusUi() { document.body.classList.add("focus-ui"); clearTimeout(focusT); focusT = setTimeout(() => document.body.classList.remove("focus-ui"), 2200); }
  function setFocusMode(on) {
    if (on === document.body.classList.contains("focusmode")) return;
    document.body.classList.toggle("focusmode", on);
    if (on) {
      setMarkMode(false); openConvo(false);
      try { const el = document.documentElement; if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().then(() => (focusFs = true)).catch(() => {}); } catch (e) {}
      pokeFocusUi();
    } else {
      document.body.classList.remove("focus-ui");
      if (focusFs && document.fullscreenElement) { try { document.exitFullscreen().catch(() => {}); } catch (e) {} }
      focusFs = false;
    }
    cancelAnimationFrame(zAnim); zAnim = 0; clearTimeout(zoomTimer); zAnchor = null;
    renderedZoom = 1; zoom = 1; zPct.textContent = "100%"; sheet.style.transform = "";
    setTimeout(() => { if (!$("readView").hidden) render(); }, 60);
  }
  $("focusBtn").onclick = () => setFocusMode(true);
  $("focusExit").onclick = () => setFocusMode(false);
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && focusFs) { focusFs = false; setFocusMode(false); } });
  ["mousemove", "touchstart", "keydown"].forEach(ev => document.addEventListener(ev, () => { if (document.body.classList.contains("focusmode")) pokeFocusUi(); }, { passive: true }));
  // Keep the same spot of the same page in view when the page area changes size (window, outline, notes, toolbar)
  function keepSpot() {
    if (!scrollMode) return null;
    const sp = spIndex.get(shown(current)); if (!sp) return null;
    const top = sdoc.offsetTop + sp.el.offsetTop;
    return { n: current, f: (stage.scrollTop + phoneTopInset() - top) / Math.max(1, sp.el.offsetHeight) };
  }
  function restoreSpot(k) {
    if (!k || !scrollMode) return;
    const sp = spIndex.get(shown(k.n)); if (!sp) return;
    stage.scrollTop = sdoc.offsetTop + sp.el.offsetTop + k.f * sp.el.offsetHeight - phoneTopInset();
    if (current !== k.n) { current = k.n; updateChrome(); }
  }
  let rz; window.addEventListener("resize", () => { clearTimeout(rz); const k = keepSpot(); rz = setTimeout(() => { if (!$("readView").hidden) Promise.resolve(render()).then(() => restoreSpot(k)); }, 150); });

  // Hide and show the toolbar
  function setBarMin(min, save) {
    document.body.classList.toggle("barmin", min);
    if (save) { LS.set("tbr.barMin", min ? "1" : "0"); window.dispatchEvent(new Event("resize")); }
  }
  setBarMin(LS.get("tbr.barMin", "0") === "1", false);
  $("barHide").onclick = () => { setBarMin(true, true); $("barShow").focus(); };
  $("barShow").onclick = () => { setBarMin(false, true); $("barHide").focus(); };

