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
