(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const isPhone = () => window.matchMedia("(max-width: 820px)").matches;
  const rid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  const PERIODS = [
    "Ancient (before 500)", "Medieval (500–1400)", "Renaissance (1400–1600)", "Early modern (1600–1750)",
    "Enlightenment & Romantic (1750–1850)", "Modern (1850–1945)", "Contemporary (1945–today)"
  ];
  const CATS = {
    blue: { label: "Vocabulary", hint: "a word for your Vocabulary" },
    green: { label: "Names & ideas", hint: "a name or one-word idea" },
    yellow: { label: "Passages", hint: "a long passage" },
    pink: { label: "To remember", hint: "a phrase to remember" }
  };
  // Course material (slides, lecture notes, exercise sheets) has its own kinds of marks
  const CCATS = {
    blue: { label: "Unclear", short: "?", hint: "something you don't understand yet: Claude explains it", key: "1" },
    green: { label: "Learn", short: "Learn", hint: "a definition, theorem, formula or method to learn", key: "2" },
    pink: { label: "Exam", short: "Exam", hint: "something likely to come up in the exam", key: "3" },
    yellow: { label: "Learn", short: "Learn", hint: "a definition, theorem, formula or method to learn", alias: "green" }
  };
  const BOOK_SW_TITLES = { blue: "Blue: a word for your Vocabulary", green: "Green: a name or one-word idea", yellow: "Yellow: a long passage", pink: "Pink: a phrase to remember" };
  const THEBAN_SECTIONS = [
    { name: "Introduction", start: 19 }, { name: "Antigone", start: 25 }, { name: "Oedipus the King", start: 63 },
    { name: "Oedipus at Colonus", start: 109 }, { name: "Notes", start: 159 }
  ];
  const COVER_COLORS = ["#7a3b2e", "#2f4a4f", "#4a3f6b", "#6b4f2a", "#2d4a6b", "#5a2d3c", "#3d5a3a", "#8a6a2f", "#3b3b4f", "#6b2f2f"];

  // ---------- Storage helpers ----------
  document.addEventListener("keydown", e => { if (e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey) document.body.classList.add("kbd-nav"); }, true);
  document.addEventListener("pointerdown", () => document.body.classList.remove("kbd-nav"), true);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  function idb() {
    return new Promise((res, rej) => {
      try {
        const r = indexedDB.open("theban-reader", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("files");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
  }
  async function idbPut(key, val) { if (typeof key === "string" && key.startsWith("tx:") && typeof val === "string" && window.lsAccount) lsAccount.putText(key, val); try { const db = await idb(); await new Promise((res, rej) => { const t = db.transaction("files", "readwrite"); t.objectStore("files").put(val, key); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch (e) {} }
  async function idbGet(key) { if (typeof key === "string" && key.startsWith("tx:") && window.lsAccount) { const v = await lsAccount.getText(key); if (v != null) return v; } try { const db = await idb(); return await new Promise((res, rej) => { const r = db.transaction("files").objectStore("files").get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); } catch (e) { return undefined; } }
  async function idbDel(key) { try { const db = await idb(); await new Promise(res => { const t = db.transaction("files", "readwrite"); t.objectStore("files").delete(key); t.oncomplete = res; t.onerror = res; }); } catch (e) {} }

  const use = name => (window.claude && typeof window.claude.use === "function") ? window.claude.use(name).catch(() => null) : Promise.resolve(null);
  let samplePromise = null, assetsPromise = null;
  const getSample = () => (samplePromise = samplePromise || use("sample"));
  const getAssets = () => (assetsPromise = assetsPromise || use("assets"));

  let dbCtx = null;
  const dbReady = (async () => {
    try {
      const [d, u] = await Promise.all([use("db"), use("user")]);
      const uid = u ? await u.id() : null;
      if (d && uid) dbCtx = { db: d, uid };
    } catch (e) { dbCtx = null; }
    return dbCtx;
  })();

  async function makeStore(name, lsKey, onChange, onError) {
    const c = await dbReady;
    let items = [];
    const local = () => {
      items = LS.get(lsKey, []); onChange(items, true);
      return {
        async save(e) { items = items.filter(w => w.id !== e.id).concat([e]); LS.set(lsKey, items); onChange(items, true); },
        async remove(id) { items = items.filter(w => w.id !== id); LS.set(lsKey, items); onChange(items, true); },
        local: true
      };
    };
    if (!c) return local();
    const col = c.db.doc("data/users/" + c.uid + "/" + name).collection("items");
    const st = { async save(e) { await col.doc(e.id).set(e); }, async remove(id) { await col.doc(id).delete(); }, local: false };
    col.onSnapshot(snap => onChange(snap.docs.map(d => Object.assign({ id: d.id }, d.data())), !snap.metadata || !snap.metadata.fromCache),
      () => { onError && onError(); Object.assign(st, local()); });
    const pendingLocal = LS.get(lsKey, []);
    if (pendingLocal.length) (async () => { for (const e of pendingLocal) { try { await col.doc(e.id).set(e); } catch (err) { return; } } LS.set(lsKey, []); })();
    return st;
  }

  // Files: cached in this browser, stored as assets in the account when possible
  // Files copied from the original library keep their old ids in the saved records; this maps them to this copy's files.
  const ASSET_REMAP = {"fc23d7f71b9847e327d7ff0be44725f7":"b5ecde70c34ba3d3f4001b15a259c8e2","0100de8e69d97f9feb9f8437ac4e3967":"87bb12143c30db5eefa3e898657316f1","937a6052264cc090aa464d0d65648cd4":"d70f0c7ae77c624a47238b339a033570","01ad1547bfa1355ecd6e300aa568df73":"6bbc2c13bf8f595f7cb67c90adcdf81c","fdc7f15acf74e1f018897b1e4119b060":"da5d858d08729fe9123a2f52ad17ca92","aad5da6ccd762d112e6662b0569bc29b":"37a78479ca9321bda710e48f86ef3f8d","386016be7a685248f1652ff448176254":"2e7d521e76662ffe9b3e49dd0800168b","2a367c5b3baab1f129690c0813e67e56":"d05978c402620d0a2d7630c6c20cc8f3","7e30717e077367f3c039093ff7230f7a":"c6902fa0dcd21ed9d7cdcb461ea51f84","02781361a27eaa010794e066afcd95ad":"bf057fc4cf2059b4d18211e12b85967c","27b35cd436e170dceb71503fe5384c9f":"a87665b1af4a2c06778862189e69fb17","9d383a5bee836ae3a9aa912a6faa29f2":"38e68cd74e12a12f552353201b253f13","dfb6aa32329944e6ca7e9fc3951f6ce9":"66f481e781135b41283ce1d40725c255","2f8a41dcb8bd274935b09c58210ae753":"d49816828c38b7c6a8d89b5774d0ed86","87eb2f293e9533fc409aeecd6159f94c":"6c2a3e4ebf0c6819f626224523764c0e","ff26e867645ad3e25d4a6299c2ffb80d":"5ddf6013ce1dc5037f20eadf12e166f5","21457193bfa155313a43cd60c57ae8a5":"04cb5fb54618cfd32015394b6f9d6d8e","abb0629ce7d7fd403b8d0d4708edfc1f":"e063c91a628e9ac6f8a83b92c7b01e6f","e4bd018f06d2fbbdb28d0b6f903f967e":"ee83bd75166e13fba20bad59e423e9df","25993387e57d386747df873f75246950":"aebf0eaa0d4d179f472bb8b99a568355","e9bd0524e0833012339dcb005fe9ccd1":"bfdf0929421d1e9e1800ea5ea1f4eca6","906b4f366d9bb3b6d34ce35e8fb4eed7":"4e2181cd7d73a2673d17191a9a6c338c","b1418a93cb4b677c39fbc94465b9e385":"eecfa0f9ad782d73e127cbe44c51579f","f988353372b118b0bd2c90861650e0c5":"c6cfc20536e1d1d9b047c3f2ac41af41","19440adec48752d14ea05450039117a4":"98b17a52cd6558956b3fc6e7d197f00f","6f3562d833c6185039efc2d82cc6bb71":"b5cd7de089b69db27e9738f4c51ab88d","d2264f2e013c14fa7f78396b3f3e30c4":"6ac2bfaaf8a7886e5a8dccd4b81e79f9","41b49220c0b7c6832cf4e19265a9d901":"cfe1fecd83acfd25dcd381a5c77e28d0","7c133906a24919eeed6180780a06a82b":"4039e8d1570f21600635ce4753b08676","0e5962ca9dadaf95c469436806f41bd7":"2177426c91ab1c732982598975baf353","e806d163be8fe45e11e9cef578e47191":"5e4f63d3fd475bfad0a8eb8cd447d895","b548e6ac700445b1fc727ff50001beef":"0415ef53cd9e0cf4184d317d686a7dcc","275159322de492401c8ef95132147af8":"ad5c6f6be22fbbb4baa001d1fc0dab8e","cb781b3009b068663cb0b19183489ca8":"9709dbc4212c978453c95f76fec34912","9e3ba126adc4b12d4ee737b1fe653428":"737bad1415dc38a6dd01ee15db5390d2","cd7a9237b9a58eb9b1a8d1e47f2db54c":"9e180043e0ce90071df5aae283dc47b3","a0fb74b30b3b8f8b8d1d225ce40a347a":"bc34610cf7c1d37bd12da60bd3714b88","f7352fd2c5eaa714c622f447f576cedb":"dd03b6fb9e067812a1e76423e27bf4c6"};
  const aid = id => ASSET_REMAP[id] || id;
  const PART_TAG = "%TBR-PART\n", PART_SIZE = 15 * 1048576, ONE_MAX = 19 * 1048576;
  let lastFetchWhy = "";
  async function fetchBlobOnce(id, asBuffer) {
    for (let tryN = 0; tryN < 3; tryN++) {
      try { const r = await fetch("/_blob/" + aid(id), { cache: "no-store" }); if (r.ok) return asBuffer ? await r.arrayBuffer() : await r.blob(); if (r.status === 404) { lastFetchWhy = "missing"; return null; } } catch (e) {}
      await new Promise(res => setTimeout(res, 800 * (tryN + 1)));
    }
    lastFetchWhy = "network"; return null;
  }
  async function getFileBlob(f) {
    lastFetchWhy = "";
    let b = await idbGet("blob:" + f.key);
    if (b) return b;
    if (f.assetId) {
      b = await fetchBlobOnce(f.assetId, false);
      if (b) { idbPut("blob:" + f.key, b); return b; }
      return null;
    }
    if (f.parts && f.parts.length) {
      const bufs = [];
      for (const id of f.parts) { const ab = await fetchBlobOnce(id, true); if (!ab) return null; bufs.push(ab.slice(PART_TAG.length)); }
      b = new Blob(bufs, { type: f.type || "application/pdf" }); idbPut("blob:" + f.key, b); return b;
    }
    lastFetchWhy = "local";
    return null;
  }
  // Stores a file in the account: whole if small enough, otherwise in parts. Returns {assetId} or {parts} or {}.
  async function uploadFile(blob, type) {
    if (blob.size <= ONE_MAX) { const id = await uploadBlob(blob, type); return id ? { assetId: id } : {}; }
    const ids = [];
    for (let i = 0; i < blob.size; i += PART_SIZE) {
      const part = new Blob([PART_TAG, blob.slice(i, i + PART_SIZE)], { type: "application/pdf" });
      const id = await uploadBlob(part, "application/pdf");
      if (!id) { const assets = await getAssets(); if (assets) for (const x of ids) { try { await assets.delete(x); } catch (e) {} } return {}; }
      ids.push(id);
    }
    return { parts: ids };
  }
  async function deleteStored(f, assets) {
    idbDel("blob:" + f.key);
    if (!assets) return;
    for (const id of [f.assetId].concat(f.parts || []).filter(Boolean)) { try { await assets.delete(aid(id)); } catch (e) {} }
  }
  async function uploadBlob(blob, type) {
    const assets = await getAssets();
    if (!assets) return null;
    try { const r = await assets.upload(blob, type ? { type } : undefined); return r.id; }
    catch (e) { if (e && e.code === "store_unavailable") { try { await new Promise(r => setTimeout(r, 1500)); const r2 = await assets.upload(blob, type ? { type } : undefined); return r2.id; } catch (e2) {} } return null; }
  }
  const fileType = f => (f.type && /^(application\/pdf|image\/(png|jpeg|webp|gif)|text\/markdown)$/.test(f.type)) ? f.type : (/\.pdf$/i.test(f.name) ? "application/pdf" : /\.png$/i.test(f.name) ? "image/png" : /\.jpe?g$/i.test(f.name) ? "image/jpeg" : /\.webp$/i.test(f.name) ? "image/webp" : /\.(md|markdown)$/i.test(f.name) ? "text/markdown" : /\.json$/i.test(f.name) ? "application/json" : "");
  const isPdf = f => (f.type || "").includes("pdf");
  const isQuiz = f => !!f && (f.quiz || /json/.test(f.type || "") || /\.quiz\.json$/i.test(f.name || ""));
  const isMd = f => !!f && (isQuiz(f) || /markdown/.test(f.type || "") || /\.md$/i.test(f.name || ""));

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
  let book = null;           // open book
  let doc = null;            // open file record
  let groupBy = LS.get("tbr.group2", "author");

  const libReady = makeStore("library", "tbr.library", (items, definitive) => {
    books = items;
    if (inboxPending) setTimeout(runImports, 300);
    if (book) { const fresh = books.find(b => b.id === book.id); if (fresh) { book = Object.assign({}, fresh, { progress: Object.assign({}, fresh.progress || {}, book.progress || {}) }); refreshBookChrome(); } }
    try { if (typeof renderP2Rail === "function" && p2 && p2.pdf) renderP2Rail(); } catch (e) {}
    renderLibrary(); renderAllWords();
    if (definitive && !libLoaded) { libLoaded = true; afterLibraryLoaded(); }
  }).then(s => (libStore = s));

  async function afterLibraryLoaded() {
    await libReady;
    await migrateTheban();
    syncUploads();
    renderLibrary();
    await migrateNotes();
    runImports();
  }

  async function migrateTheban() {
    if (books.some(b => b.id === "theban") || LS.get("tbr.migrated", false)) return;
    const blob = await idbGet("book");
    if (!blob) return;
    await idbPut("blob:theban-main", blob);
    const rec = {
      id: "theban", title: "Three Theban Plays", author: "Sophocles", year: "c. 441–401 BC", period: PERIODS[0],
      themes: ["Greek tragedy", "Fate", "Family", "Law and conscience"], edition: "tr. Theodore Howard Banks (Oxford University Press, 1956)",
      files: [{ key: "theban-main", name: "Three Theban Plays.pdf", type: "application/pdf", size: blob.size || 0, role: "main", assetId: null }],
      sections: THEBAN_SECTIONS, printedOffset: 24, progress: { "theban-main": LS.get("tbr.page", 19) }, pages: 176,
      added: Date.now(), lastOpened: Date.now()
    };
    await libReady;
    try { await libStore.save(rec); LS.set("tbr.migrated", true); } catch (e) {}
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

  // ---------- Kinds of items: books, lecture notes, slides ----------
  const KINDS = {
    book: { sec: "shelf", one: "book", many: "books", noun: "book", heading: "Your shelf", add: "Add book", empty: "Start your shelf", emptyText: "Add a book as a PDF, with any summaries or graphs you made for it. Then read it here with Claude beside you, mark passages by colour and build your vocabulary with Armenian translations.",
      author: "Author", authorPh: "e.g. Niccolò Machiavelli", year: "Written", yearPh: "e.g. 1513", main: "Book PDF", page: "Page", tag: "Book" },
    lecture: { sec: "lectures", one: "lecture", many: "lectures", noun: "lecture notes", heading: "Lecture notes", add: "Add lecture notes", empty: "No lecture notes yet", emptyText: "Add lecture notes as a PDF, with any handouts or graphs that go with them. Read them with Claude beside you, mark what matters by colour and build your vocabulary.",
      author: "Lecturer or course", authorPh: "e.g. Prof. Müller, Political Theory", year: "Date", yearPh: "e.g. 14 Oct 2026", main: "Lecture notes PDF", page: "Page", tag: "Lecture" },
    slides: { sec: "slides", one: "slide deck", many: "slide decks", noun: "slide deck", heading: "Slides", add: "Add slides", empty: "No slides yet", emptyText: "Add a slide deck as a PDF, with any notes or handouts. Go through it slide by slide with Claude beside you, mark key points and build your vocabulary.",
      author: "Presenter or course", authorPh: "e.g. Dr. Petrosyan, Week 3", year: "Date", yearPh: "e.g. 21 Oct 2026", main: "Slides PDF", page: "Slide", tag: "Slides" },
    exslides: { sec: "exslides", one: "exercise slide deck", many: "exercise slide decks", noun: "exercise slides", heading: "Exercise slides", add: "Add exercise slides", empty: "No exercise slides yet", emptyText: "Add the slides from an exercise class or tutorial as a PDF. Go through the solutions with Claude beside you and practise with similar exercises.",
      author: "Tutor or course", authorPh: "e.g. Tutorial group 2", year: "Date", yearPh: "e.g. 4 Nov 2026", main: "Exercise slides PDF", page: "Slide", tag: "Exercise slides" },
    doc: { sec: "docs", one: "document", many: "documents", noun: "document", heading: "Documents", add: "Add documents", empty: "No documents yet", emptyText: "Add any PDF that belongs to this course: readings, articles, handouts, your own notes.",
      author: "Author or source", authorPh: "e.g. Feynman Lectures", year: "Date", yearPh: "e.g. 2026", main: "Document PDF", page: "Page", tag: "Document" },
    exercise: { sec: "exercises", one: "exercise sheet", many: "exercise sheets", noun: "exercise sheet", heading: "Exercise sheets", add: "Add exercise sheet", empty: "No exercise sheets yet", emptyText: "Add an exercise sheet as a PDF. Work through it with Claude beside you, and let Claude generate similar exercises with solutions to practise.",
      author: "Lecturer or course", authorPh: "e.g. Prof. Aizinger", year: "Due date", yearPh: "e.g. 4 Nov 2026", main: "Exercise sheet PDF", page: "Page", tag: "Exercise sheet" }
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
  const courseOrigin = c => (c && c.origin) || (c && (c.elearningId || /bayreuth/i.test(c.place || "")) ? "uni" : "own");
  const SEC_KIND = { shelf: "book" };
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
  const kindOf = b => isCourse(b) ? "course" : (b && KINDS[b.kind]) ? b.kind : "book";
  const courseOf = b => b && b.courseId ? books.find(c => c.id === b.courseId && isCourse(c)) : null;
  let curKind = "book";

  // ---------- Views ----------
  let libSection = LS.get("tbr.libSection", "courses"); if (libSection === "shelf") libSection = "courses";
  function showLibSection(sec) {
    if (sec !== "words" && libSection !== "words") LS.set("tbr.lastLibSection", sec);
    libSection = ["courses", "mycourses", "words", "schedule", "program"].includes(sec) ? sec : "courses"; LS.set("tbr.libSection", libSection);
    // Vocabulary belongs to the shelf, the schedule to the courses
    const tab = libSection === "schedule" || libSection === "program" ? "courses" : libSection === "words" ? "" : libSection;
    document.querySelectorAll(".libnav button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.lv === tab)));
    $("vocabNav").setAttribute("aria-pressed", String(libSection === "words"));
    $("vocabNav").hidden = false;
    $("schedNav").hidden = !(libSection === "courses" || libSection === "schedule" || libSection === "program");
    $("schedNav").setAttribute("aria-pressed", String(libSection === "schedule"));
    $("progNav").hidden = $("schedNav").hidden;
    $("progNav").setAttribute("aria-pressed", String(libSection === "program"));
    const w = libSection === "words", cs = libSection === "courses" || libSection === "mycourses", own = libSection === "mycourses";
    curKind = "book";
    $("shelfTitle").textContent = cs ? (own ? "My courses" : "University of Bayreuth") : "Your shelf";
    $("addBookLbl").textContent = cs ? (own ? "Create my own course" : "Add course") : "Add book";
    $("groupSeg").hidden = cs;
    $("libSearch").placeholder = cs ? "Search courses, slides, lecture notes" : "Search title, author, theme";
    const sc = libSection === "schedule", pg = libSection === "program";
    $("wordsView").hidden = !w; $("shelves").hidden = w || sc || pg; $("shelfHead").hidden = w || sc || pg; $("schedView").hidden = !sc; $("progView").hidden = !pg;
    $("addBookBtn").hidden = w || sc || pg;
    if (w) renderAllWords(); else if (sc) renderSchedule(); else if (pg) renderProgram(); else renderLibrary();
  }
  document.querySelectorAll(".libnav button").forEach(b => b.onclick = () => { if ((b.dataset.lv === "courses" || b.dataset.lv === "mycourses") && libSection === b.dataset.lv && openCourse) { setOpenCourse(null); return; } showLibSection(b.dataset.lv); });
  
  $("vocabNav").onclick = () => showLibSection(libSection === "words" ? (LS.get("tbr.lastLibSection", "courses") || "courses") : "words");
  $("schedNav").onclick = () => showLibSection(libSection === "schedule" ? "courses" : "schedule");
  $("progNav").onclick = () => showLibSection(libSection === "program" ? "courses" : "program");
  function showView(v) {
    if (v !== "read") { setFocusMode(false); if (typeof closeSecond === "function" && p2) closeSecond(); }
    $("libView").hidden = v !== "lib"; $("readView").hidden = v !== "read";
    LS.set("tbr.view", v);
    if (v === "lib") { setMarkMode(false); showLibSection(libSection); }
  }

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
        let title = f.name.replace(/\.pdf$/i, "").replace(/[-_]+/g, " ").trim(), themes = [], year = "";
        const ft = await firstPagesText(f, 10);
        if (sample) {
          try {
            const pr = "A student is adding the slides of a new lecture of the course \"" + course.title + "\" to their study library. From the file name and the text of its first pages, give the lecture's details.\nFile name: " + f.name + "\n\nFirst pages:\n\"\"\"\n" + String(ft.text || "").slice(0, 9000) + "\n\"\"\"\n\n" +
              "Return ONLY a JSON object with keys: \"title\" (the topic of this lecture, short, in the language of the slides; not the course name), \"year\" (the date of this lecture if the slides show it, else \"\"), \"themes\" (array of 3 to 5 short topics covered).";
            let m;
            if (typeof sample.json === "function") m = await sample.json(pr, { task: "lectureDetails", cache: false });
            else { const r = await sample(pr, { task: "lectureDetails", cache: false }); const t = (r && r.text) || ""; m = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
            if (m && m.title) title = String(m.title).slice(0, 160);
            if (m && m.year) year = String(m.year).slice(0, 60);
            if (m && Array.isArray(m.themes)) themes = m.themes.slice(0, 6).map(String);
          } catch (e) {}
        }
        const fr = await storeFile(f, "main", t => stat(tag + t));
        const rec = { id: rid("b-"), kind: "slides", courseId, title, author: course.author || "", year, number, themes, period: "", edition: "", files: [fr], pages: ft.pages || 0, progress: {}, added: Date.now() + n };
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

  // ---------- Receiving slides sent from eLearning (another tab of this browser) ----------
  // The eLearning page sends PDFs with postMessage. Nothing is added until "Add them" is clicked here.
  const IMPORT_ORIGINS = ["https://elearning.uni-bayreuth.de"];
  let importBox = null;
  window.addEventListener("message", e => {
    if (!IMPORT_ORIGINS.includes(e.origin)) return;
    const d = e.data; if (!d || typeof d !== "object") return;
    if (d.type === "tbr-import-ping") { try { e.source.postMessage({ type: "tbr-import-ready" }, e.origin); } catch (er) {} return; }
    if (d.type === "tbr-import" && Array.isArray(d.items)) offerImport(d, e.source, e.origin);
  });
  function offerImport(d, src, origin) {
    const reply = m => { try { src.postMessage(m, origin); } catch (er) {} };
    const items = d.items.filter(x => x && typeof x.name === "string" && /\.pdf$/i.test(x.name) && x.buf instanceof ArrayBuffer && x.buf.byteLength > 0 && x.buf.byteLength < 60 * 1048576).slice(0, 60);
    reply({ type: "tbr-import-received", n: items.length });
    if (!items.length) return;
    const course = books.find(b => isCourse(b) && d.course && ((d.course.elearningId && +b.elearningId === +d.course.elearningId) || (d.course.id && b.id === d.course.id)));
    if (!course) { reply({ type: "tbr-import-done", error: "no-course" }); toast("eLearning sent slides, but their course isn't in your library."); return; }
    if (importBox) importBox.remove();
    const box = importBox = document.createElement("div");
    box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Slides from eLearning");
    box.style.cssText = "position:fixed;z-index:9999;right:18px;bottom:18px;width:min(460px,calc(100vw - 36px));max-height:70vh;overflow:auto;background:var(--surface,#fff);color:var(--ink,#222);border:1px solid var(--line,#ddd);border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.25);padding:16px 18px;font-family:var(--font-ui,system-ui);font-size:14px;display:grid;gap:10px";
    const h = document.createElement("div"); h.style.cssText = "font-family:var(--font-display,serif);font-size:18px;font-weight:600";
    h.textContent = items.length + " slide deck" + (items.length === 1 ? "" : "s") + " from eLearning";
    const p = document.createElement("div"); p.style.color = "var(--muted,#666)";
    p.textContent = "Add them to “" + course.title + "”? Claude fills in each title and its topics.";
    const ul = document.createElement("div"); ul.style.cssText = "display:grid;gap:3px;font-size:13px";
    const have = new Set(books.filter(b => b.courseId === course.id).map(b => (mainFile(b) || {}).name));
    items.forEach(x => { const r = document.createElement("div"); r.textContent = (x.part ? "Part " + x.part + " · " : "") + x.name + (have.has(x.name) ? " (already there, skipped)" : ""); if (have.has(x.name)) r.style.opacity = ".55"; ul.appendChild(r); });
    const st = document.createElement("div"); st.style.cssText = "font-size:13px;color:var(--muted,#666)";
    const row = document.createElement("div"); row.style.cssText = "display:flex;gap:8px;justify-content:flex-end";
    const no = document.createElement("button"); no.type = "button"; no.className = "btn outline"; no.textContent = "Ignore";
    const yes = document.createElement("button"); yes.type = "button"; yes.className = "btn"; yes.id = "importYes"; yes.textContent = "Add them";
    no.onclick = () => { box.remove(); importBox = null; reply({ type: "tbr-import-done", added: 0, ignored: true }); };
    yes.onclick = async () => {
      yes.disabled = no.disabled = true;
      let added = 0, skipped = 0, failed = 0;
      const sample = await getSample();
      for (let i = 0; i < items.length; i++) {
        const x = items[i];
        if (have.has(x.name)) { skipped++; continue; }
        try {
          st.textContent = "Saving " + (i + 1) + " of " + items.length + ": " + x.name + "…";
          const file = new File([x.buf], x.name, { type: "application/pdf" });
          let title = x.title || x.name.replace(/\.pdf$/i, "").replace(/^\d+/, "").replace(/-web$/, "").replace(/[-_]+/g, " ").trim(), themes = [];
          const ft = await firstPagesText(file, 10);
          if (sample) {
            try {
              const pr = "A student is adding lecture slides for the course \"" + course.title + "\" to their study library. From the file name and the text of its first pages, give the deck's details.\nFile name: " + x.name + "\n\nFirst pages:\n\"\"\"\n" + String(ft.text || "").slice(0, 9000) + "\n\"\"\"\n\nReturn ONLY a JSON object with keys: \"title\" (the topic of this lecture or deck as its title page states it, short, in the language of the slides; not the course name or part name), \"themes\" (array of 3 to 5 short topics covered).";
              let m;
              if (typeof sample.json === "function") m = await sample.json(pr, { task: "importDetails", cache: false });
              else { const r = await sample(pr, { task: "importDetails", cache: false }); const t = (r && r.text) || ""; m = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
              if (m && m.title) title = String(m.title).slice(0, 160);
              if (m && Array.isArray(m.themes)) themes = m.themes.slice(0, 6).map(String);
            } catch (er) {}
          }
          const fr = await storeFile(file, "main", t => (st.textContent = x.name + ": " + t));
          const rec = { id: rid("b-"), kind: "slides", courseId: course.id, title, author: course.author || "", year: x.year || "", number: Number.isFinite(+x.number) ? +x.number : null, themes, period: "", edition: "", files: [fr], pages: ft.pages || 0, progress: {}, added: Date.now() + i };
          const pt = normPart(x.part || ""); if (pt) rec.part = pt;
          await libStore.save(rec); added++; have.add(x.name);
        } catch (er) { failed++; }
      }
      st.textContent = "Added " + added + (skipped ? ", skipped " + skipped + " already there" : "") + (failed ? ", " + failed + " couldn't be saved" : "") + ".";
      reply({ type: "tbr-import-done", added, skipped, failed });
      no.textContent = "Close"; no.disabled = false; no.onclick = () => { box.remove(); importBox = null; }; yes.hidden = true;
      openCourse = course.id; LS.set("tbr.openCourse", course.id); renderLibrary();
    };
    row.append(no, yes); box.append(h, p, ul, st, row); document.body.appendChild(box);
  }

  // ---------- Library rendering ----------
  const libSearch = $("libSearch"), shelves = $("shelves");
  document.querySelectorAll(".lib-tools .seg button").forEach(b => {
    b.setAttribute("aria-pressed", String(b.dataset.g === groupBy));
    b.onclick = () => { groupBy = b.dataset.g; LS.set("tbr.group2", groupBy); document.querySelectorAll(".lib-tools .seg button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); renderLibrary(); };
  });
  libSearch.addEventListener("input", renderLibrary);

  // Parts of a course: "b" or "part b" -> "B"; longer names are kept as typed
  function normPart(v) { v = String(v || "").trim().replace(/^part\s+/i, ""); if (!v) return ""; return /^[a-z]$/i.test(v) || /^[ivx]+$/i.test(v) ? v.toUpperCase() : v.slice(0, 16); }
  const PART_TONES = ["#1f5b57", "#5d2a4c", "#6b4a16", "#2f5a2c", "#5b2f22", "#34407a"]; // B, C, D, E, F, G
  function partTone(p, courseTone) {
    if (!p) return courseTone;
    if (/^[A-Z]$/.test(p)) { const i = p.charCodeAt(0) - 65; return i === 0 ? courseTone : PART_TONES[(i - 1) % PART_TONES.length]; }
    return PART_TONES[Math.abs([...p].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0)) % PART_TONES.length];
  }
  // a new deck goes into the same part as the latest one of that kind in the course
  function lastPartOf(courseId, kind) {
    const l = books.filter(x => isCourseItem(x) && x.courseId === courseId && x.kind === kind && x.part).sort((a, b) => (+a.number || 0) - (+b.number || 0) || (a.added || 0) - (b.added || 0));
    return l.length ? l[l.length - 1].part : "";
  }
  function hashColor(s) { let h = 0; for (const ch of s || "") h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COVER_COLORS[h % COVER_COLORS.length]; }
  function mainFile(b) { return (b.files || []).find(f => f.role === "main") || (b.files || [])[0]; }

  function bookCard(b, tone) {
    const card = document.createElement("div"); card.className = "card";
    const kind = kindOf(b), K = KINDS[kind];
    const cover = document.createElement("button"); cover.className = "cover k-" + kind + (kind === "exslides" ? " k-slides" : ""); cover.type = "button";
    cover.style.setProperty("--tone", tone || hashColor(b.title + b.author));
    const cs = null; // covers no longer copy the first page's look
    if (cs && cs.bg) {
      cover.classList.add("styled", "f-" + (cs.font || "sans"), "al-" + (cs.align || "left"), "band-" + (cs.band || "none"));
      if (cs.weight === "bold") cover.classList.add("w-bold"); if (cs.upper) cover.classList.add("up");
      cover.style.setProperty("--cs-bg", cs.bg); cover.style.setProperty("--cs-fg", cs.fg); cover.style.setProperty("--cs-accent", cs.accent || cs.fg); cover.style.setProperty("--cs-band", cs.bandColor || cs.accent || cs.fg);
    }
    const kt = document.createElement("span"); kt.className = "kindtag";
    kt.textContent = isMerged(b) ? "All lectures · " + b.merged.sources.length : isCourseItem(b) ? (b.part ? "Part " + b.part + " · " : "") + (KIND_LABEL[kind] || "Lecture notes") + (b.number != null && b.number !== "" ? " · " + b.number : "") : K.tag;
    cover.setAttribute("aria-label", "Open " + b.title);
    const top = document.createElement("div"); top.className = "rule";
    const mid = document.createElement("div");
    const t = document.createElement("div"); t.className = "t"; t.textContent = b.title;
    const a = document.createElement("div"); a.className = "a"; a.textContent = b.author || "";
    mid.append(t, a);
    const p = document.createElement("div"); p.className = "p";
    p.textContent = isCourseItem(b) ? (b.year || " ") : [b.year, (b.period || "").replace(/\s*\(.*\)$/, "")].filter(Boolean).join(" · ") || " ";
    cover.append(top, mid, p, kt);
    const extras = Math.max(0, (b.files || []).length - 1);
    const papers = [];
    if (extras) {
      const lbl = extras + (extras === 1 ? " material" : " materials");
      const f = document.createElement("span"); f.className = "files"; f.textContent = lbl; cover.appendChild(f); cover.classList.add("has-files");
      const p1 = document.createElement("button"); p1.type = "button"; p1.className = "paper"; p1.title = "Open materials: " + lbl; p1.setAttribute("aria-label", "Open materials for " + b.title);
      p1.onclick = () => openBook(b.id).then(() => openSide(true, "mat"));
      papers.push(p1);
      if (extras > 1) { const p2 = document.createElement("span"); p2.className = "paper two"; p2.setAttribute("aria-hidden", "true"); papers.push(p2); }
    }
    cover.onclick = () => openBook(b.id);

    const meta = document.createElement("div"); meta.className = "meta";
    const mf = mainFile(b), pg = mf && b.progress ? b.progress[mf.key] : null;
    if (pg && b.pages) { const pr = document.createElement("div"); pr.className = "prog"; const i = document.createElement("i"); i.style.width = Math.min(100, Math.round(pg / b.pages * 100)) + "%"; pr.appendChild(i); meta.appendChild(pr); }
    const sp = document.createElement("span");
    sp.textContent = pg ? K.page + " " + pg + (b.pages ? " of " + b.pages : "") : "Not started";
    meta.appendChild(sp);
    if ((b.themes || []).length && !isCourseItem(b)) {
      const tags = document.createElement("div"); tags.className = "tags";
      b.themes.slice(0, 4).forEach(th => { const x = document.createElement("button"); x.type = "button"; x.className = "tag"; x.textContent = th; x.onclick = () => { libSearch.value = th; renderLibrary(); }; tags.appendChild(x); });
      meta.appendChild(tags);
    }
    const row = document.createElement("div"); row.className = "row";
    const ed = document.createElement("button"); ed.className = "linkbtn"; ed.type = "button"; ed.textContent = "Details & materials";
    ed.onclick = () => openDialog(b);
    row.appendChild(ed); meta.appendChild(row);
    const wrap = document.createElement("div"); wrap.className = "coverwrap";
    papers.forEach(pp => wrap.appendChild(pp)); wrap.appendChild(cover);
    card.append(wrap, meta);
    return card;
  }

  function renderLibrary() {
    if ($("libView").hidden) return;
    if (libSection === "courses" || libSection === "mycourses") return renderCourses();
    if (libSection === "schedule") return renderSchedule();
    if (libSection === "program") return renderProgram();
    const q = libSearch.value.trim().toLowerCase();
    const K = KINDS[curKind];
    const items = books.filter(b => kindOf(b) === curKind);
    const list = items.filter(b => !q || [b.title, b.author, b.year, b.period, (b.themes || []).join(" "), b.edition].join(" ").toLowerCase().includes(q))
      .sort((a, b) => (b.lastOpened || b.added || 0) - (a.lastOpened || a.added || 0));
    const authors = new Set(items.map(b => b.author).filter(Boolean));
    const aw = K.author.split(" ")[0].toLowerCase();
    $("libSummary").textContent = items.length
      ? items.length + " " + (items.length === 1 ? K.one : K.many) + (authors.size ? " by " + authors.size + " " + (authors.size === 1 ? aw : aw + "s") : "")
      : K.add + " to begin.";
    shelves.textContent = "";
    if (!items.length) {
      const w = document.createElement("div"); w.className = "welcome";
      const h2 = document.createElement("h2"); h2.textContent = K.empty;
      const pp = document.createElement("p"); pp.className = "hint"; pp.textContent = K.emptyText;
      const b = document.createElement("button"); b.className = "btn solid"; b.style.justifySelf = "start"; b.innerHTML = '<svg class="i"><use href="#i-add"/></svg>'; b.appendChild(document.createTextNode(K.add)); b.onclick = () => openDialog(null);
      w.append(h2, pp, b); shelves.appendChild(w); return;
    }
    const groups = new Map();
    const put = (k, b) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); };
    for (const b of list) {
      if (groupBy === "theme") { const th = (b.themes || []).filter(Boolean); if (th.length) th.forEach(t => put(t, b)); else put("No theme yet", b); }
      else if (groupBy === "author") put(b.author || "Unknown " + aw, b);
      else if (groupBy === "period") put(b.period || "Period not set", b);
      else put("All " + K.many, b);
    }
    let keys = Array.from(groups.keys());
    if (groupBy === "period") keys.sort((a, b) => (PERIODS.indexOf(a) + 1 || 99) - (PERIODS.indexOf(b) + 1 || 99));
    else if (groupBy !== "all") keys.sort((a, b) => (/^(No theme|Unknown|Period not)/.test(a) ? 1 : 0) - (/^(No theme|Unknown|Period not)/.test(b) ? 1 : 0) || a.localeCompare(b));
    if (!keys.length) { const p = document.createElement("p"); p.className = "hint"; p.textContent = "Nothing matches your search."; shelves.appendChild(p); return; }
    keys.forEach((k, i) => {
      const sec = document.createElement("section"); sec.className = "shelf-sec";
      const h = document.createElement("h2"); h.textContent = k;
      const n = document.createElement("small"); n.textContent = groups.get(k).length + " " + (groups.get(k).length === 1 ? K.one : K.many); h.appendChild(n);
      const sh = document.createElement("div"); sh.className = "shelf k-" + curKind;
      groups.get(k).forEach(b => sh.appendChild(bookCard(b)));
      sec.append(h, sh); shelves.appendChild(sec);
    });
    shelves.style.display = "grid"; shelves.style.gap = "34px";
  }

  // ---------- Compression: smaller PDFs that keep their text ----------
  const LIBS = {
    pdflib: "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js",
    pako: "https://cdnjs.cloudflare.com/ajax/libs/pako/2.1.0/pako.min.js"
  };
  const libLoads = {};
  function loadLib(name) {
    if (libLoads[name]) return libLoads[name];
    return (libLoads[name] = new Promise((res, rej) => {
      const sc = document.createElement("script"); sc.src = LIBS[name]; sc.crossOrigin = "anonymous"; sc.integrity = {"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js":"sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e","https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.js":"sha384-XjKyOOlGwcjNTAIQHIpgOno0Hl1YQqzUOEleOLALmuqehneUG+vnGctmUb0ZY0l8","https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js":"sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2","https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js":"sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI","https://cdnjs.cloudflare.com/ajax/libs/pako/2.1.0/pako.min.js":"sha384-rNlaE5fs9dGIjmxWDALQh/RBAaGRYT5ChrzHo6tRfgrZ36iRFAiquP5g41Jsv+0j"}[LIBS[name]] || ""; sc.onload = () => res(); sc.onerror = () => { libLoads[name] = null; rej(new Error("load")); };
      document.head.appendChild(sc);
    }));
  }
  const nameOf = v => (v && v.toString ? v.toString() : "");
  function filtersOf(dict, P) {
    const f = dict.get(P.PDFName.of("Filter"));
    if (!f) return [];
    if (f instanceof P.PDFArray) return f.asArray().map(nameOf);
    return [nameOf(f)];
  }
  function numOf(dict, key, P) { const v = dict.lookup(P.PDFName.of(key)); return v && v.asNumber ? v.asNumber() : (v && v.numberValue !== undefined ? v.numberValue : 0); }
  function csOf(dict, P, ctx) {
    let cs = dict.lookup(P.PDFName.of("ColorSpace"));
    if (!cs) return "";
    if (cs instanceof P.PDFArray) {
      const a = cs.asArray(); const kind = nameOf(a[0]);
      if (kind === "/ICCBased") { const st = ctx.lookup(a[1]); const n = st && st.dict ? numOf(st.dict, "N", P) : 0; return n === 3 ? "/DeviceRGB" : n === 1 ? "/DeviceGray" : n === 4 ? "/DeviceCMYK" : ""; }
      return kind;
    }
    return nameOf(cs);
  }
  function unpredict(data, w, colors, bpc, predictor) {
    if (predictor < 10) return data;
    const bpp = Math.max(1, Math.ceil(colors * bpc / 8)), row = Math.ceil(w * colors * bpc / 8);
    const out = new Uint8Array(row * Math.floor(data.length / (row + 1)));
    let prev = new Uint8Array(row);
    for (let r = 0, i = 0; i + row < data.length + 1 && r * row < out.length; r++) {
      const t = data[i++], cur = out.subarray(r * row, r * row + row);
      for (let x = 0; x < row; x++) {
        const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0, v = data[i++];
        let p;
        if (t === 0) p = 0; else if (t === 1) p = a; else if (t === 2) p = b; else if (t === 3) p = (a + b) >> 1;
        else { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        cur[x] = (v + p) & 255;
      }
      prev = cur;
    }
    return out;
  }
  function a85(src) {
    const out = new Uint8Array(Math.ceil(src.length * 4 / 5) + 8); let o = 0, n = 0, acc = 0;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c === 126) break; // "~>"
      if (c <= 32) continue;
      if (c === 122 && n === 0) { out[o++] = 0; out[o++] = 0; out[o++] = 0; out[o++] = 0; continue; }
      acc = acc * 85 + (c - 33); n++;
      if (n === 5) { out[o++] = (acc >>> 24) & 255; out[o++] = (acc >>> 16) & 255; out[o++] = (acc >>> 8) & 255; out[o++] = acc & 255; acc = 0; n = 0; }
    }
    if (n > 1) { for (let k = n; k < 5; k++) acc = acc * 85 + 84; for (let k = 0; k < n - 1; k++) out[o++] = (acc >>> (24 - 8 * k)) & 255; }
    return out.subarray(0, o);
  }
  const withTimeout = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
  async function canvasJpeg(cv, q) { return new Uint8Array(await (await new Promise(r => cv.toBlob(r, "image/jpeg", q))).arrayBuffer()); }
  function fitDims(w, h, max) { const s = Math.min(1, max / Math.max(w, h)); return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))]; }
  // decode an image stream the browser can handle (JPEG, or 8-bit Flate RGB/Gray) and return a canvas
  async function decodeImage(obj, P, ctx, max) {
    const d = obj.dict, w = numOf(d, "Width", P), h = numOf(d, "Height", P), bpc = numOf(d, "BitsPerComponent", P) || 8, cs = csOf(d, P, ctx);
    let fl = filtersOf(d, P), data = obj.contents;
    if (!w || !h) return null;
    while (fl.length > 1 && (fl[0] === "/ASCII85Decode" || fl[0] === "/A85")) { data = a85(data); fl = fl.slice(1); }
    const [nw, nh] = fitDims(w, h, max);
    const cv = document.createElement("canvas"); cv.width = nw; cv.height = nh;
    const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, nw, nh);
    if (fl.length === 1 && fl[0] === "/DCTDecode" && cs !== "/DeviceCMYK") {
      const bmp = await withTimeout(createImageBitmap(new Blob([data], { type: "image/jpeg" })), 20000);
      g.drawImage(bmp, 0, 0, nw, nh); bmp.close && bmp.close(); return cv;
    }
    if (fl.length === 1 && fl[0] === "/FlateDecode" && bpc === 8 && (cs === "/DeviceRGB" || cs === "/DeviceGray")) {
      await loadLib("pako");
      let raw = window.pako.inflate(data);
      const parms = d.lookup(P.PDFName.of("DecodeParms"));
      const colors = cs === "/DeviceRGB" ? 3 : 1;
      if (parms && parms.lookup) { const pr = numOf(parms, "Predictor", P); if (pr >= 10) raw = unpredict(raw, numOf(parms, "Columns", P) || w, numOf(parms, "Colors", P) || colors, 8, pr); else if (pr > 1) return null; }
      if (raw.length < w * h * colors) return null;
      const full = document.createElement("canvas"); full.width = w; full.height = h;
      const id = full.getContext("2d").createImageData(w, h), px = id.data;
      for (let i = 0, j = 0; i < w * h; i++) {
        if (colors === 3) { px[j++] = raw[i * 3]; px[j++] = raw[i * 3 + 1]; px[j++] = raw[i * 3 + 2]; }
        else { const v = raw[i]; px[j++] = v; px[j++] = v; px[j++] = v; }
        px[j++] = 255;
      }
      full.getContext("2d").putImageData(id, 0, 0);
      g.drawImage(full, 0, 0, nw, nh); full.width = 0; return cv;
    }
    return null;
  }
  function jpegStream(ctx, P, bytes, w, h, oldDict) {
    const nd = ctx.obj({ Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode", Length: bytes.length });
    const sm = oldDict.get(P.PDFName.of("SMask")); if (sm) nd.set(P.PDFName.of("SMask"), sm);
    const mk = oldDict.get(P.PDFName.of("Mask")); if (mk && !(mk instanceof P.PDFArray)) nd.set(P.PDFName.of("Mask"), mk);
    const it = oldDict.get(P.PDFName.of("Interpolate")); if (it) nd.set(P.PDFName.of("Interpolate"), it);
    return P.PDFRawStream.of(nd, bytes);
  }
  // Returns {blob, before, after, changed}
  async function compressPdf(blob, onProgress, opts) {
    opts = Object.assign({ max: 1600, q: 0.72, scanMax: 1500 }, opts || {});
    await loadLib("pdflib");
    const P = window.PDFLib, before = blob.size;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const doc = await P.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const ctx = doc.context, done = new Set();
    let changed = 0;
    // 1) images the browser can decode directly
    const images = [];
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (obj instanceof P.PDFRawStream && nameOf(obj.dict.get(P.PDFName.of("Subtype"))) === "/Image") images.push([ref, obj]);
    }
    let k = 0;
    for (const [ref, obj] of images) {
      k++; if (k % 5 === 0) onProgress && onProgress("Recompressing images… " + k + " of " + images.length);
      if (obj.contents.length < 60000) continue;
      try {
        const cv = await decodeImage(obj, P, ctx, opts.max);
        if (!cv) continue;
        const jb = await canvasJpeg(cv, opts.q);
        if (jb.length < obj.contents.length * 0.8) { ctx.assign(ref, jpegStream(ctx, P, jb, cv.width, cv.height, obj.dict)); done.add(ref.toString()); changed++; }
        cv.width = 0;
      } catch (e) {}
    }
    // 2) scanned pages whose image the browser can't decode (JPEG 2000, JBIG2…): redraw the page at screen resolution
    const left = images.filter(([ref, obj]) => !done.has(ref.toString()) && obj.contents.length >= 60000);
    if (left.length) {
      const leftSet = new Map(left.map(([r, o]) => [r.toString(), [r, o]]));
      let pjs = null;
      try { pjs = await withTimeout(pdfjsLib.getDocument({ data: bytes.slice() }).promise, 60000); } catch (e) {}
      const pages = doc.getPages();
      for (let i = 0; i < pages.length && pjs; i++) {
        const pg = pages[i];
        let xo; try { const res = pg.node.Resources(); xo = res && res.lookup(P.PDFName.of("XObject")); } catch (e) { xo = null; }
        if (!xo || !xo.entries) continue;
        const { width: pw, height: ph } = pg.getSize(); const pr = pw / ph;
        const cands = [];
        for (const [, v] of xo.entries()) {
          const key = v && v.toString(); if (!leftSet.has(key)) continue;
          const [r, o] = leftSet.get(key); const w = numOf(o.dict, "Width", P), h = numOf(o.dict, "Height", P);
          if (!w || !h) continue;
          const ar = w / h, rot = ((pg.getRotation().angle % 180) + 180) % 180 === 90;
          if (Math.abs(ar - (rot ? 1 / pr : pr)) / pr < 0.05) cands.push([r, o, w, h]);
        }
        if (!cands.length) continue;
        cands.sort((a, b) => b[2] * b[3] - a[2] * a[3]);
        const [r0, o0, w0] = cands[0];
        if (done.has(r0.toString())) continue;
        onProgress && onProgress("Redrawing scanned pages… " + (i + 1) + " of " + pages.length);
        try {
          const p = await pjs.getPage(i + 1);
          const v1 = p.getViewport({ scale: 1 });
          const sc = Math.min(w0, opts.scanMax) / Math.max(v1.width, 1);
          const vp = p.getViewport({ scale: sc });
          const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
          const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
          await withTimeout(p.render({ canvasContext: g, viewport: vp }).promise, 30000);
          const jb = await canvasJpeg(cv, opts.q);
          const lw = cv.width, lh = cv.height; cv.width = 0;
          if (jb.length >= o0.contents.length * 0.9) continue;
          ctx.assign(r0, jpegStream(ctx, P, jb, lw, lh, o0.dict)); done.add(r0.toString()); changed++;
          // other full-page layers on this page are now part of the redrawn image: make them invisible
          for (const [r] of cands.slice(1)) {
            if (done.has(r.toString())) continue;
            const alpha = P.PDFRawStream.of(ctx.obj({ Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8, Length: 1 }), new Uint8Array([0]));
            const aref = ctx.register(alpha);
            const nd = ctx.obj({ Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8, Length: 1 });
            nd.set(P.PDFName.of("SMask"), aref);
            ctx.assign(r, P.PDFRawStream.of(nd, new Uint8Array([255]))); done.add(r.toString()); changed++;
          }
        } catch (e) {}
      }
      if (pjs) { try { pjs.destroy(); } catch (e) {} }
    }
    if (!changed) return { blob, before, after: before, changed: false };
    onProgress && onProgress("Saving the smaller file…");
    const out = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
    if (out.length > before * 0.9) return { blob, before, after: before, changed: false };
    // check the result opens, has every page and still has its text
    try {
      const a = await withTimeout(pdfjsLib.getDocument({ data: bytes.slice() }).promise, 60000), b = await withTimeout(pdfjsLib.getDocument({ data: out.slice() }).promise, 60000);
      if (a.numPages !== b.numPages) throw 0;
      const n = Math.min(a.numPages, Math.max(1, Math.round(a.numPages / 2)));
      const ta = (await (await a.getPage(n)).getTextContent()).items.length, tb = (await (await b.getPage(n)).getTextContent()).items.length;
      await (await b.getPage(1)).getOperatorList();
      a.destroy(); b.destroy();
      if (tb < ta * 0.9) throw 0;
    } catch (e) { return { blob, before, after: before, changed: false, failed: true }; }
    return { blob: new Blob([out], { type: "application/pdf" }), before, after: out.length, changed: true };
  }
  // Facts about a PDF that Claude uses to judge whether it is too heavy
  async function pdfStats(blob) {
    const st = { mb: +(blob.size / 1048576).toFixed(1), pages: 0, imageMB: 0, images: 0, largestImage: "", formats: {} };
    try {
      await loadLib("pdflib"); const P = window.PDFLib;
      const doc = await P.PDFDocument.load(new Uint8Array(await blob.arrayBuffer()), { ignoreEncryption: true, updateMetadata: false });
      st.pages = doc.getPageCount();
      let big = 0;
      for (const [, obj] of doc.context.enumerateIndirectObjects()) {
        if (!(obj instanceof P.PDFRawStream) || nameOf(obj.dict.get(P.PDFName.of("Subtype"))) !== "/Image") continue;
        st.images++; st.imageMB += obj.contents.length / 1048576;
        const f = filtersOf(obj.dict, P).join("+") || "none"; st.formats[f] = (st.formats[f] || 0) + 1;
        const w = numOf(obj.dict, "Width", P), h = numOf(obj.dict, "Height", P);
        if (w * h > big) { big = w * h; st.largestImage = w + "×" + h; }
      }
      st.imageMB = +st.imageMB.toFixed(1);
    } catch (e) {}
    st.kbPerPage = st.pages ? Math.round(blob.size / 1024 / st.pages) : null;
    return st;
  }
  async function aiSizeVerdict(f, it, st) {
    const fallback = () => { const heavy = st.mb >= 8 || (st.kbPerPage || 0) > 350; return { tooBig: heavy, verdict: heavy ? "This file is heavier than it needs to be for reading on screen." : "This file is a reasonable size for what it contains.", expectedMB: heavy ? +(st.mb * 0.3).toFixed(1) : st.mb }; };
    const sample = await getSample(); if (!sample) return fallback();
    const prompt = "A student keeps PDFs in a study app with limited storage and reads them on screen (no printing). Decide whether this PDF is unnecessarily large and worth compressing. Compression re-encodes images as JPEG at screen resolution (about 1500 px on the long side) and keeps all text.\n" +
      "File: " + f.name + (it ? " (" + (it.kind === "slides" ? "lecture slides" : it.kind === "exslides" ? "exercise-class slides" : it.kind === "lecture" ? "lecture notes" : it.kind === "exercise" ? "an exercise sheet" : "a book") + ")" : "") + "\nFacts: " + JSON.stringify(st) + "\n" +
      "Return ONLY JSON: {\"tooBig\": true or false, \"verdict\": one short sentence for the student saying why, \"expectedMB\": your estimate of the size after compression}. A text-only PDF or one that is already light (under about 150 KB per page) is not too big.";
    try {
      const d = typeof sample.json === "function" ? await sample.json(prompt, { task: "sizeCheck", cache: false }) : JSON.parse(((await sample(prompt, { task: "sizeCheck", cache: false })).text || "").replace(/^[^{]*/, "").replace(/[^}]*$/, ""));
      if (typeof d.tooBig !== "boolean") throw 0;
      return { tooBig: d.tooBig, verdict: String(d.verdict || "").slice(0, 300), expectedMB: +d.expectedMB || null };
    } catch (e) { return fallback(); }
  }
  // Swap a stored file for its compressed version (in this browser and in the account)
  async function replaceStored(bookId, key, newBlob, before) {
    const b = books.find(x => x.id === bookId); if (!b) throw new Error("gone");
    const f = (b.files || []).find(x => x.key === key); if (!f) throw new Error("gone");
    const up = await uploadFile(newBlob, f.type || "application/pdf");
    if (!up.assetId && !up.parts && (f.assetId || (f.parts && f.parts.length))) throw new Error("upload");
    await idbPut("blob:" + key, newBlob);
    const nf = Object.assign({}, f, { assetId: up.assetId || null, parts: up.parts || null, size: newBlob.size, compressed: { from: before, at: Date.now() } });
    const fresh = books.find(x => x.id === bookId) || b;
    await libStore.save(Object.assign({}, fresh, { files: (fresh.files || []).map(x => x.key === key ? nf : x) }));
    const assets = await getAssets();
    if (assets) for (const id of [f.assetId].concat(f.parts || []).filter(Boolean)) { try { await assets.delete(aid(id)); } catch (e) {} }
    pageItemsCache.clear(); pageCache.clear();
    if (book && book.id === bookId) { book.files = (book.files || []).map(x => x.key === key ? nf : x); if (doc && doc.key === key) openDoc(nf, current); }
    return nf;
  }
  const fmtMB = n => (n / 1048576).toFixed(1) + " MB";
  // The "Check size" / "Compress" controls under a large PDF
  function sizeControls(f, it) {
    const box = document.createElement("div"); box.className = "sizebox";
    if (!isPdf(f)) return null;
    if (f.compressed) { box.textContent = "Compressed from " + fmtMB(f.compressed.from) + " to " + fmtMB(f.size) + "."; return box; }
    if ((f.size || 0) < 1.5 * 1048576) return null;
    const msg = document.createElement("span"); msg.className = "sizemsg";
    const chk = document.createElement("button"); chk.type = "button"; chk.className = "linkbtn"; chk.textContent = "Check size with Claude";
    const go = document.createElement("button"); go.type = "button"; go.className = "btn solid sm"; go.textContent = "Compress"; go.hidden = true;
    const anyway = document.createElement("button"); anyway.type = "button"; anyway.className = "linkbtn"; anyway.textContent = "Compress anyway"; anyway.hidden = true;
    chk.onclick = async () => {
      chk.disabled = true; msg.textContent = "Looking at the file…";
      const blob = await getFileBlob(f); if (!blob) { msg.textContent = "This file isn't on this device yet. Open it once, then check again."; chk.disabled = false; return; }
      const st = await pdfStats(blob);
      msg.textContent = "Asking Claude…";
      const v = await aiSizeVerdict(f, it, st);
      chk.hidden = true;
      msg.textContent = (v.tooBig ? "Too big. " : "Fine as it is. ") + v.verdict + (v.tooBig && v.expectedMB ? " Expected after compressing: about " + v.expectedMB + " MB." : "");
      go.hidden = !v.tooBig; anyway.hidden = v.tooBig;
    };
    const run = async () => {
      go.disabled = anyway.disabled = true;
      const blob = await getFileBlob(f); if (!blob) { msg.textContent = "This file isn't on this device yet. Open it once, then try again."; return; }
      try {
        const r = await compressPdf(blob, t => (msg.textContent = t));
        if (!r.changed) { msg.textContent = r.failed ? "Compressing didn't give a reliable result, so the original was kept." : "It can't be made meaningfully smaller, so the original was kept."; return; }
        msg.textContent = "Saving to your account…";
        await replaceStored(it.id, f.key, r.blob, r.before);
        msg.textContent = "Done: " + fmtMB(r.before) + " → " + fmtMB(r.after) + ".";
        go.hidden = anyway.hidden = true;
        renderLibrary();
      } catch (e) { msg.textContent = "Couldn't compress it this time. The original is unchanged."; go.disabled = anyway.disabled = false; }
    };
    go.onclick = run; anyway.onclick = run;
    box.append(chk, msg, go, anyway);
    return box;
  }
  // One-time pass over the whole library, requested from the chat
  let compressingAll = false;
  async function compressAll(onDone) {
    if (compressingAll) return; compressingAll = true;
    const banner = $("libSummary");
    const todo = [];
    for (const b of books) for (const f of b.files || []) if (isPdf(f) && !f.compressed && (f.size || 0) >= 1.5 * 1048576) todo.push([b, f]);
    let saved = 0, n = 0, skipped = 0;
    for (const [b, f] of todo) {
      n++;
      const say = t => { const m = "Compressing your files (" + n + " of " + todo.length + "): " + (f.role === "main" ? b.title : f.name) + " · " + t; if (!$("libView").hidden) banner.textContent = m; else toast(m, 4000); };
      try {
        say("downloading…");
        const blob = await getFileBlob(f); if (!blob) { skipped++; continue; }
        const r = await compressPdf(blob, say);
        if (!r.changed) continue;
        say("saving…");
        await replaceStored(b.id, f.key, r.blob, r.before);
        saved += r.before - r.after;
      } catch (e) { skipped++; }
    }
    compressingAll = false;
    const msg = todo.length ? "Compression finished: saved " + fmtMB(saved) + " across " + todo.length + (todo.length === 1 ? " file" : " files") + (skipped ? " (" + skipped + " couldn't be done on this device)" : "") + "." : "Your files are already small; nothing needed compressing.";
    if (!$("libView").hidden) toastLib(msg); else toast(msg, 6000);
    onDone && onDone(skipped === 0);
  }

  // ---------- Courses ----------
  function itemSort(a, b) {
    const na = a.number == null || a.number === "" ? 1e9 : +a.number, nb = b.number == null || b.number === "" ? 1e9 : +b.number;
    const ko = { slides: 0, exslides: 1, lecture: 2, exercise: 3, doc: 4 };
    return na - nb || ((ko[a.kind] ?? 2) - (ko[b.kind] ?? 2)) || (a.added || 0) - (b.added || 0);
  }
  // ---------- Schedule (WS 26/27 timetable, linked to the courses) ----------
  const SCHED = {
    term: "WS 26/27",
    courses: {
      dadl: { el: 49828, name: "Data Analysis & Deep Learning in Python", re: /deep learning|data analysis/i },
      fdm: { el: 49871, name: "Foundations of Data Management", re: /foundations of data management/i },
      dmkg: { el: 31835, name: "Data Modelling & Knowledge Generation", re: /datenmodellierung|data modelling|wissensgenerierung/i },
      num: { el: 49536, name: "Intro to Numerical Mathematics", re: /numerische mathematik|numerical mathematics/i },
      phy: { el: 49710, name: "General Physics I", re: /general physics/i },
      pm: { el: 48984, name: "Process Mining I", re: /process mining/i },
      ai: { el: 49039, name: "Applied AI", re: /applied artificial intelligence|applied ai/i },
      tcs: { el: 47914, name: "TCS1 Exercises", re: /theoretische informatik|theoretical computer science/i }
    },
    // day: 1 = Monday … 5 = Friday; s/e: start and end hour
    slots: [
      { c: "dadl", day: 2, s: 10, e: 12, what: "Lecture", room: "H 33 · INF" },
      { c: "num", day: 3, s: 10, e: 12, what: "Lecture (English)", room: "S 104 · FAN B", only: "9 Wednesdays only", dates: ["2026-10-14", "2026-10-28", "2026-11-11", "2026-11-25", "2026-12-09", "2026-12-23", "2027-01-20", "2027-01-27", "2027-02-03"] },
      { c: "fdm", day: 4, s: 10, e: 12, what: "Lecture", room: "H 34 · INF" },
      { c: "tcs", day: 1, s: 12, e: 14, what: "Exercise session", room: "H 33 · INF", only: "Every 2 weeks", dates: ["2026-10-19", "2026-11-02", "2026-11-16", "2026-11-30", "2026-12-14", "2027-01-11", "2027-01-25"] },
      { c: "phy", day: 3, s: 12, e: 14, what: "Lecture", room: "S 75 · NW II" },
      { c: "pm", day: 4, s: 12, e: 14, what: "Lecture", room: "S 40 · RW II" },
      { c: "dadl", day: 5, s: 12, e: 14, what: "Practical", room: "PC-Pool 2.01 · INF" },
      { c: "num", day: 1, s: 14, e: 16, what: "Lecture", room: "S 131 · NW III" },
      { c: "ai", day: 2, s: 14, e: 16, what: "Lecture", room: "S 62 · RW I" },
      { c: "phy", day: 3, s: 14, e: 16, what: "Practical", room: "S 75 · NW II" },
      { c: "pm", day: 4, s: 14, e: 16, what: "Practical", room: "S 40 · RW II" },
      { c: "dmkg", day: 5, s: 14, e: 16, what: "Lecture", room: "S 58 · RW I", only: "6 Fridays only", dates: ["2026-10-16", "2026-10-30", "2026-11-13", "2026-12-18", "2027-01-15", "2027-01-29"] },
      { c: "num", day: 1, s: 16, e: 18, what: "Practical", room: "S 73 · NW II" },
      { c: "dmkg", day: 1, s: 16, e: 18, what: "Lecture", room: "H 27 · GW II" },
      { c: "ai", day: 2, s: 16, e: 18, what: "Lecture", room: "S 62 · RW I" },
      { c: "fdm", day: 4, s: 16, e: 18, what: "Practical", room: "S 112 · INF" }
    ],
    notes: { num: "27 Jan is listed for both the German and English groups.", tcs: "Every two weeks from 2 Nov. No session on 28 Dec (winter break, 24 Dec–6 Jan); lectures end on 5 Feb. Send questions ahead of time so they can be prepared." },
    buildings: [["INF · Angewandte Informatik", "H 33, H 34, S 112, PC-Pool 2.01"], ["FAN B", "S 104"], ["NW II · Naturwissenschaften II", "S 73, S 75"], ["NW III · Naturwissenschaften III", "S 131"], ["RW I · Rechts- und Wirtschaftswiss. I", "S 58, S 62"], ["RW II · Rechts- und Wirtschaftswiss. II", "S 40"], ["GW II · Geisteswissenschaften II", "H 27"]]
  };
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const isoDay = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  function schedCourse(key) {
    const k = SCHED.courses[key]; if (!k) return null;
    return books.find(b => isCourse(b) && b.elearningId === k.el) || books.find(b => isCourse(b) && k.re.test(b.title || "")) || null;
  }
  const schedKeyOf = c => c ? Object.keys(SCHED.courses).find(k => schedCourse(k) && schedCourse(k).id === c.id) : null;
  const SCHED_COLORS = { dadl: "#c99a06", fdm: "#d9692b", dmkg: "#7a5bd1", num: "#3f9a3a", phy: "#3474d4", pm: "#cf4688", ai: "#17958f", tcs: "#6b7686" };
  const schedTone = key => SCHED_COLORS[key] || "#6b4f2a";
  // ---------- Changes from announcements (cancelled, moved, new room, extra sessions, exams) ----------
  let annItems = [], annStore = null;
  const annReady = makeStore("schedule", "tbr.schedann", items => {
    annItems = items.filter(a => a && Array.isArray(a.changes));
    if (!$("libView").hidden && (libSection === "schedule" || libSection === "courses" || libSection === "mycourses")) renderLibrary();
  }).then(s => (annStore = s));
  const allChanges = () => annItems.flatMap(a => a.changes.map(c => Object.assign({ ann: a.id }, c)));
  const inRange = (iso, c) => (!c.from || iso >= c.from) && (!c.to || iso <= c.to);
  const hh = h => (h % 1 ? Math.floor(h) + ":" + String(Math.round((h % 1) * 60)).padStart(2, "0") : String(h));
  const tspan = sl => hh(sl.s) + "–" + hh(sl.e);
  const dateOf = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
  // Every session on one day, with the announcements applied
  function occurrencesOn(d) {
    const iso = isoDay(d), ch = allChanges(), out = [];
    for (const sl0 of SCHED.slots) {
      const sl = Object.assign({}, sl0); let status = "", note = "";
      for (const c of ch.filter(c => c.type === "slot" && c.course === sl0.c && (c.day == null || +c.day === sl0.day) && (c.start == null || +c.start === sl0.s) && inRange(iso, c))) {
        if (c.newDay != null) sl.day = +c.newDay; if (c.newStart != null) sl.s = +c.newStart; if (c.newEnd != null) sl.e = +c.newEnd; if (c.room) sl.room = c.room; status = "changed"; note = c.note || "";
      }
      if (d.getDay() !== sl.day || (sl0.dates && !sl0.dates.includes(iso))) continue;
      const hit = c => c.course === sl0.c && (c.start == null || +c.start === sl0.s);
      const room = ch.filter(c => c.type === "room" && hit(c) && (c.date ? c.date === iso : inRange(iso, c))).pop();
      if (room) { sl.room = room.room; status = status || "room"; note = room.note || note; }
      const cancel = ch.find(c => c.type === "cancel" && hit(c) && c.date === iso);
      const moved = ch.find(c => c.type === "move" && hit(c) && c.date === iso);
      out.push({ sl, d, status: cancel ? "cancelled" : moved ? "moved" : status, note: (cancel || moved || {}).note || note, to: moved || null });
    }
    for (const c of ch.filter(c => (c.type === "extra" || c.type === "exam") && c.date === iso && SCHED.courses[c.course])) {
      out.push({ sl: { c: c.course, day: d.getDay(), s: +c.start || 8, e: +c.end || (+c.start || 8) + 2, what: c.what || (c.type === "exam" ? "Exam" : "Extra session"), room: c.room || "" }, d, status: c.type, note: c.note || "" });
    }
    for (const c of ch.filter(c => c.type === "move" && (c.newDate || c.date) === iso && SCHED.courses[c.course])) {
      const base = SCHED.slots.find(x => x.c === c.course && (c.start == null || x.s === +c.start)) || {};
      out.push({ sl: { c: c.course, day: d.getDay(), s: c.newStart != null ? +c.newStart : base.s, e: c.newEnd != null ? +c.newEnd : base.e, what: base.what || "Session", room: c.room || base.room || "" }, d, status: "movedin", note: c.note || "" });
    }
    return out.sort((a, b) => a.sl.s - b.sl.s);
  }
  const takesPlace = o => o.status !== "cancelled" && o.status !== "moved";
  // The next few classes from now (optionally for one course)
  function upcoming(n, key) {
    const out = [], now = new Date();
    for (let i = 0; i < 28 && out.length < n; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      for (const o of occurrencesOn(d)) {
        if (!takesPlace(o) || (key && o.sl.c !== key)) continue;
        const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(o.sl.e), (o.sl.e % 1) * 60), start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(o.sl.s), (o.sl.s % 1) * 60);
        if (end > now) out.push(Object.assign({}, o, { live: start <= now && now < end }));
        if (out.length >= n) break;
      }
    }
    return out;
  }
  function whenLabel(d) {
    const now = new Date(), t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()), diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - t0) / 864e5);
    if (diff === 0) return "Today"; if (diff === 1) return "Tomorrow";
    return DAYS[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + d.toLocaleString("en-GB", { month: "short" });
  }
  const nextLine = key => { if (!key) return ""; const u = upcoming(1, key)[0]; return u ? (u.live ? "Now · " : "Next: " + whenLabel(u.d) + " · ") + tspan(u.sl) + (u.sl.room ? " · " + u.sl.room : "") + (u.status && u.status !== "changed" ? " · " + ({ room: "new room", extra: "extra session", exam: "exam", movedin: "moved" }[u.status] || "") : "") : ""; };
  function openSchedCourse(key) {
    const c = schedCourse(key);
    if (!c) { toast("“" + SCHED.courses[key].name + "” isn't in your courses yet."); return; }
    openCourse = c.id; LS.set("tbr.openCourse", c.id); showLibSection("courses");
  }
  const STATUS_TAG = { cancelled: "Cancelled", room: "Room changed", changed: "Changed", extra: "Extra session", exam: "Exam", movedin: "Moved here" };
  function schedChip(o, off) {
    const sl = o.sl, k = SCHED.courses[sl.c], c = schedCourse(sl.c);
    const b = document.createElement("button"); b.type = "button"; b.className = "schip" + (o.status ? " st-" + o.status : "") + (off ? " off" : ""); b.style.setProperty("--tone", schedTone(sl.c));
    const t = document.createElement("b"); t.textContent = c ? c.title : k.name;
    const m = document.createElement("small"); m.textContent = sl.what + (sl.room ? " · " + sl.room : "");
    b.append(t, m);
    let tag = off ? "Not this week" : o.status === "moved" && o.to ? "Moved to " + whenLabel(dateOf(o.to.newDate || o.to.date)) + (o.to.newStart != null ? " " + hh(+o.to.newStart) + "–" + hh(+(o.to.newEnd != null ? o.to.newEnd : +o.to.newStart + (sl.e - sl.s))) : "") : STATUS_TAG[o.status] || (sl.only && !o.status ? sl.only : "");
    if (tag) { const tg = document.createElement("span"); tg.className = "stag"; tg.textContent = tag; b.appendChild(tg); }
    if (o.note) { const n = document.createElement("small"); n.className = "snote2"; n.textContent = o.note; b.appendChild(n); }
    b.title = (c ? "Open the course" : "Not in your courses yet") + " · " + (c ? c.title : k.name);
    b.onclick = () => openSchedCourse(sl.c);
    return b;
  }
  // ---------- Reading an announcement with Claude ----------
  let annDraft = null, annBusy = false;
  function describeChange(c) {
    const k = SCHED.courses[c.course], name = (schedCourse(c.course) || {}).title || (k ? k.name : c.course);
    const when = iso => { if (!iso) return ""; const d = dateOf(iso); return DAYS[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + d.toLocaleString("en-GB", { month: "short" }) + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""); };
    const tm = (s, e) => s != null ? " " + hh(+s) + (e != null ? "–" + hh(+e) : "") : "";
    switch (c.type) {
      case "cancel": return "Cancelled: " + name + " · " + when(c.date) + tm(c.start, c.end);
      case "move": return "Moved: " + name + " · " + when(c.date) + tm(c.start) + " → " + when(c.newDate || c.date) + tm(c.newStart, c.newEnd) + (c.room ? " · " + c.room : "");
      case "room": return "New room: " + name + (c.start != null ? tm(c.start) : "") + " → " + c.room + (c.date ? " · " + when(c.date) : c.from || c.to ? " · " + (c.from ? "from " + when(c.from) : "") + (c.to ? " until " + when(c.to) : "") : "");
      case "extra": return "Extra session: " + name + " · " + when(c.date) + tm(c.start, c.end) + (c.room ? " · " + c.room : "");
      case "exam": return "Exam: " + name + " · " + when(c.date) + tm(c.start, c.end) + (c.room ? " · " + c.room : "");
      case "slot": return "New weekly time: " + name + " · " + (c.day != null ? DAYS[+c.day] + "s" : "") + tm(c.start) + " → " + (c.newDay != null ? DAYS[+c.newDay] + "s" : "") + tm(c.newStart, c.newEnd) + (c.room ? " · " + c.room : "") + (c.from ? " · from " + when(c.from) : "");
      default: return name;
    }
  }
  function cleanChange(c) {
    if (!c || !SCHED.courses[c.course] || !["cancel", "move", "room", "extra", "exam", "slot"].includes(c.type)) return null;
    const iso = v => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null), num = v => (v === "" || v == null || isNaN(+v) ? null : +v);
    const o = { type: c.type, course: c.course };
    for (const k of ["date", "newDate", "from", "to"]) { const v = iso(c[k]); if (v) o[k] = v; }
    for (const k of ["start", "end", "newStart", "newEnd", "day", "newDay"]) { const v = num(c[k]); if (v != null) o[k] = v; }
    for (const k of ["room", "what", "note"]) if (c[k]) o[k] = String(c[k]).slice(0, 160);
    if ((o.type === "cancel" || o.type === "move" || o.type === "extra" || o.type === "exam") && !o.date) return null;
    if (o.type === "room" && !o.room) return null;
    return o;
  }
  async function readAnnouncement(input) {
    const sample = await getSample(); if (!sample) throw { code: "no_claude" };
    const now = new Date();
    const table = {
      courses: Object.fromEntries(Object.entries(SCHED.courses).map(([k, v]) => [k, (schedCourse(k) || {}).title || v.name])),
      weekly: SCHED.slots.map(sl => ({ course: sl.c, day: DAYS[sl.day], dayNumber: sl.day, start: sl.s, end: sl.e, what: sl.what, room: sl.room, onlyOn: sl.dates || undefined })),
      alreadyApplied: allChanges().map(describeChange)
    };
    const prompt = "You keep a university student's weekly timetable for the winter semester " + SCHED.term + " (October 2026 to March 2027). Today is " + DAYS[now.getDay()] + ", " + isoDay(now) + ".\n" +
      "THE TIMETABLE (JSON; course keys map to course names):\n" + JSON.stringify(table) + "\n\n" +
      "An announcement from a lecturer or the university follows" + (input.images && input.images.length ? " (attached as " + input.images.length + " image" + (input.images.length === 1 ? "" : "s") + (input.text ? ", plus its text below" : "") + ")" : "") + ". Work out exactly what it changes in this timetable. Only include changes the announcement clearly states; never guess. Match it to the right course key and, for a single session, to the right session (its date and its start hour as in the timetable). Dates are YYYY-MM-DD; a date without a year falls between October 2026 and March 2027. Hours are numbers (14 = 14:00, 14.5 = 14:30).\n" +
      "Change types:\n- cancel: one session does not take place (course, date, start).\n- move: one session moves (course, date, start → newDate, newStart, newEnd, room if given).\n- room: a different room (course, start if only one of its sessions, room; date for one day, or from/to for a period).\n- extra: an additional session (course, date, start, end, what, room).\n- exam: an exam or test (course, date, start, end, room, what).\n- slot: a permanent change of a weekly session (course, day and start of the old session as dayNumber 1=Mon … 5=Fri → newDay, newStart, newEnd, room, from = the first date it applies).\n" +
      "Add a short note when the announcement gives a reason or extra detail worth seeing in the timetable.\n" +
      "Return ONLY JSON: {\"title\": short title of the announcement, \"summary\": one or two sentences in English, \"changes\": [{\"type\", \"course\", \"date\", \"start\", \"end\", \"newDate\", \"newStart\", \"newEnd\", \"day\", \"newDay\", \"room\", \"from\", \"to\", \"what\", \"note\"} (leave out fields that don't apply)], \"unclear\": \"\" or what could not be matched to the timetable (for example a course that isn't in it)}." +
      (input.text ? "\n\nTHE ANNOUNCEMENT:\n\"\"\"\n" + input.text.slice(0, 60000) + "\n\"\"\"" : "");
    const r = await sample.json(prompt, Object.assign({ task: "timetable", cache: false }, STUDY_MODEL, input.images && input.images.length ? { images: input.images } : {}));
    const changes = ((r && r.changes) || []).map(cleanChange).filter(Boolean);
    return { title: String((r && r.title) || input.name || "Announcement").slice(0, 120), summary: String((r && r.summary) || "").slice(0, 600), unclear: String((r && r.unclear) || "").slice(0, 400), changes, name: input.name || "" };
  }
  async function announcementInput(file, text) {
    if (text) return { text, name: "Pasted text" };
    const name = file.name || "Announcement", type = file.type || "";
    const sample = await getSample(), N = sample ? Math.min(6, await imageSlots(sample)) : 0;
    if (/pdf/i.test(type) || /\.pdf$/i.test(name)) {
      const d = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      try {
        let t = ""; const images = [];
        for (let n = 1; n <= d.numPages; n++) { t += "\n[page " + n + "]\n" + await textOf(d, n); if (images.length < N) images.push(await pageJpeg(d, n)); }
        return { text: t.trim(), images, name };
      } finally { try { d.destroy(); } catch (e) {} }
    }
    if (/^image\//.test(type)) return { images: N ? [file] : [], name, text: "" };
    return { text: await file.text(), name };
  }
  async function runAnnouncement(file, text) {
    if (annBusy) return; annBusy = true; annDraft = { busy: true, status: "Claude is reading the announcement…" }; renderSchedule();
    try {
      const input = await announcementInput(file, text);
      if (!input.text && !(input.images && input.images.length)) throw { code: "empty" };
      const r = await readAnnouncement(input);
      annDraft = Object.assign(r, { pick: r.changes.map(() => true) });
    } catch (e) {
      annDraft = { error: e && e.code === "not_granted" ? "Claude wasn't given permission. Try again and allow it when prompted." : e && e.code === "rate_limited" ? "Too many requests just now. Wait a minute, then try again." : e && e.code === "no_claude" ? "Claude isn't available in this view." : e && e.code === "empty" ? "Nothing readable in that file." : "Couldn't read the announcement this time. Try again." };
    }
    annBusy = false; if (libSection === "schedule") renderSchedule();
  }
  async function applyDraft() {
    if (!annDraft || !annDraft.changes) return;
    const chosen = annDraft.changes.filter((c, i) => annDraft.pick[i]);
    const rec = { id: rid("an-"), title: annDraft.title, summary: annDraft.summary, name: annDraft.name, unclear: annDraft.unclear, added: Date.now(), changes: chosen };
    annDraft = null;
    await annReady;
    try { await annStore.save(rec); toast(chosen.length ? "Schedule updated: " + chosen.length + (chosen.length === 1 ? " change." : " changes.") : "Announcement saved.", 3500); } catch (e) { toast("Couldn't save the changes. Try again.", 4000); }
    renderSchedule();
  }
  function annSection() {
    const sec = document.createElement("section"); sec.className = "sann";
    const h = document.createElement("h2"); h.textContent = "Announcements"; sec.appendChild(h);
    const card = document.createElement("div"); card.className = "sanncard";
    const row = document.createElement("div"); row.className = "sannrow";
    const p0 = document.createElement("p"); p0.textContent = "Got an email or a notice about a cancelled lecture, a new room or an extra session? Give it to Claude: it reads it, finds what changes and updates your timetable after you check it.";
    const fileIn = document.createElement("input"); fileIn.type = "file"; fileIn.accept = "application/pdf,.pdf,image/*,.txt,.eml,.md,text/plain"; fileIn.hidden = true;
    fileIn.onchange = () => { const f = fileIn.files[0]; fileIn.value = ""; if (f) runAnnouncement(f, null); };
    const up = document.createElement("button"); up.type = "button"; up.className = "btn solid sm"; up.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Upload announcement'; up.onclick = () => fileIn.click(); up.disabled = annBusy;
    const pasteB = document.createElement("button"); pasteB.type = "button"; pasteB.className = "btn outline sm"; pasteB.textContent = "Paste text";
    const pasteBox = document.createElement("div"); pasteBox.className = "sannpaste"; pasteBox.hidden = true;
    const ta = document.createElement("textarea"); ta.className = "field"; ta.rows = 5; ta.placeholder = "Paste the announcement here, for example the email text.";
    const go = document.createElement("button"); go.type = "button"; go.className = "btn solid sm"; go.textContent = "Read with Claude"; go.onclick = () => { const t = ta.value.trim(); if (t) runAnnouncement(null, t); };
    pasteBox.append(ta, go); pasteB.onclick = () => { pasteBox.hidden = !pasteBox.hidden; if (!pasteBox.hidden) ta.focus(); };
    row.append(up, pasteB, fileIn);
    card.append(p0, row, pasteBox);
    if (annDraft) {
      const dv = document.createElement("div"); dv.className = "sanndraft";
      if (annDraft.busy) dv.innerHTML = '<p class="hint">' + esc(annDraft.status) + "</p>";
      else if (annDraft.error) { const e = document.createElement("p"); e.className = "status err"; e.textContent = annDraft.error; dv.appendChild(e); }
      else {
        const t = document.createElement("b"); t.textContent = annDraft.title; const s2 = document.createElement("p"); s2.textContent = annDraft.summary; dv.append(t, s2);
        if (!annDraft.changes.length) { const n = document.createElement("p"); n.className = "hint"; n.textContent = "Claude found nothing in it that changes your timetable."; dv.appendChild(n); }
        annDraft.changes.forEach((c, i) => {
          const lab = document.createElement("label"); lab.className = "sannchg"; const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = annDraft.pick[i]; cb.onchange = () => (annDraft.pick[i] = cb.checked);
          const sp = document.createElement("span"); sp.textContent = describeChange(c) + (c.note ? " — " + c.note : ""); lab.append(cb, sp); dv.appendChild(lab);
        });
        if (annDraft.unclear) { const u = document.createElement("p"); u.className = "snote"; u.textContent = "Not applied: " + annDraft.unclear; dv.appendChild(u); }
        const acts = document.createElement("div"); acts.className = "sannrow";
        const ap = document.createElement("button"); ap.type = "button"; ap.className = "btn solid sm"; ap.textContent = annDraft.changes.length ? "Apply to my schedule" : "Keep it in the list"; ap.onclick = applyDraft;
        const ds = document.createElement("button"); ds.type = "button"; ds.className = "btn outline sm"; ds.textContent = "Discard"; ds.onclick = () => { annDraft = null; renderSchedule(); };
        acts.append(ap, ds); dv.appendChild(acts);
      }
      card.appendChild(dv);
    }
    sec.appendChild(card);
    const list = annItems.slice().sort((a, b) => (b.added || 0) - (a.added || 0));
    if (list.length) {
      const ul = document.createElement("div"); ul.className = "sannlist";
      list.forEach(a => {
        const it = document.createElement("details"); it.className = "sannitem";
        const sm = document.createElement("summary");
        const t = document.createElement("b"); t.textContent = a.title;
        const meta = document.createElement("small"); meta.textContent = (a.changes.length ? a.changes.length + (a.changes.length === 1 ? " change" : " changes") : "no changes") + " · added " + (a.added ? new Date(a.added).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
        sm.append(t, meta); it.appendChild(sm);
        if (a.summary) { const p = document.createElement("p"); p.textContent = a.summary; it.appendChild(p); }
        if (a.changes.length) { const l2 = document.createElement("ul"); a.changes.forEach(c => { const li = document.createElement("li"); li.textContent = describeChange(c) + (c.note ? " — " + c.note : ""); l2.appendChild(li); }); it.appendChild(l2); }
        const rm = document.createElement("button"); rm.type = "button"; rm.className = "linkbtn"; rm.textContent = "Remove and undo its changes";
        let armed = false; rm.onclick = async () => { if (!armed) { armed = true; rm.textContent = "Tap again to remove"; setTimeout(() => { armed = false; rm.textContent = "Remove and undo its changes"; }, 4000); return; } await annReady; try { await annStore.remove(a.id); } catch (e) {} };
        it.appendChild(rm); ul.appendChild(it);
      });
      sec.appendChild(ul);
    }
    return sec;
  }
  // ---------- Study program (3-year plan + regulations) ----------
  const PROG = {
    title: "B.Sc. Data, Science and AI · Mathematics specialisation, ML track",
    plan: "https://claude.ai/artifact/KGr681P5ufzivfFhNuadWi",
    areas: { A: ["Math basics", "#3474d4"], B: ["CS basics", "#17958f"], C: ["Applications", "#c99a06"], D: ["Math specialisation", "#7a5bd1"], G: ["Free electives (G1)", "#cf4688"], H: ["Thesis", "#6b7686"], X: ["Extra (not in grade)", "#9a9a9a"] },
    sems: [
      { t: "Sem 1 · WS 25/26", st: "done", cr: 27, m: [["A1.1", "Foundations of Higher Mathematics", 14, 1, "A"], ["B1.1", "Introduction to Programming", 8, 1, "B"], ["C1.1", "Logic and Argumentation Theory", 5, 1, "C"], ["C1.2", "Introduction to Specialisations (part 1)", null, 0, "C"]] },
      { t: "Sem 2 · SS 26", st: "done", cr: 35, m: [["A1.2", "Mathematical Analysis", 9, 1, "A"], ["A1.3", "Linear Algebra", 5, 1, "A"], ["B1.3", "Theoretical Computer Science I", 8, 1, "B", /theoretische informatik|theoretical computer science/i], ["B1.4", "Algorithms and Data Structures", 5, 1, "B"], ["C1.2", "Introduction to Specialisations", 8, 0, "C"]] },
      { t: "Sem 3 · WS 26/27", st: "now", cr: 45, m: [["D1.1", "Introduction to Numerical Mathematics", 8, 2, "D", /numerical mathematics/i], ["B1.2", "Data Analysis and Deep Learning in Python", 5, 1, "B", /deep learning/i], ["E1.4 → G1", "Foundations of Data Management", 5, 2, "G", /foundations of data management/i], ["C2.1", "General Physics I", 5, 1, "C", /general physics/i], ["C2.5", "Process Mining I", 5, 1, "C", /process mining/i], ["C2.6 · extra", "Applied Artificial Intelligence", 12, 0, "X", /applied artificial intelligence/i, "Ask the lecturer: does the midterm project count if I take the exam in WS 27/28?"], ["G5.2 → G1", "Data Modelling and Knowledge Generation", 5, 2, "G", /datenmodellierung|data modelling/i]] },
      { t: "Sem 4 · SS 27", st: "", cr: 31, m: [["D1.2", "Probability Theory and Statistics", 10, 2, "D", /probability theory and statistics/i], ["D2.2", "Linear Optimization", 8, 2, "D"], ["B-AM2a → D2", "Einführung in die Höhere Analysis", 8, 2, "D", null, "German · closes the TUM Analysis 3 gap"], ["G5.3 → G1", "Causal Inference", 5, 2, "G"]] },
      { t: "Sem 5 · WS 27/28", st: "", cr: 25, m: [["B1.5", "Graph Processing and Machine Learning", 5, 1, "B"], ["D3.4", "Nonlinear Optimization", 10, 2, "D", null, "Every 2 years; expected WS 27/28"], ["F2.5 → G1", "Data Science Project", 5, 2, "G"], ["G4.1 → G1", "Data Analysis and Visualization", 5, 2, "G", null, "Check it runs in winter"]] },
      { t: "Sem 6 · SS 28", st: "", cr: 30, m: [["D3.7", "Foundations of Mathematical Data Science", 10, 2, "D", null, "Every 2 years (SS 28)"], ["D1.4", "Mathematical Seminar", 5, 2, "D"], ["H1", "Bachelor Thesis", 12, 3, "H"], ["H2", "Colloquium", 3, 3, "H"]] }
    ],
    tally: [["28/28", "A · Math basics"], ["31/31", "B · CS basics"], ["23/23", "C · Applications"], ["59/59", "D · Math specialisation"], ["25/24", "G1 · Free electives"], ["15/15", "H · Thesis"]],
    total: ["181/180", "required credits · +12 extra"],
    milestones: ["Before ≈ April 2027: declare the Mathematics specialisation (Physics I and Process Mining I passed)", "Feb 2028: everything TUM sees is graded (Sem 1–5 ≈ 163 credits)", "1 Mar 2028: TUM essay topics out · LMU portal opens", "31 May 2028: TUM application deadline for WS 28/29", "Sept 2028: thesis done, request the Bayreuth certificate", "≈ mid-Nov 2028: TUM enrolment deadline (certificate + tuition exemption)"]
  };
  const progItems = () => books.filter(b => b && b.program);
  function renderProgram() {
    const v = $("progView"); v.textContent = "";
    const bk = document.createElement("button"); bk.type = "button"; bk.className = "btn outline backbtn"; bk.innerHTML = '<svg class="i"><use href="#i-prev"/></svg>All courses'; bk.onclick = () => showLibSection("courses");
    v.appendChild(bk);
    const head = document.createElement("div"); head.className = "lib-title";
    head.innerHTML = '<div><h1>Study program</h1><p></p></div>';
    head.querySelector("p").textContent = PROG.title + " · tap a module to open its course";
    const links = document.createElement("div"); links.className = "plinks";
    const ed = document.createElement("a"); ed.className = "btn outline sm"; ed.href = PROG.plan; ed.target = "_blank"; ed.rel = "noopener"; ed.textContent = "Edit plan on canvas";
    links.appendChild(ed); head.appendChild(links); v.appendChild(head);
    // credit tally
    const ts = document.createElement("section");
    const th = document.createElement("h2"); th.textContent = "Credits"; ts.appendChild(th);
    const tl = document.createElement("div"); tl.className = "ptally";
    PROG.tally.concat([PROG.total]).forEach(([n, l], i, a) => { const sp = document.createElement("span"); if (i === a.length - 1) sp.className = "tot"; const b = document.createElement("b"); b.textContent = n; sp.append(b, document.createTextNode(l)); tl.appendChild(sp); });
    ts.appendChild(tl); v.appendChild(ts);
    // the 3-year plan
    const ps = document.createElement("section");
    const ph = document.createElement("h2"); ph.textContent = "3-year plan"; ps.appendChild(ph);
    const sc = document.createElement("div"); sc.className = "sscroll";
    const grid = document.createElement("div"); grid.className = "pgrid";
    PROG.sems.forEach(se => {
      const col = document.createElement("div"); col.className = "pcol";
      const hd = document.createElement("div"); hd.className = "phead" + (se.st === "now" ? " now" : "");
      const hb = document.createElement("b"); hb.textContent = se.t;
      const hs = document.createElement("small"); const l1 = document.createElement("span"); l1.textContent = se.st === "done" ? "Done ✓" : se.st === "now" ? "Now" : ""; const l2 = document.createElement("span"); l2.textContent = se.cr + " Cr"; hs.append(l1, l2);
      hd.append(hb, hs); col.appendChild(hd);
      se.m.forEach(([code, name, cr, w, area, re, note]) => {
        const course = re ? books.find(b => isCourse(b) && re.test(b.title || "")) : null;
        const ch = document.createElement(course ? "button" : "div"); ch.className = "schip" + (se.st === "done" ? " done" : "") + (area === "X" ? " extra" : "");
        if (course) { ch.type = "button"; ch.onclick = () => openCourseView(course); ch.title = "Open " + course.title; }
        ch.style.setProperty("--tone", PROG.areas[area][1]);
        const nb = document.createElement("b"); nb.textContent = name;
        const sm = document.createElement("small"); sm.textContent = code + " · " + (cr == null ? "part 1/2" : cr + " Cr") + " · ×" + w;
        ch.append(nb, sm);
        if (note) { const tg = document.createElement("span"); tg.className = "stag"; tg.textContent = note; ch.appendChild(tg); }
        col.appendChild(ch);
      });
      grid.appendChild(col);
    });
    sc.appendChild(grid); ps.appendChild(sc);
    const lg = document.createElement("p"); lg.className = "hint"; lg.textContent = "×1 ×2 ×3 = weight in the final grade (credits × weight). Colours: " + Object.values(PROG.areas).map(a => a[0]).join(" · ") + ".";
    ps.appendChild(lg); v.appendChild(ps);
    // milestones
    const ms = document.createElement("section");
    const mh = document.createElement("h2"); mh.textContent = "Milestones"; ms.appendChild(mh);
    const ol = document.createElement("ul"); ol.className = "pms"; PROG.milestones.forEach(t => { const li = document.createElement("li"); li.textContent = t; ol.appendChild(li); });
    ms.appendChild(ol); v.appendChild(ms);
    // documents
    const ds = document.createElement("section");
    const dh = document.createElement("h2"); dh.textContent = "Documents"; ds.appendChild(dh);
    const docs = progItems().sort((a, b) => (+a.number || 0) - (+b.number || 0));
    if (!docs.length) { const p0 = document.createElement("p"); p0.className = "hint"; p0.textContent = "No program documents yet."; ds.appendChild(p0); }
    const parts = Array.from(new Set(docs.map(d => d.part || "Documents")));
    parts.forEach(pt => {
      const g = document.createElement("div"); g.className = "pgrp";
      const h3 = document.createElement("h3"); h3.textContent = pt; g.appendChild(h3);
      const wrap = document.createElement("div"); wrap.className = "pdocs";
      docs.filter(d => (d.part || "Documents") === pt).forEach(d => {
        const bt = document.createElement("button"); bt.type = "button"; bt.className = "pdoc"; bt.onclick = () => openBook(d.id);
        const tb = document.createElement("b"); tb.textContent = d.title;
        const sm = document.createElement("small"); sm.textContent = [d.author, d.pages ? d.pages + (d.pages === 1 ? " page" : " pages") : "", d.year].filter(Boolean).join(" · ");
        bt.append(tb, sm);
        const f = mainFile(d), pg = f && (d.progress || {})[f.key];
        if (pg && d.pages) { const bar = document.createElement("span"); bar.className = "pbar"; const i = document.createElement("i"); i.style.width = Math.min(100, Math.round(pg / d.pages * 100)) + "%"; bar.appendChild(i); bt.appendChild(bar); }
        wrap.appendChild(bt);
      });
      g.appendChild(wrap); ds.appendChild(g);
    });
    v.appendChild(ds);
  }
  function renderSchedule() {
    const v = $("schedView"); v.textContent = "";
    const now = new Date(), wd = now.getDay();
    const bk = document.createElement("button"); bk.type = "button"; bk.className = "btn outline backbtn"; bk.innerHTML = '<svg class="i"><use href="#i-prev"/></svg>All courses'; bk.onclick = () => showLibSection("courses");
    v.appendChild(bk);
    const head = document.createElement("div"); head.className = "lib-title";
    head.innerHTML = '<div><h1>Schedule</h1><p>' + SCHED.term + ' · tap a class to open its course</p></div>';
    v.appendChild(head);
    // Up next
    const up = upcoming(4);
    const nx = document.createElement("section"); nx.className = "snext";
    const h = document.createElement("h2"); h.textContent = "Up next"; nx.appendChild(h);
    const row = document.createElement("div"); row.className = "snrow";
    up.forEach(u => {
      const b = schedChip(u, false); b.classList.add("big"); if (u.live) b.classList.add("live");
      const w = document.createElement("span"); w.className = "swhen"; w.textContent = (u.live ? "Now" : whenLabel(u.d)) + " · " + tspan(u.sl);
      b.prepend(w); row.appendChild(b);
    });
    if (!up.length) { const p0 = document.createElement("p"); p0.className = "hint"; p0.textContent = "No classes in the next four weeks."; row.appendChild(p0); }
    nx.appendChild(row); v.appendChild(nx);
    v.appendChild(annSection());
    // Week grid: this week, or next week once Friday's classes are over
    const after = wd === 0 || wd === 6 || (wd === 5 && now.getHours() >= 18);
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((wd + 6) % 7) + (after ? 7 : 0));
    const wk = document.createElement("section"); wk.className = "sweek";
    const h2 = document.createElement("h2"); h2.textContent = "Week of " + monday.getDate() + " " + monday.toLocaleString("en-GB", { month: "long" }); wk.appendChild(h2);
    const sc = document.createElement("div"); sc.className = "sscroll";
    const tb = document.createElement("table"); tb.className = "sgrid";
    const days = [1, 2, 3, 4, 5].map(i => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i - 1));
    const todayIso = isoDay(now);
    const occ = days.map(d => occurrencesOn(d));
    const rows = Array.from(new Set([10, 12, 14, 16].concat(occ.flat().map(o => Math.max(6, Math.floor(o.sl.s / 2) * 2))))).sort((a, b) => a - b);
    tb.innerHTML = "<thead><tr><th class='st'></th>" + days.map(d => "<th class='" + (isoDay(d) === todayIso ? "today" : "") + "'>" + DAYS[d.getDay()] + " <small>" + d.getDate() + "." + (d.getMonth() + 1) + ".</small></th>").join("") + "</tr></thead><tbody></tbody>";
    const body = tb.querySelector("tbody");
    for (const hr of rows) {
      const tr = document.createElement("tr");
      const th = document.createElement("th"); th.className = "st"; th.textContent = hr + "–" + (hr + 2); tr.appendChild(th);
      days.forEach((d, di) => {
        const td = document.createElement("td"); if (isoDay(d) === todayIso) td.className = "today";
        occ[di].filter(o => Math.max(6, Math.floor(o.sl.s / 2) * 2) === hr).forEach(o => td.appendChild(schedChip(o, false)));
        // sessions that only run on some dates: show them faded when they're not on this week
        SCHED.slots.filter(sl => sl.dates && !sl.tba && sl.day === d.getDay() && sl.s === hr && !sl.dates.includes(isoDay(d))).forEach(sl => td.appendChild(schedChip({ sl, d, status: "" }, true)));
        tr.appendChild(td);
      });
      body.appendChild(tr);
    }
    sc.appendChild(tb); wk.appendChild(sc); v.appendChild(wk);
    // Dated sessions + buildings
    const cols = document.createElement("div"); cols.className = "scols";
    const ch = allChanges();
    SCHED.slots.filter(sl => sl.dates).forEach(sl => {
      const p = document.createElement("section"); p.className = "spanel"; p.style.setProperty("--tone", schedTone(sl.c));
      const c = schedCourse(sl.c);
      const t = document.createElement("h3"); t.textContent = (c ? c.title : SCHED.courses[sl.c].name); p.appendChild(t);
      const sub = document.createElement("p"); sub.textContent = DAYS[sl.day] + "s " + sl.s + "–" + sl.e + " · " + sl.what + " · " + sl.room + (sl.only ? " · " + sl.only.toLowerCase() : ""); p.appendChild(sub);
      const ul = document.createElement("ul");
      sl.dates.forEach(ds => { const d = dateOf(ds); const li = document.createElement("li"); const cx = ch.find(x => (x.type === "cancel" || x.type === "move") && x.course === sl.c && x.date === ds && (x.start == null || +x.start === sl.s)); if (new Date(d.getFullYear(), d.getMonth(), d.getDate(), sl.e) < now || (cx && cx.type === "cancel")) li.className = "past"; li.textContent = DAYS[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + d.toLocaleString("en-GB", { month: "short" }) + " " + d.getFullYear() + (cx ? (cx.type === "cancel" ? " · cancelled" : " · moved") : ""); ul.appendChild(li); });
      p.appendChild(ul);
      if (SCHED.notes[sl.c]) { const n = document.createElement("p"); n.className = "snote"; n.textContent = SCHED.notes[sl.c]; p.appendChild(n); }
      cols.appendChild(p);
    });
    const bp = document.createElement("section"); bp.className = "spanel";
    bp.innerHTML = "<h3>Buildings</h3>";
    const ul = document.createElement("ul"); ul.className = "sbuild";
    SCHED.buildings.forEach(([a, b2]) => { const li = document.createElement("li"); const x = document.createElement("span"); x.textContent = a; const y = document.createElement("small"); y.textContent = b2; li.append(x, y); ul.appendChild(li); });
    bp.appendChild(ul); cols.appendChild(bp);
    v.appendChild(cols);
  }
  let openCourse = LS.get("tbr.openCourse", null);
  function setOpenCourse(id) { openCourse = id; LS.set("tbr.openCourse", id); libSearch.value = ""; renderLibrary(); document.querySelector(".lib").scrollTop = 0; }
  const SKIPW = /^(und|and|of|to|the|for|in|der|die|das|zur|zum|i|ii|iii|iv|\d+)$/i;
  const monogram = t => { const w = String(t || "").split(/[\s:\-–]+/).filter(x => x && !SKIPW.test(x)); const f = w[0] || String(t || "?"); return (f[0] + (w[1] ? w[1][0] : (f[1] || ""))).toUpperCase(); };
  function renderCourses() {
    const q = libSearch.value.trim().toLowerCase(), tabOrigin = libSection === "mycourses" ? "own" : "uni";
    const courses = books.filter(b => isCourse(b) && courseOrigin(b) === tabOrigin).sort((a, b) => (b.lastOpened || b.added || 0) - (a.lastOpened || a.added || 0));
    const ids = new Set(courses.map(c => c.id));
    const items = books.filter(b => isCourseItem(b) && !b.program && (ids.has(b.courseId) || (tabOrigin === "uni" && !courseOf(b))));
    // a course of the other tab can't be open here
    if (openCourse && openCourse !== "orphan" && !ids.has(openCourse)) { const oc = books.find(x => x.id === openCourse); if (oc) { showLibSection(courseOrigin(oc) === "own" ? "mycourses" : "courses"); return; } }
    if (openCourse === "orphan" && tabOrigin === "own") openCourse = null;
    const nS = items.filter(b => b.kind === "slides").length, nE = items.filter(b => b.kind === "exercise").length, nX = items.filter(b => b.kind === "exslides").length, nL = items.length - nS - nE - nX;
    $("libSummary").textContent = courses.length || items.length
      ? courses.length + (courses.length === 1 ? " course" : " courses") + " · " + countLine(items)
      : tabOrigin === "own" ? "Design a course of your own to begin." : "Add a course to begin.";
    shelves.textContent = "";
    if (!courses.length && !items.length && tabOrigin === "own") {
      const w = document.createElement("div"); w.className = "welcome";
      const h2 = document.createElement("h2"); h2.textContent = "Design your own course";
      const pp = document.createElement("p"); pp.className = "hint"; pp.textContent = "Pick a topic and add the PDFs, articles and notes you want to study. Every study tool works here too: Claude beside you, quizzes, notes, visuals, marks and definitions sheets.";
      const b = document.createElement("button"); b.className = "btn solid"; b.style.justifySelf = "start"; b.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Create my own course'; b.onclick = () => openCourseDialog(null, "own");
      w.append(h2, pp, b); shelves.appendChild(w); return;
    }
    if (!courses.length && !items.length) {
      const w = document.createElement("div"); w.className = "welcome";
      const h2 = document.createElement("h2"); h2.textContent = "Create your first course";
      const pp = document.createElement("p"); pp.className = "hint"; pp.textContent = "A course keeps its slides and lecture notes together, in lecture order. Read them with Claude beside you, mark what matters and build your vocabulary.";
      const b = document.createElement("button"); b.className = "btn solid"; b.style.justifySelf = "start"; b.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Create course'; b.onclick = () => openCourseDialog(null);
      w.append(h2, pp, b); shelves.appendChild(w); return;
    }
    const wrap = document.createElement("div"); wrap.className = "courses";
    const match = (b, c) => !q || [b.title, b.author, b.year, (b.themes || []).join(" "), c ? c.title + " " + (c.author || "") + " " + (c.year || "") : ""].join(" ").toLowerCase().includes(q);
    const block = (c) => {
      const mine = items.filter(b => c ? b.courseId === c.id : !courseOf(b)).sort(itemSort);
      const shown = mine.filter(b => match(b, c));
      if (q && !shown.length && !(c && (c.title + " " + (c.author || "")).toLowerCase().includes(q))) return null;
      let sec = document.createElement("section"); sec.className = "course" + (c ? "" : " orphan");
      const tone = c ? hashColor(c.title) : null;
      if (tone) sec.style.setProperty("--tone", tone);
      const head = document.createElement("div"); head.className = "course-head";
      const chip = document.createElement("span"); chip.className = "chip"; chip.setAttribute("aria-hidden", "true"); chip.textContent = c ? monogram(c.title) : "";
      const ttl = document.createElement("div"); ttl.className = "ttl";
      const h = document.createElement("h2"); h.textContent = c ? c.title : "Not in a course yet";
      const sub = document.createElement("div"); sub.className = "sub2";
      const nS2 = mine.filter(b => b.kind === "slides").length, nE2 = mine.filter(b => b.kind === "exercise").length, nX2 = mine.filter(b => b.kind === "exslides").length, nL2 = mine.length - nS2 - nE2 - nX2;
      sub.textContent = c ? [c.author, c.year, c.place, countLine(mine, ", ")].filter(Boolean).join(" · ") : "Open Details & materials on any of these to put it in a course.";
      ttl.append(h, sub);
      { const sk = c && schedKeyOf(c); const nl = sk && nextLine(sk); if (nl) { const nn = document.createElement("button"); nn.type = "button"; nn.className = "linkbtn cnext2"; nn.textContent = nl + " · see schedule"; nn.onclick = () => showLibSection("schedule"); ttl.appendChild(nn); } }
      const acts = document.createElement("div"); acts.className = "acts";
      if (c) {
        const a1 = document.createElement("button"); a1.className = "btn outline sm"; a1.type = "button"; a1.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add slides'; a1.onclick = () => openDialog(null, { kind: "slides", courseId: c.id });
        const a6 = document.createElement("button"); a6.className = "btn outline sm"; a6.type = "button"; a6.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add exercise slides'; a6.onclick = () => openDialog(null, { kind: "exslides", courseId: c.id });
        const a2 = document.createElement("button"); a2.className = "btn outline sm"; a2.type = "button"; a2.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add lecture notes'; a2.onclick = () => openDialog(null, { kind: "lecture", courseId: c.id });
        const a5 = document.createElement("button"); a5.className = "btn outline sm"; a5.type = "button"; a5.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add exercise sheet'; a5.onclick = () => openDialog(null, { kind: "exercise", courseId: c.id });
        const a3 = document.createElement("button"); a3.className = "linkbtn"; a3.type = "button"; a3.textContent = "Edit course"; a3.onclick = () => openCourseDialog(c);
        const a7 = document.createElement("button"); a7.className = "btn outline sm"; a7.type = "button"; a7.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add documents'; a7.onclick = () => pickCourseDocs(c);
        acts.append(addMenu(courseOrigin(c) === "own" ? [a7, a1, a2, a5, a6] : [a1, a6, a2, a5, a7]), a3);
        if (c.link && /^https:\/\//.test(c.link)) { const a4 = document.createElement("a"); a4.className = "linkbtn"; a4.href = c.link; a4.target = "_blank"; a4.rel = "noopener"; a4.textContent = "Open in eLearning"; acts.appendChild(a4); }
      }
      head.append(chip, ttl, acts);
      sec.appendChild(head);
      if (shown.length) {
        for (const [kd, label] of [["slides", "Slides"], ["exslides", "Exercise slides"], ["lecture", "Lecture notes"], ["exercise", "Exercise sheets"], ["doc", "Documents"]]) {
          let part = shown.filter(b => kd === "lecture" ? !["slides", "exslides", "exercise", "doc"].includes(b.kind) : b.kind === kd); if (!part.length) continue;
          const h3 = document.createElement("h3"); h3.className = "csub"; h3.textContent = label;
          const nn = document.createElement("small"); nn.textContent = part.length; h3.appendChild(nn);
          sec.append(h3);
          let into = sec, list = part;
          if (kd === "slides" && c) {
            const md = part.find(isMerged) || null;
            const singles = part.filter(b => !isMerged(b));
            if (md) {
              const inIds = new Set(md.merged.sources.map(x => x.id));
              const pending = singles.filter(b => !inIds.has(b.id)), inside = singles.filter(b => inIds.has(b.id));
              nn.textContent = md.merged.sources.length + pending.length;
              sec.append(mergedRow(md, tone, c.id, pending));
              if (pending.length) { const sh = document.createElement("div"); sh.className = "shelf"; pending.forEach(b => sh.appendChild(bookCard(b, tone))); sec.append(sh); }
              list = inside;
              if (inside.length) {
                const det = document.createElement("details"); det.className = "singles";
                const sm = document.createElement("summary"); sm.textContent = "Single lectures (" + inside.length + ") · each opens the merged deck at its first slide";
                det.appendChild(sm); sec.append(det); into = det;
                det.open = !!LS.get("tbr.singlesOpen:" + c.id, false); det.ontoggle = () => LS.set("tbr.singlesOpen:" + c.id, det.open);
              }
            } else if (singles.length >= 2) {
              const mb = document.createElement("button"); mb.type = "button"; mb.className = "btn outline sm"; mb.textContent = "Merge into one deck"; mb.title = "Put all slide decks of this course into one deck, with the topics on the page slider";
              mb.disabled = !!mergeState; mb.onclick = () => { mb.disabled = true; mergeCourse(c.id); };
              const st = document.createElement("span"); st.className = "mergestat"; st.id = "mergeStat-" + c.id; st.textContent = mergeState && mergeState.courseId === c.id ? mergeState.text : "";
              h3.append(mb, st);
            }
          }
          const sec0 = sec; sec = into; part = list;
          const parts = [...new Set(part.map(b => b.part || ""))];
          if (!part.length) {} else if (parts.length > 1 || parts[0]) {
            parts.sort((x, y) => (x === "" ? 1 : y === "" ? -1 : x.localeCompare(y, undefined, { numeric: true })));
            for (const pv of parts) {
              const its = part.filter(b => (b.part || "") === pv), pt = partTone(pv, tone);
              const h4 = document.createElement("h4"); h4.className = "csub-part"; h4.style.setProperty("--ptone", pt || "var(--muted)");
              h4.textContent = pv ? "Part " + pv : "Not in a part";
              const nn2 = document.createElement("small"); nn2.textContent = its.length + " " + (its.length === 1 ? label.replace(/s$/, "").toLowerCase() : label.toLowerCase()); h4.appendChild(nn2);
              const sh = document.createElement("div"); sh.className = "shelf";
              its.forEach(b => sh.appendChild(bookCard(b, pt)));
              sec.append(h4, sh);
            }
          } else {
            const sh = document.createElement("div"); sh.className = "shelf";
            part.forEach(b => sh.appendChild(bookCard(b, tone)));
            sec.append(sh);
          }
          sec = sec0;
        }
      } else {
        const e = document.createElement("p"); e.className = "empty-course"; e.textContent = "No slides or lecture notes yet. Use Add slides or Add lecture notes to start this course."; sec.appendChild(e);
      }
      return sec;
    };
    const hasOrphans = items.some(b => !courseOf(b));
    if (openCourse === "orphan" && !hasOrphans) openCourse = null;
    if (openCourse && openCourse !== "orphan" && !courses.some(c => c.id === openCourse)) openCourse = null;

    // An open course: its slides and lecture notes
    if (openCourse) {
      const c = openCourse === "orphan" ? null : courses.find(x => x.id === openCourse);
      const back = document.createElement("button"); back.type = "button"; back.className = "btn outline backbtn"; back.innerHTML = '<svg class="i"><use href="#i-prev"/></svg>All courses';
      back.onclick = () => setOpenCourse(null);
      const el = block(c) || (() => { const p = document.createElement("p"); p.className = "hint"; p.textContent = "Nothing in this course matches your search."; return p; })();
      wrap.append(back, el);
      shelves.appendChild(wrap); shelves.style.display = "grid"; shelves.style.gap = "34px";
      return;
    }

    // All courses, closed: click one to open it
    const grid = document.createElement("div"); grid.className = "ccards";
    const card = (c) => {
      const mine = items.filter(b => c ? b.courseId === c.id : !courseOf(b));
      if (q && !(c ? [c.title, c.author, c.year, c.place, (c.themes || []).join(" ")].join(" ") : "").toLowerCase().includes(q) && !mine.some(b => match(b, c))) return null;
      const counts = [["slides", "slide deck", "slide decks"], ["exslides", "exercise deck", "exercise decks"], ["lecture", "notes", "notes"], ["exercise", "sheet", "sheets"], ["doc", "doc", "docs"]]
        .map(([k, one, many]) => { const n = mine.filter(b => k === "lecture" ? !["slides", "exslides", "exercise", "doc"].includes(b.kind) : b.kind === k).length; return [n, n === 1 ? one : many]; })
        .filter(x => x[0]);
      const started = mine.filter(x => { const mf = mainFile(x); return mf && x.progress && x.progress[mf.key] > 1; }).length;
      const nl = c ? nextLine(schedKeyOf(c)) : "";
      const b = document.createElement("button"); b.type = "button"; b.className = "ccard2" + (c ? "" : " orphan");
      if (c) b.style.setProperty("--tone", hashColor(c.title));
      b.setAttribute("aria-label", "Open " + (c ? c.title : "items not in a course"));
      const label = c ? (courseOrigin(c) === "own" ? "My course" : "University of Bayreuth") : "Not in a course yet";
      const pct = mine.length ? Math.round(started / mine.length * 100) : 0;
      b.innerHTML =
        '<span class="cc-band"><span class="cc-mono" aria-hidden="true">' + esc(monogram(c ? c.title : "Loose items")) + '</span>' +
        '<span class="cc-lbl">' + esc(label) + '</span>' + (c && c.year ? '<span class="cc-term">' + esc(c.year) + '</span>' : '') + '</span>' +
        '<span class="cc-body"><span class="cc-t">' + esc(c ? c.title : "Loose slides and notes") + '</span>' +
        '<span class="cc-who">' + esc(c ? (c.author || "No lecturer set") : "Put them in a course from Details & materials") + '</span>' +
        '<span class="cc-next' + (nl ? (/^Now/.test(nl) ? " live" : "") : " none") + '"><svg class="i" aria-hidden="true"><use href="#i-cal"/></svg><span>' + esc(nl || (c && courseOrigin(c) === "own" ? "Self-paced" : "No upcoming session")) + '</span></span></span>' +
        '<span class="cc-foot"><span class="cc-chips">' + (counts.length ? counts.map(([n, l]) => '<span><b>' + n + '</b> ' + esc(l) + '</span>').join("") : '<span class="nomat">No material yet</span>') + '</span>' +
        '<span class="cc-prog"><span class="prog"><i style="width:' + pct + '%"></i></span><span>' + (mine.length ? started + ' of ' + mine.length + ' started' : 'Not started') + '</span></span></span>';
      b.onclick = () => setOpenCourse(c ? c.id : "orphan");
      return b;
    };
    courses.forEach(c => { const el = card(c); if (el) grid.appendChild(el); });
    if (tabOrigin === "uni" && hasOrphans) { const el = card(null); if (el) grid.appendChild(el); }
    if (tabOrigin === "own" && !q) {
      const e = document.createElement("button"); e.type = "button"; e.className = "ccard-new"; e.onclick = () => openCourseDialog(null, "own");
      e.innerHTML = '<b>+ Create my own course</b><span>A topic of your choice, with the PDFs, articles and notes you add.</span>';
      grid.appendChild(e);
    }
    if (!grid.children.length) { const p = document.createElement("p"); p.className = "hint"; p.textContent = "Nothing matches your search."; shelves.appendChild(p); return; }
    shelves.appendChild(grid);
    shelves.style.display = "grid"; shelves.style.gap = "40px";
  }

  // Several documents at once: each file becomes its own item of the course
  const docPicker = document.createElement("input"); docPicker.id = "docPicker"; docPicker.type = "file"; docPicker.multiple = true; docPicker.hidden = true;
  docPicker.accept = "application/pdf,.pdf,image/png,image/jpeg,image/webp,.md,text/markdown"; document.body.appendChild(docPicker);
  let docTarget = null;
  function pickCourseDocs(c) { docTarget = c; docPicker.value = ""; docPicker.click(); }
  docPicker.onchange = async () => {
    const fs = Array.from(docPicker.files || []).filter(f => fileType(f)); const c = docTarget; docPicker.value = "";
    if (!fs.length || !c) return;
    await libReady; let n = 0;
    for (const f of fs) {
      n++; const say = t => toast("Document " + n + " of " + fs.length + ": " + t, 6000);
      say("saving “" + f.name + "”…");
      try {
        const fr = await storeFile(f, "main", say);
        const pages = isPdf(fr) ? ((await firstPagesText(f, 0)).pages || 0) : 0;
        await libStore.save({ id: rid("b-"), kind: "doc", courseId: c.id, title: f.name.replace(/\.(pdf|png|jpe?g|webp|md)$/i, "").replace(/[_-]+/g, " ").trim(), author: "", year: "", number: null, themes: [], period: "", edition: "", files: [fr], pages, progress: {}, added: Date.now() + n });
      } catch (e) { toast("“" + f.name + "” couldn't be saved. Try again.", 5000); }
    }
    toast("Added " + fs.length + (fs.length === 1 ? " document" : " documents") + " to “" + c.title + "”.", 3500);
  };
  // Course dialog
  const cdlg = $("cdlg"); let cEditing = null, cRemoveArmed = false;
  let cFiles = []; // [{file, kind, number, title, date, topics}]
  function renderCFiles() {
    const el = $("cFileList"); el.textContent = "";
    cFiles.forEach((x, i) => {
      const r = document.createElement("div"); r.className = "cfile";
      const nm = document.createElement("div"); nm.className = "nm";
      const b = document.createElement("b"); b.textContent = x.title || x.file.name.replace(/\.pdf$/i, "");
      const sm = document.createElement("small"); sm.textContent = [x.file.name, fmtSize(x.file.size), x.date].filter(Boolean).join(" · ");
      nm.append(b, sm);
      const sel = document.createElement("select"); sel.setAttribute("aria-label", "Type of " + x.file.name);
      [["slides", "Slides"], ["exslides", "Exercise slides"], ["lecture", "Lecture notes"], ["exercise", "Exercise sheet"], ["doc", "Document"]].forEach(([v, l]) => { const o = document.createElement("option"); o.value = v; o.textContent = l; sel.appendChild(o); });
      sel.value = x.kind; sel.onchange = () => (x.kind = sel.value);
      const num = document.createElement("input"); num.type = "number"; num.min = "0"; num.max = "999"; num.setAttribute("aria-label", "Lecture number for " + x.file.name); num.title = "Lecture no.";
      num.value = x.number != null ? x.number : ""; num.oninput = () => (x.number = num.value === "" ? null : +num.value);
      const del = document.createElement("button"); del.type = "button"; del.className = "del"; del.textContent = "×"; del.setAttribute("aria-label", "Remove " + x.file.name);
      del.onclick = () => { cFiles.splice(i, 1); renderCFiles(); };
      r.append(nm, sel, num, del); el.appendChild(r);
    });
    $("cSuggest").hidden = !cFiles.length;
    $("cPickName").textContent = cFiles.length ? cFiles.length + (cFiles.length === 1 ? " file chosen. Add more or fill in with Claude." : " files chosen. Add more or fill in with Claude.") : "Claude reads them and fills in the course for you. They're added to the course too.";
  }
  $("cPick").onclick = () => $("cFiles").click();
  $("cFiles").onchange = () => {
    const fs = Array.from($("cFiles").files).filter(f => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name)); $("cFiles").value = "";
    fs.forEach(f => {
      const m = f.name.match(/(?:lecture|vorlesung|lec|week|woche|chapter|kapitel|ch|vl|v)[\s_-]*0*(\d{1,3})/i) || f.name.match(/(?:^|\D)0*(\d{1,2})(?:\D|$)/);
      cFiles.push({ file: f, kind: cOrigin === "own" && !/slide|folie|vorlesung|lecture|skript|script|übung|uebung|exercise|blatt|sheet/i.test(f.name) ? "doc" : /(übung|uebung|exercise|tutorial|tutorium|tut)[\s_-]*\w*[\s_-]*(folien|slides)|(folien|slides)[\s_-]*\w*[\s_-]*(übung|uebung|exercise|tutorial|tutorium)/i.test(f.name) ? "exslides" : /bla?tt|übung|uebung|exercise|sheet|homework|hausaufgabe|aufgabe|assignment|problem.?set|tutorial/i.test(f.name) ? "exercise" : /note|skript|script|mitschrift/i.test(f.name) ? "lecture" : "slides", number: m ? +m[1] : null, title: "", date: "", topics: [] });
    });
    renderCFiles();
    if (fs.length && !$("cTitle").value.trim() && !cEditing) suggestCourse();
  };
  async function suggestCourse() {
    if (!cFiles.length) return;
    const sample = await getSample();
    if (!sample) { $("cSuggestText").textContent = "Claude isn't available in this view. Fill in the details yourself."; return; }
    $("cSuggestBtn").disabled = true; $("cSuggestText").textContent = "Reading " + (cFiles.length === 1 ? "the file" : "the files") + "…";
    const use = cFiles.slice(0, 6);
    let blocks = "";
    const slots = await imageSlots(sample), imgs = [];
    for (let i = 0; i < use.length; i++) {
      const { text } = await firstPagesText(use[i].file, 6);
      blocks += "\n[FILE " + (i + 1) + "] name: " + use[i].file.name + "\n\"\"\"\n" + (text || "(no text could be extracted)").slice(0, 3500) + "\n\"\"\"\n";
    }
    const prompt =
      "A student is creating a course in their study library from lecture files. From the file names and the text of their first pages, read off the details. Use only what the files show or clearly imply; leave a field empty rather than guessing.\n" + blocks + "\n" +
      "Return ONLY a JSON object with keys:\n" +
      "\"title\" (the course name as written, in its original language), \"lecturer\" (name with titles as shown, or \"\"), \"semester\" (e.g. \"WS 2026/27\" if shown, or \"\"), \"place\" (university and/or department if shown, or \"\"), " +
      "\"topics\" (array of 3 to 6 short topics the course covers), " +
      "\"files\" (array with one object per file, in order: {\"kind\": \"slides\" (lecture slides), \"exslides\" (slides of an exercise class or tutorial, Übungsfolien), \"lecture\" (lecture notes / script), \"exercise\" (exercise sheet / Übungsblatt / homework) or \"doc\" (any other document: a reading, article, book chapter, handout), \"title\": the topic of that file, \"number\": lecture or chapter number as an integer or null, \"date\": date if shown or \"\", \"topics\": 2 to 4 short topics" + (imgs.length ? ", " + STYLE_ASK.replace("\"style\" (", "\"style\" (for this file, ") : "") + "})." + (imgs.length ? " Images of the first page of files 1 to " + imgs.length + " are attached, in order." : "");
    try {
      let d;
      const so = Object.assign({ task: "courseDetails", cache: false }, imgs.length ? { images: imgs } : {});
      if (typeof sample.json === "function") d = await sample.json(prompt, so);
      else { const r = await sample(prompt, so); const t = r.text || ""; d = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
      if (d.title) $("cTitle").value = String(d.title).slice(0, 160);
      if (d.lecturer) $("cLecturer").value = String(d.lecturer).slice(0, 120);
      if (d.semester) $("cTerm").value = String(d.semester).slice(0, 60);
      if (d.place) $("cPlace").value = String(d.place).slice(0, 120);
      if (Array.isArray(d.topics)) $("cTopics").value = d.topics.slice(0, 8).map(String).join(", ");
      if (Array.isArray(d.files)) d.files.forEach((m, i) => {
        const x = use[i]; if (!x || !m) return;
        if (["slides", "exslides", "lecture", "exercise", "doc"].includes(m.kind)) x.kind = m.kind;
        if (m.title) x.title = String(m.title).slice(0, 160);
        if (m.number != null && m.number !== "" && !isNaN(+m.number)) x.number = +m.number;
        if (m.date) x.date = String(m.date).slice(0, 60);
        if (Array.isArray(m.topics)) x.topics = m.topics.slice(0, 6).map(String);
        { const st = cleanStyle(m.style); if (st) x.style = st; }
      });
      renderCFiles();
      $("cSuggestText").textContent = "Filled in. Check the details and change anything you like.";
    } catch (e) {
      $("cSuggestText").textContent = e && e.code === "not_granted" ? "Claude wasn't given permission. Allow it when prompted, or fill in the details yourself." : "Couldn't fill in the details this time. Fill them in yourself or try again.";
    }
    $("cSuggestBtn").disabled = false;
  }
  $("cSuggestBtn").onclick = suggestCourse;
  let cOrigin = "uni";
  function setCOrigin(o) {
    cOrigin = o === "own" ? "own" : "uni";
    document.querySelectorAll("#cOrigin button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.o === cOrigin)));
    const own = cOrigin === "own";
    $("cLecturerLbl").textContent = own ? "Teacher, book or source (optional)" : "Lecturer";
    $("cTermLbl").textContent = own ? "When (optional)" : "Semester";
    $("cPlaceL").hidden = own;
    $("cFilesLbl").textContent = cEditing ? "Add files (optional)" : own ? "Start from your documents (optional)" : "Start from your slides or lecture notes (optional)";
  }
  document.querySelectorAll("#cOrigin button").forEach(b => (b.onclick = () => setCOrigin(b.dataset.o)));
  function openCourseDialog(c, origin) {
    cEditing = c; cRemoveArmed = false; cFiles = []; renderCFiles();
    $("cFilesLbl").textContent = c ? "Add slides or lecture notes (optional)" : "Start from your slides or lecture notes (optional)";
    $("cdlgTitle").textContent = c ? "Edit course" : "Create course";
    $("cSuggestText").textContent = "Claude can read these files and fill in the course.";
    $("cSave").textContent = c ? "Save" : "Create course";
    $("cRemove").hidden = !c; $("cRemove").textContent = "Delete course";
    $("cTitle").value = c ? c.title || "" : ""; $("cLecturer").value = c ? c.author || "" : "";
    $("cTerm").value = c ? c.year || "" : ""; $("cPlace").value = c ? c.place || "" : "";
    $("cTopics").value = c ? (c.themes || []).join(", ") : "";
    $("cStatus").textContent = "";
    setCOrigin(c ? courseOrigin(c) : origin || "uni");
    cdlg.hidden = false; setTimeout(() => $("cTitle").focus(), 30);
  }
  $("cCancel").onclick = () => (cdlg.hidden = true);
  cdlg.addEventListener("click", e => { if (e.target === cdlg) cdlg.hidden = true; });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !cdlg.hidden) cdlg.hidden = true; });
  $("courseForm").addEventListener("submit", async e => {
    e.preventDefault();
    const title = $("cTitle").value.trim(); if (!title) { $("cTitle").focus(); return; }
    await libReady;
    const rec = Object.assign({}, cEditing || { id: rid("c-"), added: Date.now(), files: [] }, {
      kind: "course", origin: cOrigin, title, author: $("cLecturer").value.trim(), year: $("cTerm").value.trim(), place: cOrigin === "own" ? "" : $("cPlace").value.trim(),
      themes: $("cTopics").value.split(",").map(x => x.trim()).filter(Boolean).slice(0, 12)
    });
    $("cSave").disabled = true;
    try {
      await libStore.save(rec);
      let n = 0;
      for (const x of cFiles) {
        $("cStatus").textContent = "Saving " + (++n) + " of " + cFiles.length + (x.file.size > 19 * 1048576 ? " (large file, saved in parts)…" : "…");
        const fr = await storeFile(x.file, "main", t => ($("cStatus").textContent = "File " + n + " of " + cFiles.length + ": " + t));
        const pages = (await firstPagesText(x.file, 0)).pages || 0;
        await libStore.save(Object.assign({
          id: rid("b-"), kind: x.kind, courseId: rec.id, title: x.title || x.file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim(),
          author: rec.author || "", year: x.date || "", number: x.number != null ? x.number : null, themes: x.topics || [],
          period: "", edition: "", files: [fr], pages, progress: {}, added: Date.now() + n
        }, x.style ? { coverStyle: x.style } : {}));
      }
      cdlg.hidden = true; cFiles = [];
      openCourse = rec.id; LS.set("tbr.openCourse", rec.id);
      { const want = rec.origin === "own" ? "mycourses" : "courses"; if (libSection !== want) showLibSection(want); else renderLibrary(); }
    }
    catch (er) { $("cStatus").textContent = "The course couldn't be saved completely. Try again."; }
    $("cSave").disabled = false;
  });
  $("cRemove").onclick = async () => {
    if (!cEditing) return;
    const n = books.filter(b => b.courseId === cEditing.id).length;
    if (!cRemoveArmed) { cRemoveArmed = true; $("cRemove").textContent = n ? "Click again: its " + n + " items stay, outside any course" : "Click again to delete"; return; }
    try { if (openCourse === cEditing.id) { openCourse = null; LS.set("tbr.openCourse", null); } await libStore.remove(cEditing.id); cdlg.hidden = true; renderLibrary(); } catch (e) { $("cStatus").textContent = "Couldn't delete the course. Try again."; }
  };

  // ---------- Book dialog ----------
  const dlg = $("dlg"), bookForm = $("bookForm"), dlgStatus = $("dlgStatus");
  PERIODS.forEach(p => { const o = document.createElement("option"); o.value = p; o.textContent = p; $("fPeriod").appendChild(o); });
  const noP = document.createElement("option"); noP.value = ""; noP.textContent = "Not set"; $("fPeriod").prepend(noP);
  let editing = null, newMain = null, newExtras = [], removedKeys = [], keptExtras = [], removeArmed = false, dlgKind = "book";

  function setDlgStatus(t, err) { dlgStatus.textContent = t || ""; dlgStatus.classList.toggle("err", !!err); }
  function fmtSize(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }

  function fillCourseSelect(sel) {
    const cs = books.filter(isCourse).sort((a, b) => a.title.localeCompare(b.title));
    $("fCourse").textContent = "";
    cs.forEach(c => { const o = document.createElement("option"); o.value = c.id; o.textContent = c.title + (c.year ? " (" + c.year + ")" : ""); $("fCourse").appendChild(o); });
    const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "No course"; $("fCourse").appendChild(o0);
    $("fCourse").value = sel && cs.some(c => c.id === sel) ? sel : (cs[0] ? cs[0].id : "");
  }
  function applyDialogKind() {
    const K = KINDS[dlgKind], ci = dlgKind !== "book";
    $("courseRow").hidden = !ci; $("rowPeriod").hidden = ci; $("rowEdition").hidden = ci; $("rowNum").hidden = !ci; $("rowPart").hidden = !ci;
    $("fAuthorLbl").textContent = ci ? "Lecturer" : K.author; $("fAuthor").placeholder = ci ? "" : K.authorPh;
    $("fYearLbl").textContent = ci ? "Date" : K.year; $("fYear").placeholder = ci ? "" : K.yearPh;
    $("fTitleLbl").textContent = ci ? "Title or topic" : "Title";
    $("fTitle").placeholder = "";
    $("fThemesLbl").textContent = ci ? "Topics" : "Themes";
    $("fThemes").placeholder = ci ? "" : "e.g. Political philosophy, Power, Renaissance Italy";
    $("fNum").placeholder = "";
    $("fThemesHint").textContent = ci ? "Separate topics with commas." : "Separate themes with commas. Books are grouped by these on your shelf.";
    $("fMainLbl").textContent = K.main;
    $("pickMain").textContent = editing ? "Replace PDF…" : "Choose PDF…";
    if (!editing) { $("dlgTitle").textContent = K.add; $("saveBook").textContent = ci ? K.add : "Add to shelf"; }
  }
  $("fKind").onchange = () => { dlgKind = $("fKind").value; applyDialogKind(); };
  $("fCourse").onchange = () => { const c = books.find(x => x.id === $("fCourse").value); if (c && !$("fAuthor").value.trim()) $("fAuthor").value = c.author || ""; };
  function openDialog(b, opts) {
    opts = opts || {};
    editing = b; newMain = null; newExtras = []; removedKeys = []; removeArmed = false;
    dlgKind = b ? kindOf(b) : (opts.kind || curKind);
    const K = KINDS[dlgKind];
    keptExtras = b ? (b.files || []).filter(f => f.role !== "main") : [];
    $("dlgTitle").textContent = b ? "Details" : K.add;
    $("dlgSub").textContent = b ? "Change the details, add materials such as summaries or graphs, or replace the PDF." : "Choose the PDF, plus any summaries or graphs that go with it. They're saved to your account so they open on any device.";
    $("saveBook").textContent = b ? "Save" : K.add;
    $("fAuthorLbl").textContent = K.author; $("fAuthor").placeholder = K.authorPh;
    $("fYearLbl").textContent = K.year; $("fYear").placeholder = K.yearPh;
    $("fMainLbl").textContent = K.main;
    $("removeBook").hidden = !b; $("removeBook").textContent = "Remove from library";
    $("fTitle").value = b ? b.title || "" : ""; $("fAuthor").value = b ? b.author || "" : "";
    $("fYear").value = b ? b.year || "" : ""; $("fPeriod").value = b ? b.period || "" : "";
    $("fThemes").value = b ? (b.themes || []).join(", ") : ""; $("fEdition").value = b ? b.edition || "" : "";
    $("fNum").value = b && b.number != null ? b.number : "";
    $("fPart").value = b && b.part ? b.part : "";
    $("rowTopics").hidden = !(b && isMerged(b)); $("fTopics").value = b && isMerged(b) ? topicsToText(b) : "";
    if (dlgKind !== "book") {
      $("fKind").value = dlgKind; fillCourseSelect(b ? b.courseId : opts.courseId);
      if (!b) { const c = books.find(x => x.id === $("fCourse").value); if (c) $("fAuthor").value = c.author || "";
        const n = books.filter(x => isCourseItem(x) && x.courseId === $("fCourse").value && x.kind === dlgKind).length; $("fNum").value = n + 1;
        $("fPart").value = lastPartOf($("fCourse").value, dlgKind); }
    }
    applyDialogKind();
    const mf = b && mainFile(b);
    $("mainName").textContent = mf ? mf.name + " (current)" : "No file chosen";
    $("pickMain").textContent = b ? "Replace PDF…" : "Choose PDF…";
    dlgStyle = b && b.coverStyle ? b.coverStyle : null;
    $("suggestBox").hidden = !(b && mf);
    if (b && mf) $("suggestText").textContent = "Claude can re-read the first pages to fill in the details.";
    renderExtraList(); setDlgStatus("");
    dlg.hidden = false;
    setTimeout(() => (b ? $("fTitle") : $("pickMain")).focus(), 30);
  }
  function closeDialog() { dlg.hidden = true; }
  $("cancelDlg").onclick = closeDialog;
  dlg.addEventListener("click", e => { if (e.target === dlg) closeDialog(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !dlg.hidden) closeDialog(); });

  function renderExtraList() {
    const el = $("extraList"); el.textContent = "";
    const rows = keptExtras.map(f => ({ f, kept: true })).concat(newExtras.map(f => ({ f, kept: false })));
    rows.forEach(({ f, kept }) => {
      const r = document.createElement("div"); r.className = "fitem";
      const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = f.name;
      const sm = document.createElement("small"); sm.textContent = (isPdf(f) ? "PDF" : "Image") + " · " + fmtSize(f.size || 0) + (kept ? "" : " · new");
      const x = document.createElement("button"); x.type = "button"; x.className = "del"; x.textContent = "×"; x.setAttribute("aria-label", "Remove " + f.name);
      x.onclick = () => { if (kept) { keptExtras = keptExtras.filter(k => k !== f); removedKeys.push(f.key); } else newExtras = newExtras.filter(k => k !== f); renderExtraList(); };
      r.append(nm, sm, x); el.appendChild(r);
    });
  }

  $("pickMain").onclick = () => $("mainFile").click();
  $("pickExtra").onclick = () => $("extraFile").click();
  $("mainFile").onchange = () => {
    const f = $("mainFile").files[0]; $("mainFile").value = "";
    if (!f) return;
    if (!/pdf/i.test(f.type) && !/\.pdf$/i.test(f.name)) { setDlgStatus("Choose a PDF file for the book itself. Images can go under companion files.", true); return; }
    if (f.size > 19 * 1048576) setDlgStatus("This is a large file (" + fmtSize(f.size) + "). It will be saved to your account in parts, which can take a little longer.");
    else setDlgStatus("");
    newMain = f; $("mainName").textContent = f.name + " · " + fmtSize(f.size) + ((/pdf/i.test(f.type) || /\.pdf$/i.test(f.name)) && f.size >= 1.5 * 1048576 ? " · will be compressed automatically when you add it" : "");
    if (!$("fTitle").value) $("fTitle").value = f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    $("suggestBox").hidden = false; $("suggestText").textContent = "Claude can read the first pages and fill in the title, author, period and themes.";
  };
  $("extraFile").onchange = () => {
    Array.from($("extraFile").files).forEach(f => { if (fileType(f)) newExtras.push(f); });
    $("extraFile").value = ""; renderExtraList();
  };

  // The first page as a picture, for Claude to read its look
  async function firstPageJpeg(blob) {
    try {
      if (/^image\//.test(blob.type || "")) return blob;
      const d = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      try { return await pageJpeg(d, 1); } finally { d.destroy(); }
    } catch (e) { return null; }
  }
  const STYLE_ASK = "\"style\" (how the FIRST PAGE looks, read from its image, so a library card can copy its design: {\"background\": main page background colour as #rrggbb, \"text\": colour of the title text as #rrggbb, \"accent\": the most prominent other colour (logo, bars, headings, lines) as #rrggbb, \"band\": \"top\", \"bottom\", \"left\" or \"none\" (a solid coloured strip or block along that edge), \"bandColor\": its colour as #rrggbb, \"font\": \"serif\", \"sans\", \"mono\" or \"script\" (the title's typeface), \"weight\": \"regular\" or \"bold\", \"upper\": true if the title is in capitals, \"align\": \"left\" or \"center\" (the title's alignment)})";
  const hexOk = v => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);
  function lumOf(hex) { const n = parseInt(hex.slice(1), 16), ch = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]; }
  function cleanStyle(st) {
    return null; // the first-page look is no longer used
    if (!st || typeof st !== "object") return null;
    const bg = hexOk(st.background); if (!bg) return null;
    let fg = hexOk(st.text) || (lumOf(bg) > 0.45 ? "#1f1e1c" : "#f7f3ea");
    const contrast = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    if (contrast(fg, bg) < 3) fg = lumOf(bg) > 0.45 ? "#1f1e1c" : "#f7f3ea";
    const out = { bg, fg, accent: hexOk(st.accent) || fg, band: ["top", "bottom", "left"].includes(st.band) ? st.band : "none", font: ["serif", "sans", "mono", "script"].includes(st.font) ? st.font : "sans", weight: st.weight === "bold" ? "bold" : "regular", upper: !!st.upper, align: st.align === "center" ? "center" : "left" };
    if (out.band !== "none") out.bandColor = hexOk(st.bandColor) || out.accent;
    if (out.band === "top" && contrast(fg, out.bandColor) < 2 && contrast(fg, bg) < 2) out.band = "none";
    return out;
  }
  async function firstPagesText(blob, maxPages) {
    try {
      const d = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      let out = "";
      for (let i = 1; i <= Math.min(maxPages, d.numPages) && out.length < 7000; i++) {
        const tc = await (await d.getPage(i)).getTextContent();
        out += "\n[page " + i + "]\n" + tc.items.map(x => x.str + (x.hasEOL ? "\n" : " ")).join("");
      }
      const pages = d.numPages; d.destroy();
      return { text: out.replace(/[ \t]+/g, " ").slice(0, 7000), pages };
    } catch (e) { return { text: "", pages: 0 }; }
  }

  let dlgStyle = null;
  $("suggestBtn").onclick = async () => {
    let f = newMain;
    if (!f && editing && mainFile(editing)) { const mf = mainFile(editing); const bl = await getFileBlob(mf); if (bl) f = new File([bl], mf.name, { type: mf.type || bl.type || "application/pdf" }); }
    if (!f) return;
    const sample = await getSample();
    if (!sample) { $("suggestText").textContent = "Claude isn't available in this view. Fill in the details yourself."; return; }
    $("suggestBtn").disabled = true; $("suggestText").textContent = "Reading the first pages…";
    const { text } = await firstPagesText(f, 12);
    let firstImg = null;
    const ci = dlgKind !== "book";
    const cName = ci ? ((books.find(x => x.id === $("fCourse").value) || {}).title || "") : "";
    const prompt = ci ?
      "A student is adding " + (dlgKind === "slides" ? "lecture slides" : dlgKind === "exslides" ? "slides of an exercise class" : dlgKind === "exercise" ? "an exercise sheet" : "lecture notes") + (cName ? " for the course \"" + cName + "\"" : "") + " to their study library. From the file name and the text of the first pages, read off the details.\n" +
      "File name: " + f.name + "\n\nFirst pages:\n\"\"\"\n" + (text || "(no text could be extracted)") + "\n\"\"\"\n\n" +
      "Return ONLY a JSON object with keys:\n" +
      "\"title\" (the topic of this lecture or deck, short, in the language of the slides; not the course name unless that is all there is), \"author\" (the lecturer's name as shown, or \"\"), \"year\" (the date of this lecture if shown, else the semester, else \"\"), " +
      "\"number\" (the lecture or chapter number as an integer if the file name or pages show it, else null), \"themes\" (array of 3 to 5 short topics covered)" + (firstImg ? ", " + STYLE_ASK + ". An image of the first page is attached." : ".")
      :
      "A reader is adding " + (dlgKind === "book" ? "a book" : dlgKind === "lecture" ? "a set of lecture notes" : dlgKind === "exercise" ? "an exercise sheet" : "a slide deck") + " to their personal reading library. From the file name and the OCR text of its first pages, identify it." + (dlgKind === "book" ? "" : " For \"author\", give the lecturer or presenter if shown, otherwise the course name; for \"year\", the date or semester if shown.") + "\n" +
      "File name: " + f.name + "\n\nFirst pages:\n\"\"\"\n" + (text || "(no text could be extracted)") + "\n\"\"\"\n\n" +
      "Return ONLY a JSON object with keys:\n" +
      "\"title\" (the work's usual English title), \"author\" (full name as usually written in English), \"year\" (when the work was written or first published, short, e.g. \"1513\" or \"c. 441 BC\"), " +
      "\"period\" (exactly one of: " + PERIODS.map(p => JSON.stringify(p)).join(", ") + "), " +
      "\"themes\" (array of 3 to 5 short themes a reader would group this book by, e.g. \"Political philosophy\", \"Power\", \"Greek tragedy\"), " +
      "\"edition\" (translator, publisher and year of this particular edition if the pages show it, else \"\")" + (firstImg ? ", " + STYLE_ASK + ". An image of the first page is attached." : ".");
    try {
      let d;
      const so = Object.assign({ task: "fileDetails", cache: false }, firstImg ? { images: [firstImg] } : {});
      if (typeof sample.json === "function") d = await sample.json(prompt, so);
      else { const r = await sample(prompt, so); const t = r.text || ""; d = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
      { const st = cleanStyle(d.style); if (st) dlgStyle = st; }
      if (d.title && (!editing || newMain)) $("fTitle").value = String(d.title).slice(0, 160);
      if (d.author) $("fAuthor").value = String(d.author).slice(0, 120);
      if (d.year) $("fYear").value = String(d.year).slice(0, 60);
      if (d.period && PERIODS.includes(d.period)) $("fPeriod").value = d.period;
      if (Array.isArray(d.themes)) $("fThemes").value = d.themes.slice(0, 6).map(String).join(", ");
      if (d.edition && !ci) $("fEdition").value = String(d.edition).slice(0, 160);
      if (ci && d.number != null && d.number !== "" && !isNaN(+d.number)) $("fNum").value = +d.number;
      $("suggestText").textContent = (editing && !newMain ? "Done." : "Filled in. Check the details and change anything you like.");
    } catch (e) {
      $("suggestText").textContent = e && e.code === "not_granted" ? "Claude wasn't given permission. Allow it when prompted, or fill in the details yourself." : "Couldn't fill in the details this time. Fill them in yourself or try again.";
    }
    $("suggestBtn").disabled = false;
  };

  // Every PDF over 1.5 MB is made smaller before it is saved (text and page count are checked; the original is kept if nothing is gained)
  async function storeFile(f, role, say) {
    const key = rid("f-");
    const type = fileType(f) || "application/pdf";
    let blob = f, compressed = null;
    if (type === "application/pdf" && (f.size || 0) >= 1.5 * 1048576) {
      try {
        say && say("Making “" + (f.name || "the file") + "” smaller…");
        const r = await compressPdf(f, t => say && say(t));
        if (r && r.changed && r.after < r.before * 0.9) { blob = r.blob; compressed = { from: f.size, at: Date.now(), auto: true }; toast("“" + (f.name || "File") + "” compressed: " + fmtMB(f.size) + " → " + fmtMB(blob.size), 4500); }
        else say && say("“" + (f.name || "The file") + "” is already as small as it can usefully be.");
      } catch (e) {}
    }
    await idbPut("blob:" + key, blob);
    const up = await uploadFile(blob, type);
    return Object.assign({ key, name: f.name, type, size: blob.size, role, assetId: null }, compressed ? { compressed } : {}, up);
  }

  bookForm.addEventListener("submit", async e => {
    e.preventDefault();
    const title = $("fTitle").value.trim();
    if (!editing && !newMain) { setDlgStatus("Choose the book's PDF first.", true); return; }
    if (!title) { setDlgStatus("Give the book a title.", true); $("fTitle").focus(); return; }
    await libReady;
    $("saveBook").disabled = true;
    try {
      const assets = await getAssets();
      const total = (newMain ? 1 : 0) + newExtras.length;
      let done = 0;
      const step = () => setDlgStatus(total ? (assets ? "Saving files to your account… " : "Saving files in this browser… ") + done + " of " + total : "Saving…");
      step();
      let files = editing ? (editing.files || []).filter(f => !removedKeys.includes(f.key)).map(f => Object.assign({}, f)) : [];
      let pages = editing ? editing.pages : 0;
      if (newMain) {
        const oldMain = files.find(f => f.role === "main");
        files = files.filter(f => f.role !== "main");
        const rec = await storeFile(newMain, "main", t => setDlgStatus(t)); done++; step();
        files.unshift(rec);
        pages = (await firstPagesText(newMain, 0)).pages || 0;
        if (oldMain) removedKeys.push(oldMain.key);
      }
      for (const f of newExtras) { files.push(await storeFile(f, "extra", t => setDlgStatus(t))); done++; step(); }
      const themes = $("fThemes").value.split(",").map(s => s.trim()).filter(Boolean).slice(0, 12);
      const base = editing ? Object.assign({}, editing) : { id: rid("b-"), added: Date.now(), progress: {} };
      const ci = dlgKind !== "book";
      const rec = Object.assign(base, { kind: dlgKind,
        title, author: $("fAuthor").value.trim(), year: $("fYear").value.trim(), period: ci ? "" : $("fPeriod").value,
        themes, edition: ci ? "" : $("fEdition").value.trim(), files, pages
      });
      delete rec.coverStyle;
      if (ci) { rec.courseId = $("fCourse").value || null; const nn = parseInt($("fNum").value, 10); rec.number = isNaN(nn) ? null : nn; const pt = normPart($("fPart").value); if (pt) rec.part = pt; else delete rec.part; }
      if (editing && isMerged(editing) && !$("rowTopics").hidden) { const tp = topicsFromText($("fTopics").value, pages || editing.pages || 1e6); rec.sections = tp.sections; rec.subsections = tp.subsections; }
      // delete the stored copies of files the reader removed
      if (removedKeys.length && editing) {
        const gone = (editing.files || []).filter(f => removedKeys.includes(f.key));
        for (const f of gone) await deleteStored(f, assets);
      }
      await libStore.save(rec);
      if (!assets && total) setDlgStatus("");
      closeDialog();
      if (book && book.id === rec.id) { book = rec; refreshBookChrome(); }
      renderLibrary();
      if (!editing) { const crs0 = rec.courseId && books.find(x => x.id === rec.courseId); const want = dlgKind === "book" ? "courses" : crs0 && courseOrigin(crs0) === "own" ? "mycourses" : "courses"; if (want !== libSection) showLibSection(want); toastLib("“" + rec.title + "” has been added."); }
      runImports();
    } catch (er) {
      setDlgStatus(er && er.code === "quota_exceeded" ? "Your library is full. Remove a book to add more." : "Something went wrong saving the book. Try again.", true);
    }
    $("saveBook").disabled = false;
  });

  $("removeBook").onclick = async () => {
    if (!editing) return;
    if (!removeArmed) { removeArmed = true; $("removeBook").textContent = "Click again to remove “" + editing.title + "”"; return; }
    const b = editing, assets = await getAssets();
    const keptKeys = isMerged(b) ? await unmergeBack(b) : new Set();
    for (const f of b.files || []) if (!keptKeys.has(f.key)) await deleteStored(f, assets);
    for (const m of marks.filter(m => m.bookId === b.id)) { try { await markStore.remove(m.id); } catch (e) {} }
    try { await libStore.remove(b.id); } catch (e) {}
    if (b.id === "theban") LS.set("tbr.migrated", true);
    closeDialog();
    if (book && book.id === b.id) { book = null; showView("lib"); }
    renderLibrary();
  };

  function toastLib(t) { $("libSummary").textContent = t; setTimeout(renderLibrary, 3000); }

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
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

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
    renderWords(); renderMarkList(); updateCounts();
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
      if ((m.bookId || "theban") !== (book && book.id) || (m.docKey || "theban-main") !== (doc && doc.key)) continue;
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
    for (const m of marks) { if ((m.bookId || "theban") !== (book && book.id) || (m.docKey || "theban-main") !== (doc && doc.key)) continue; if (!mk.has(m.page)) mk.set(m.page, m.color || "yellow"); }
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
    const nMarks = marks.filter(m => (m.docKey || "theban-main") === doc.key && (m.bookId || "theban") === book.id).length;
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
    if (p2) { try { if (p2.obs) p2.obs.disconnect(); if (p2.pdf) p2.pdf.destroy(); } catch (e) {} }
    p2 = null; p2Body.textContent = ""; try { renderP2Rail(); } catch (e) {} applySplitLayout(); relayout(true);
  }
  async function openSecond(bookId, key, page) {
    const b = books.find(x => x.id === bookId), f = b && (b.files || []).find(x => x.key === key);
    if (!f) return;
    if (p2) { try { if (p2.obs) p2.obs.disconnect(); if (p2.pdf) p2.pdf.destroy(); } catch (e) {} }
    const startAt = page || (book && book.id === bookId && book.progress && book.progress[key]) || (b.progress || {})[key] || 1;
    p2 = { bookId, key, pdf: null, pages: [], obs: null, w: 0, startAt };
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
    if (!isPdf(f)) { const im = document.createElement("img"); im.className = "p2img"; im.alt = docLabel(f); im.src = URL.createObjectURL(blob); p2Body.appendChild(im); return; }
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
      if ((m.bookId || "theban") !== mine.bookId || (m.docKey || "theban-main") !== mine.key || m.page !== pg.n) continue;
      const c = m.color || "yellow";
      const d = addHl((cm ? "cm " : "") + "c-" + c, m, null, (cm ? CCATS[c].label : CATS[c].label) + (m.note ? " · " + m.note : ""), null, pg.mk);
      if (cm) { const tg = document.createElement("span"); tg.className = "ctag"; tg.textContent = CCATS[c].short + (m.note ? " ✎" : ""); d.appendChild(tg); }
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
    const nMarks = marks.filter(m => (m.bookId || "theban") === p2.bookId && (m.docKey || "theban-main") === p2.key).length;
    const key = [p2.bookId, p2.key, N, fin ? fin.length : 0, secs.map(x => x.start + x.name).join("|"), tsubs.map(x => x.start + x.name).join("|"), gA, gB, nMarks].join("#");
    if (key !== p2OlKey) {
      p2OlKey = key; p2OlCur = 0;
      if (p2ThObs) p2ThObs.disconnect(); p2ThQ = [];
      list.textContent = "";
      const mk = new Map();
      for (const m of marks) { if ((m.bookId || "theban") !== p2.bookId || (m.docKey || "theban-main") !== p2.key) continue; if (!mk.has(m.page)) mk.set(m.page, m.color || "yellow"); }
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
    (marks || []).filter(m => (m.docKey || "theban-main") === doc.key && (m.bookId || "theban") === book.id && m.page).forEach(m => { const k = shown(m.page); if (!marked.has(k)) marked.set(k, new Set()); marked.get(k).add(m.color || "yellow"); });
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
  $("addBookBtn").onclick = () => (libSection === "courses" ? openCourseDialog(null, "uni") : libSection === "mycourses" ? openCourseDialog(null, "own") : openDialog(null));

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

  // ---------- Ask Claude ----------
  // One conversation per book, slide deck, lecture notes or sheet
  let chats = LS.get("tbr.chats", null);
  if (!chats || typeof chats !== "object") { chats = {}; let last = "none"; for (const m of (LS.get("tbr.chat", []) || [])) { if (m.role === "user") last = m.bookId || "none"; (chats[last] = chats[last] || []).push(m); } LS.set("tbr.chats", chats); }
  const chatPending = {}, chatBusy = new Set();
  const chatId = () => (book && book.id) || "none";
  let history = chats[chatId()] || [], busy = false;
  function esc(s) { return s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
  function inline(s) {
    return esc(s)
      .replace(/!\[([^\]]*)\]\((?:asset:|\/_blob\/)([A-Za-z0-9_-]{6,64})\)/g, (m0, a1, a2) => '<img class="mdimg" src="/_blob/' + aid(a2) + '" alt="' + a1 + '" loading="lazy">')
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, "$1<em>$2</em>").replace(/(^|\W)_(?!\s)(.+?)_(?=\W|$)/g, "$1<em>$2</em>");
  }
  function renderTex(tex, display) {
    try { if (window.katex) return window.katex.renderToString(tex, { output: "mathml", displayMode: display, throwOnError: false, strict: "ignore" }); } catch (e) {}
    return '<span class="mathraw">' + esc(tex) + "</span>";
  }
  function svgFigure(svg, caption) {
    svg = svg.trim();
    if (!/^<svg[\s>]/i.test(svg) || /<script|on\w+\s*=|<foreignObject|href\s*=\s*["']\s*(?:https?:|javascript:)/i.test(svg)) return '<pre class="mdcode"><code>' + esc(svg.slice(0, 2000)) + "</code></pre>";
    if (!/xmlns=/.test(svg)) svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    return '<figure class="mdfig"><img src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '" alt="' + esc(caption || "Diagram") + '"></figure>';
  }
  function md(text) {
    const maths = [], fences = [];
    text = String(text || "").replace(/```([\w-]*)[^\n]*\n([\s\S]*?)```/g, (m0, lang, body) => {
      fences.push(/svg/i.test(lang) || /^\s*<svg/i.test(body) ? svgFigure(body) : '<pre class="mdcode"><code>' + esc(body.replace(/\n$/, "")) + "</code></pre>");
      return "\n\u0002F" + (fences.length - 1) + "\u0002\n";
    });
    text = text
      .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (m0, a, b) => { maths.push(renderTex((a || b).trim(), true)); return "\u0001M" + (maths.length - 1) + "\u0001"; })
      .replace(/\\\(([\s\S]+?)\\\)/g, (m0, a) => { maths.push(renderTex(a.trim(), false)); return "\u0001M" + (maths.length - 1) + "\u0001"; })
      .replace(/(^|[^\\$\w])\$(?!\s)([^$\n]+?)(?<!\s)\$(?![\w$])/g, (m0, pre, a) => { maths.push(renderTex(a, false)); return pre + "\u0001M" + (maths.length - 1) + "\u0001"; });
    let out = mdBlocks(text);
    if (fences.length) out = out.replace(/(?:<p>)?\u0002F(\d+)\u0002(?:<\/p>)?/g, (m0, i) => fences[+i] || "");
    return maths.length ? out.replace(/\u0001M(\d+)\u0001/g, (m0, i) => maths[+i] || "") : out;
  }
  function mdBlocks(text) {
    const lines = text.replace(/\r/g, "").split("\n");
    let html = "", list = null, para = [], tbl = [], solLvl = 0;
    const cells = r => r.replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
    const flushT = () => {
      if (!tbl.length) return;
      const rows = tbl.filter(r => !/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(r));
      const hasHead = tbl.length > 1 && /^\|?\s*:?-{2,}/.test(tbl[1]);
      let h = '<table class="mdtable">';
      rows.forEach((r, i) => { const tag = hasHead && i === 0 ? "th" : "td"; h += "<tr>" + cells(r).map(c => "<" + tag + ">" + inline(c) + "</" + tag + ">").join("") + "</tr>"; });
      html += h + "</table>"; tbl = [];
    };
    const flushP = () => { if (para.length) { html += "<p>" + para.map(inline).join("<br>") + "</p>"; para = []; } };
    const flushL = () => { if (list) { html += "</" + list + ">"; list = null; } };
    for (const raw of lines) {
      const l = raw.trimEnd(); let m;
      if (!l.trim()) { flushT(); flushP(); flushL(); continue; }
      if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { flushP(); if (list !== "ul") { flushL(); html += "<ul>"; list = "ul"; } html += "<li>" + inline(m[1]) + "</li>"; continue; }
      if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { flushP(); if (list !== "ol") { flushL(); html += "<ol>"; list = "ol"; } html += "<li>" + inline(m[1]) + "</li>"; continue; }
      if ((m = l.match(/^\s*>\s?(.*)/))) { flushP(); flushL(); html += "<blockquote>" + inline(m[1]) + "</blockquote>"; continue; }
      if (/^\s*\|.*\|\s*$/.test(l)) { flushP(); flushL(); tbl.push(l.trim()); continue; }
      flushT();
      if ((m = l.match(/^\s*(#{1,6})\s+(.*)/))) { flushP(); flushL();
        if (solLvl && m[1].length <= solLvl) { html += "</div></details>"; solLvl = 0; }
        if (m[1].length >= 2 && /^(\*\*)?(solution|lösung|loesung|answer|antwort|musterlösung)/i.test(m[2].trim())) { html += '<details class="sol"><summary>' + inline(m[2]) + '</summary><div class="solbody">'; solLvl = m[1].length; continue; }
        html += m[1].length === 1 ? '<h1 class="mdt">' + inline(m[2]) + "</h1>" : '<h4 class="mdh">' + inline(m[2]) + "</h4>"; continue; }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { flushP(); flushL(); html += "<hr>"; continue; }
      if ((m = l.match(/^\s*!\[[^\]]*\]\((?:asset:|\/_blob\/)[A-Za-z0-9_-]{6,64}\)\s*$/))) { flushP(); flushL(); html += inline(l.trim()); continue; }
      flushL(); para.push(l);
    }
    flushT(); flushP(); flushL(); if (solLvl) html += "</div></details>"; return html;
  }
  function openConvo(open) { if (open) expandDock(false); convo.hidden = !open; convoToggle.hidden = open || history.length === 0; if (open) log.scrollTop = log.scrollHeight; }
  convoToggle.onclick = () => openConvo(true);
  $("convoMin").onclick = () => openConvo(false);

  // The ask box rests as a small round button you can drag anywhere; clicking it opens the full box
  const askFab = $("askFab"), dockEl = $("dock"), rdrEl = document.querySelector(".reader");
  let fabPos = LS.get("tbr.fabPos", null);
  function placeFab() {
    const W = rdrEl.clientWidth, H = rdrEl.clientHeight; if (!W || !H) return;
    const rail = rdrEl.classList.contains("has-bar") && !isPhone() ? (parseFloat(getComputedStyle(pagebar).width) || 0) : 0;
    let fx = fabPos && typeof fabPos.x === "number" ? fabPos.x : (rail + (W - rail) / 2) / W, fy = fabPos && typeof fabPos.y === "number" ? fabPos.y : (H - 44) / H;
    const x = Math.min(W - 56, Math.max(rail + 8, fx * W - 24)), y = Math.min(H - 56, Math.max(8, fy * H - 24));
    askFab.style.left = x + "px"; askFab.style.top = y + "px";
  }
  function collapseDock(focusFab) {
    if (!convo.hidden) openConvo(false);
    rdrEl.classList.add("dock-mini"); placeFab(); LS.set("tbr.dockMini", true);
    if (focusFab) askFab.focus();
  }
  function expandDock(focus) {
    if (!rdrEl.classList.contains("dock-mini")) { if (focus) qBox.focus(); return; }
    rdrEl.classList.remove("dock-mini"); LS.set("tbr.dockMini", false);
    if (focus) setTimeout(() => qBox.focus(), 0);
  }
  { let drag = null;
    askFab.addEventListener("pointerdown", e => { if (e.button) return; drag = { x: e.clientX, y: e.clientY, l: askFab.offsetLeft, t: askFab.offsetTop, moved: false }; askFab.setPointerCapture(e.pointerId); });
    askFab.addEventListener("pointermove", e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true; askFab.classList.add("dragging");
      const W = rdrEl.clientWidth, H = rdrEl.clientHeight;
      fabPos = { x: (drag.l + dx + 24) / W, y: (drag.t + dy + 24) / H }; placeFab();
    });
    const end = () => { if (!drag) return; const mv = drag.moved; drag = null; askFab.classList.remove("dragging"); if (mv) LS.set("tbr.fabPos", fabPos); else expandDock(true); };
    askFab.addEventListener("pointerup", end);
    askFab.addEventListener("pointercancel", () => { drag = null; askFab.classList.remove("dragging"); });
    askFab.addEventListener("click", e => { if (e.detail === 0) expandDock(true); });
    askFab.addEventListener("keydown", e => {
      const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k) return;
      e.preventDefault(); const W = rdrEl.clientWidth, H = rdrEl.clientHeight, st = e.shiftKey ? 80 : 20;
      fabPos = { x: (askFab.offsetLeft + 24 + k[0] * st) / W, y: (askFab.offsetTop + 24 + k[1] * st) / H }; placeFab(); LS.set("tbr.fabPos", fabPos);
    });
  }
  $("dockMin").onclick = () => collapseDock(true);
  qBox.addEventListener("keydown", e => { if (e.key === "Escape" && !qBox.value.trim()) { e.preventDefault(); openConvo(false); collapseDock(true); } });
  window.addEventListener("resize", placeFab);
  if (LS.get("tbr.dockMini", true)) { rdrEl.classList.add("dock-mini"); placeFab(); }
  qBox.addEventListener("focus", () => { if (history.length === 0) openConvo(true); });
  function addMsg(role, content, tagText) {
    hint.hidden = true; $("chips").hidden = true;
    const d = document.createElement("div"); d.className = "msg " + (role === "user" ? "user" : "bot");
    if (role === "user") { if (tagText) { const t = document.createElement("span"); t.className = "tag2"; t.textContent = tagText; d.appendChild(t); } d.appendChild(document.createTextNode(content)); }
    else d.innerHTML = md(content);
    log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }
  function addError(text) { const d = document.createElement("div"); d.className = "msg err"; d.textContent = text; log.appendChild(d); log.scrollTop = log.scrollHeight; }
  function renderChat() {
    const bid = chatId(); history = chats[bid] || [];
    log.querySelectorAll(".msg").forEach(m => m.remove());
    history.forEach(m => addMsg(m.role, m.content, m.tag || (m.page ? "p. " + m.page : "")));
    const pd = chatPending[bid];
    if (pd) { addMsg("user", pd.question, pd.tag); pd.el = addMsg("assistant", pd.text ? pd.text : "Thinking…"); if (!pd.text) pd.el.classList.add("pending"); }
    const none = !history.length && !pd; hint.hidden = !none; $("chips").hidden = !none;
    convoToggle.hidden = !convo.hidden || none;
    setBusy(chatBusy.has(bid));
    log.scrollTop = log.scrollHeight;
  }
  renderChat();
  function setBusy(b) { busy = b; sendB.disabled = b; document.querySelectorAll(".chip").forEach(c => c.disabled = b); }

  function bookLine(b0) {
    const bk = b0 || book;
    if (!bk) return "a book";
    const kn = kindOf(bk) === "book" ? "" : KINDS[kindOf(bk)].noun + " ";
    const crs = courseOf(bk);
    const cpart = isCourseItem(bk) && crs ? " (" + (bk.number != null && bk.number !== "" ? (bk.kind === "exercise" ? "sheet " : bk.kind === "exslides" ? "exercise class " : "lecture ") + bk.number + " of " : "") + "the course \"" + crs.title + "\"" + (crs.year ? ", " + crs.year : "") + ")" : "";
    return kn + "\"" + bk.title + "\"" + cpart + (bk.author ? " by " + bk.author : "") + (bk.year ? " (" + bk.year + ")" : "") + (bk.edition ? ", " + bk.edition : "");
  }
  async function pageImage() {
    try {
      if (doc && !isPdf(doc)) return await getFileBlob(doc);
      const cv = useScroll() ? ((spIndex.get(current) || {}).canvas || canvas) : canvas;
      return await new Promise(res => cv.toBlob(b => res(b), "image/jpeg", 0.85));
    } catch (e) { return null; }
  }

  async function ask(question, extra) {
    question = question.trim();
    if (!question || chatBusy.has(chatId())) return;
    const bid = chatId(), ab = book;
    openConvo(true);
    const sample = await getSample();
    if (!sample) { addError("Asking Claude isn't available in this view. Open this page on claude.ai while signed in."); return; }
    chatBusy.add(bid); setBusy(true);
    const n = current, s = sectionFor(n), pp = printed(n);
    const tag = book ? book.title + " · p. " + n : "";
    const pd = chatPending[bid] = { question, tag, text: "" };
    addMsg("user", question, tag);
    pd.el = addMsg("assistant", "Thinking…"); pd.el.classList.add("pending");
    const live = () => chatId() === bid && pd.el && pd.el.isConnected;

    let context = "", images = null;
    if (book && doc) {
      const isMain = doc.role === "main";
      context = "WHAT THEY ARE READING: " + bookLine(ab) + "." + (book.themes && book.themes.length ? " Themes: " + book.themes.join(", ") + "." : "") + "\n";
      if (!isMain) context += "Right now they are looking at one of their study materials for this book, \"" + doc.name + "\" (a summary, graph or guide), not the book itself.\n";
      if (!isMain && isMd(doc)) context += "\nTHE MATERIAL THEY ARE READING:\n\"\"\"\n" + mdText.replace(/!\[[^\]]*\]\([^)]*\)/g, "[graph]").slice(0, 14000) + "\n\"\"\"\n";
      if (book.id === "theban" && isMain) context += "The book prints the plays in this order: Antigone, Oedipus the King, Oedipus at Colonus. Layout (PDF pages): Introduction 19, Antigone 25-62, Oedipus the King 63-108, Oedipus at Colonus 109-158, Notes keyed to line numbers 159 onward.\n";
      context += "WHERE: " + (s ? s.name + ", " : "") + "page " + n + (pp ? " (printed page " + pp + ")" : "") + (numPages ? " of " + numPages : "") + ".\n";
      if (doc && isMd(doc)) { /* text already included */ }
      else if (pdf) {
        let pics = null;
        try {
          const slots = await imageSlots(sample), extraN = extra && extra.images ? extra.images.length : 0;
          if (slots >= 1 + extraN) {
            pics = [];
            if (n > 1 && slots >= 2 + extraN) { const pb = await pageJpeg(pdf, n - 1); if (pb) pics.push(pb); }
            const cb = await pageJpeg(pdf, n); if (cb) pics.push(cb);
          }
        } catch (e) { pics = null; }
        if (pics && pics.length) {
          images = pics;
          context += "\nThe pages themselves are attached as images: " + (pics.length > 1 ? "first the previous page (" + (n - 1) + "), then the current page (" + n + ")" : "the current page (" + n + ")") + ". Read them directly, including formulas, tables and figures.";
        } else {
          const [prevT, curT] = await Promise.all([pageText(n - 1), pageText(n)]);
          context += "\nPREVIOUS PAGE (" + (n - 1) + "), OCR text:\n\"\"\"\n" + (prevT || "(no text)") + "\n\"\"\"\n\nCURRENT PAGE (" + n + "), OCR text:\n\"\"\"\n" + (curT || "(no text layer on this page)") + "\n\"\"\"";
        }
      } else if (!(doc && isMd(doc))) images = true;
      if (images === true) {
        images = null;
        try { const lim = sample.limits ? await sample.limits() : null; if (lim && lim.images) { const b = await pageImage(); if (b) { images = [b]; context += "\nAn image of the current page is attached; read it directly."; } } } catch (e) { images = null; }
      }
    } else context = "No book is open.";
    if (extra && extra.images && extra.images.length) {
      try { const lim = sample.limits ? await sample.limits() : null; if (lim && lim.images) { images = extra.images.concat(Array.isArray(images) ? images : []).slice(0, Math.max(1, await imageSlots(sample))); context += "\nAttached first: an image of " + (extra.what || "what the student is asking about") + ". Read it directly, formulas included."; } } catch (e) {}
    }

    const spoil = noSpoil.checked && kindOf(book) === "book"
      ? "SPOILER RULE: The reader has not read past this page. Do not reveal or hint at anything that happens later in this book, even if it is famous. If a full answer would need later events, say so briefly and offer to explain once they've read further. For non-fiction, explaining ideas and background is fine."
      : "SPOILERS ALLOWED: The reader switched off spoiler protection.";
    const instructions = isCourseItem(book) ?
      "You are a tutor for the university course material " + bookLine(book) + ". You see the slide the student is on and the one before it, as images (or as OCR text with possible misread characters).\n" +
      "When you write mathematics, use LaTeX between $...$ for inline and $$...$$ for display formulas; it will be typeset.\n" +
      "Answer the student's latest question directly, in at most 120 words unless they ask for more. Lead with the core idea. For derivations or proofs, show the steps one per line and say why each is valid. Use the notation of the material. Reply in the language the student writes in.\n\n" + context
      :
      "You are a friendly, knowledgeable reading companion. You see the pages the reader is on as images (or, if images aren't available, as OCR text that may contain misread characters); handwritten margin notes may appear on scans.\n" +
      (isCourseItem(book) ? "This is course material. When you write mathematics, use LaTeX between $...$ for inline and $$...$$ for display formulas; it will be typeset.\n" : "") +
      "Answer the reader's latest question directly and clearly, like a good teacher sitting beside them. Usually 1-3 short paragraphs; use a short list only when it really helps. Quote at most a line or two. Explain names, places, customs and ideas when relevant. Reply in the same language the reader writes in.\n" +
      spoil + "\n\n" + context;
    const prior = (chats[bid] || []).slice(-10).map(m => ({ role: m.role, content: m.content }));
    const messages = prior.concat([{ role: "user", content: instructions + "\n\nREADER'S QUESTION:\n" + question }]);
    while (messages.length && messages[0].role !== "user") messages.shift();
    try {
      const opts = { ...CHAT_MODEL, task: "chat", cache: false, onText: ({ text }) => { if (text && text !== "Thinking...") { pd.text = text; if (live()) { pd.el.classList.remove("pending"); pd.el.innerHTML = md(text); log.scrollTop = log.scrollHeight; } } } };
      if (images) opts.images = images;
      const res = await sample(messages, opts);
      const answer = (res && res.text) || "";
      const arr = (chats[bid] || []).concat([{ role: "user", content: question, page: n, tag, bookId: bid }, { role: "assistant", content: answer || "(No answer came back. Try asking again.)" }]).slice(-40);
      chats[bid] = arr; LS.set("tbr.chats", chats);
      if (live()) { pd.el.classList.remove("pending"); pd.el.innerHTML = md(answer || "(No answer came back. Try asking again.)"); }
      delete chatPending[bid];
      if (chatId() === bid) history = arr;
    } catch (e) {
      delete chatPending[bid];
      if (live()) pd.el.remove();
      const code = e && e.code;
      if (chatId() !== bid) { /* the answer was for another item; nothing to show here */ }
      else if (code === "not_granted") addError("Claude wasn't given permission to answer from this page. Ask again and allow it when prompted.");
      else if (code === "rate_limited") addError("Too many questions in a short time. Wait a minute, then ask again.");
      else addError("Something went wrong getting an answer" + (e && e.message ? ": " + e.message : ".") + " Try again.");
    }
    chatBusy.delete(bid);
    if (chatId() === bid) { log.scrollTop = log.scrollHeight; setBusy(false); }
  }
  function autosize() { qBox.style.height = "auto"; qBox.style.height = Math.min(140, qBox.scrollHeight) + "px"; }
  form.addEventListener("submit", e => { e.preventDefault(); const v = qBox.value; qBox.value = ""; autosize(); ask(v); });
  qBox.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  qBox.addEventListener("input", autosize);
  document.querySelectorAll(".chip").forEach(c => c.addEventListener("click", () => ask(c.dataset.q)));
  $("clear").onclick = () => { const bid = chatId(); if (chatBusy.has(bid)) return; chats[bid] = []; LS.set("tbr.chats", chats); renderChat(); };
  noSpoil.checked = LS.get("tbr.noSpoil", true);
  noSpoil.onchange = () => LS.set("tbr.noSpoil", noSpoil.checked);

  // Conversation size: drag the top handle for height, the sides for width
  const grip = $("grip");
  let convoH = LS.get("tbr.convoH", 300), dockW = LS.get("tbr.dockW", 760);
  function setConvoH(h) { const max = Math.max(160, Math.round(stage.clientHeight * 0.8) - 110); convoH = Math.max(110, Math.min(max, Math.round(h))); document.documentElement.style.setProperty("--convo-h", convoH + "px"); }
  function setDockW(w) { dockW = Math.max(420, Math.min(1600, Math.round(w))); document.documentElement.style.setProperty("--dock-w", dockW + "px"); }
  setConvoH(convoH); setDockW(dockW);
  function dragWith(el, onMove, onEnd) {
    el.addEventListener("pointerdown", e => {
      e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add("drag"); document.body.classList.add("resizing");
      const start = { x: e.clientX, y: e.clientY };
      const move = ev => onMove(ev, start);
      const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); el.classList.remove("drag"); document.body.classList.remove("resizing"); onEnd && onEnd(); };
      el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    });
  }
  let h0 = 0, w0 = 0;
  grip.addEventListener("pointerdown", () => (h0 = convoH), true);
  dragWith(grip, (ev, s) => setConvoH(h0 + (s.y - ev.clientY)), () => LS.set("tbr.convoH", convoH));
  grip.addEventListener("keydown", e => { if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return; e.preventDefault(); setConvoH(convoH + (e.key === "ArrowUp" ? 40 : -40)); LS.set("tbr.convoH", convoH); });
  document.querySelectorAll(".edge").forEach(edge => {
    edge.addEventListener("pointerdown", () => (w0 = Math.min(dockW, $("dock").getBoundingClientRect().width)), true);
    dragWith(edge, (ev, s) => { const dx = ev.clientX - s.x; setDockW(w0 + (edge.dataset.edge === "r" ? dx : -dx) * 2); }, () => LS.set("tbr.dockW", dockW));
  });

  // ---------- Side panel ----------
  const wordsBtn = $("wordsBtn"), marksBtn = $("marksBtn"), resizer = $("resizer");
  const tabVocab = $("tabVocab"), tabMarks = $("tabMarks"), tabMat = $("tabMat"), vocabPanel = $("vocabPanel"), marksPanel = $("marksPanel"), matPanel = $("matPanel"), matBtn = $("matBtn");
  const studyPanel = $("studyPanel"), studyBtn = $("studyBtn");
  const STUDY_TABS = ["sprac", "squiz", "snotes", "svis", "sex"];
  const STUDY_TAB_EL = { squiz: $("tabSquiz"), snotes: $("tabSnotes"), svis: $("tabSvis"), sex: $("tabSex"), sprac: $("tabSprac") };
  const studyTabShown = k => !!book && isCourseItem(book) && (k === "sprac" ? (book.kind === "exercise" || book.kind === "exslides") : k === "sex" ? false : true);
  const defaultStudyTab = () => { if (book && book.kind === "exercise") return "sprac"; const t = LS.get("tbr.studyTab", "snotes"); return studyTabShown(t) ? t : "snotes"; };
  let sideTab = LS.get("tbr.tab", "vocab"); if (!["vocab", "marks", "mat"].concat(STUDY_TABS).includes(sideTab)) sideTab = "vocab";
  function setSideWidth(w) { const max = Math.max(300, Math.min(900, window.innerWidth - 360)); w = Math.max(280, Math.min(max, Math.round(w))); document.documentElement.style.setProperty("--side-w", w + "px"); return w; }
  let sideW = setSideWidth(LS.get("tbr.sideW", 380));
  // In study mode, Notes is one tab whose sub-row holds Notes, Quizzes, Marks and Visuals
  // In study mode the Notes tab shows your notes, with Quizzes, Marks and Visuals as options under it
  const NOTE_SUBS = ["squiz", "marks", "svis"], NOTE_GROUP = ["snotes"].concat(NOTE_SUBS);
  const noteSub = $("noteSub");
  const tabEl = k => (k === "marks" ? tabMarks : STUDY_TAB_EL[k]);
  function arrangeTabs(st) {
    const tabs = tabVocab.parentNode;
    if (st) NOTE_SUBS.forEach(k => noteSub.appendChild(tabEl(k)));
    else {
      tabs.insertBefore(STUDY_TAB_EL.squiz, STUDY_TAB_EL.snotes);
      tabs.insertBefore(tabMarks, tabMat); tabs.insertBefore(STUDY_TAB_EL.svis, STUDY_TAB_EL.sex);
      noteSub.hidden = true;
    }
  }
  function showTab(which) {
    sideTab = which;
    const isStudy = STUDY_TABS.includes(which);
    [["vocab", tabVocab, vocabPanel], ["marks", tabMarks, marksPanel], ["mat", tabMat, matPanel]].forEach(([k, t, p]) => {
      t.classList.toggle("on", k === which); t.setAttribute("aria-selected", String(k === which)); p.hidden = k !== which;
    });
    STUDY_TABS.forEach(k => { const t = STUDY_TAB_EL[k]; t.classList.toggle("on", k === which); t.setAttribute("aria-selected", String(k === which)); });
    { const inG = side.classList.contains("studymode") && NOTE_GROUP.includes(which);
      noteSub.hidden = !inG; STUDY_TAB_EL.snotes.classList.toggle("on", inG); STUDY_TAB_EL.snotes.setAttribute("aria-selected", String(inG)); }
    studyPanel.hidden = !isStudy;
    LS.set("tbr.tab", which); if (isStudy) LS.set("tbr.studyTab", which);
    syncSideButtons();
    if (which === "marks") renderMarkList();
    if (which === "mat") { const sec = $("genSec"); if (sec.parentNode !== $("matBody")) $("matBody").appendChild(sec); renderMaterials(); }
    if (isStudy) renderStudy();
  }
  // Books use Vocabulary · Marks · Materials; slides and lecture notes use Quizzes · Notes · Marks · Visuals · Examples
  function applyPanelMode() {
    const st = !!book && isCourseItem(book);
    if (st && sideW < 420 && !isPhone()) setSideWidth(Math.min(420, window.innerWidth - 360)); else if (!st) setSideWidth(sideW);
    tabVocab.hidden = false; tabMat.hidden = st; STUDY_TABS.forEach(k => (STUDY_TAB_EL[k].hidden = !studyTabShown(k)));
    wordsBtn.hidden = false; matBtn.hidden = st; studyBtn.hidden = !st;
    // course material calls the word list "Terms": you add one with the Term choice after drawing a box (blue means Unclear there)
    tabVocab.firstChild.nodeValue = st ? "Terms " : "Vocabulary "; wordsBtn.querySelector(".lbl").textContent = st ? "Terms" : "Vocabulary";
    $("vWord").placeholder = st ? "Type a term, or box it and choose Term…" : "Type a word, or mark it in blue…";
    $("vEmpty").textContent = st ? "Box a word on the slide and choose Term (or press 4), or type it above. You get its meaning in this course, the English or German equivalent and the Armenian term." : "Pick blue in the top bar and drag over a word on the page, or type it above. You'll get what it means in this book plus the Armenian translation, and the word stays highlighted in blue wherever it appears.";
    side.classList.toggle("studymode", st); arrangeTabs(st);
    side.setAttribute("aria-label", st ? "Study tools" : "Vocabulary, marks and materials");
    setColor(markColor);
    if (st && (sideTab === "mat" || (STUDY_TABS.includes(sideTab) && !studyTabShown(sideTab)) || (book.kind === "exercise" && side.dataset.forBook !== book.id))) { side.dataset.forBook = book.id; showTab(studyTabShown(LS.get("tbr.studyTab", "snotes")) && book.kind !== "exercise" ? LS.get("tbr.studyTab", "snotes") : defaultStudyTab()); }
    else if (!st && STUDY_TABS.includes(sideTab)) showTab("vocab");
    else showTab(sideTab);
  }
  function syncSideButtons() {
    const open = side.classList.contains("open");
    wordsBtn.setAttribute("aria-pressed", String(open && sideTab === "vocab"));
    marksBtn.setAttribute("aria-pressed", String(open && sideTab === "marks"));
    matBtn.setAttribute("aria-pressed", String(open && sideTab === "mat"));
    studyBtn.setAttribute("aria-pressed", String(open && STUDY_TABS.includes(sideTab)));
  }
  function openSide(open, tab) {
    if (tab) showTab(tab);
    side.classList.toggle("open", open); LS.set("tbr.sideOpen", open); syncSideButtons();
    try { syncMargin(); } catch (e) {}
    if (!isPhone() && !$("readView").hidden) render();
  }
  function toggleSide(tab) { const open = side.classList.contains("open"); if (open && sideTab === tab) openSide(false); else { openSide(true, tab); if (tab === "vocab" && !isPhone()) $("vWord").focus(); } }
  wordsBtn.onclick = () => toggleSide("vocab");
  marksBtn.onclick = () => toggleSide("marks");
  matBtn.onclick = () => toggleSide("mat");
  studyBtn.onclick = () => { const open = side.classList.contains("open"); if (open && STUDY_TABS.includes(sideTab)) openSide(false); else openSide(true, STUDY_TABS.includes(sideTab) && studyTabShown(sideTab) ? sideTab : defaultStudyTab()); };
  STUDY_TABS.forEach(k => (STUDY_TAB_EL[k].onclick = () => showTab(k)));
  tabVocab.onclick = () => showTab("vocab"); tabMarks.onclick = () => showTab("marks"); tabMat.onclick = () => showTab("mat");
  $("widenSide").onclick = () => {
    const wide = Math.min(900, window.innerWidth - 360);
    sideW = setSideWidth(sideW < wide - 40 ? wide : 380); LS.set("tbr.sideW", sideW); render();
  };
  $("closeSide").onclick = () => openSide(false);
  dragWith(resizer, ev => { sideW = setSideWidth(window.innerWidth - ev.clientX); }, () => { LS.set("tbr.sideW", sideW); render(); });
  resizer.addEventListener("keydown", e => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault(); sideW = setSideWidth(sideW + (e.key === "ArrowLeft" ? 40 : -40)); LS.set("tbr.sideW", sideW); render(); });

  function updateCounts() {
    const bid = book ? book.id : null;
    const nv = words.filter(w => (w.bookId || "theban") === bid).length;
    const nm = marks.filter(m => (m.bookId || "theban") === bid).length;
    const nn = book ? Math.max(0, (book.files || []).length - 1) : 0;
    $("vCountBtn").textContent = nv; $("mCountBtn").textContent = nm; $("matCountBtn").textContent = nn;
    $("vCount").textContent = nv ? "(" + nv + ")" : ""; $("mCount").textContent = nm ? "(" + nm + ")" : ""; $("matCount").textContent = nn ? "(" + nn + ")" : "";
    if (book && isCourseItem(book) && typeof STYPES !== "undefined") {
      let tot = 0;
      STUDY_TABS.forEach(k => { const c = (book.files || []).filter(f => f.role !== "main" && STYPES[k].match(f)).length; tot += c; $(k + "Count").textContent = c ? "(" + c + ")" : ""; });
      $("stCountBtn").textContent = tot;
    }
  }

  // ---------- Vocabulary ----------
  const vForm = $("vForm"), vWord = $("vWord"), vBody = $("vBody"), vEmpty = $("vEmpty"), vStatus = $("vStatus"), vFilter = $("vFilter"), vShow = $("vShow");
  let words = [], store = null;
  const loadingRows = new Set();
  const setStatus = (t, err) => { vStatus.textContent = t || ""; vStatus.classList.toggle("err", !!err); };
  vShow.checked = LS.get("tbr.vShow", true);
  vShow.onchange = () => { LS.set("tbr.vShow", vShow.checked); renderMarks(); };
  vFilter.addEventListener("input", renderWords);

  function slug(w) {
    const s = w.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
    return s ? "w-" + s : rid("w-");
  }
  function renderWords() {
    const f = vFilter.value.trim().toLowerCase(), bid = book ? book.id : null, all = false;
    const list = words.filter(w => all || (w.bookId || "theban") === bid)
      .filter(w => !f || [w.word, w.meaning, w.armenian, w.armenianAlt].join(" ").toLowerCase().includes(f))
      .sort((a, b) => (b.added || 0) - (a.added || 0));
    vBody.textContent = "";
    loadingRows.forEach(word => {
      const tr = document.createElement("tr"); tr.className = "loading";
      const td1 = document.createElement("td"); td1.className = "w"; td1.textContent = word;
      const td2 = document.createElement("td"); td2.colSpan = 3; td2.textContent = "Looking it up…";
      tr.append(td1, td2); vBody.appendChild(tr);
    });
    for (const w of list) {
      const tr = document.createElement("tr"); tr.dataset.id = w.id;
      const t1 = document.createElement("td"); t1.className = "w";
      const mk = document.createElement("span"); mk.className = "mk"; t1.appendChild(mk);
      t1.appendChild(document.createTextNode(w.word));
      if (w.pos) { const s = document.createElement("span"); s.className = "pos"; s.textContent = w.pos; t1.appendChild(s); }
      try { t1.appendChild(levelDots(w)); } catch (e) {}
      if (w.page) {
        const b = document.createElement("button"); b.className = "pg"; b.type = "button";
        b.textContent = "p. " + w.page + (all && w.bookTitle ? " · " + w.bookTitle : w.section ? " · " + w.section : "");
        b.title = "Go to this page"; b.onclick = () => goTo(w.bookId || "theban", w.docKey || "theban-main", w.page);
        t1.appendChild(b);
      }
      const t2 = document.createElement("td"); t2.className = "m"; t2.textContent = w.meaning || "";
      if (w.context) { const s = document.createElement("span"); s.className = "ctx"; s.textContent = w.context; t2.appendChild(s); }
      const t3 = document.createElement("td"); t3.className = "hy"; t3.lang = "hy"; t3.textContent = w.armenian || "";
      if (w.armenianAlt) { const s = document.createElement("span"); s.className = "alt"; s.textContent = w.armenianAlt; t3.appendChild(s); }
      const t4 = document.createElement("td");
      const del = document.createElement("button"); del.className = "del"; del.type = "button"; del.textContent = "×";
      del.setAttribute("aria-label", "Remove " + w.word);
      del.onclick = async () => { try { await store.remove(w.id); } catch (e) { setStatus("That word couldn't be removed. Try again.", true); } };
      t4.appendChild(del);
      tr.append(t1, t2, t3, t4); vBody.appendChild(tr);
    }
    vEmpty.hidden = list.length > 0 || loadingRows.size > 0;
    updateCounts();
  }

  const storeReady = makeStore("vocab", "tbr.vocab", items => { words = items; renderWords(); renderMarks(); renderAllWords(); try { syncReviewButtons(); refreshHome(); } catch (e) {} },
    () => setStatus("Your saved words couldn't be loaded right now. New words are kept in this browser.", true)).then(s => (store = s));

  function flashWord(id) {
    openSide(true, "vocab"); vFilter.value = ""; renderWords();
    const tr = vBody.querySelector('tr[data-id="' + id + '"]');
    if (tr) { tr.scrollIntoView({ block: "nearest" }); tr.classList.add("flash"); setTimeout(() => tr.classList.remove("flash"), 1500); }
  }

  async function lookUp(raw, box, pageOverride) {
    const word = raw.trim().replace(/\s+/g, " ").replace(/^[\s"'“”‘’.,;:!?()\[\]—–-]+|[\s"'“”‘’.,;:!?()\[\]—–-]+$/g, "");
    if (!word && !box) return;
    if (word.length > 60) { setStatus("Type a single word or a short phrase.", true); toast("That's too long for Vocabulary. Use yellow or pink for passages."); return; }
    const sample = await getSample();
    if (!sample) { setStatus("Looking up words isn't available in this view. Open this page on claude.ai while signed in.", true); toast("Looking up words isn't available in this view."); return; }
    await storeReady;
    const lw = word || "marked word";
    setStatus(""); loadingRows.add(lw); renderWords();
    if (box) toast("Looking up “" + word + "”…", 8000);
    const n = pageOverride || current;
    let pageCtx = "", vimgs = null;
    if (pdf) {
      try {
        const slots = await imageSlots(sample);
        if (slots) {
          vimgs = [];
          if (box && slots >= 2) { const sn = await snapOf(Object.assign({}, box, { x: Math.max(0, box.x - 0.04), w: Math.min(1, box.w + 0.08), y: Math.max(0, box.y - 0.012), h: box.h + 0.024 }), 900); if (sn) vimgs.push(sn.blob); }
          const pj = await pageJpeg(pdf, n); if (pj) vimgs.push(pj);
          if (!vimgs.length) vimgs = null;
        }
      } catch (e) { vimgs = null; }
      if (vimgs) pageCtx = "The reader is on page " + n + ". Attached: " + (vimgs.length > 1 ? "a close-up of the word they marked, then the whole page" : "the whole page") + ". Read the images directly.\n";
      else {
        const [a, b] = await Promise.all([pageText(n - 1), pageText(n)]);
        pageCtx = "The reader is on page " + n + ". OCR text of the previous and current page, which may contain the word (OCR has errors):\n\"\"\"\n" + a + "\n---\n" + b + "\n\"\"\"\n";
      }
    }
    if (!word && !(vimgs && vimgs.length > 1)) { loadingRows.delete(lw); renderWords(); toast("No readable word found there. Type it in Vocabulary instead."); return; }
    const prompt = courseMode() ?
      "You are building a list of technical terms for an Armenian-speaking university student who studies in German and English, from " + bookLine() + ".\n" +
      "The student looked up: " + (word ? "\"" + word + "\"" : "the term shown in the close-up image (read it from the image)") + "\n\n" + pageCtx + "\n" +
      "Return ONLY a JSON object with these keys:\n" +
      "- \"word\": the term in its base form as the material writes it; German nouns with der/die/das and the plural, e.g. \"die Ableitung, -en\".\n" +
      "- \"pos\": what kind of term it is, in English: \"noun\", \"verb\", \"adjective\", \"notation\" or \"phrase\".\n" +
      "- \"en\": the standard English technical equivalent (or the German one if the material is in English).\n" +
      "- \"meaning\": at most 20 words: its precise meaning in this course, in English.\n" +
      "- \"context\": at most 12 words showing how the page uses it, or an empty string.\n" +
      "- \"armenian\": the Eastern Armenian technical term, in Armenian script.\n" +
      "- \"armenianAlt\": other Armenian equivalents, comma-separated, or an empty string.\n" +
      "No markdown, no extra keys."
      :
      "You are building a vocabulary list for an Armenian-speaking reader of " + bookLine() + ".\n" +
      "The reader looked up: " + (word ? "\"" + word + "\"" : "the word shown in the close-up image (read it from the image)") + "\n\n" + pageCtx + "\n" +
      "Return ONLY a JSON object with these keys:\n" +
      "- \"word\": the word as a dictionary headword (base form, correct spelling; keep proper names capitalised). If the reader marked an inflected form or OCR garbled it, give the correct base form.\n" +
      "- \"pos\": part of speech in English, e.g. \"noun\", \"verb\", \"adjective\", \"phrase\", \"proper noun (person)\", \"proper noun (place)\".\n" +
      "- \"meaning\": a clear, simple English explanation in one or two short sentences, in the sense used in this book. For names, say who or what it is, without revealing plot events after the reader's current page.\n" +
      "- \"context\": if the word appears in the page text, one short sentence on how it is used there (no long quote); otherwise an empty string.\n" +
      "- \"armenian\": the best Eastern Armenian translation of the word in this sense, in Armenian script (for names, the standard Armenian spelling).\n" +
      "- \"armenianAlt\": other common Armenian equivalents or a brief Armenian gloss, comma-separated, or an empty string.\n" +
      "No markdown, no extra keys.";
    try {
      let data;
      const vo = Object.assign({ task: "vocab", cache: false }, vimgs ? { images: vimgs } : {});
      if (typeof sample.json === "function") data = await sample.json(prompt, vo);
      else { const r = await sample(prompt, vo); const t = (r && r.text) || ""; data = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
      if (!data || typeof data !== "object" || !data.meaning) throw { code: "bad_answer" };
      const head = String(data.word || word).trim().slice(0, 80);
      const id = slug(head);
      const prev = words.find(w => w.id === id);
      const forms = Array.from(new Set([].concat(prev && prev.forms || [], [word, head]).map(s => s.trim()).filter(Boolean))).slice(0, 12);
      const boxes = (prev && prev.boxes || []).slice(-30);
      if (box) boxes.push(box);
      const entry = {
        id, word: head, forms, boxes,
        pos: String(data.pos || "").slice(0, 60), meaning: (data.en && String(data.en).trim() && String(data.en).trim().toLowerCase() !== head.toLowerCase() ? "≈ " + String(data.en).trim().slice(0, 80) + ". " : "") + String(data.meaning || "").slice(0, 600), en: String(data.en || "").slice(0, 80),
        context: String(data.context || "").slice(0, 400), armenian: String(data.armenian || "").slice(0, 200),
        armenianAlt: String(data.armenianAlt || "").slice(0, 300),
        bookId: book ? book.id : "", bookTitle: book ? book.title : "", docKey: doc ? doc.key : "",
        page: n, section: (sectionFor(n) || {}).name || "", added: prev ? prev.added : Date.now()
      };
      loadingRows.delete(lw);
      try { await store.save(entry); toast("“" + head + "” added to " + (courseMode() ? "Terms" : "Vocabulary") + " · " + (entry.armenian || "")); }
      catch (e) { setStatus(e && e.code === "quota_exceeded" ? "Your word list is full. Remove some words to add more." : "The word couldn't be saved. Try again in a moment.", true); }
      renderWords(); renderMarks();
    } catch (e) {
      loadingRows.delete(lw); renderWords();
      const code = e && e.code;
      const msg = code === "not_granted" ? "Claude wasn't given permission to answer from this page. Try again and allow it when prompted." : code === "rate_limited" ? "Too many lookups in a short time. Wait a minute, then try again." : "Couldn't look up “" + word + "”. Try again.";
      setStatus(msg, true); toast(msg);
    }
  }
  vForm.addEventListener("submit", e => { e.preventDefault(); const v = vWord.value; vWord.value = ""; lookUp(v); });

  // ---------- General vocabulary (all books, on the library page) ----------
  const awBody = $("awBody"), awSearch = $("awSearch"), awBook = $("awBook"), awSort = $("awSort");
  awSort.value = LS.get("tbr.awSort", "new");
  awSearch.addEventListener("input", renderAllWords); awBook.onchange = renderAllWords;
  awSort.onchange = () => { LS.set("tbr.awSort", awSort.value); renderAllWords(); };
  const wBook = w => books.find(b => b.id === (w.bookId || "theban"));
  const wBookTitle = w => (wBook(w) || {}).title || w.bookTitle || "A removed book";
  function awList() {
    const f = awSearch.value.trim().toLowerCase(), bsel = awBook.value;
    let list = words.filter(w => !bsel || (w.bookId || "theban") === bsel)
      .filter(w => !f || [w.word, w.meaning, w.armenian, w.armenianAlt, wBookTitle(w)].join(" ").toLowerCase().includes(f));
    if (awSort.value === "az") list.sort((a, b) => (a.word || "").localeCompare(b.word || ""));
    else if (awSort.value === "book") list.sort((a, b) => wBookTitle(a).localeCompare(wBookTitle(b)) || (a.word || "").localeCompare(b.word || ""));
    else list.sort((a, b) => (b.added || 0) - (a.added || 0));
    return list;
  }
  function renderAllWords() {
    const nb = new Set(words.map(w => w.bookId || "theban")).size;
    $("allWordsN").textContent = words.length;
    if ($("wordsView").hidden) return;
    const keep = awBook.value;
    awBook.textContent = "";
    const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "All books"; awBook.appendChild(o0);
    Array.from(new Set(words.map(w => w.bookId || "theban"))).map(id => ({ id, t: (books.find(b => b.id === id) || {}).title || (words.find(w => (w.bookId || "theban") === id) || {}).bookTitle || "A removed book" }))
      .sort((a, b) => a.t.localeCompare(b.t)).forEach(x => { const o = document.createElement("option"); o.value = x.id; o.textContent = x.t + " (" + words.filter(w => (w.bookId || "theban") === x.id).length + ")"; awBook.appendChild(o); });
    awBook.value = Array.from(awBook.options).some(o => o.value === keep) ? keep : "";
    $("allWordsSummary").textContent = words.length ? words.length + (words.length === 1 ? " word" : " words") + " from " + nb + (nb === 1 ? " book" : " books") : "Words you look up in any book collect here.";
    const list = awList();
    awBody.textContent = "";
    let lastBook = null;
    for (const w of list) {
      if (awSort.value === "book" && wBookTitle(w) !== lastBook) {
        lastBook = wBookTitle(w);
        const g = document.createElement("tr"); g.className = "grp"; const td = document.createElement("td"); td.colSpan = 5; td.textContent = lastBook; g.appendChild(td); awBody.appendChild(g);
      }
      const tr = document.createElement("tr");
      const t1 = document.createElement("td"); t1.className = "w";
      const mk = document.createElement("span"); mk.className = "mk"; t1.appendChild(mk); t1.appendChild(document.createTextNode(w.word));
      if (w.pos) { const s2 = document.createElement("span"); s2.className = "pos"; s2.textContent = w.pos; t1.appendChild(s2); }
      try { t1.appendChild(levelDots(w)); } catch (e) {}
      const t2 = document.createElement("td"); t2.className = "m"; t2.textContent = w.meaning || "";
      if (w.context) { const s2 = document.createElement("span"); s2.className = "ctx"; s2.textContent = w.context; t2.appendChild(s2); }
      const t3 = document.createElement("td"); t3.className = "hy"; t3.lang = "hy"; t3.textContent = w.armenian || "";
      if (w.armenianAlt) { const s2 = document.createElement("span"); s2.className = "alt"; s2.textContent = w.armenianAlt; t3.appendChild(s2); }
      const t4 = document.createElement("td"); t4.className = "bk";
      const bb = wBook(w);
      if (bb) {
        const go2 = document.createElement("button"); go2.type = "button"; go2.textContent = bb.title;
        go2.title = "Open the book at this page";
        go2.onclick = () => openBook(bb.id, w.docKey || undefined, w.page || undefined);
        t4.appendChild(go2);
        if (w.page) t4.appendChild(document.createTextNode("p. " + w.page + (w.section ? " · " + w.section : "")));
      } else t4.textContent = wBookTitle(w);
      const t5 = document.createElement("td");
      const del = document.createElement("button"); del.className = "del"; del.type = "button"; del.textContent = "×"; del.setAttribute("aria-label", "Remove " + w.word);
      del.onclick = async () => { try { await store.remove(w.id); } catch (e) { $("awStatus").textContent = "That word couldn't be removed. Try again."; } };
      t5.appendChild(del);
      tr.append(t1, t2, t3, t4, t5); awBody.appendChild(tr);
    }
    $("awEmpty").hidden = list.length > 0;
    if (!list.length && words.length) $("awEmpty").textContent = "No words match. Clear the search or choose All books.";
  }
  $("awCopy").onclick = async () => {
    const list = awList();
    if (!list.length) { $("awStatus").textContent = "There are no words to copy yet."; return; }
    const rows = list.map(w => [w.word, w.meaning, w.armenian + (w.armenianAlt ? " (" + w.armenianAlt + ")" : ""), wBookTitle(w), w.page ? "p. " + w.page : ""].join("\t"));
    try { await navigator.clipboard.writeText(["Word\tMeaning\tArmenian\tBook\tPage"].concat(rows).join("\n")); $("awStatus").textContent = "Copied " + list.length + " words. You can paste them into a spreadsheet."; }
    catch (e) { $("awStatus").textContent = "Copying isn't allowed here. Select the table and copy it instead."; }
  };
  $("vCopy").onclick = async () => {
    const bid = book ? book.id : null, all = false;
    const list = words.filter(w => all || (w.bookId || "theban") === bid).sort((a, b) => (a.added || 0) - (b.added || 0));
    if (!list.length) { setStatus("There are no words to copy yet."); return; }
    const rows = list.map(w => [w.word, w.meaning, w.armenian + (w.armenianAlt ? " (" + w.armenianAlt + ")" : ""), w.bookTitle || "", w.page ? "p. " + w.page : ""].join("\t"));
    try { await navigator.clipboard.writeText(["Word\tMeaning\tArmenian\tBook\tPage"].concat(rows).join("\n")); setStatus("Copied " + list.length + " words. You can paste them into a spreadsheet."); }
    catch (e) { setStatus("Copying isn't allowed here. Select the table and copy it instead.", true); }
  };

  // ---------- Marks ----------
  const markBtn = $("markBtn"), layer = $("markLayer");
  const mList = $("mList"), mEmpty = $("mEmpty"), mStatus = $("mStatus"), mScope = $("mScope"), mFilter = $("mFilter");
  let marks = [], markStore = null, markMode = false, markColor = LS.get("tbr.color", "yellow");
  const setMStatus = (t, err) => { mStatus.textContent = t || ""; mStatus.classList.toggle("err", !!err); };
  const courseMode = () => !!book && isCourseItem(book);
  const catsNow = () => (courseMode() ? CCATS : CATS);
  function setColor(c) {
    markColor = CATS[c] && c !== "yellow" ? c : "green"; LS.set("tbr.color", markColor);
    const cm = courseMode();
    document.querySelectorAll(".sw").forEach(b => { b.setAttribute("aria-checked", String(b.dataset.c === markColor)); b.title = cm ? CCATS[b.dataset.c].label + ": " + CCATS[b.dataset.c].hint : BOOK_SW_TITLES[b.dataset.c]; });
    $("catLabel").textContent = catsNow()[markColor].label;
  }
  document.querySelectorAll(".sw").forEach(b => b.onclick = () => { setColor(b.dataset.c); if (pdf && !markMode) setMarkMode(true); });
  setColor(markColor);
  function setMarkMode(on) { markMode = on && !!pdf; document.body.classList.toggle("marking-on", markMode); markBtn.setAttribute("aria-pressed", String(markMode)); sheet.classList.toggle("marking", markMode); $("scrollDoc").classList.toggle("marking", markMode); }
  markBtn.onclick = () => setMarkMode(!markMode);

  const here = m => (m.bookId || "theban") === (book && book.id) && (m.docKey || "theban-main") === (doc && doc.key) && (m.page === current || shown(m.page) === current);
  const onPage = (m, n) => (m.bookId || "theban") === (book && book.id) && (m.docKey || "theban-main") === (doc && doc.key) && m.page === n;
  function addHl(cls, r, id, title, onclick, into) {
    const d = document.createElement("div"); d.className = "hl " + cls;
    d.style.left = (r.x * 100) + "%"; d.style.top = (r.y * 100) + "%"; d.style.width = (r.w * 100) + "%"; d.style.height = (r.h * 100) + "%";
    if (id) d.dataset.id = id; if (title) d.title = title; d.onclick = onclick;
    (into || layer).appendChild(d); return d;
  }
  // Margin notes: marks with a note (or a saved Claude explanation) get a card beside the page
  const noted = m => !!((m.note && String(m.note).trim()) || (m.ai && String(m.ai).trim()));
  let marginMin = LS.get("tbr.marginMin", "0") === "1";
  const mgFold = $("mgFold");
  { let mz; window.addEventListener("resize", () => { clearTimeout(mz); mz = setTimeout(() => { try { syncMargin(); } catch (e) {} }, 120); }); }
  function syncMargin() {
    const rdr = document.querySelector(".reader"), had = rdr.classList.contains("has-margin");
    const n = book && doc && pdf && isPdf(doc) ? marks.filter(m => noted(m) && (m.bookId || "theban") === book.id && (m.docKey || "theban-main") === doc.key).length : 0;
    const avail = n > 0 && stage.clientWidth >= 1100 && !$("readView").hidden; // room for the slide plus the 288px notes column
    const on = avail && !marginMin;
    rdr.classList.toggle("has-margin", on);
    mgFold.hidden = !avail;
    mgFold.setAttribute("aria-pressed", String(avail && marginMin));
    $("mgFoldLbl").textContent = marginMin ? "Notes · " + n : "Hide notes";
    mgFold.title = marginMin ? "Show your notes beside the page" : "Hide the notes and centre the page";
    if (had !== on) setTimeout(() => window.dispatchEvent(new Event("resize")), 0);
    return on;
  }
  mgFold.onclick = () => { marginMin = !marginMin; LS.set("tbr.marginMin", marginMin ? "1" : "0"); syncMargin(); renderMarks(); };
  const openNotes = new Set();
  function layoutMargin(into) {
    const H = into.clientHeight || 1; let floor = 0;
    const cards = [...into.querySelectorAll(".mcard")].sort((a, b) => +a.dataset.y - +b.dataset.y);
    for (const b of cards) { const want = Math.max(0, +b.dataset.y * H - 8), top = Math.max(want, floor); b.style.top = top + "px"; floor = top + b.offsetHeight + 10; }
  }
  function drawMargin(list, into) {
    if (!document.querySelector(".reader").classList.contains("has-margin")) return;
    const cm = courseMode(), cards = [];
    for (const m of list.filter(noted).sort((a, b) => a.y - b.y)) {
      const c = m.color || "yellow", cat = (cm ? CCATS : CATS)[c] || {};
      const ln = document.createElement("div"); ln.className = "mline";
      ln.style.top = ((m.y + Math.min(m.h, 0.04) / 2) * 100) + "%"; ln.style.left = ((m.x + m.w) * 100) + "%"; ln.style.width = "calc(" + ((1 - m.x - m.w) * 100) + "% + 24px)";
      into.appendChild(ln);
      const b = document.createElement("div"); b.className = "mcard"; b.dataset.mid = m.id; b.dataset.y = m.y;
      if (openNotes.has(m.id)) b.classList.add("open");
      const h = document.createElement("div"); h.className = "mh"; const dot = document.createElement("i"); dot.className = "c-" + c;
      const lb = document.createElement("span"); lb.className = "ml"; lb.textContent = cat.label || "Note";
      const op = document.createElement("button"); op.type = "button"; op.className = "mopen"; op.title = "Open in the Marks panel"; op.setAttribute("aria-label", "Open this note in the Marks panel");
      op.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
      op.onclick = e => { e.stopPropagation(); focusMark(m.id); };
      h.append(dot, lb, op);
      const t = document.createElement("div"); t.className = "mt"; t.innerHTML = [m.note, m.ai].filter(x => x && String(x).trim()).map(x => md(String(x).trim())).join("");
      const more = document.createElement("button"); more.type = "button"; more.className = "mmore"; more.hidden = true;
      const toggle = e => {
        if (e) e.stopPropagation();
        if (more.hidden) return;
        const open = !b.classList.contains("open"); b.classList.toggle("open", open);
        if (open) openNotes.add(m.id); else openNotes.delete(m.id);
        more.textContent = open ? "Show less" : "Show more"; more.setAttribute("aria-expanded", String(open));
        layoutMargin(into);
      };
      more.onclick = toggle; t.onclick = e => { if (!e.target.closest("a")) toggle(e); };
      b.append(h, t, more);
      b.onpointerdown = e => e.stopPropagation();
      b.onclick = e => e.stopPropagation();
      into.appendChild(b); cards.push([b, t, more]);
    }
    if (!cards.length) return;
    requestAnimationFrame(() => {
      for (const [b, t, more] of cards) {
        const wasOpen = b.classList.contains("open"); b.classList.remove("open");
        const long = t.scrollHeight > t.clientHeight + 2;
        b.classList.toggle("open", wasOpen); t.classList.toggle("long", long);
        more.hidden = !long; more.textContent = wasOpen ? "Show less" : "Show more"; more.setAttribute("aria-expanded", String(wasOpen));
        t.classList.toggle("tap", long);
      }
      layoutMargin(into);
    });
  }

  async function renderMarks() {
    syncMargin();
    if (scrollMode && pdf && doc && isPdf(doc)) { layer.textContent = ""; try { clearInkCanvas($("inkLayer")); } catch (e) {} for (const sp of spages) if (sp.done) { drawMarks(sp.n, sp.layer); try { drawInk(sp.ink, sp.n); } catch (e) {} } return; }
    drawMarks(current, layer);
    try { if (pdf && doc && isPdf(doc)) drawInk($("inkLayer"), current); else clearInkCanvas($("inkLayer")); } catch (e) {}
  }
  // Small tags on the PDF showing where each quiz, note, visual, example or practice set belongs
  const BADGE = f => f.quiz ? ["Quiz", "bq"] : f.visual ? ["Visual", "bv"] : f.practice ? ["Practice", "bp"] : f.example ? ["Example", "be"] : ["Notes", "bn"];
  function anchorFor(f) {
    if (f.anchor && f.anchor.page) return f.anchor;
    const m = String(f.title || f.name || "").match(/(?:pages?|slides?|seiten?|folien?|p\.)\s*(\d{1,4})/i);
    return { page: m ? +m[1] : 1, phrase: "" };
  }
  const anchorY = new Map();
  async function findY(n, phrase) {
    const k = (doc ? doc.key : "") + ":" + n + ":" + phrase;
    if (anchorY.has(k)) return anchorY.get(k);
    let y = null;
    const norm = t => t.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");
    const want = norm(phrase);
    if (want.length >= 4 && pdf) {
      const items = (await pageItems(n)).slice().sort((a, b) => a.t - b.t || a.l - b.l);
      let all = "", at = [];
      for (const it of items) { const s2 = norm(it.s); for (let i = 0; i < s2.length; i++) at.push(it); all += s2; }
      for (const len of [want.length, 24, 14, 8]) {
        const i = all.indexOf(want.slice(0, Math.min(len, want.length)));
        if (i >= 0) { y = at[i].t; break; }
      }
    }
    anchorY.set(k, y); return y;
  }
  async function drawBadges(n, into, seq) {
    if (!book || !doc || doc.role !== "main" || !isPdf(doc)) return;
    const mats = (book.files || []).filter(f => f.role !== "main" && f.generated && shown(anchorFor(f).page) === n);
    if (!mats.length) return;
    const ys = await Promise.all(mats.map(f => findY(n, anchorFor(f).phrase)));
    if (seq !== into._seq) return;
    const used = [];
    mats.forEach((f, i) => {
      let y = ys[i] == null ? 0.03 : Math.max(0.01, ys[i] - 0.004);
      while (used.some(u => Math.abs(u - y) < 0.06)) y += 0.062;
      used.push(y);
      const [lbl, cls] = BADGE(f);
      const bd = document.createElement("button"); bd.type = "button"; bd.className = "pbadge " + cls;
      bd.style.top = (Math.min(0.93, y) * 100) + "%";
      bd.textContent = lbl; bd.title = lbl + ": " + docLabel(f) + " (tap to open)";
      bd.setAttribute("aria-label", "Open " + lbl.toLowerCase() + ": " + docLabel(f));
      bd.onclick = e => { e.stopPropagation(); const live = book && (book.files || []).find(x => x.key === f.key); if (live) openDoc(live); else { bd.remove(); renderMarks(); } };
      bd.onpointerdown = e => e.stopPropagation();
      into.appendChild(bd);
    });
  }
  async function drawMarks(n, into) {
    into.textContent = "";
    if (!book || !doc) return;
    const addHl0 = addHl;
    const addHlx = (a, b, c, d2, e) => addHl0(a, b, c, d2, e, into);
    const current = n;
    const layerSeq = (into._seq = (into._seq || 0) + 1);
    const cmode = courseMode();
    for (const m of marks.filter(m => onPage(m, n) || (vis() && m.page !== n && frameEnd[m.page] === n && onPage(m, m.page)))) {
      const c = m.color || "yellow";
      if (cmode) {
        const d = addHlx("cm c-" + c, m, m.id, CCATS[c].label + (m.note ? " · has a note" : "") + " (tap to open)", () => focusMark(m.id));
        const tg = document.createElement("span"); tg.className = "ctag"; tg.textContent = CCATS[c].short + (m.note ? " ✎" : ""); d.appendChild(tg);
        continue;
      }
      const d = addHlx("c-" + c, m, m.id, m.note ? "Note: " + m.note : CATS[c].label, () => focusMark(m.id));
      if (m.note && !document.querySelector(".reader").classList.contains("has-margin")) { const dot = document.createElement("span"); dot.className = "dot"; dot.textContent = "✎"; d.appendChild(dot); }
    }
    drawMargin(marks.filter(m => onPage(m, n)), into);
    drawBadges(n, into, layerSeq);
    if (!vShow.checked) return;
    // Vocabulary words: boxes you marked, plus every other place the word appears on this page
    const placed = [];
    for (const w of words) {
      for (const bx of w.boxes || []) {
        if (bx.bookId === book.id && bx.docKey === doc.key && bx.page === current) { addHlx("c-blue vocab", bx, null, w.word + " · " + (w.armenian || ""), () => flashWord(w.id)); placed.push(bx); }
      }
    }
    if (!pdf) return;
    const items = await pageItems(current);
    if (layerSeq !== into._seq) return;
    const overlaps = r => placed.some(p => !(r.x + r.w < p.x || p.x + p.w < r.x || r.y + r.h < p.y || p.y + p.h < r.y));
    for (const w of words) {
      const forms = (w.forms && w.forms.length ? w.forms : [w.word]).filter(f => f && f.length > 1);
      if (!forms.length) continue;
      const re = new RegExp("(^|[^\\p{L}])(" + forms.map(f => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?=[^\\p{L}]|$)", "giu");
      for (const it of items) {
        re.lastIndex = 0; let m;
        while ((m = re.exec(it.s))) {
          const start = m.index + m[1].length, len = m[2].length, cw = (it.r - it.l) / Math.max(1, it.s.length);
          const r = { x: it.l + start * cw - 0.002, y: it.t - 0.002, w: len * cw + 0.004, h: (it.b - it.t) + 0.005 };
          if (!overlaps(r)) { addHlx("c-blue vocab", r, null, w.word + " · " + (w.armenian || ""), () => flashWord(w.id)); placed.push(r); }
          if (re.lastIndex === m.index) re.lastIndex++;
        }
      }
    }
  }

  function focusMark(id) {
    const m = marks.find(x => x.id === id); if (!m) return;
    openSide(true, "marks");
    if (mScope.value === "page" && !here(m)) mScope.value = "book";
    mFilter.value = ""; renderMarkList();
    const el = mList.querySelector('[data-id="' + id + '"]');
    if (el) { el.scrollIntoView({ block: "nearest" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1400); }
  }

  let draft = null, startPt = null, draftLayer = null, draftPage = null;
  const relTo = (el, e) => { const r = el.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)), W: r.width, H: r.height }; };
  const rectFrom = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  function updateDraft(pt) { const r = rectFrom(startPt, pt); Object.assign(draft.style, { left: r.x * 100 + "%", top: r.y * 100 + "%", width: r.w * 100 + "%", height: r.h * 100 + "%" }); }
  function bindMarkLayer(el, getN) {
    el.addEventListener("pointerdown", e => {
      if (!markMode || e.button > 0 || e.target.closest(".intentpop")) return;
      e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
      draftLayer = el; draftPage = getN();
      startPt = relTo(el, e); draft = document.createElement("div"); draft.className = "hl draft c-" + markColor; el.appendChild(draft); updateDraft(startPt);
    });
    el.addEventListener("pointermove", e => { if (draft && draftLayer === el) updateDraft(relTo(el, e)); });
    el.addEventListener("pointerup", async e => {
      if (!draft || draftLayer !== el) return;
      const pt = relTo(el, e), r = rectFrom(startPt, pt);
      draft.remove(); draft = null; draftLayer = null;
      if (r.w * pt.W < 8 || r.h * pt.H < 6) return;
      const n = draftPage;
      const text = await textInRect(n, r);
      const box = { bookId: book.id, docKey: doc.key, page: n, x: +r.x.toFixed(4), y: +r.y.toFixed(4), w: +r.w.toFixed(4), h: +r.h.toFixed(4) };
      if (markColor === "blue" && !courseMode()) {
        lookUp(text || "", box, n); return;
        lookUp(text, box, n); return;
      }
      let color = markColor;
      if (courseMode()) { color = await pickIntent(el, r); if (!color) return; if (color === "term") { lookUp(text || "", box, n); return; } setColor(color); }
      const m = Object.assign({ id: rid("m-"), section: (sectionFor(n) || {}).name || "", bookTitle: book.title, color, text, note: "", added: Date.now() }, box);
      marks = marks.concat([m]); renderMarks(); renderMarkList(); updateCounts();
      toast("Added to Marks · " + catsNow()[color].label, 1800);
      if (courseMode() && color === "blue") setTimeout(() => autoExplain(m.id), 350);
      await markReady;
      try { await markStore.save(m); setMStatus(""); }
      catch (err) { setMStatus(err && err.code === "quota_exceeded" ? "You've reached the limit for saved marks. Delete some to add more." : "That mark couldn't be saved. Try again.", true); }
    });
    el.addEventListener("pointercancel", () => { if (draft && draftLayer === el) { draft.remove(); draft = null; draftLayer = null; } });
  }
  // After you draw a box on course material: choose what it is (last choice preselected; Enter keeps it, 1-3 picks, Esc cancels)
  function pickIntent(layerEl, r) {
    return new Promise(resolve => {
      const pop = document.createElement("div"); pop.className = "intentpop"; pop.setAttribute("role", "group"); pop.setAttribute("aria-label", "What is this mark?");
      const below = r.y + r.h < 0.82;
      pop.style.left = Math.min(r.x * 100, 70) + "%"; pop.style.top = ((below ? r.y + r.h : r.y) * 100) + "%";
      if (!below) pop.classList.add("above");
      const prev = document.createElement("div"); prev.className = "hl draft c-" + markColor; Object.assign(prev.style, { left: r.x * 100 + "%", top: r.y * 100 + "%", width: r.w * 100 + "%", height: r.h * 100 + "%" });
      layerEl.append(prev, pop);
      let done = false;
      const finish = v => { if (done) return; done = true; pop.remove(); prev.remove(); document.removeEventListener("keydown", onKey, true); document.removeEventListener("pointerdown", onOut, true); resolve(v); };
      const onKey = e => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(null); }
        const hit = Object.entries(CCATS).find(([, k]) => k.key === e.key);
        if (hit) { e.preventDefault(); e.stopPropagation(); finish(hit[0]); }
        else if (e.key === "4") { e.preventDefault(); e.stopPropagation(); finish("term"); }
      };
      const onOut = e => { if (!pop.contains(e.target)) finish(null); };
      for (const [c, k] of Object.entries(CCATS)) {
        if (k.alias) continue;
        const b = document.createElement("button"); b.type = "button"; b.className = "ip c-" + c;
        b.innerHTML = '<i class="dotc"></i><span></span><kbd></kbd>'; b.querySelector("span").textContent = k.label; b.querySelector("kbd").textContent = k.key;
        b.title = k.hint; b.onclick = e => { e.stopPropagation(); finish(c); };
        pop.appendChild(b);
      }
      { const b = document.createElement("button"); b.type = "button"; b.className = "ip ip-term"; b.innerHTML = '<i class="dotc"></i><span>Term</span><kbd>4</kbd>'; b.title = "A technical word: look it up with its English and Armenian equivalents";
        b.onclick = e => { e.stopPropagation(); finish("term"); }; pop.appendChild(b); }
      setTimeout(() => { document.addEventListener("keydown", onKey, true); document.addEventListener("pointerdown", onOut, true); (pop.querySelector(".ip.c-" + markColor) || pop.querySelector(".ip")).focus(); }, 0);
    });
  }
  // A new Unclear mark: open it in the Marks panel and ask Claude for the short explanation
  function autoExplain(id) {
    try { focusMark(id); } catch (e) {}
    setTimeout(() => { const b = document.querySelector('.cmitem[data-id="' + id + '"] .cm-explain'); if (b && !b.disabled) b.click(); }, 450);
  }
  bindMarkLayer(layer, () => current);

  // ---------- Handwriting: write with a pen, mouse or finger right on the page ----------
  const INK_COLORS = ["#1f2430", "#1d4ed8", "#c0262d", "#15803d", "#7c3aed"];
  const HL_COLORS = ["#ffd84d", "#8ee08f", "#ff9fcf", "#8fd0ff", "#ffb85c"];
  const INK_W = { pen: [0.0017, 0.0032, 0.0062], hl: [0.012, 0.02, 0.032], eraser: [0.008, 0.016, 0.032] };
  let inks = [], inkStore = null, drawMode = false, inkDrawing = 0, inkDirty = false;
  let inkTool = LS.get("tbr.inkTool", "pen"), inkColor = LS.get("tbr.inkColor", 0), inkSize = LS.get("tbr.inkSize", 1);
  let penSeen = LS.get("tbr.penSeen", false), penOnly = LS.get("tbr.penOnly", true);
  if (!INK_W[inkTool]) inkTool = "pen";
  const inkUndo = [], inkRedo = [];
  const inkCanvases = new Map(); // canvas -> () => page number
  const fingersScroll = () => penSeen && penOnly;
  const penBusy = () => drawMode && !fingersScroll();
  const inkId = (bk, dk, n) => ("ink-" + bk + "-" + dk + "-" + n).replace(/[^\w-]/g, "_").slice(0, 400);
  const inkFind = id => inks.find(x => x.id === id);
  function inkRec(n, create) {
    if (!book || !doc) return null;
    const id = inkId(book.id, doc.key, n);
    let r = inkFind(id);
    if (!r && create) { r = { id, bookId: book.id, docKey: doc.key, page: n, strokes: [], updated: Date.now() }; inks = inks.concat([r]); }
    return r;
  }
  function ptsOf(s) {
    if (s._pts) return s._pts;
    const a = String(s.p || "").split(",").map(Number), out = [];
    for (let i = 0; i + 1 < a.length; i += 3) if (isFinite(a[i]) && isFinite(a[i + 1])) out.push(a[i] / 10000, a[i + 1] / 10000, (isFinite(a[i + 2]) ? a[i + 2] : 50) / 100);
    return (s._pts = out);
  }
  const encPts = p => { const o = []; for (let i = 0; i < p.length; i += 3) o.push(Math.round(p[i] * 10000), Math.round(p[i + 1] * 10000), Math.round(p[i + 2] * 100)); return o.join(","); };
  function paintStroke(ctx, s, W, H) {
    const p = ptsOf(s); if (!p.length) return;
    const base = s.w * W;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = s.c; ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (s.t === "hl") {
      ctx.globalAlpha = 0.5; ctx.lineWidth = base;
      ctx.beginPath(); ctx.moveTo(p[0] * W, p[1] * H);
      if (p.length === 3) ctx.lineTo(p[0] * W + 0.1, p[1] * H);
      for (let i = 3; i < p.length; i += 3) {
        const mx = (p[i - 3] + p[i]) / 2 * W, my = (p[i - 2] + p[i + 1]) / 2 * H;
        ctx.quadraticCurveTo(p[i - 3] * W, p[i - 2] * H, mx, my);
      }
      ctx.lineTo(p[p.length - 3] * W, p[p.length - 2] * H); ctx.stroke(); ctx.restore(); return;
    }
    const wAt = i => base * (0.45 + 1.1 * Math.min(1, Math.max(0, p[i + 2])));
    if (p.length === 3) { ctx.beginPath(); ctx.arc(p[0] * W, p[1] * H, wAt(0) / 2, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
    let px = p[0] * W, py = p[1] * H;
    for (let i = 3; i < p.length; i += 3) {
      const last = i + 3 >= p.length;
      const ex = last ? p[i] * W : (p[i] + p[i + 3]) / 2 * W, ey = last ? p[i + 1] * H : (p[i + 1] + p[i + 4]) / 2 * H;
      ctx.lineWidth = (wAt(i - 3) + wAt(i)) / 2;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(p[i] * W, p[i + 1] * H, ex, ey); ctx.stroke();
      px = ex; py = ey;
    }
    ctx.restore();
  }
  function fitInk(cv) {
    const W = cv.offsetWidth, H = cv.offsetHeight, dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const bw = Math.max(1, Math.round(W * dpr)), bh = Math.max(1, Math.round(H * dpr));
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    return { W, H, dpr };
  }
  // committed strokes are kept in a bitmap so a stroke being written redraws quickly
  function drawInk(cv, n) {
    if (!cv || !cv.isConnected) return;
    const { W, H, dpr } = fitInk(cv);
    const r = inkRec(n, false);
    if (!cv._base) cv._base = document.createElement("canvas");
    const b = cv._base; b.width = cv.width; b.height = cv.height;
    const bx = b.getContext("2d"); bx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (r) for (const s of r.strokes) paintStroke(bx, s, W, H);
    showInk(cv, null);
  }
  function showInk(cv, live) {
    const ctx = cv.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    if (cv._base && cv._base.width) ctx.drawImage(cv._base, 0, 0);
    if (live) { const dpr = cv.width / Math.max(1, cv.offsetWidth); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); paintStroke(ctx, live, cv.offsetWidth, cv.offsetHeight); }
  }
  function clearInkCanvas(cv) { if (!cv) return; cv.width = 0; cv.height = 0; if (cv._base) { cv._base.width = 0; cv._base.height = 0; } }
  function redrawAllInk(onlyId) {
    if (inkDrawing) { inkDirty = true; return; }
    for (const [cv, getN] of inkCanvases) {
      if (!cv.isConnected) { inkCanvases.delete(cv); continue; }
      if (!book || !doc || !pdf || !cv.offsetWidth) continue;
      const n = getN();
      if (onlyId && inkId(book.id, doc.key, n) !== onlyId) continue;
      if (cv.closest(".spage")) { const sp = spIndex.get(n); if (!sp || !sp.done) continue; }
      drawInk(cv, n);
    }
  }
  const inkTimers = new Map();
  function saveInk(r) {
    r.updated = Date.now();
    clearTimeout(inkTimers.get(r.id));
    inkTimers.set(r.id, setTimeout(async () => {
      await inkReady;
      const out = { id: r.id, bookId: r.bookId, docKey: r.docKey, page: r.page, updated: r.updated, strokes: r.strokes.map(s => ({ t: s.t, c: s.c, w: s.w, p: s.p })) };
      try { if (out.strokes.length) await inkStore.save(out); else await inkStore.remove(r.id); }
      catch (err) { toast(err && err.code === "quota_exceeded" ? "There's no room left to save handwriting. Clear some pages to write more." : "Your handwriting couldn't be saved. It's still on the page; try again in a moment.", 3200); }
      finally { inkTimers.delete(r.id); }
    }, 700));
  }
  const inkReady = makeStore("ink", "tbr.ink", items => {
    // writing not yet saved wins over what comes back from the account
    const mine = new Map(inks.filter(r => inkTimers.has(r.id)).map(r => [r.id, r]));
    const keep = new Map(inks.map(r => [r.id, r]));
    inks = items.map(it => mine.get(it.id) || (keep.get(it.id) && keep.get(it.id).updated === it.updated ? keep.get(it.id) : it));
    for (const [id, r] of mine) if (!inks.some(x => x.id === id)) inks.push(r);
    redrawAllInk(); try { p2Remark(); } catch (e) {}
  }, () => toast("Saved handwriting couldn't be loaded right now. New writing is kept in this browser.", 3200)).then(s => (inkStore = s));

  function inkAct(a, undo) {
    const r = inkFind(a.rid) || (() => { const x = { id: a.rid, bookId: a.bookId, docKey: a.docKey, page: a.page, strokes: [], updated: Date.now() }; inks = inks.concat([x]); return x; })();
    const add = (a.type === "add") !== undo;
    if (a.type === "add") { if (add) r.strokes.push(a.s); else r.strokes = r.strokes.filter(s => s !== a.s); }
    else if (a.type === "erase") {
      if (undo) { for (const { s, i } of a.list.slice().sort((x, y) => x.i - y.i)) r.strokes.splice(Math.min(i, r.strokes.length), 0, s); }
      else { const gone = new Set(a.list.map(x => x.s)); r.strokes = r.strokes.filter(s => !gone.has(s)); }
    } else if (a.type === "clear") { r.strokes = undo ? a.strokes.slice() : []; }
    saveInk(r); redrawAllInk(r.id);
  }
  function inkUndoDo(redo) {
    const from = redo ? inkRedo : inkUndo, to = redo ? inkUndo : inkRedo;
    const a = from.pop(); if (!a) { toast(redo ? "Nothing to redo" : "Nothing to undo", 1200); return; }
    inkAct(a, !redo); to.push(a); syncInkBar();
  }
  function pushInk(a) { inkUndo.push(a); if (inkUndo.length > 200) inkUndo.shift(); inkRedo.length = 0; syncInkBar(); }

  function distSeg(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  function hitStroke(s, x, y, rad, W, H) {
    const p = ptsOf(s), lim = rad + s.w * W / 2;
    if (p.length === 3) return Math.hypot((p[0] - x) * W, (p[1] - y) * H) <= lim;
    for (let i = 3; i < p.length; i += 3) if (distSeg(x * W, y * H, p[i - 3] * W, p[i - 2] * H, p[i] * W, p[i + 1] * H) <= lim) return true;
    return false;
  }

  function bindInk(cv, getN) {
    inkCanvases.set(cv, getN);
    let cur = null, pid = null, er = null, n0 = 0, cursorEl = null;
    const rel = e => { const r = cv.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)), W: r.width, H: r.height }; };
    const pressure = e => e.pointerType === "pen" ? (e.pressure || 0.5) : 0.5;
    const end = commit => {
      if (pid != null) { try { cv.releasePointerCapture(pid); } catch (err) {} }
      pid = null; inkDrawing = Math.max(0, inkDrawing - 1);
      if (cur) {
        const s = cur; cur = null;
        if (commit && book && doc) {
          s.p = encPts(s._pts);
          const r = inkRec(n0, true); r.strokes.push(s);
          pushInk({ type: "add", rid: r.id, bookId: r.bookId, docKey: r.docKey, page: r.page, s });
          saveInk(r);
          if (cv._base && cv._base.width) { const bx = cv._base.getContext("2d"), dpr = cv.width / Math.max(1, cv.offsetWidth); bx.setTransform(dpr, 0, 0, dpr, 0, 0); paintStroke(bx, s, cv.offsetWidth, cv.offsetHeight); }
          showInk(cv, null);
          if (inkCanvases.size > 1) redrawAllInk(r.id); // the same page can be shown twice (split view)
        } else showInk(cv, null);
      }
      if (er) { const a = er; er = null; if (a.list.length) pushInk(a); }
      if (inkDirty && !inkDrawing) { inkDirty = false; redrawAllInk(); }
    };
    cv.addEventListener("pointerdown", e => {
      if (!drawMode) return;
      if (e.pointerType === "pen" && !penSeen) { penSeen = true; LS.set("tbr.penSeen", true); syncInkBar(); }
      if (e.pointerType === "touch" && fingersScroll()) return; // fingers scroll and swipe; the pen writes
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (pid != null) { if (pid !== e.pointerId) { cur = null; end(false); } return; } // a second finger: it's a pinch, not writing
      if (!book || !doc) return;
      e.preventDefault(); e.stopPropagation();
      try { cv.setPointerCapture(e.pointerId); } catch (err) {}
      pid = e.pointerId; n0 = getN(); inkDrawing++;
      if (!cv._base || cv.width !== Math.round(cv.offsetWidth * Math.min(window.devicePixelRatio || 1, 2.5))) drawInk(cv, n0);
      const pt = rel(e);
      const erase = inkTool === "eraser" || (e.pointerType === "pen" && (e.buttons & 32));
      if (erase) { const r = inkRec(n0, false); er = { type: "erase", rid: r ? r.id : inkId(book.id, doc.key, n0), bookId: book.id, docKey: doc.key, page: n0, list: [] }; eraseAt(pt); return; }
      const hl = inkTool === "hl";
      cur = { t: hl ? "hl" : "pen", c: (hl ? HL_COLORS : INK_COLORS)[inkColor] || INK_COLORS[0], w: INK_W[hl ? "hl" : "pen"][inkSize] || 0.0026, _pts: [pt.x, pt.y, pressure(e)] };
      showInk(cv, cur);
    });
    function eraseAt(pt) {
      const r = inkRec(n0, false); if (!r || !r.strokes.length) return;
      const rad = (INK_W.eraser[inkSize] || 0.016) * pt.W;
      const hit = [];
      r.strokes.forEach((s, i) => { if (hitStroke(s, pt.x, pt.y, rad, pt.W, pt.H)) hit.push({ s, i }); });
      if (!hit.length) return;
      er.list.push(...hit);
      const gone = new Set(hit.map(h => h.s));
      r.strokes = r.strokes.filter(s => !gone.has(s));
      saveInk(r); drawInk(cv, n0);
    }
    let raf = 0;
    cv.addEventListener("pointermove", e => {
      if (drawMode && inkTool === "eraser" && e.pointerType !== "touch") moveEraserRing(cv, e);
      if (e.pointerId !== pid) return;
      e.preventDefault();
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      if (er) { for (const ev of (evs.length ? evs : [e])) eraseAt(rel(ev)); return; }
      if (!cur) return;
      const p = cur._pts;
      for (const ev of (evs.length ? evs : [e])) {
        const pt = rel(ev), lx = p[p.length - 3], ly = p[p.length - 2];
        if (Math.hypot((pt.x - lx) * pt.W, (pt.y - ly) * pt.H) < 0.8) continue;
        p.push(pt.x, pt.y, pressure(ev));
      }
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (cur) showInk(cv, cur); });
    });
    cv.addEventListener("pointerup", e => { if (e.pointerId === pid) end(true); });
    cv.addEventListener("pointercancel", e => { if (e.pointerId === pid) end(!!cur && cur._pts.length > 6); });
    cv.addEventListener("pointerleave", () => hideEraserRing());
    // iPad: keep the Pencil from scrolling the page while fingers still scroll
    cv.addEventListener("touchstart", e => { if (!drawMode) return; for (const t of e.changedTouches) if (t.touchType === "stylus" || !fingersScroll()) { e.preventDefault(); return; } }, { passive: false });
    cv.addEventListener("touchmove", e => { if (pid != null) e.preventDefault(); }, { passive: false });
  }
  let ring = null;
  function moveEraserRing(cv, e) {
    if (!ring) { ring = document.createElement("div"); ring.className = "inkring"; document.body.appendChild(ring); }
    const d = (INK_W.eraser[inkSize] || 0.016) * cv.getBoundingClientRect().width * 2;
    Object.assign(ring.style, { width: d + "px", height: d + "px", left: e.clientX - d / 2 + "px", top: e.clientY - d / 2 + "px", display: "block" });
  }
  function hideEraserRing() { if (ring) ring.style.display = "none"; }

  // the palette
  const penBtn = $("penBtn"), inkBar = $("inkBar");
  function syncInkBar() {
    inkBar.querySelectorAll("[data-tool]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tool === inkTool)));
    const cols = inkTool === "hl" ? HL_COLORS : INK_COLORS;
    inkBar.querySelectorAll("[data-ic]").forEach(b => { const i = +b.dataset.ic; b.style.setProperty("--c", cols[i]); b.setAttribute("aria-checked", String(i === inkColor)); b.disabled = inkTool === "eraser"; });
    inkBar.querySelectorAll("[data-is]").forEach(b => b.setAttribute("aria-checked", String(+b.dataset.is === inkSize)));
    $("inkUndo").disabled = !inkUndo.length; $("inkRedo").disabled = !inkRedo.length;
    const fb = $("inkFinger"); fb.hidden = !penSeen; fb.setAttribute("aria-pressed", String(penOnly));
    fb.title = penOnly ? "Pen writes, fingers scroll. Click to write with fingers too" : "Fingers write too. Click so only the pen writes and fingers scroll";
    document.body.classList.toggle("penonly", fingersScroll());
    document.body.classList.toggle("ink-erasing", inkTool === "eraser");
    if (inkTool !== "eraser") hideEraserRing();
  }
  function setDrawMode(on) {
    drawMode = on && !!pdf;
    if (drawMode && markMode) setMarkMode(false);
    document.body.classList.toggle("inking-on", drawMode);
    penBtn.setAttribute("aria-pressed", String(drawMode));
    inkBar.hidden = !drawMode;
    if (!drawMode) hideEraserRing();
    syncInkBar();
    if (drawMode) redrawAllInk();
  }
  penBtn.onclick = () => setDrawMode(!drawMode);
  { const sm = setMarkMode; setMarkMode = on => { if (on && drawMode) setDrawMode(false); sm(on); }; }
  markBtn.onclick = () => setMarkMode(!markMode);
  document.querySelectorAll(".sw").forEach(b => { const o = b.onclick; b.onclick = () => { if (drawMode) setDrawMode(false); o && o(); }; });
  inkBar.querySelectorAll("[data-tool]").forEach(b => b.onclick = () => {
    const was = inkTool; inkTool = b.dataset.tool; LS.set("tbr.inkTool", inkTool);
    if ((was === "hl") !== (inkTool === "hl") && inkTool !== "eraser" && was !== "eraser") { inkColor = 0; LS.set("tbr.inkColor", 0); }
    syncInkBar();
  });
  inkBar.querySelectorAll("[data-ic]").forEach(b => b.onclick = () => { inkColor = +b.dataset.ic; LS.set("tbr.inkColor", inkColor); if (inkTool === "eraser") inkTool = "pen"; syncInkBar(); });
  inkBar.querySelectorAll("[data-is]").forEach(b => b.onclick = () => { inkSize = +b.dataset.is; LS.set("tbr.inkSize", inkSize); syncInkBar(); });
  $("inkUndo").onclick = () => inkUndoDo(false);
  $("inkRedo").onclick = () => inkUndoDo(true);
  $("inkFinger").onclick = () => { penOnly = !penOnly; LS.set("tbr.penOnly", penOnly); syncInkBar(); toast(penOnly ? "Only the pen writes. Fingers scroll." : "Fingers write too.", 1600); };
  $("inkClear").onclick = () => {
    const n = current, r = inkRec(n, false);
    if (!r || !r.strokes.length) { toast("There's no writing on this page.", 1400); return; }
    const a = { type: "clear", rid: r.id, bookId: r.bookId, docKey: r.docKey, page: r.page, strokes: r.strokes.slice() };
    inkAct(a, false); pushInk(a);
    toast("Cleared the writing on page " + n + ". Undo brings it back.", 2400);
  };
  $("inkDone").onclick = () => setDrawMode(false);
  document.addEventListener("keydown", e => {
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if ((e.key === "p" || e.key === "P") && !e.metaKey && !e.ctrlKey && !e.altKey && pdf && !$("readView").hidden) { e.preventDefault(); setDrawMode(!drawMode); return; }
    if (!drawMode) return;
    if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z")) { e.preventDefault(); e.stopPropagation(); inkUndoDo(e.shiftKey); }
    else if ((e.metaKey || e.ctrlKey) && (e.key === "y" || e.key === "Y")) { e.preventDefault(); e.stopPropagation(); inkUndoDo(true); }
    else if (e.key === "Escape") { e.stopPropagation(); setDrawMode(false); }
    else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.key === "e" || e.key === "E") { inkTool = "eraser"; syncInkBar(); }
      else if (e.key === "h" || e.key === "H") { inkBar.querySelector('[data-tool="hl"]').click(); }
      else if (e.key === "b" || e.key === "B") { inkBar.querySelector('[data-tool="pen"]').click(); }
    }
  }, true);
  bindInk($("inkLayer"), () => current);
  window.addEventListener("resize", () => setTimeout(() => redrawAllInk(), 60));
  syncInkBar();

  async function textInRect(n, r) {
    if (!pdf) return "";
    const hits = (await pageItems(n)).filter(it => {
      if (it.r < r.x || it.l > r.x + r.w) return false;
      const ov = Math.min(it.b, r.y + r.h) - Math.max(it.t, r.y);
      return ov > 0.4 * Math.min(it.b - it.t, r.h);
    });
    // trim partial items to the part inside the box horizontally (helps single-word marks)
    const parts = hits.map(it => {
      const cw = (it.r - it.l) / Math.max(1, it.s.length);
      let a = Math.max(0, Math.floor((r.x - it.l) / cw)), b = Math.min(it.s.length, Math.ceil((r.x + r.w - it.l) / cw));
      while (a > 0 && /\S/.test(it.s[a - 1])) a--;
      while (b < it.s.length && /\S/.test(it.s[b])) b++;
      return { t: it.t, l: it.l, s: it.s.slice(a, b) };
    }).filter(p => p.s.trim());
    parts.sort((a, b) => (Math.abs(a.t - b.t) < 0.006 ? a.l - b.l : a.t - b.t));
    let out = "", lastT = null;
    for (const h of parts) { if (lastT !== null) out += Math.abs(h.t - lastT) < 0.006 ? " " : "\n"; out += h.s.trim(); lastT = h.t; }
    return out.replace(/[ \t]+/g, " ").trim().slice(0, 1500);
  }

  function growNote(t) { if (!t || !t.isConnected || t.hidden) { if (t) requestAnimationFrame(() => { if (t.isConnected && !t.hidden) growNote(t); }); return; } t.style.height = "auto"; t.style.height = (t.scrollHeight + 2) + "px"; }
  // Notes being written survive the list being redrawn (a save echoing back from the account, a new mark, a page change)
  const noteDrafts = new Map(); // mark id -> { v, open, focus, s, e }
  let markListDrawing = false, markListDirty = false, markListTimer = null, ptrDown = false;
  document.addEventListener("pointerdown", () => { ptrDown = true; }, true);
  document.addEventListener("pointerup", () => { ptrDown = false; }, true);
  document.addEventListener("pointercancel", () => { ptrDown = false; }, true);
  const editingNote = () => { const ae = document.activeElement; return !!(ae && mList && mList.contains(ae) && ae.classList && ae.classList.contains("mnote")); };
  // redraw a little later, once no note has the cursor and no click is half-done
  function markListLater() {
    clearTimeout(markListTimer);
    markListTimer = setTimeout(() => { if (!markListDirty) return; if (editingNote() || ptrDown) return markListLater(); renderMarkList(); }, 350);
  }
  function renderMarkList() {
    if (mList && editingNote()) { markListDirty = true; return; } // the list waits until the note is finished
    markListDirty = false; clearTimeout(markListTimer);
    const sc = mList ? mList.closest(".scroll") : null, top = sc ? sc.scrollTop : 0;
    markListDrawing = true;
    try { renderMarkList0(); } finally { markListDrawing = false; }
    if (sc) sc.scrollTop = top;
    if (mList) mList.querySelectorAll("textarea.mnote").forEach(t => { if (!t.hidden) growNote(t); });
    for (const [id, d] of noteDrafts) {
      if (!d.focus) continue;
      const ta = mList.querySelector('[data-id="' + id + '"] textarea.mnote');
      if (ta && !ta.hidden) { ta.focus({ preventScroll: true }); try { ta.setSelectionRange(d.s ?? ta.value.length, d.e ?? ta.value.length); } catch (e) {} }
      break;
    }
  }
  function wireNote(m, note, max) {
    const d = noteDrafts.get(m.id);
    if (d && typeof d.v === "string") note.value = d.v;
    let t = null;
    const remember = () => { const dd = noteDrafts.get(m.id) || {}; Object.assign(dd, { v: note.value, open: true, s: note.selectionStart, e: note.selectionEnd }); noteDrafts.set(m.id, dd); return dd; };
    const save = async () => {
      clearTimeout(t); t = null;
      const v = note.value;
      await saveMark(m.id, { note: v.slice(0, max) });
      const dd = noteDrafts.get(m.id);
      if (dd && !dd.focus && dd.v === v) noteDrafts.delete(m.id);
    };
    note.addEventListener("input", () => { growNote(note); remember().focus = true; clearTimeout(t); t = setTimeout(save, 700); });
    note.addEventListener("keyup", () => { if (noteDrafts.has(m.id)) remember(); });
    note.addEventListener("focus", () => { remember().focus = true; });
    note.addEventListener("blur", () => {
      if (markListDrawing) return; // the list is being redrawn: the draft is kept and focus comes back
      const dd = remember(); dd.focus = false;
      save().then(() => { if (markListDirty) markListLater(); });
    });
    return { draft: d, save };
  }
  function renderMarkList0() {
    if (!mScope) return;
    { const cm = courseMode(), noun = cm && book ? KINDS[book.kind].noun : "book"; const o = mScope.querySelector('option[value="book"]'), a = mScope.querySelector('option[value="all"]'); if (o) o.textContent = cm ? "This " + (noun === "lecture notes" ? "lecture" : noun) : "This book"; if (a) a.textContent = cm ? "All my material" : "All books"; }
    if (courseMode()) return renderCourseMarks();
    const scope = mScope.value, f = mFilter.value.trim().toLowerCase(), bid = book ? book.id : null;
    const list = marks
      .filter(m => scope === "all" || (scope === "page" ? here(m) : (m.bookId || "theban") === bid))
      .filter(m => !f || ((m.text || "") + " " + (m.note || "")).toLowerCase().includes(f))
      .sort((a, b) => ((a.bookTitle || "").localeCompare(b.bookTitle || "")) || a.page - b.page || a.y - b.y);
    mList.textContent = "";
    for (const c of ["blue", "green", "pink"]) {
      const items = list.filter(m => (m.color || "green") === c);
      if (!items.length) continue;
      const sec = document.createElement("div"); sec.className = "mcat";
      const h = document.createElement("h4"); const dot = document.createElement("span"); dot.className = "dotc c-" + c;
      const sm = document.createElement("small"); sm.textContent = "· " + items.length;
      h.append(dot, c === "blue" ? "Older blue marks" : CATS[c].label, sm); sec.appendChild(h);
      for (const m of items) sec.appendChild(markItem(m, scope === "all"));
      mList.appendChild(sec);
    }
    if (list.length) mEmpty.hidden = true;
    else if (marks.length && (f || scope !== "book")) { mEmpty.hidden = false; mEmpty.textContent = "No marks match. Try another view or clear the search."; }
    else { mEmpty.hidden = false; mEmpty.innerHTML = "Pick a colour in the top bar, then drag across the page:<br><b>green</b> for a name or one-word idea, <b>yellow</b> for a long passage, <b>pink</b> for a phrase to remember. <b>Blue</b> sends a word to Vocabulary.<br>Shortcut keys 1–4 pick the colour."; }
    mList.querySelectorAll("textarea.mnote").forEach(growNote);
    updateCounts();
  }
  function markItem(m, showBook) {
    const el = document.createElement("div"); el.className = "mitem c-" + (m.color || "yellow"); el.dataset.id = m.id;
    const head = document.createElement("div"); head.className = "mhead";
    const pg = document.createElement("button"); pg.className = "linkbtn"; pg.type = "button";
    const pp = (m.bookId || "theban") === "theban" && m.page > 24 ? " (book " + (m.page - 24) + ")" : "";
    pg.textContent = (showBook && m.bookTitle ? m.bookTitle + " · " : "") + "p. " + m.page + pp + (m.section ? " · " + m.section : "");
    pg.title = "Go to this page"; pg.onclick = () => { goTo(m.bookId || "theban", m.docKey || "theban-main", m.page); flashHl(m.id); };
    const del = document.createElement("button"); del.className = "del"; del.type = "button"; del.textContent = "×";
    del.setAttribute("aria-label", "Delete this mark"); del.onclick = () => removeMark(m.id);
    head.append(pg, del);
    const tx = document.createElement("div"); tx.className = "mtext" + (m.text ? "" : " none");
    tx.textContent = m.text || "Marked area (no readable text found here)";
    const note = document.createElement("textarea"); note.className = "mnote"; note.rows = 1;
    note.placeholder = "Add a note…"; note.value = m.note || ""; note.setAttribute("aria-label", "Note for this mark");
    wireNote(m, note, 2000);
    const act = document.createElement("div"); act.className = "mactions";
    const askB = document.createElement("button"); askB.className = "linkbtn"; askB.type = "button"; askB.textContent = "Ask Claude about this";
    askB.onclick = () => askAboutMark(m);
    const sel = document.createElement("select"); sel.setAttribute("aria-label", "Move to another list");
    [["green", "Names & ideas"], ["yellow", "Passages"], ["pink", "To remember"]].forEach(([v, l]) => { const o = document.createElement("option"); o.value = v; o.textContent = "Move to: " + l; sel.appendChild(o); });
    if (m.color === "blue") { const o = document.createElement("option"); o.value = "blue"; o.textContent = "Move to: …"; sel.prepend(o); }
    sel.value = m.color || "yellow";
    sel.onchange = () => saveMark(m.id, { color: sel.value });
    const toVocab = document.createElement("button"); toVocab.className = "linkbtn"; toVocab.type = "button"; toVocab.textContent = "Add to Vocabulary";
    toVocab.hidden = !m.text || m.text.length > 60 || (book && isCourseItem(book));
    toVocab.onclick = () => { if (here(m) || (m.bookId || "theban") === (book && book.id)) lookUp(m.text, { bookId: m.bookId || "theban", docKey: m.docKey || "theban-main", page: m.page, x: m.x, y: m.y, w: m.w, h: m.h }); };
    const aiNote = document.createElement("button"); aiNote.className = "linkbtn"; aiNote.type = "button"; aiNote.textContent = m.note ? "Rewrite note with Claude" : "Write note with Claude";
    aiNote.onclick = () => writeMarkNote(m, note, aiNote);
    act.append(aiNote, askB, toVocab, sel);
    el.append(head, tx, note, act);
    return el;
  }
  // ---------- Marks for course material: a picture of the marked area, study categories, Claude explanations ----------
  const snapCache = new Map(), snapDocs = new Map();
  async function pdfFor(bid, key) {
    if (pdf && doc && doc.key === key) return pdf;
    if (snapDocs.has(key)) return snapDocs.get(key);
    const b = books.find(x => x.id === bid); const f = b && (b.files || []).find(x => x.key === key); if (!f) return null;
    const blob = await getFileBlob(f); if (!blob) return null;
    const pr = pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    if (snapDocs.size >= 2) { const [k0, v0] = snapDocs.entries().next().value; snapDocs.delete(k0); try { (await v0).destroy(); } catch (e) {} }
    snapDocs.set(key, pr); return pr;
  }
  async function snapOf(m, maxW) {
    const k = [m.id, m.x, m.y, m.w, m.h].join(":");
    if (snapCache.has(k)) return snapCache.get(k);
    const job = (async () => {
      const d = await pdfFor(m.bookId, m.docKey); if (!d) return null;
      const pg = await d.getPage(m.page), v1 = pg.getViewport({ scale: 1 });
      const pad = 0.008, rx = Math.max(0, m.x - pad), ry = Math.max(0, m.y - pad), rw = Math.min(1 - rx, m.w + 2 * pad), rh = Math.min(1 - ry, m.h + 2 * pad);
      const scale = Math.min(4, Math.max(1.2, (maxW || 900) / Math.max(1, rw * v1.width)));
      const vp = pg.getViewport({ scale });
      const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(rw * vp.width)); cv.height = Math.max(1, Math.round(rh * vp.height));
      const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: g, viewport: vp, transform: [1, 0, 0, 1, -rx * vp.width, -ry * vp.height] }).promise;
      const blob = await new Promise(r => cv.toBlob(r, "image/png")); cv.width = 0;
      return blob ? { blob, url: URL.createObjectURL(blob) } : null;
    })().catch(() => null);
    snapCache.set(k, job);
    const out = await job; if (!out) snapCache.delete(k); return out;
  }
  function renderCourseMarks() {
    const scope = mScope.value, f = mFilter.value.trim().toLowerCase(), bid = book ? book.id : null;
    const list = marks
      .filter(m => scope === "all" ? isCourseItem(books.find(b => b.id === m.bookId)) : scope === "page" ? here(m) : m.bookId === bid)
      .filter(m => !f || ((m.note || "") + " " + (m.text || "") + " " + CCATS[m.color || "yellow"].label + " p. " + m.page).toLowerCase().includes(f))
      .sort((a, b) => ((a.bookTitle || "").localeCompare(b.bookTitle || "")) || a.page - b.page || a.y - b.y);
    mList.textContent = "";
    for (const c of ["blue", "green", "pink"]) {
      const items = list.filter(m => (m.color || "green") === c);
      if (!items.length) continue;
      const sec = document.createElement("div"); sec.className = "mcat";
      const h = document.createElement("h4"); const dot = document.createElement("span"); dot.className = "dotc c-" + c;
      const sm = document.createElement("small"); sm.textContent = "· " + items.length;
      h.append(dot, CCATS[c].label, sm); sec.appendChild(h);
      for (const m of items) sec.appendChild(courseMarkItem(m, scope === "all"));
      mList.appendChild(sec);
    }
    if (list.length) mEmpty.hidden = true;
    else if (f || scope !== "book") { mEmpty.hidden = false; mEmpty.textContent = "No marks match. Try another view or clear the search."; }
    else { mEmpty.hidden = false; mEmpty.innerHTML = "Draw a box around anything on a slide, then choose <b>? Unclear</b>, <b>Learn</b> or <b>Exam</b>. Claude explains Unclear marks in a few sentences; Learn marks become flashcards."; }
    updateCounts();
  }
  function courseMarkItem(m, showBook) {
    const c = m.color || "yellow";
    const el = document.createElement("div"); el.className = "cmitem c-" + c; el.dataset.id = m.id;
    const head = document.createElement("div"); head.className = "mhead";
    const pg = document.createElement("button"); pg.className = "linkbtn"; pg.type = "button";
    pg.textContent = (showBook && m.bookTitle ? m.bookTitle + " · " : "") + "p. " + m.page;
    pg.title = "Go to this page"; pg.onclick = () => { goTo(m.bookId, m.docKey, m.page); flashHl(m.id); };
    const sel = document.createElement("select"); sel.setAttribute("aria-label", "Type of mark");
    Object.entries(CCATS).filter(([, k]) => !k.alias).forEach(([v, k]) => { const o = document.createElement("option"); o.value = v; o.textContent = k.label; sel.appendChild(o); });
    sel.value = c; sel.onchange = () => saveMark(m.id, { color: sel.value });
    const del = document.createElement("button"); del.className = "del"; del.type = "button"; del.textContent = "×";
    del.setAttribute("aria-label", "Delete this mark"); del.onclick = () => removeMark(m.id);
    head.append(pg, sel, del);
    const img = document.createElement("img"); img.className = "msnap wait"; img.alt = "The area you marked on page " + m.page;
    snapOf(m).then(sn => { if (sn) { img.src = sn.url; img.classList.remove("wait"); } else { img.replaceWith(Object.assign(document.createElement("div"), { className: "hint", textContent: "Open this " + (KINDS[(books.find(b => b.id === m.bookId) || {}).kind] || KINDS.lecture).noun + " to see the marked area." })); } });
    img.onclick = () => { if (img.src) zoomImg(img.src, img.alt); };
    const noteView = document.createElement("div"); noteView.className = "cmnote mdtext"; noteView.hidden = !m.note;
    if (m.note) noteView.innerHTML = md(m.note);
    const note = document.createElement("textarea"); note.className = "mnote"; note.rows = 2; note.hidden = !!m.note;
    note.placeholder = "Your note (you can write formulas as $...$)"; note.value = m.note || ""; note.setAttribute("aria-label", "Note for this mark");
    const wn = wireNote(m, note, 4000);
    const openEditor = () => { note.hidden = false; noteView.hidden = true; edit.textContent = "Done"; growNote(note); };
    const closeEditor = () => {
      const v = note.value.trim();
      if (v) { noteView.innerHTML = md(note.value); noteView.hidden = false; edit.textContent = "Edit note"; }
      else { noteView.hidden = true; edit.textContent = "Add note"; }
      note.hidden = true;
      const dd = noteDrafts.get(m.id); if (dd) { dd.open = false; dd.focus = false; }
    };
    note.addEventListener("blur", () => { if (markListDrawing) return; setTimeout(() => { if (note.isConnected && document.activeElement !== note && !note.hidden) closeEditor(); }, 0); });
    note.addEventListener("keydown", e => { if ((e.key === "Enter" && (e.metaKey || e.ctrlKey)) || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); note.blur(); } });
    const act = document.createElement("div"); act.className = "mactions";
    const aiBox = document.createElement("div"); aiBox.className = "cmai mdtext";
    const expl = document.createElement("button"); expl.className = "linkbtn cm-explain"; expl.type = "button";
    const moreB = document.createElement("button"); moreB.className = "linkbtn"; moreB.type = "button"; moreB.textContent = "More";
    const paintAi = (ai, more) => {
      aiBox.hidden = !ai; aiBox.innerHTML = ai ? md(ai) + (more ? '<div class="cmai-more">' + md(more) + "</div>" : "") : "";
      expl.textContent = ai ? "Explain again" : "Explain"; moreB.hidden = !ai || !!more;
    };
    paintAi(m.ai, m.aiMore);
    expl.onclick = () => explainMark(m.id, aiBox, expl, false, paintAi);
    moreB.onclick = () => explainMark(m.id, aiBox, moreB, true, paintAi);
    const askB = document.createElement("button"); askB.className = "linkbtn"; askB.type = "button"; askB.textContent = "Ask a follow-up";
    askB.onclick = () => askAboutCourseMark(m);
    const edit = document.createElement("button"); edit.className = "linkbtn"; edit.type = "button"; edit.textContent = m.note ? "Edit note" : "Hide note";
    edit.onmousedown = e => e.preventDefault(); // keep the cursor in the note until the click decides what to do
    edit.onclick = () => { if (note.hidden) { openEditor(); note.focus(); } else { wn.save(); closeEditor(); note.blur(); } };
    if (!m.note) { note.hidden = true; edit.textContent = "Add note"; }
    if (wn.draft && wn.draft.open) openEditor();
    act.append(expl, moreB, askB, edit);
    el.append(head, img, aiBox, noteView, note, act);
    return el;
  }
  const MARK_ASK = {
    blue: "Give the one idea or missing step that makes it click.",
    green: "Start with **Definition.**, **Theorem.**, **Formula.** or **Method.** (whichever it is), then say what it means in plain words and the one condition people forget.",
    pink: "Name the typical exam question about it and say in one line how to answer it."
  };
  MARK_ASK.yellow = MARK_ASK.green;
  // more = false: a 2-4 sentence answer saved as m.ai; more = true: a longer expansion saved as m.aiMore. Your own note (m.note) is never touched.
  async function explainMark(id, box, btn, more, paint) {
    const m = marks.find(x => x.id === id); if (!m) return;
    const sample = await getSample();
    if (!sample) { setMStatus("Claude isn't available right now.", true); return; }
    const b = books.find(x => x.id === m.bookId) || book, c = (m.color === "yellow" || !m.color) ? "green" : m.color;
    btn.disabled = true; box.hidden = false; box.classList.add("pending");
    const base = more ? md(m.ai || "") : "";
    box.innerHTML = base + '<p class="hint">' + (more ? "Claude is expanding this…" : "Claude is looking at what you marked…") + "</p>";
    let images = null, pageCtx = "";
    try { const lim = sample.limits ? await sample.limits() : null; if (lim && lim.images) { const sn = await snapOf(m, 1400); if (sn) images = [sn.blob]; } } catch (e) {}
    try {
      if (images && pdf && here(m) && (await imageSlots(sample)) >= 2) { const pj = await pageJpeg(pdf, m.page); if (pj) { images.push(pj); pageCtx = "\nThe second image is the whole page, for context only.\n"; } }
      else if (!images && pdf && here(m)) pageCtx = "\nExtracted text of the whole page, for context only (formulas in it are garbled):\n\"\"\"\n" + (await pageText(m.page)).slice(0, 3500) + "\n\"\"\"\n";
    } catch (e) {}
    const what = "A university student marked an area of page " + m.page + " of " + bookLine(b) + " as \"" + CCATS[c].label + "\". " +
      (images ? "The first image shows exactly what they marked. They can see it, so do not restate or copy it." : "Text of the marked area (formulas may be garbled; reconstruct them): \"" + (m.text || "") + "\"") + "\n" + pageCtx;
    const prompt = more
      ? what + "\nThe short explanation they already have:\n\"\"\"\n" + (m.ai || "") + "\n\"\"\"\n" +
        "Expand it in at most 180 words: one tiny worked example, the assumptions, and what each symbol means if it isn't obvious. Do not repeat the short explanation. " + MATH + "Markdown without headings. Write in the language of the material. No preamble."
      : what + "\nAnswer in 2 to 4 sentences, at most 60 words, plain Markdown without headings or lists. Lead with the core idea. " + MARK_ASK[c] + " " + MATH + "Use only the notation of the material, and LaTeX only where a symbol is unavoidable. Write in the language of the material. No preamble.";
    try {
      const res = await sample(prompt, Object.assign({ task: more ? "explainMore" : "explainMark", cache: false, onText: ({ text }) => { if (text && text !== "Thinking...") box.innerHTML = more ? base + '<div class="cmai-more">' + md(text) + "</div>" : md(text); } }, images ? { images } : {}));
      const txt = ((res && res.text) || "").trim(); if (!txt) throw { code: "empty" };
      const patch = more ? { aiMore: txt.slice(0, 4000) } : { ai: txt.slice(0, 2000), aiMore: "" };
      await saveMark(m.id, patch);
      paint(more ? m.ai : patch.ai, more ? patch.aiMore : "");
    } catch (e) {
      paint(m.ai, m.aiMore);
      if (!(e && e.code === "aborted")) setMStatus(e && e.code === "rate_limited" ? "Too many requests just now. Wait a minute and try again." : e && e.code === "cap_reached" ? e.message : "Couldn't explain it this time. Try again.", true);
    }
    box.classList.remove("pending"); btn.disabled = false;
  }
  async function askAboutCourseMark(m) {
    const away = !here(m);
    if (away) goTo(m.bookId, m.docKey, m.page);
    if (isPhone()) openSide(false);
    const sn = await snapOf(m, 1400);
    const q = "About what I marked on page " + m.page + (m.ai ? ". You explained: " + m.ai + "\nMy follow-up: explain it in more depth." : ": explain it.") + (m.note ? " My note: " + m.note : "");
    setTimeout(() => ask(q, sn ? { images: [sn.blob], what: "the area the student marked" } : null), away ? 700 : 0);
  }
  mScope.onchange = renderMarkList; mFilter.oninput = renderMarkList;
  function flashHl(id) { setTimeout(() => { const d = document.querySelector('.marklayer [data-id="' + id + '"]'); if (d) { d.scrollIntoView({ block: "center", behavior: "smooth" }); d.classList.add("flash"); setTimeout(() => d.classList.remove("flash"), 1400); } }, 500); }
  async function saveMark(id, patch) {
    const m = marks.find(x => x.id === id); if (!m) return;
    const upd = Object.assign({}, m, patch);
    if (JSON.stringify(upd) === JSON.stringify(m)) return;
    marks = marks.map(x => (x.id === id ? upd : x));
    if (!("note" in patch) || Object.keys(patch).length > 1 || !!(m.note) !== !!(upd.note)) renderMarks();
    if (patch.color) renderMarkList();
    try { await markStore.save(upd); setMStatus(""); } catch (e) { setMStatus("That change couldn't be saved. Try again.", true); }
  }
  async function removeMark(id) {
    marks = marks.filter(m => m.id !== id); renderMarks(); renderMarkList();
    try { await markStore.remove(id); } catch (e) { setMStatus("That mark couldn't be deleted. Try again.", true); }
  }
  async function writeMarkNote(m, ta, btn) {
    const sample = await getSample();
    if (!sample) { setMStatus("Claude isn't available in this view. Open this page on claude.ai while signed in.", true); return; }
    const b = books.find(x => x.id === (m.bookId || "theban")) || book;
    btn.disabled = true; const old = ta.value; ta.value = ""; ta.placeholder = "Claude is writing a note…"; ta.classList.add("pending");
    let pageCtx = "", nimgs = null;
    try {
      const slots = await imageSlots(sample);
      if (slots) {
        nimgs = [];
        const sn = await snapOf(Object.assign({}, m, { bookId: m.bookId || "theban", docKey: m.docKey || "theban-main" }), 1200); if (sn) nimgs.push(sn.blob);
        if (slots >= 2 && pdf && here(m)) { const pj = await pageJpeg(pdf, m.page); if (pj) nimgs.push(pj); }
        if (!nimgs.length) nimgs = null;
      }
      if (nimgs) pageCtx = "\nAttached: a close-up of exactly what they marked" + (nimgs.length > 1 ? ", then the whole page" : "") + ". Read the images directly; the quoted text above came from the PDF and may contain errors.\n";
      else if (pdf && here(m)) { const [p0, p1] = await Promise.all([pageText(m.page - 1), pageText(m.page)]); pageCtx = "\nOCR text of that page and the one before (may contain errors):\n\"\"\"\n" + p0.slice(-2500) + "\n---\n" + p1 + "\n\"\"\"\n"; }
    } catch (e) {}
    const kind = { green: "a name or one-word idea", yellow: "a long passage", pink: "a phrase the reader wants to remember", blue: "a word" }[m.color || "yellow"];
    const prompt =
      "Write a short study note for a reader of " + (b ? "\"" + b.title + "\"" + (b.author ? " by " + b.author : "") + (b.edition ? ", " + b.edition : "") : "a book") + ".\n" +
      "They marked " + kind + " on page " + m.page + (m.section ? " (" + m.section + ")" : "") + ":\n\"" + (m.text || "(no readable text)") + "\"\n" + pageCtx +
      (old ? "\nTheir existing note, to improve on rather than repeat: \"" + old + "\"\n" : "") +
      "\nThe note should explain what this is and why it matters here. " +
      (m.color === "green" ? "For a name: who or what it is, and its role in this book. For an idea: what it means and how the author uses it. " : m.color === "yellow" ? "Say what the passage means in plain words and what it shows. " : m.color === "pink" ? "Say what the phrase means and why it is worth remembering, with one way to apply or recall it. " : "") +
      "2 to 4 sentences, plain text, no headings, no lists, no quotation of the whole passage. Don't reveal events later in the book than page " + m.page + ". Write in English.";
    try {
      const res = await sample(prompt, Object.assign({ task: "markNote", cache: false, onText: ({ text }) => { if (text && text !== "Thinking...") { ta.value = text; growNote(ta); } } }, nimgs ? { images: nimgs } : {}));
      const txt = ((res && res.text) || "").trim();
      if (!txt) throw { code: "empty" };
      ta.value = txt; growNote(ta);
      await saveMark(m.id, { note: txt.slice(0, 2000) });
      btn.textContent = "Rewrite note with Claude";
    } catch (e) {
      ta.value = old; growNote(ta);
      setMStatus(e && e.code === "not_granted" ? "Claude wasn't given permission. Try again and allow it when prompted." : e && e.code === "rate_limited" ? "Too many requests just now. Wait a minute and try again." : "Couldn't write the note this time. Try again.", true);
    }
    ta.placeholder = "Add a note…"; ta.classList.remove("pending"); btn.disabled = false;
  }
  function askAboutMark(m) {
    const away = !here(m);
    if (away) goTo(m.bookId || "theban", m.docKey || "theban-main", m.page);
    if (isPhone()) openSide(false);
    const q = m.text ? "Explain this, which I marked on page " + m.page + ":\n\"" + m.text + "\"" + (m.note ? "\nMy note: " + m.note : "") : "Explain the part of page " + m.page + " I marked." + (m.note ? " My note: " + m.note : "");
    setTimeout(() => ask(q), away ? 600 : 0);
  }
  const markReady = makeStore("marks", "tbr.marks", items => { marks = items.map(m => (!m.color || m.color === "yellow") ? Object.assign({}, m, { color: "green" }) : m); renderMarks(); renderMarkList(); try { p2Remark(); } catch (e) {} if (typeof renderSlider === "function") try { renderSlider(); } catch (e) {} },
    () => setMStatus("Your saved marks couldn't be loaded right now. New marks are kept in this browser.", true)).then(s => (markStore = s));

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

  // ---------- Imports prepared for you (notes and files waiting for a matching book) ----------
  let importing = false;
  async function runImports() {
    if (importing) return; importing = true;
    try {
      const c = await dbReady; if (!c) return;
      await libReady;
      let snap; try { snap = await c.db.collection("inbox").get(); } catch (e) { return; }
      let nNotes = 0, nFiles = 0, nCourses = 0, target = null;
      for (const d of snap.docs) {
        const it = d.data(); if (!it) continue;
        if (it.kind === "compress-all") { if (!compressingAll) compressAll(ok => { if (ok) { try { c.db.doc("inbox/" + d.id).delete(); } catch (e) {} } }); continue; }
        if (it.kind === "defsheet" && it.match) {
          const mt = String(it.match.title || "").toLowerCase();
          const tb = books.find(x => isCourseItem(x) && mt && (x.title || "").toLowerCase().includes(mt));
          if (tb && !defBusy.has(tb.id) && !(tb.files || []).some(f => f.defsheet)) {
            defBusy.add(tb.id);
            const say = t => { if (!$("libView").hidden) toastLib("“" + tb.title + "”: " + t); else toast(t, 4000); };
            addDefSheet(tb, say).then(r => { toast(r.none ? "No definitions found in “" + tb.title + "”." : "Definitions sheet added to “" + tb.title + "”: " + r.count + " definitions. Find it under Study → Notes.", 6000); try { c.db.doc("inbox/" + d.id).delete(); } catch (e) {} }).catch(e => toast(defErr(e), 6000)).finally(() => defBusy.delete(tb.id));
          } else if (tb && (tb.files || []).some(f => f.defsheet)) { try { await c.db.doc("inbox/" + d.id).delete(); } catch (e) {} }
          continue;
        }
        if (it.kind === "course" && it.title) {
          try {
            const norm = t => String(t || "").toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
            const nt = norm(it.title);
            const ex = books.find(x => isCourse(x) && ((it.elearningId && x.elearningId === it.elearningId) || (norm(x.title) && (norm(x.title).includes(nt) || nt.includes(norm(x.title))))));
            if (ex) {
              const upd = { elearningId: it.elearningId || ex.elearningId || null, link: it.link || ex.link || "", author: ex.author || it.author || "", year: ex.year || it.year || "", place: ex.place || it.place || "" };
              if (Object.keys(upd).some(k => (ex[k] || null) !== (upd[k] || null))) await libStore.save(Object.assign({}, ex, upd));
            } else {
              await libStore.save({ id: rid("c-"), kind: "course", title: String(it.title).slice(0, 200), author: String(it.author || ""), year: String(it.year || ""), place: String(it.place || ""), themes: [], files: [], added: Date.now() + (+it.order || 0), elearningId: it.elearningId || null, link: String(it.link || "") });
              nCourses++;
            }
            try { await c.db.doc("inbox/" + d.id).delete(); } catch (e) {}
          } catch (e) {}
          continue;
        }
        if (!it.match) continue;
        const mt = String(it.match.title || "").toLowerCase(), ma = String(it.match.author || "").toLowerCase();
        const b = books.find(x => !isCourse(x) && (mt && (x.title || "").toLowerCase().includes(mt)) && (!ma || (x.author || "").toLowerCase().includes(ma)));
        if (!b) continue;
        try {
          if (it.kind === "note") {
            const fresh = books.find(x => x.id === b.id) || b;
            if (!(fresh.files || []).some(f => f.fromNote === "n-" + d.id)) {
              const text = "# " + String(it.title || "Note") + "\n\n" + (it.source ? "*" + String(it.source) + "*\n\n" : "") + String(it.body || "");
              const rec = await makeMdFile(String(it.title || "Note"), text, { fromNote: "n-" + d.id });
              await libStore.save(Object.assign({}, books.find(x => x.id === b.id) || fresh, { files: (fresh.files || []).concat([rec]) }));
              nNotes++;
            }
          } else if (it.kind === "file" && it.assetId) {
            const fresh = books.find(x => x.id === b.id) || b;
            if (!(fresh.files || []).some(f => f.assetId === it.assetId)) {
              const files = (fresh.files || []).concat([{ key: "f-" + d.id, name: String(it.name || "File.pdf").slice(0, 160), type: it.type === "application/pdf" || /^image\//.test(it.type || "") ? it.type : "application/pdf", size: +it.size || 0, role: "extra", assetId: String(it.assetId) }]);
              await libStore.save(Object.assign({}, fresh, { files }));
              nFiles++;
            }
          }
          target = b;
          try { await c.db.doc("inbox/" + d.id).delete(); } catch (e) {}
        } catch (e) {}
      }
      if (nCourses) { const m = "Added " + nCourses + (nCourses === 1 ? " course" : " courses") + " from eLearning."; if (!$("libView").hidden) toastLib(m); else toast(m, 4000); }
      if (nNotes || nFiles) {
        const tot = nNotes + nFiles;
        const msg = "Added " + tot + (tot === 1 ? " material" : " materials") + " to “" + target.title + "”.";
        if (!$("libView").hidden) toastLib(msg); else toast(msg, 4000);
      }
    } catch (e) {} finally { importing = false; }
  }

  let inboxWatching = false, inboxPending = 0;
  async function watchInbox() {
    if (inboxWatching) return; inboxWatching = true;
    const c = await dbReady; if (!c) return;
    try {
      c.db.collection("inbox").onSnapshot(snap => { inboxPending = snap.size || snap.docs.length; if (inboxPending) runImports(); }, () => {});
    } catch (e) {}
  }
  watchInbox();


  // =====================================================================
  // Redesign: home dashboard, spaced-repetition review, command palette,
  // keyboard sheet, focus timer, exports
  // =====================================================================
  const RD_IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
  const RD_MOD = RD_IS_MAC ? "⌘" : "Ctrl";
  const rdIcon = n => '<svg class="i" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const rdEsc = s => esc(String(s == null ? "" : s));
  const RD_DAY = 86400000;
  function gtoast(t, ms) {
    let el = $("gToast");
    if (!el) { el = document.createElement("div"); el.id = "gToast"; el.className = "gtoast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.textContent = t; el.hidden = false; clearTimeout(gtoast.t); gtoast.t = setTimeout(() => { el.hidden = true; }, ms || 3400);
  }
  const rdSay = (t, ms) => { if (!$("readView").hidden) toast(t, ms || 3400); else gtoast(t, ms); };
  const inField = e => { const tg = (e.target && e.target.tagName || "").toLowerCase(); return tg === "input" || tg === "textarea" || tg === "select" || (e.target && e.target.isContentEditable); };
  const anyOverlayOpen = () => !$("dlg").hidden || !$("cdlg").hidden || !!document.querySelector(".cmdk, #rvOv, #keysOv");

  // ---------- Spaced repetition (SM-2 style, per word, saved with the word) ----------
  const isDue = w => !w.srs || (w.srs.due || 0) <= Date.now();
  const dueWords = list => (list || words).filter(w => w && w.word && isDue(w));
  function rdLevel(w) { const s = w.srs; if (!s || !s.reps) return 0; const iv = s.ivl || 0; return iv >= 21 ? 4 : iv >= 7 ? 3 : iv >= 2 ? 2 : 1; }
  function fmtIvl(d) { const m = d * 1440; return m < 60 ? Math.max(1, Math.round(m)) + " min" : d < 1 ? Math.round(d * 24) + " h" : d < 30 ? Math.round(d) + " d" : d < 365 ? Math.round(d / 30) + " mo" : (d / 365).toFixed(1) + " y"; }
  function fmtWhen(ts) { const d = (ts - Date.now()) / RD_DAY; return d <= 0 ? "now" : "in " + fmtIvl(d); }
  function levelDots(w) {
    const s = document.createElement("span"), lv = rdLevel(w);
    s.className = "lvl" + (w.srs && isDue(w) ? " due" : "");
    s.title = ["New: not reviewed yet", "Learning", "Getting there", "Familiar", "Known"][lv] + (w.srs ? " · next review " + fmtWhen(w.srs.due) : "");
    s.setAttribute("aria-label", s.title);
    for (let i = 0; i < 4; i++) { const d = document.createElement("i"); if (i < lv) d.className = "on"; s.appendChild(d); }
    return s;
  }
  function srsNext(s0, g) {
    const s = Object.assign({ ease: 2.5, ivl: 0, reps: 0, lapses: 0 }, s0 || {});
    let ivl;
    if (g === 1) { s.lapses++; s.reps = 0; s.ease = Math.max(1.3, s.ease - 0.2); ivl = 10 / 1440; }
    else if (g === 2) { s.ease = Math.max(1.3, s.ease - 0.15); ivl = s.reps === 0 ? 0.5 : Math.max(1, s.ivl * 1.2); s.reps++; }
    else if (g === 3) { ivl = s.reps === 0 ? 1 : s.reps === 1 ? 3 : Math.max(s.ivl + 1, s.ivl * s.ease); s.reps++; }
    else { ivl = s.reps === 0 ? 4 : Math.max(s.ivl + 2, s.ivl * s.ease * 1.3); s.ease = Math.min(3.2, s.ease + 0.15); s.reps++; }
    s.ivl = Math.round(ivl * 1000) / 1000; s.due = Date.now() + ivl * RD_DAY; s.last = Date.now();
    return s;
  }

  // A Learn mark is a flashcard: the front names it (from Claude's short answer), the back shows the marked area and the answer
  function learnCards(bookId) {
    return marks.filter(m => (m.color === "green" || m.color === "yellow") && m.ai && (!bookId || m.bookId === bookId)).map(m => {
      const kind = (String(m.ai).match(/^\*\*(Definition|Theorem|Formula|Method|Definition|Satz|Formel|Methode)\.?\*\*/i) || [])[1] || "Learn";
      const bk = books.find(b => b.id === m.bookId);
      return { id: "mk:" + m.id, mark: m, word: kind + " · p. " + m.page + (m.section ? " · " + m.section : ""), meaning: String(m.ai).replace(/^\*\*[^*]+\*\*\s*/, ""), srs: m.srs, bookId: m.bookId, bookTitle: bk ? bk.title : m.bookTitle, page: m.page };
    });
  }
  let rv = null;
  function startReview(opts) {
    const pool = (opts && opts.bookId ? words.filter(w => (w.bookId || "theban") === opts.bookId) : words).filter(w => w && w.word).concat(learnCards(opts && opts.bookId));
    if (!pool.length) { rdSay("No cards yet. Mark something as Learn, or add a term, first."); return; }
    const byDue = (a, b) => ((a.srs && a.srs.due) || 0) - ((b.srs && b.srs.due) || 0);
    let queue = dueWords(pool).sort(byDue), extra = false;
    if (!queue.length) { queue = pool.slice().sort(byDue).slice(0, 20); extra = true; }
    queue = queue.slice(0, 50);
    closeCmdk();
    const ov = document.createElement("div"); ov.className = "overlay"; ov.id = "rvOv";
    ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Review vocabulary");
    ov.addEventListener("click", e => { if (e.target === ov) closeReview(); });
    document.body.appendChild(ov);
    rv = { ov, queue, i: 0, shown: false, done: 0, firstOk: 0, seen: new Set(), total: queue.length, extra, rev: LS.get("tbr.rvDir", "en") === "hy", prev: document.activeElement, bookId: opts && opts.bookId };
    paintReview();
  }
  function closeReview() {
    if (!rv) return;
    const pf = rv.prev; rv.ov.remove(); rv = null;
    try { renderAllWords(); renderWords(); refreshHome(); } catch (e) {}
    if (pf && pf.focus) try { pf.focus(); } catch (e) {}
  }
  function paintReview() {
    const R = rv, ov = R.ov;
    const w = R.queue[R.i];
    const pct = Math.round(Math.min(R.done, R.total) / Math.max(1, R.total) * 100);
    let h = '<div class="rv"><div class="top"><button class="btn icon" type="button" data-a="close" aria-label="Close review">' + rdIcon("x") + '</button>' +
      '<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
      '<span>' + Math.min(R.done, R.total) + ' / ' + R.total + '</span>' +
      '<button class="btn" type="button" data-a="dir" title="Switch which side you see first">' + (R.rev ? "Armenian → English" : "English → Armenian") + '</button></div>';
    if (!w) {
      const acc = R.seen.size ? Math.round(R.firstOk / R.seen.size * 100) : 0;
      const nextDue = words.filter(x => x.srs && x.srs.due > Date.now()).sort((a, b) => a.srs.due - b.srs.due)[0];
      const more = dueWords(R.bookId ? words.filter(x => (x.bookId || "theban") === R.bookId) : words).length;
      h += '<div class="card2 done"><div class="from">Session complete</div><b>' + R.seen.size + (R.seen.size === 1 ? ' word' : ' words') + '</b>' +
        '<p style="margin:0;color:var(--text-2)">' + acc + '% remembered on the first try.' + (nextDue ? ' Next review ' + rdEsc(fmtWhen(nextDue.srs.due)) + '.' : '') + '</p>' +
        '<div class="acts2" style="display:flex;gap:8px;justify-content:center;margin-top:8px">' + (more ? '<button class="btn solid" type="button" data-a="more">Review ' + more + ' more</button>' : '') + '<button class="btn outline" type="button" data-a="close">Done</button></div></div>';
    } else {
      const bk = wBook(w), from = [bk ? bk.title : (w.bookTitle || ""), w.page ? "p. " + w.page : ""].filter(Boolean).join(" · ");
      const front = R.rev ? (w.armenian || w.word) : w.word;
      h += '<div class="card2"><div class="from">' + rdEsc(from || "Vocabulary") + (R.extra ? ' · extra practice' : '') + '</div>' +
        '<div class="word' + (R.rev ? ' hy" lang="hy' : '') + '">' + rdEsc(front) + '</div>' + (w.pos && !R.rev ? '<div class="pos2">' + rdEsc(w.pos) + '</div>' : '');
      if (R.shown) {
        h += '<div class="back">' + (R.rev ? '<div class="arm" style="font-family:var(--font-display);font-size:24px">' + rdEsc(w.word) + (w.pos ? ' <small style="display:inline;font-style:italic">' + rdEsc(w.pos) + '</small>' : '') + '</div>' : '') +
          (w.mark ? '<img class="rvsnap" alt="The area you marked">' : '') + (w.meaning ? '<div class="mean' + (w.mark ? ' mdtext' : '') + '">' + (w.mark ? md(w.meaning) : rdEsc(w.meaning)) + '</div>' : '') +
          (!R.rev && w.armenian ? '<div class="arm" lang="hy">' + rdEsc(w.armenian) + (w.armenianAlt ? '<small>' + rdEsc(w.armenianAlt) + '</small>' : '') + '</div>' : '') +
          (w.context ? '<div class="cx">' + rdEsc(w.context) + '</div>' : '') + '</div>';
      }
      h += '</div>';
      if (!R.shown) h += '<button class="btn solid reveal" type="button" data-a="show">Show answer <kbd>Space</kbd></button>';
      else {
        h += '<div class="grades">' + [[1, "Again"], [2, "Hard"], [3, "Good"], [4, "Easy"]].map(([g, l]) =>
          '<button type="button" class="g' + g + '" data-g="' + g + '">' + l + '<small>' + fmtIvl(srsNext(w.srs, g).ivl) + ' · ' + g + '</small></button>').join("") + '</div>';
      }
      h += '<div class="hintk">' + (R.shown ? 'How well did you know it? Press 1–4.' : 'Try to recall the ' + (R.rev ? 'English word' : 'meaning and Armenian') + ', then reveal.') + ' Esc closes.</div>';
    }
    h += '</div>';
    ov.innerHTML = h;
    { const im = ov.querySelector("img.rvsnap"); if (im && w && w.mark) snapOf(w.mark).then(sn => { if (sn) im.src = sn.url; else im.remove(); }); }
    ov.querySelectorAll("[data-a]").forEach(b => b.onclick = () => {
      const a = b.dataset.a;
      if (a === "close") closeReview();
      else if (a === "show") { R.shown = true; paintReview(); }
      else if (a === "dir") { R.rev = !R.rev; LS.set("tbr.rvDir", R.rev ? "hy" : "en"); paintReview(); }
      else if (a === "more") { const bid = R.bookId; closeReview(); startReview(bid ? { bookId: bid } : null); }
    });
    ov.querySelectorAll("[data-g]").forEach(b => b.onclick = () => gradeReview(+b.dataset.g));
    const f = ov.querySelector(".reveal, .grades .g3, .done .btn");
    if (f) f.focus({ preventScroll: true });
  }
  async function gradeReview(g) {
    const R = rv; if (!R || !R.shown) return;
    const w = R.queue[R.i]; if (!w) return;
    const first = !R.seen.has(w.id); R.seen.add(w.id);
    if (first && g >= 3) R.firstOk++;
    const nw = Object.assign({}, w, { srs: srsNext(w.srs, g) });
    if (g === 1) R.queue.push(nw); else R.done++;
    R.i++; R.shown = false; paintReview();
    try { if (nw.mark) await saveMark(nw.mark.id, { srs: nw.srs }); else if (store) await store.save(nw); } catch (e) { rdSay("That review couldn't be saved. Check your connection."); }
  }

  function refreshHome() {}

  // ---------- Exports ----------
  async function rdCopy(text, okMsg, out) {
    try { await navigator.clipboard.writeText(text); (out || rdSay)(okMsg); }
    catch (e) { (out || rdSay)("Copying isn't allowed here. Try again from a click."); }
  }
  function ankiText(list) {
    const h = s => esc(String(s || "")).replace(/\t|\n/g, " ");
    return ["#separator:tab", "#html:true", "#tags column:3"].concat(list.map(w => {
      const back = [h(w.meaning), w.armenian ? '<span lang="hy">' + h(w.armenian) + (w.armenianAlt ? " (" + h(w.armenianAlt) + ")" : "") + "</span>" : "", w.context ? "<i>" + h(w.context) + "</i>" : ""].filter(Boolean).join("<br>");
      const tag = (wBookTitle(w) || "vocab").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
      return [h(w.word) + (w.pos ? " <small>(" + h(w.pos) + ")</small>" : ""), back, tag].join("\t");
    })).join("\n");
  }
  function marksMarkdown() {
    const scope = $("mScope").value, bid = book ? book.id : null;
    const list = marks.filter(m => scope === "all" || (scope === "page" ? here(m) : (m.bookId || "theban") === bid))
      .sort((a, b) => (a.bookTitle || "").localeCompare(b.bookTitle || "") || a.page - b.page || a.y - b.y);
    if (!list.length) return "";
    const byBook = new Map();
    list.forEach(m => { const k = m.bookId || "theban"; if (!byBook.has(k)) byBook.set(k, []); byBook.get(k).push(m); });
    const out = [];
    for (const [k, ms] of byBook) {
      const b = books.find(x => x.id === k), cats = b && isCourseItem(b) ? CCATS : CATS;
      out.push("# " + ((b && b.title) || ms[0].bookTitle || "Book"), "");
      for (const c of ["green", "yellow", "pink", "blue"]) {
        const items = ms.filter(m => (m.color || "yellow") === c); if (!items.length) continue;
        out.push("## " + cats[c].label, "");
        items.forEach(m => {
          out.push("- **p. " + m.page + "** " + (m.text ? "“" + String(m.text).replace(/\s*\n\s*/g, " ").trim() + "”" : "(area on the page)"));
          if (m.note) out.push(String(m.note).split("\n").map(l => "  " + l).join("\n"));
        });
        out.push("");
      }
    }
    return out.join("\n").trim() + "\n";
  }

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
      { g: "Go to", t: "University of Bayreuth", s: "Your university courses", ic: "note", run: nav("courses") },
      { g: "Go to", t: "My courses", s: "Courses you made yourself", ic: "note", run: nav("mycourses") },
      { g: "Go to", t: "Schedule", s: "Your WS 26/27 timetable", ic: "cal", k: "schedule calendar week", run: nav("schedule") },
      { g: "Go to", t: "Study program", s: "3-year plan, FPSO, module book, TUM rules", ic: "note", k: "program plan fpso module book tum master", run: nav("program") },
      { g: "Go to", t: "Vocabulary", s: words.length + " words from every book", ic: "words", run: nav("words") },
      { g: "Study", t: "Review vocabulary", s: dueWords().length + " due now · flashcards with spaced repetition", ic: "spark", k: "flashcards anki srs", run: () => startReview() }
    );
    if (reading) {
      L.push(
        { g: "This document", t: "Ask Claude about this page", s: "Focus the question box", ic: "spark", key: "/", run: () => { closeCmdk(); qBox.focus(); } },
        { g: "This document", t: "Full size", s: "Only the document", ic: "focus", key: "F", run: () => setFocusMode(!document.body.classList.contains("focusmode")) },
        { g: "This document", t: markMode ? "Stop marking" : "Mark an area", s: "Box anything, then choose Unclear, Learn, Exam or Term", ic: "mark", key: "M", run: () => setMarkMode(!markMode) },
        { g: "This document", t: drawMode ? "Stop writing" : "Write by hand", s: "Pen, highlighter and eraser on the page", ic: "pen", key: "P", run: () => setDrawMode(!drawMode) },
        { g: "This document", t: "Open Terms", s: "Technical words with English and Armenian", ic: "words", run: () => openSide(true, "vocab") },
        { g: "This document", t: "Open Marks panel", ic: "marks", run: () => openSide(true, "marks") },
        { g: "This document", t: "Copy marks as Markdown", s: "For notes apps like Obsidian", ic: "note", k: "export", run: async () => { const md0 = marksMarkdown(); if (!md0) rdSay("No marks to copy."); else rdCopy(md0, "Marks copied as Markdown."); } },
        { g: "This document", t: "Back to library", ic: "shelf", run: () => showView("lib") }
      );
      if (book && words.some(w => (w.bookId || "theban") === book.id)) L.push({ g: "Study", t: "Review words from this book", s: book.title, ic: "words", run: () => startReview({ bookId: book.id }) });
    }
    L.push(
      { g: "Study", t: tActive() ? "Stop focus timer" : "Start " + tCfg.focus + "-minute focus session", s: tActive() ? fmtMS(tLeft()) + " left" : tCfg.focus + " minutes", ic: "timer", key: "T", k: "pomodoro timer", run: () => (tActive() ? stopTimer() : startTimer(tCfg.focus)) },
      ...(rdTimer.end ? [{ g: "Study", t: "Pause focus timer", ic: "timer", k: "pomodoro", run: pauseTimer }] : rdTimer.paused ? [{ g: "Study", t: "Resume focus timer", ic: "timer", k: "pomodoro", run: resumeTimer }] : []),
      ...(!$("readView").hidden ? [{ g: "Study", t: "Focus timer settings", s: "Length, break, presets", ic: "timer", k: "pomodoro configure minutes", run: () => setTimeout(openTMenu, 0) }] : []),
      { g: "Study", t: "Copy vocabulary for Anki", s: "Tab-separated, imports straight into Anki", ic: "words", k: "export", run: () => rdCopy(ankiText(words), "Copied " + words.length + " words for Anki. In Anki: File › Import, paste into a .txt file first.") },
      { g: "Add", t: "Add a course", ic: "add", run: () => { nav("courses")(); setTimeout(() => $("addBookBtn").click(), 0); } }
    );
    Object.keys(SKIN_NAMES).forEach(k => L.push({ g: "Appearance", t: "Theme: " + SKIN_NAMES[k], ic: "theme", k: "skin background dark light colour color", run: () => setSkin(k) }));
    L.push({ g: "Help", t: "Keyboard shortcuts", ic: "spark", key: "?", run: showKeys });
    if (q) {
      books.forEach(b => L.push(bookItem(b, isCourse(b) ? "Courses" : isCourseItem(b) ? "Course material" : "Books")));
      words.forEach(w => L.push({ g: "Words", t: w.word, s: [w.armenian, wBookTitle(w), w.page ? "p. " + w.page : ""].filter(Boolean).join(" · "), ic: "words", k: (w.meaning || "") + " " + (w.armenianAlt || ""),
        run: () => { const bb = wBook(w); if (bb) openBook(bb.id, w.docKey || undefined, w.page || undefined); else { showView("lib"); showLibSection("words"); } } }));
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
      '<input type="text" role="combobox" aria-expanded="true" aria-controls="cmdkRes" aria-autocomplete="list" placeholder="Search books, courses, words, or type a command…" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>' +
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
      '<div><h4>Marking</h4><dl><dt>' + k("M") + '</dt><dd>Mark on / off</dd><dt>' + k("1") + k("2") + k("3") + k("4") + '</dt><dd>Pick a mark colour and start marking</dd></dl></div>' +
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
  { const b = $("awReview"); if (b) b.onclick = () => { const bid = $("awBook").value; startReview(bid ? { bookId: bid } : null); }; }
  { const b = $("awAnki"); if (b) b.onclick = () => { const l = awList(); if (!l.length) { $("awStatus").textContent = "There are no words to copy yet."; return; } rdCopy(ankiText(l), "Copied " + l.length + " words for Anki. Paste them into a .txt file and use File › Import in Anki.", t => { $("awStatus").textContent = t; }); }; }
  { const b = $("vReview"); if (b) b.onclick = () => startReview(book ? { bookId: book.id } : null); }
  { const b = $("mCopyMd"); if (b) b.onclick = () => { const t = marksMarkdown(); if (!t) { setMStatus("There are no marks to copy here."); return; } rdCopy(t, "Copied as Markdown. Paste into your notes.", m => setMStatus(m)); }; }
  function syncReviewButtons() {
    const n = dueWords(words.concat(learnCards())).length;
    const a = $("awReview"); if (a) a.innerHTML = rdIcon("spark") + "Review" + (n ? ' <span class="count">' + n + "</span>" : "");
    const v = $("vReview"); if (v && book) { const m = dueWords(words.filter(w => (w.bookId || "theban") === book.id).concat(learnCards(book.id))).length; v.textContent = "Review" + (m ? " (" + m + ")" : ""); }
  }
  setInterval(syncReviewButtons, 30000);

  // ---------- Start ----------
  const savedView = LS.get("tbr.view", null), savedBook = LS.get("tbr.lastBook", null), savedDoc = LS.get("tbr.lastDoc", null);
  const savedSection = LS.get("tbr.libSection", "courses"), savedCourse = LS.get("tbr.openCourse", null);
  showTab(sideTab);
  if (LS.get("tbr.sideOpen", false) && !isPhone()) { side.classList.add("open"); syncSideButtons(); }
  showView("lib");
  libReady.then(() => {
    const wait = () => new Promise(r => { const t0 = Date.now(); (function chk() { if (libLoaded || Date.now() - t0 > 4000) r(); else setTimeout(chk, 100); })(); });
    wait().then(async () => {
      if (!libLoaded) { libLoaded = true; await afterLibraryLoaded(); }
      // Open where you left off: the slides you were reading (at the same page), or the same place in the library
      if (savedView === "read" && savedBook && books.some(b => b.id === savedBook)) {
        const key = savedDoc && savedDoc.book === savedBook ? savedDoc.key : undefined;
        try { await openBook(savedBook, key); return; } catch (e) {}
      }
      openCourse = savedCourse && books.some(b => b.id === savedCourse) ? savedCourse : null; LS.set("tbr.openCourse", openCourse);
      showView("lib");
      showLibSection(savedSection || "courses");
    });
  });
})();