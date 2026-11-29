  // ---------- Course item dialog ----------
  const dlg = $("dlg"), bookForm = $("bookForm"), dlgStatus = $("dlgStatus");
  let editing = null, newMain = null, newExtras = [], removedKeys = [], keptExtras = [], removeArmed = false, dlgKind = "slides";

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
    const K = KINDS[dlgKind] || KINDS.doc;
    $("fAuthorLbl").textContent = "Lecturer"; $("fAuthor").placeholder = "";
    $("fYearLbl").textContent = "Date"; $("fYear").placeholder = "";
    $("fTitleLbl").textContent = "Title or topic";
    $("fTitle").placeholder = "";
    $("fThemesLbl").textContent = "Topics";
    $("fThemes").placeholder = "";
    $("fNum").placeholder = "";
    $("fThemesHint").textContent = "Separate topics with commas.";
    $("fMainLbl").textContent = K.main;
    $("pickMain").textContent = editing ? "Replace PDF…" : "Choose PDF…";
    if (!editing) { $("dlgTitle").textContent = K.add; $("saveBook").textContent = K.add; }
  }
  $("fKind").onchange = () => { dlgKind = $("fKind").value; applyDialogKind(); };
  $("fCourse").onchange = () => { const c = books.find(x => x.id === $("fCourse").value); if (c && !$("fAuthor").value.trim()) $("fAuthor").value = c.author || ""; };
  function openDialog(b, opts) {
    opts = opts || {};
    editing = b; newMain = null; newExtras = []; removedKeys = []; removeArmed = false;
    dlgKind = b ? kindOf(b) : (opts.kind && KINDS[opts.kind] ? opts.kind : "slides");
    const K = KINDS[dlgKind] || KINDS.doc;
    keptExtras = b ? (b.files || []).filter(f => f.role !== "main") : [];
    $("dlgTitle").textContent = b ? "Details" : K.add;
    $("dlgSub").textContent = b ? "Change the details, add materials such as summaries or graphs, or replace the PDF." : "Choose the PDF, plus any summaries or graphs that go with it. They're saved to your account so they open on any device.";
    $("saveBook").textContent = b ? "Save" : K.add;
    $("fAuthorLbl").textContent = K.author; $("fAuthor").placeholder = K.authorPh;
    $("fYearLbl").textContent = K.year; $("fYear").placeholder = K.yearPh;
    $("fMainLbl").textContent = K.main;
    $("removeBook").hidden = !b; $("removeBook").textContent = "Remove from library";
    $("fTitle").value = b ? b.title || "" : ""; $("fAuthor").value = b ? b.author || "" : "";
    $("fYear").value = b ? b.year || "" : "";
    $("fThemes").value = b ? (b.themes || []).join(", ") : "";
    $("fNum").value = b && b.number != null ? b.number : "";
    $("fPart").value = b && b.part ? b.part : "";
    $("rowTopics").hidden = !(b && isMerged(b)); $("fTopics").value = b && isMerged(b) ? topicsToText(b) : "";
    $("fKind").value = dlgKind; fillCourseSelect(b ? b.courseId : opts.courseId);
    if (!b) {
      const c = books.find(x => x.id === $("fCourse").value); if (c) $("fAuthor").value = c.author || "";
      const n = books.filter(x => isCourseItem(x) && x.courseId === $("fCourse").value && x.kind === dlgKind).length; $("fNum").value = n + 1;
      $("fPart").value = lastPartOf($("fCourse").value, dlgKind, $("fNum").value);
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
    if (!/pdf/i.test(f.type) && !/\.pdf$/i.test(f.name)) { setDlgStatus("Choose a PDF file for the main file. Images can go under materials.", true); return; }
    if (f.size > 19 * 1048576) setDlgStatus("This is a large file (" + fmtSize(f.size) + "). It will be saved to your account in parts, which can take a little longer.");
    else setDlgStatus("");
    newMain = f; $("mainName").textContent = f.name + " · " + fmtSize(f.size) + ((/pdf/i.test(f.type) || /\.pdf$/i.test(f.name)) && f.size >= 1.5 * 1048576 ? " · will be compressed automatically when you add it" : "");
    if (!$("fTitle").value) $("fTitle").value = f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    $("suggestBox").hidden = false; $("suggestText").textContent = "Claude can read the first pages and fill in the title, lecturer, date and topics.";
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
    const cName = (books.find(x => x.id === $("fCourse").value) || {}).title || "";
    const prompt =
      "A student is adding " + (dlgKind === "slides" ? "lecture slides" : dlgKind === "exslides" ? "slides of an exercise class" : dlgKind === "exercise" ? "an exercise sheet" : dlgKind === "doc" ? "a course document" : "lecture notes") + (cName ? " for the course \"" + cName + "\"" : "") + " to their study library. From the file name and the text of the first pages, read off the details.\n" +
      "File name: " + f.name + "\n\nFirst pages:\n\"\"\"\n" + (text || "(no text could be extracted)") + "\n\"\"\"\n\n" +
      "Return ONLY a JSON object with keys:\n" +
      "\"title\" (the topic of this lecture or deck, short, in the language of the slides; not the course name unless that is all there is), \"author\" (the lecturer's name as shown, or \"\"), \"year\" (the date of this lecture if shown, else the semester, else \"\"), " +
      "\"number\" (the lecture or chapter number as an integer if the file name or pages show it, else null), \"themes\" (array of 3 to 5 short topics covered)" + (firstImg ? ", " + STYLE_ASK + ". An image of the first page is attached." : ".");
    try {
      let d;
      const so = Object.assign({ task: "fileDetails", cache: false }, firstImg ? { images: [firstImg] } : {});
      if (typeof sample.json === "function") d = await sample.json(prompt, so);
      else { const r = await sample(prompt, so); const t = r.text || ""; d = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
      { const st = cleanStyle(d.style); if (st) dlgStyle = st; }
      if (d.title && (!editing || newMain)) $("fTitle").value = String(d.title).slice(0, 160);
      if (d.author) $("fAuthor").value = String(d.author).slice(0, 120);
      if (d.year) $("fYear").value = String(d.year).slice(0, 60);
      if (Array.isArray(d.themes)) $("fThemes").value = d.themes.slice(0, 6).map(String).join(", ");
      if (d.number != null && d.number !== "" && !isNaN(+d.number)) $("fNum").value = +d.number;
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
    if (!editing && !newMain) { setDlgStatus("Choose the PDF file first.", true); return; }
    if (!title) { setDlgStatus("Give this file a title.", true); $("fTitle").focus(); return; }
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
      const rec = Object.assign(base, { kind: dlgKind,
        title, author: $("fAuthor").value.trim(), year: $("fYear").value.trim(),
        themes, files, pages
      });
      delete rec.coverStyle;
      rec.courseId = $("fCourse").value || null;
      const nn = parseInt($("fNum").value, 10); rec.number = isNaN(nn) ? null : nn;
      const pt = normPart($("fPart").value); if (pt) rec.part = pt; else delete rec.part;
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
      if (!editing) { const crs0 = rec.courseId && books.find(x => x.id === rec.courseId); const want = crs0 && courseOrigin(crs0) === "own" ? "mycourses" : "courses"; if (want !== libSection) showLibSection(want); toastLib("“" + rec.title + "” has been added."); }
      runImports();
    } catch (er) {
      setDlgStatus(er && er.code === "quota_exceeded" ? "Your library is full. Remove a file to add more." : "Something went wrong saving the file. Try again.", true);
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
    closeDialog();
    if (book && book.id === b.id) { book = null; showView("lib"); }
    renderLibrary();
  };

  function toastLib(t) { $("libSummary").textContent = t; setTimeout(renderLibrary, 3000); }

