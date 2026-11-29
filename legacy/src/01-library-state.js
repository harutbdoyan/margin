  // ---------- Skins ----------
  const skinMenu = $("skinMenu");
  function hostIsDark() {
    const t = document.documentElement.getAttribute("data-theme");
    if (t) return t === "dark";
    try { return window.matchMedia("(prefers-color-scheme: dark)").matches; } catch (e) { return false; }
  }
  function applySkin(s) {
    document.documentElement.setAttribute("data-skin", s === "auto" ? (hostIsDark() ? "night" : "claude") : s);
    document.querySelectorAll(".skin").forEach(b => b.setAttribute("aria-checked", String(b.dataset.skin === s)));
  }
  { let sk = LS.get("tbr.skin", null); if (sk === "aegean") { sk = "sage"; LS.set("tbr.skin", sk); } applySkin(sk || (hostIsDark() ? "night" : "claude")); }
  function toggleMenu(open, btn) {
    skinMenu.hidden = !open;
    document.querySelectorAll("[data-skin-btn]").forEach(b => b.setAttribute("aria-expanded", String(open && b === btn)));
  }
  document.querySelectorAll("[data-skin-btn]").forEach(b => b.onclick = e => { e.stopPropagation(); toggleMenu(skinMenu.hidden, b); });
  document.querySelectorAll(".skin").forEach(b => b.onclick = () => { applySkin(b.dataset.skin); LS.set("tbr.skin", b.dataset.skin); toggleMenu(false); });
  document.addEventListener("click", e => { if (!skinMenu.hidden && !skinMenu.contains(e.target)) toggleMenu(false); });

  // ---------- Library state ----------
  let books = [], libStore = null, libLoaded = false;
  let book = null;           // open file
  let doc = null;            // open file record

  const libReady = makeStore("library", "tbr.library", (items, definitive) => {
    books = items;
    if (inboxPending) setTimeout(runImports, 300);
    if (book) { const fresh = books.find(b => b.id === book.id); if (fresh) { book = Object.assign({}, fresh, { progress: Object.assign({}, fresh.progress || {}, book.progress || {}) }); refreshBookChrome(); } }
    try { if (typeof renderP2Rail === "function" && p2 && p2.pdf) renderP2Rail(); } catch (e) {}
    renderLibrary();
    if (definitive && !libLoaded) { libLoaded = true; afterLibraryLoaded(); }
  }).then(s => (libStore = s));

  async function afterLibraryLoaded() {
    await libReady;
    syncUploads();
    renderLibrary();
    await migrateNotes();
    runImports();
  }

  let syncing = false;
  async function syncUploads() {
    if (syncing) return; syncing = true;
    try {
      const assets = await getAssets(); if (!assets) return;
      let uploadedN = 0;
      for (const b of books.slice()) {
        let changed = false; const files = (b.files || []).map(f => Object.assign({}, f));
        for (const f of files) {
          if (f.assetId || (f.parts && f.parts.length)) continue;
          const blob = await idbGet("blob:" + f.key); if (!blob) continue;
          const up = await uploadFile(blob, f.type); if (up.assetId || up.parts) { Object.assign(f, up); changed = true; uploadedN++; }
        }
        if (changed) { const fresh = books.find(x => x.id === b.id) || b; try { await libStore.save(Object.assign({}, fresh, { files })); } catch (e) {} }
      }
      if (uploadedN) toast("Uploaded " + uploadedN + (uploadedN === 1 ? " file that was only on this device" : " files that were only on this device") + ". They open on your phone now too.", 5000);
    } finally { syncing = false; }
  }

  // ---------- Kinds of items: lecture notes, slides, exercise sheets, documents ----------
  const KINDS = {
    lecture: { sec: "lectures", one: "lecture", many: "lectures", noun: "lecture notes", heading: "Lecture notes", add: "Add lecture notes", empty: "No lecture notes yet", emptyText: "Add lecture notes as a PDF, with any handouts or graphs that go with them. Read them with Claude beside you and mark what matters by colour.",
      author: "Lecturer or course", authorPh: "e.g. Prof. Müller, Political Theory", year: "Date", yearPh: "e.g. 14 Oct 2026", main: "Lecture notes PDF", page: "Page", tag: "Lecture" },
    slides: { sec: "slides", one: "slide deck", many: "slide decks", noun: "slide deck", heading: "Slides", add: "Add slides", empty: "No slides yet", emptyText: "Add a slide deck as a PDF, with any notes or handouts. Go through it slide by slide with Claude beside you and mark key points.",
      author: "Presenter or course", authorPh: "e.g. Dr. Petrosyan, Week 3", year: "Date", yearPh: "e.g. 21 Oct 2026", main: "Slides PDF", page: "Slide", tag: "Slides" },
    exslides: { sec: "exslides", one: "exercise slide deck", many: "exercise slide decks", noun: "exercise slides", heading: "Exercise slides", add: "Add exercise slides", empty: "No exercise slides yet", emptyText: "Add the slides from an exercise class or tutorial as a PDF. Go through the solutions with Claude beside you and practise with similar exercises.",
      author: "Tutor or course", authorPh: "e.g. Tutorial group 2", year: "Date", yearPh: "e.g. 4 Nov 2026", main: "Exercise slides PDF", page: "Slide", tag: "Exercise slides" },
    doc: { sec: "docs", one: "document", many: "documents", noun: "document", heading: "Documents", add: "Add documents", empty: "No documents yet", emptyText: "Add any PDF that belongs to this course: readings, articles, handouts, your own notes.",
      author: "Author or source", authorPh: "e.g. Feynman Lectures", year: "Date", yearPh: "e.g. 2026", main: "Document PDF", page: "Page", tag: "Document" },
    exercise: { sec: "exercises", one: "exercise sheet", many: "exercise sheets", noun: "exercise sheet", heading: "Exercise sheets", add: "Add exercise sheet", empty: "No exercise sheets yet", emptyText: "Add an exercise sheet as a PDF. Work through it with Claude beside you, and let Claude generate similar exercises with solutions to practise.",
      author: "Lecturer or course", authorPh: "e.g. Prof. Schmidt", year: "Due date", yearPh: "e.g. 4 Nov 2026", main: "Exercise sheet PDF", page: "Page", tag: "Exercise sheet" }
  };
  const KIND_LABEL = { slides: "Slides", exslides: "Exercise slides", lecture: "Lecture notes", exercise: "Exercise sheet", doc: "Document" };
  const KIND_CAPS = { slides: "SLIDES", exslides: "EXERCISE SLIDES", lecture: "LECTURE NOTES", exercise: "EXERCISE SHEET", doc: "DOCUMENT" };
  // "2 slide decks · 1 lecture notes · 3 documents" (kinds with nothing are left out, except slides and notes)
  const KIND_COUNT = [["slides", "slide deck", "slide decks"], ["exslides", "exercise slides", "exercise slides"], ["lecture", "lecture notes", "lecture notes"], ["exercise", "exercise sheet", "exercise sheets"], ["doc", "document", "documents"]];
  function countLine(list, sep) {
    const parts = [];
    list = list.filter(b => !isMerged(b)); // the merged deck is the same lectures again
    for (const [k, one, many] of KIND_COUNT) { const n = list.filter(b => b.kind === k).length; if (n || k === "slides" || k === "lecture") parts.push(n + " " + (n === 1 ? one : many)); }
    return parts.join(sep || " · ");
  }
  // University courses and the ones you design yourself
  const courseOrigin = c => (c && c.origin) || (c && c.elearningId ? "uni" : "own");
  const isCourse = b => !!b && b.kind === "course";
  // One "+ Add" button that opens a small menu with the kinds of file you can add
  function addMenu(items) {
    const wrap = document.createElement("div"); wrap.className = "addmenu";
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "btn outline sm";
    btn.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add'; btn.setAttribute("aria-haspopup", "menu"); btn.setAttribute("aria-expanded", "false");
    const pop = document.createElement("div"); pop.className = "addpop"; pop.setAttribute("role", "menu"); pop.hidden = true;
    const close = (focusBtn) => { pop.hidden = true; btn.setAttribute("aria-expanded", "false"); document.removeEventListener("pointerdown", outside, true); if (focusBtn) btn.focus(); };
    const outside = e => { if (!wrap.contains(e.target)) close(false); };
    for (const it of items) {
      const run = it.onclick; it.className = "mi"; it.setAttribute("role", "menuitem");
      it.innerHTML = it.innerHTML.replace(/>Add (\w)/, (m0, c) => ">" + c.toUpperCase());
      it.onclick = e => { close(false); run && run(e); };
      pop.appendChild(it);
    }
    btn.onclick = () => {
      if (!pop.hidden) return close(false);
      pop.hidden = false; btn.setAttribute("aria-expanded", "true");
      setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
      const f = pop.querySelector(".mi"); if (f) f.focus();
    };
    pop.addEventListener("keydown", e => {
      const its = [...pop.querySelectorAll(".mi")], i = its.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); close(true); }
      else if (e.key === "ArrowDown") { e.preventDefault(); its[(i + 1) % its.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); its[(i - 1 + its.length) % its.length].focus(); }
    });
    wrap.append(btn, pop); return wrap;
  }
  const isCourseItem = b => !!b && (b.kind === "lecture" || b.kind === "slides" || b.kind === "exslides" || b.kind === "exercise" || b.kind === "doc");
  const isSlideish = k => k === "slides" || k === "exslides";
  const kindOf = b => isCourse(b) ? "course" : (b && KINDS[b.kind]) ? b.kind : "doc";
  const courseOf = b => b && b.courseId ? books.find(c => c.id === b.courseId && isCourse(c)) : null;

  // ---------- Views ----------
  let libSection = LS.get("tbr.libSection", "courses");
  if (!["courses", "mycourses", "schedule", "program"].includes(libSection)) libSection = "courses";
  function showLibSection(sec) {
    libSection = ["courses", "mycourses", "schedule", "program"].includes(sec) ? sec : "courses";
    LS.set("tbr.libSection", libSection);
    const tab = libSection === "schedule" || libSection === "program" ? "courses" : libSection;
    document.querySelectorAll(".libnav button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.lv === tab)));
    $("schedNav").hidden = !(libSection === "courses" || libSection === "schedule" || libSection === "program");
    $("schedNav").setAttribute("aria-pressed", String(libSection === "schedule"));
    $("progNav").hidden = $("schedNav").hidden;
    $("progNav").setAttribute("aria-pressed", String(libSection === "program"));
    const own = libSection === "mycourses";
    $("shelfTitle").textContent = own ? "My courses" : lsUniName();
    $("addBookLbl").textContent = own ? "Create my own course" : "Add course";
    $("libSearch").placeholder = "Search courses, slides, lecture notes";
    const sc = libSection === "schedule", pg = libSection === "program";
    $("shelves").hidden = sc || pg; $("shelfHead").hidden = sc || pg; $("schedView").hidden = !sc; $("progView").hidden = !pg;
    $("addBookBtn").hidden = sc || pg;
    if (sc) renderSchedule(); else if (pg) renderProgram(); else renderLibrary();
  }
  document.querySelectorAll(".libnav button").forEach(b => b.onclick = () => { if ((b.dataset.lv === "courses" || b.dataset.lv === "mycourses") && libSection === b.dataset.lv && openCourse) { setOpenCourse(null); return; } showLibSection(b.dataset.lv); });
  $("schedNav").onclick = () => showLibSection(libSection === "schedule" ? "courses" : "schedule");
  $("progNav").onclick = () => showLibSection(libSection === "program" ? "courses" : "program");
  window.addEventListener("ls-personal-updated", () => {
    if ($("libView").hidden) return;
    if (libSection === "schedule") renderSchedule();
    else if (libSection === "program") renderProgram();
    else renderLibrary();
  });
  function showView(v) {
    if (v !== "read") { setFocusMode(false); if (typeof closeSecond === "function" && p2) closeSecond(); }
    $("libView").hidden = v !== "lib"; $("readView").hidden = v !== "read";
    LS.set("tbr.view", v);
    if (v === "lib") { setMarkMode(false); showLibSection(libSection); }
  }

