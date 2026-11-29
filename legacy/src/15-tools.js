  // ---------- Focus timer (configurable) ----------
  const TCFG_DEF = { focus: 25, brk: 0, autoBreak: false };
  let tCfg = Object.assign({}, TCFG_DEF, LS.get("tbr.timerCfg", {}) || {});
  tCfg.brk = 0; tCfg.autoBreak = false; // breaks were removed: a session simply ends
  const saveCfg = () => LS.set("tbr.timerCfg", tCfg);
  const rdTimer = Object.assign({ end: 0, len: 25, phase: "focus", paused: false, left: 0, t: null }, LS.get("tbr.timerState", {}) || {});
  rdTimer.t = null;
  const saveTState = () => LS.set("tbr.timerState", { end: rdTimer.end, len: rdTimer.len, phase: rdTimer.phase, paused: rdTimer.paused, left: rdTimer.left });
  const tActive = () => !!(rdTimer.end || rdTimer.paused);
  const tLeft = () => rdTimer.paused ? rdTimer.left : Math.max(0, rdTimer.end - Date.now());
  const fmtMS = ms => { const s = Math.ceil(ms / 1000), m = Math.floor(s / 60); return m + ":" + String(s % 60).padStart(2, "0"); };
  function sessionsToday() { const d = LS.get("tbr.sessionsDay", null); return d && d.date === isoDay(new Date()) ? d.n : 0; }
  function timerPaint() {
    const b = $("timerBtn"); if (!b) return;
    const tm = b.querySelector(".tm");
    b.classList.toggle("run", tActive()); b.classList.toggle("brk", tActive() && rdTimer.phase === "break"); b.classList.toggle("paused", !!rdTimer.paused);
    if (!tActive()) { tm.textContent = ""; b.title = "Focus timer (" + tCfg.focus + " min). Click to set it up, T to start"; b.setAttribute("aria-label", "Focus timer settings"); }
    else {
      tm.textContent = (rdTimer.paused ? "❚❚ " : "") + fmtMS(tLeft());
      b.title = (rdTimer.phase === "break" ? "Break" : "Focus session") + (rdTimer.paused ? " paused" : "") + ". Click for options, T to stop";
      b.setAttribute("aria-label", (rdTimer.phase === "break" ? "Break, " : "Focus session, ") + Math.ceil(tLeft() / 60000) + " minutes left. Timer options");
    }
    const sb = $("timerStop"); if (sb) sb.hidden = !tActive();
    if ($("tMenu")) paintTMenu(true);
  }
  function timerTick() { if (rdTimer.end && !rdTimer.paused && Date.now() >= rdTimer.end) phaseDone(); else timerPaint(); }
  function runTicker() { clearInterval(rdTimer.t); rdTimer.t = setInterval(timerTick, 1000); }
  function startTimer(min, phase) {
    const m = Math.max(1, Math.min(240, Math.round(+min || tCfg.focus)));
    Object.assign(rdTimer, { len: m, phase: phase || "focus", paused: false, left: 0, end: Date.now() + m * 60000 });
    saveTState(); runTicker(); timerPaint();
    rdSay(rdTimer.phase === "break" ? "Break: " + m + " minutes." : "Focus session started: " + m + " minutes. Press T to stop.");
  }
  function stopTimer(silent) {
    clearInterval(rdTimer.t); Object.assign(rdTimer, { end: 0, paused: false, left: 0, phase: "focus" }); saveTState(); timerPaint();
    if (!silent) rdSay("Timer stopped.");
  }
  function pauseTimer() { if (!rdTimer.end || rdTimer.paused) return; rdTimer.left = tLeft(); rdTimer.paused = true; rdTimer.end = 0; clearInterval(rdTimer.t); saveTState(); timerPaint(); }
  function resumeTimer() { if (!rdTimer.paused) return; rdTimer.end = Date.now() + rdTimer.left; rdTimer.paused = false; rdTimer.left = 0; saveTState(); runTicker(); timerPaint(); }
  function addTime(min) { if (rdTimer.paused) rdTimer.left += min * 60000; else if (rdTimer.end) rdTimer.end += min * 60000; else return; saveTState(); timerPaint(); }
  function phaseDone() {
    if (rdTimer.phase === "focus") {
      const d = isoDay(new Date()); LS.set("tbr.sessionsDay", { date: d, n: sessionsToday() + 1 });
      LS.set("tbr.sessions", (+LS.get("tbr.sessions", 0) || 0) + 1);
      if (tCfg.brk > 0 && tCfg.autoBreak) { startTimer(tCfg.brk, "break"); rdSay("Focus session done. Take a " + tCfg.brk + "-minute break.", 7000); }
      else { stopTimer(true); rdSay(tCfg.brk > 0 ? "Focus session done. Time for a " + tCfg.brk + "-minute break." : "Focus session done.", 7000); }
    } else { stopTimer(true); rdSay("Break over. Ready for the next session?", 7000); }
  }
  // restore a timer that was running before a reload
  if (rdTimer.paused) timerPaint();
  else if (rdTimer.end) { if (rdTimer.end > Date.now()) runTicker(); else { rdTimer.end = 0; saveTState(); } }

  const FOCUS_PRESETS = [15, 25, 45, 50, 90], BREAK_PRESETS = [0, 5, 10, 15];
  function openTMenu() {
    if ($("tMenu")) { closeTMenu(); return; }
    const m = document.createElement("div"); m.id = "tMenu"; m.className = "tmenu"; m.setAttribute("role", "dialog"); m.setAttribute("aria-label", "Focus timer");
    document.body.appendChild(m);
    paintTMenu(false); placeTMenu();
    setTimeout(() => { document.addEventListener("pointerdown", tOutside, true); }, 0);
    const f = m.querySelector(".tm-start, .tm-primary"); if (f) f.focus();
  }
  function closeTMenu() { const m = $("tMenu"); if (!m) return; m.remove(); document.removeEventListener("pointerdown", tOutside, true); const b = $("timerBtn"); if (b && document.activeElement === document.body) b.focus(); }
  function tOutside(e) { const m = $("tMenu"), b = $("timerBtn"); if (m && !m.contains(e.target) && !(b && b.contains(e.target))) closeTMenu(); }
  function placeTMenu() {
    const m = $("tMenu"), b = $("timerBtn"); if (!m || !b) return;
    const r = b.getBoundingClientRect(), w = m.offsetWidth || 300;
    m.style.top = Math.round(r.bottom + 8) + "px";
    m.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))) + "px";
  }
  window.addEventListener("resize", placeTMenu);
  function paintTMenu(liveOnly) {
    const m = $("tMenu"); if (!m) return;
    if (liveOnly) { const big = m.querySelector(".tm-big"); if (big && tActive()) { big.textContent = fmtMS(tLeft()); const pr = m.querySelector(".tm-ring"); if (pr) pr.style.setProperty("--p", Math.round((1 - tLeft() / (rdTimer.len * 60000)) * 100)); return; } if (!!big === tActive()) return; }
    const chips = (list, cur, key, fmt) => '<div class="tm-chips" role="radiogroup">' + list.map(v => '<button type="button" role="radio" aria-checked="' + (v === cur) + '" data-' + key + '="' + v + '">' + fmt(v) + '</button>').join("") + '</div>';
    let h = '<div class="tm-head"><b>Focus timer</b><span>' + sessionsToday() + (sessionsToday() === 1 ? ' session' : ' sessions') + ' today</span></div>';
    if (tActive()) {
      const p = Math.round((1 - tLeft() / (rdTimer.len * 60000)) * 100);
      h += '<div class="tm-live"><div class="tm-ring' + (rdTimer.phase === "break" ? " brk" : "") + '" style="--p:' + p + '"><span class="tm-big">' + fmtMS(tLeft()) + '</span></div>' +
        '<div class="tm-phase">' + (rdTimer.phase === "break" ? "Break" : "Focus") + (rdTimer.paused ? " · paused" : "") + ' · ' + rdTimer.len + ' min</div></div>' +
        '<div class="tm-acts">' + (rdTimer.paused ? '<button class="btn solid tm-primary" type="button" data-a="resume">Resume</button>' : '<button class="btn solid tm-primary" type="button" data-a="pause">Pause</button>') +
        '<button class="btn outline" type="button" data-a="add">+5 min</button>' +
        (rdTimer.phase === "break" ? '<button class="btn outline" type="button" data-a="skip">Skip break</button>' : '') +
        '<button class="btn outline" type="button" data-a="stop">Stop</button></div>';
    } else {
      const custom = !FOCUS_PRESETS.includes(tCfg.focus);
      h += '<div class="tm-sec"><label>Focus length</label>' + chips(FOCUS_PRESETS, tCfg.focus, "f", v => v + " min") +
        '<div class="tm-custom"><span>Custom</span><input class="field" type="number" min="1" max="240" step="1" inputmode="numeric" value="' + (custom ? tCfg.focus : "") + '" placeholder="e.g. 35" aria-label="Custom focus length in minutes"><span>min</span></div></div>' +
        '<button class="btn solid tm-start" type="button" data-a="start">Start ' + tCfg.focus + ' min focus</button>' +
        '<p class="tm-hint">Press <kbd>T</kbd> in the reader to start or stop with these settings.</p>';
    }
    m.innerHTML = h;
    m.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { tCfg.focus = +b.dataset.f; saveCfg(); paintTMenu(false); timerPaint(); m.querySelector('[data-f="' + tCfg.focus + '"]').focus(); });
    m.querySelectorAll("[data-b]").forEach(b => b.onclick = () => { tCfg.brk = +b.dataset.b; saveCfg(); paintTMenu(false); m.querySelector('[data-b="' + tCfg.brk + '"]').focus(); });
    const ci = m.querySelector(".tm-custom input");
    if (ci) {
      ci.oninput = () => { const v = Math.round(+ci.value); if (v >= 1 && v <= 240) { tCfg.focus = v; saveCfg(); m.querySelectorAll("[data-f]").forEach(x => x.setAttribute("aria-checked", String(+x.dataset.f === v))); m.querySelector(".tm-start").textContent = "Start " + v + " min focus"; timerPaint(); } };
      ci.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); closeTMenu(); startTimer(tCfg.focus); } };
    }
    const tg = m.querySelector(".tm-tog input"); if (tg) tg.onchange = () => { tCfg.autoBreak = tg.checked; saveCfg(); };
    m.querySelectorAll("[data-a]").forEach(b => b.onclick = () => {
      const a = b.dataset.a;
      if (a === "start") { closeTMenu(); startTimer(tCfg.focus); }
      else if (a === "pause") pauseTimer();
      else if (a === "resume") resumeTimer();
      else if (a === "add") addTime(5);
      else if (a === "skip") { stopTimer(true); rdSay("Break skipped."); }
      else if (a === "stop") { closeTMenu(); stopTimer(); }
      if ($("tMenu") && a !== "add") { paintTMenu(false); const f = $("tMenu").querySelector(".tm-primary, .tm-start"); if (f) f.focus(); }
    });
    m.onkeydown = e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeTMenu(); } };
  }
  const timerBtn = $("timerBtn");
  if (timerBtn) { timerBtn.onclick = openTMenu; timerBtn.setAttribute("aria-haspopup", "dialog"); timerPaint(); }
  $("timerStop").onclick = () => { closeTMenu(); stopTimer(); $("timerBtn").focus(); };

  // ---------- Skins: match system ----------
  try { window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (LS.get("tbr.skin", null) === "auto") applySkin("auto"); }); } catch (e) {}
  const SKIN_NAMES = { auto: "Match system", claude: "Claude", night: "Claude dark", paper: "Paper", sage: "Sage", midnight: "Midnight", contrast: "High contrast" };
  function setSkin(k) { applySkin(k); LS.set("tbr.skin", k); toggleMenu(false); }

  // ---------- Command palette ----------
  let cmdk = null;
  function openCourseView(c) { showView("lib"); showLibSection(courseOrigin(c) === "uni" ? "courses" : "mycourses"); setOpenCourse(c.id); }
  function cmdItems(q) {
    const L = [], reading = !$("readView").hidden && !!book;
    const nav = sec => () => { showView("lib"); if (sec === "courses" || sec === "mycourses") setOpenCourse(null); showLibSection(sec); };
    const recent = books.filter(b => !isCourse(b) && b.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened);
    const bookItem = (b, g) => {
      const co = courseOf(b), kind = kindOf(b);
      return { g, t: b.title, s: isCourse(b) ? ["Course", b.author, b.year].filter(Boolean).join(" · ") : [co ? co.title : b.author, isCourseItem(b) ? (KIND_LABEL[kind] || "") + (b.number != null && b.number !== "" ? " " + b.number : "") : b.year].filter(Boolean).join(" · "),
        tone: hashColor(b.title + b.author), k: [b.author, (b.themes || []).join(" "), co && co.title, KIND_LABEL[kind]].join(" "),
        run: () => (isCourse(b) ? openCourseView(b) : openBook(b.id)) };
    };
    if (!q) recent.slice(0, 5).forEach(b => L.push(bookItem(b, "Recent")));
    L.push(
      { g: "Go to", t: lsUniName(), s: "Your university courses", ic: "note", run: nav("courses") },
      { g: "Go to", t: "My courses", s: "Courses you made yourself", ic: "note", run: nav("mycourses") },
      { g: "Go to", t: "Schedule", s: "Your weekly timetable", ic: "cal", k: "schedule calendar week", run: nav("schedule") },
      { g: "Go to", t: "Study program", s: "Your study plan, credits and documents", ic: "note", k: "program plan module book regulations credits", run: nav("program") },
      { g: "Study", t: "Review flashcards", s: dueWords(learnCards()).length + " due now · flashcards with spaced repetition", ic: "spark", k: "flashcards anki srs", run: () => startReview() }
    );
    if (reading) {
      L.push(
        { g: "This document", t: "Ask Claude about this page", s: "Focus the question box", ic: "spark", key: "/", run: () => { closeCmdk(); qBox.focus(); } },
        { g: "This document", t: "Full size", s: "Only the document", ic: "focus", key: "F", run: () => setFocusMode(!document.body.classList.contains("focusmode")) },
        { g: "This document", t: markMode ? "Stop marking" : "Mark an area", s: "Box anything, then choose Unclear, Learn or Exam", ic: "mark", key: "M", run: () => setMarkMode(!markMode) },
        { g: "This document", t: drawMode ? "Stop writing" : "Write by hand", s: "Pen, highlighter and eraser on the page", ic: "pen", key: "P", run: () => setDrawMode(!drawMode) },
        { g: "This document", t: "Open Marks panel", ic: "marks", run: () => openSide(true, "marks") },
        { g: "This document", t: "Copy marks as Markdown", s: "For notes apps like Obsidian", ic: "note", k: "export", run: async () => { const md0 = marksMarkdown(); if (!md0) rdSay("No marks to copy."); else rdCopy(md0, "Marks copied as Markdown."); } },
        { g: "This document", t: "Back to courses", ic: "shelf", run: () => showView("lib") }
      );
      if (book && learnCards(book.id).length) L.push({ g: "Study", t: "Review flashcards from this file", s: book.title, ic: "spark", run: () => startReview({ bookId: book.id }) });
    }
    L.push(
      { g: "Study", t: tActive() ? "Stop focus timer" : "Start " + tCfg.focus + "-minute focus session", s: tActive() ? fmtMS(tLeft()) + " left" : tCfg.focus + " minutes", ic: "timer", key: "T", k: "pomodoro timer", run: () => (tActive() ? stopTimer() : startTimer(tCfg.focus)) },
      ...(rdTimer.end ? [{ g: "Study", t: "Pause focus timer", ic: "timer", k: "pomodoro", run: pauseTimer }] : rdTimer.paused ? [{ g: "Study", t: "Resume focus timer", ic: "timer", k: "pomodoro", run: resumeTimer }] : []),
      ...(!$("readView").hidden ? [{ g: "Study", t: "Focus timer settings", s: "Length, presets", ic: "timer", k: "pomodoro configure minutes", run: () => setTimeout(openTMenu, 0) }] : []),
      { g: "Add", t: "Add a course", ic: "add", run: () => { nav("courses")(); setTimeout(() => $("addBookBtn").click(), 0); } }
    );
    Object.keys(SKIN_NAMES).forEach(k => L.push({ g: "Appearance", t: "Theme: " + SKIN_NAMES[k], ic: "theme", k: "skin background dark light colour color", run: () => setSkin(k) }));
    L.push({ g: "Help", t: "Keyboard shortcuts", ic: "spark", key: "?", run: showKeys });
    if (q) {
      books.forEach(b => L.push(bookItem(b, isCourse(b) ? "Courses" : "Course material")));
    }
    return L;
  }
  function cmdScore(it, q) {
    if (!q) return 1;
    const t = it.t.toLowerCase(), s = ((it.s || "") + " " + (it.k || "") + " " + it.g).toLowerCase();
    const toks = q.split(/\s+/).filter(Boolean);
    let sc = 0;
    for (const tk of toks) {
      if (t.startsWith(tk)) sc += 100; else if (t.includes(" " + tk)) sc += 80; else if (t.includes(tk)) sc += 60; else if (s.includes(tk)) sc += 25;
      else { let i = 0; for (const ch of t) if (ch === tk[i]) i++; if (i === tk.length && tk.length > 2) sc += 10; else return -1; }
    }
    return sc;
  }
  function openCmdk() {
    if (cmdk) { cmdk.inp.focus(); return; }
    const ov = document.createElement("div"); ov.className = "cmdk";
    ov.innerHTML = '<div class="box" role="dialog" aria-modal="true" aria-label="Search and commands"><div class="in">' + rdIcon("search") +
      '<input type="text" role="combobox" aria-expanded="true" aria-controls="cmdkRes" aria-autocomplete="list" placeholder="Search courses, files, or type a command…" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>' +
      '<div class="res" id="cmdkRes" role="listbox"></div><div class="foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span><span style="margin-left:auto"><kbd>?</kbd> all shortcuts</span></div></div>';
    document.body.appendChild(ov);
    const inp = ov.querySelector("input"), res = ov.querySelector(".res");
    cmdk = { ov, inp, res, sel: 0, list: [], prev: document.activeElement };
    ov.addEventListener("mousedown", e => { if (e.target === ov) closeCmdk(); });
    inp.addEventListener("input", () => { cmdk.sel = 0; paintCmdk(); });
    inp.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = cmdk.list.length; if (n) { cmdk.sel = (cmdk.sel + (e.key === "ArrowDown" ? 1 : -1) + n) % n; markSel(true); } }
      else if (e.key === "Enter") { e.preventDefault(); runSel(cmdk.sel); }
      else if (e.key === "Escape") { e.preventDefault(); closeCmdk(); }
      else if (e.key === "Tab") e.preventDefault();
    });
    paintCmdk(); inp.focus();
  }
  function closeCmdk() { if (!cmdk) return; const pf = cmdk.prev; cmdk.ov.remove(); cmdk = null; if (pf && pf.focus && pf.isConnected) try { pf.focus({ preventScroll: true }); } catch (e) {} }
  function runSel(i) { const it = cmdk && cmdk.list[i]; if (!it) return; closeCmdk(); try { it.run(); } catch (e) { rdSay("That didn't work. Try again."); } }
  function markSel(scroll) {
    cmdk.res.querySelectorAll(".it").forEach((el, i) => { el.setAttribute("aria-selected", String(i === cmdk.sel)); if (i === cmdk.sel) { cmdk.inp.setAttribute("aria-activedescendant", el.id); if (scroll) el.scrollIntoView({ block: "nearest" }); } });
  }
  function paintCmdk() {
    const q = cmdk.inp.value.trim().toLowerCase();
    let items = cmdItems(q).map(it => Object.assign(it, { sc: cmdScore(it, q) })).filter(it => it.sc >= 0);
    if (q) items.sort((a, b) => b.sc - a.sc);
    const groups = new Map();
    items.forEach(it => { if (!groups.has(it.g)) groups.set(it.g, []); const g = groups.get(it.g); if (g.length < (q ? 8 : 12)) g.push(it); });
    let order = Array.from(groups.keys());
    if (q) order.sort((a, b) => groups.get(b)[0].sc - groups.get(a)[0].sc);
    cmdk.list = []; cmdk.res.textContent = "";
    order.forEach(g => {
      const h = document.createElement("h6"); h.textContent = g; cmdk.res.appendChild(h);
      groups.get(g).forEach(it => {
        const i = cmdk.list.length; cmdk.list.push(it);
        const b = document.createElement("button"); b.type = "button"; b.className = "it"; b.id = "cmdk-" + i; b.setAttribute("role", "option"); b.tabIndex = -1;
        b.innerHTML = (it.tone ? '<span class="ic2 tone" style="--tone:' + it.tone + '"></span>' : '<span class="ic2">' + rdIcon(it.ic || "next") + '</span>') +
          '<span style="min-width:0"><b>' + rdEsc(it.t) + '</b>' + (it.s ? '<small>' + rdEsc(it.s) + '</small>' : '') + '</span>' + (it.key ? '<kbd>' + rdEsc(it.key) + '</kbd>' : '');
        b.onmousemove = () => { if (cmdk.sel !== i) { cmdk.sel = i; markSel(false); } };
        b.onclick = () => runSel(i);
        cmdk.res.appendChild(b);
      });
    });
    if (!cmdk.list.length) { const n = document.createElement("div"); n.className = "none"; n.textContent = "Nothing matches “" + cmdk.inp.value.trim() + "”."; cmdk.res.appendChild(n); }
    cmdk.sel = Math.min(cmdk.sel, Math.max(0, cmdk.list.length - 1)); markSel(false);
  }

  // ---------- Keyboard sheet ----------
  function showKeys() {
    closeCmdk();
    if ($("keysOv")) return;
    const k = s => s.split(" ").map(x => "<kbd>" + x + "</kbd>").join("");
    const ov = document.createElement("div"); ov.className = "overlay"; ov.id = "keysOv";
    ov.innerHTML = '<div class="sheet2" role="dialog" aria-modal="true" aria-labelledby="keysT"><button class="btn icon close2" type="button" aria-label="Close">' + rdIcon("x") + '</button>' +
      '<h2 id="keysT">Keyboard shortcuts</h2><p>Most of the app can be driven from the keyboard.</p><div class="keys">' +
      '<div><h4>Everywhere</h4><dl><dt>' + k(RD_MOD + " K") + '</dt><dd>Search and commands</dd><dt>' + k("?") + '</dt><dd>This list</dd><dt>' + k("Esc") + '</dt><dd>Close a dialog or menu</dd></dl></div>' +
      '<div><h4>Reading</h4><dl><dt>' + k("←") + k("→") + '</dt><dd>Previous / next page</dd><dt>' + k("+") + k("−") + '</dt><dd>Zoom in / out</dd><dt>' + k("0") + '</dt><dd>Zoom to 100%</dd><dt>' + k("F") + '</dt><dd>Full size</dd><dt>' + k("T") + '</dt><dd>Start / stop the focus timer (click it to set the length)</dd><dt>' + k("/") + '</dt><dd>Ask Claude about the page</dd></dl></div>' +
      '<div><h4>Marking</h4><dl><dt>' + k("M") + '</dt><dd>Mark on / off</dd><dt>' + k("1") + k("2") + k("3") + '</dt><dd>Pick a mark type and start marking</dd></dl></div>' +
      '<div><h4>Flashcard review</h4><dl><dt>' + k("Space") + '</dt><dd>Show the answer</dd><dt>' + k("1") + k("2") + k("3") + k("4") + '</dt><dd>Again · Hard · Good · Easy</dd></dl></div>' +
      '</div></div>';
    const prev = document.activeElement;
    const close = () => { ov.remove(); if (prev && prev.focus) try { prev.focus(); } catch (e) {} };
    ov.addEventListener("click", e => { if (e.target === ov) close(); });
    ov.querySelector(".close2").onclick = close;
    ov._close = close;
    document.body.appendChild(ov); ov.querySelector(".close2").focus();
  }

  // ---------- Global keys (run before the reader's own shortcuts) ----------
  window.addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "k" || e.key === "K")) { e.preventDefault(); e.stopImmediatePropagation(); cmdk ? closeCmdk() : openCmdk(); return; }
    if (rv) {
      e.stopImmediatePropagation();
      if (e.key === "Escape") { e.preventDefault(); closeReview(); }
      else if ((e.key === " " || e.key === "Enter") && !rv.shown && rv.queue[rv.i]) { e.preventDefault(); rv.shown = true; paintReview(); }
      else if (["1", "2", "3", "4"].includes(e.key) && rv.shown) { e.preventDefault(); gradeReview(+e.key); }
      return;
    }
    const kov = $("keysOv");
    if (kov) { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); kov._close(); } return; }
    if (cmdk) return;
    if ($("tMenu") && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeTMenu(); return; }
    if (inField(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "?" && !anyOverlayOpen()) { e.preventDefault(); e.stopImmediatePropagation(); showKeys(); return; }
    if ((e.key === "t" || e.key === "T") && !$("readView").hidden && !anyOverlayOpen()) { e.preventDefault(); closeTMenu(); tActive() ? stopTimer() : startTimer(tCfg.focus); }
  }, true);

  // ---------- Buttons added to the bars and panels ----------
  document.querySelectorAll(".searchbtn").forEach(b => { b.onclick = openCmdk; const kb = b.querySelector("kbd"); if (kb) kb.textContent = RD_MOD + " K"; b.title = "Search and commands (" + RD_MOD + " K)"; });
  { const b = $("mCopyMd"); if (b) b.onclick = () => { const t = marksMarkdown(); if (!t) { setMStatus("There are no marks to copy here."); return; } rdCopy(t, "Copied as Markdown. Paste into your notes.", m => setMStatus(m)); }; }
  function syncReviewButtons() {
    const n = dueWords(learnCards()).length;
    const a = $("awReview"); if (a) a.innerHTML = rdIcon("spark") + "Review" + (n ? ' <span class="count">' + n + "</span>" : "");
    const v = $("vReview"); if (v && book) { const m = dueWords(learnCards(book.id)).length; v.textContent = "Review" + (m ? " (" + m + ")" : ""); }
  }
  setInterval(syncReviewButtons, 30000);

