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
  const dueWords = list => (list || learnCards()).filter(w => w && w.word && isDue(w));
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
    const pool = learnCards(opts && opts.bookId);
    if (!pool.length) { rdSay("No flashcards yet. Mark something as Learn on a slide first."); return; }
    const byDue = (a, b) => ((a.srs && a.srs.due) || 0) - ((b.srs && b.srs.due) || 0);
    let queue = dueWords(pool).sort(byDue), extra = false;
    if (!queue.length) { queue = pool.slice().sort(byDue).slice(0, 20); extra = true; }
    queue = queue.slice(0, 50);
    closeCmdk();
    const ov = document.createElement("div"); ov.className = "overlay"; ov.id = "rvOv";
    ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Review flashcards");
    ov.addEventListener("click", e => { if (e.target === ov) closeReview(); });
    document.body.appendChild(ov);
    rv = { ov, queue, i: 0, shown: false, done: 0, firstOk: 0, seen: new Set(), total: queue.length, extra, prev: document.activeElement, bookId: opts && opts.bookId };
    paintReview();
  }
  function closeReview() {
    if (!rv) return;
    const pf = rv.prev; rv.ov.remove(); rv = null;
    try { syncReviewButtons(); refreshHome(); } catch (e) {}
    if (pf && pf.focus) try { pf.focus(); } catch (e) {}
  }
  function paintReview() {
    const R = rv, ov = R.ov;
    const w = R.queue[R.i];
    const pct = Math.round(Math.min(R.done, R.total) / Math.max(1, R.total) * 100);
    let h = '<div class="rv"><div class="top"><button class="btn icon" type="button" data-a="close" aria-label="Close review">' + rdIcon("x") + '</button>' +
      '<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
      '<span>' + Math.min(R.done, R.total) + ' / ' + R.total + '</span></div>';
    if (!w) {
      const acc = R.seen.size ? Math.round(R.firstOk / R.seen.size * 100) : 0;
      const allCards = learnCards(R.bookId);
      const nextDue = allCards.filter(x => x.srs && x.srs.due > Date.now()).sort((a, b) => a.srs.due - b.srs.due)[0];
      const more = dueWords(allCards).length;
      h += '<div class="card2 done"><div class="from">Session complete</div><b>' + R.seen.size + (R.seen.size === 1 ? ' card' : ' cards') + '</b>' +
        '<p style="margin:0;color:var(--text-2)">' + acc + '% remembered on the first try.' + (nextDue ? ' Next review ' + rdEsc(fmtWhen(nextDue.srs.due)) + '.' : '') + '</p>' +
        '<div class="acts2" style="display:flex;gap:8px;justify-content:center;margin-top:8px">' + (more ? '<button class="btn solid" type="button" data-a="more">Review ' + more + ' more</button>' : '') + '<button class="btn outline" type="button" data-a="close">Done</button></div></div>';
    } else {
      const bk = books.find(b => b.id === w.bookId), from = [bk ? bk.title : (w.bookTitle || ""), w.page ? "p. " + w.page : ""].filter(Boolean).join(" · ");
      h += '<div class="card2"><div class="from">' + rdEsc(from || "Flashcards") + (R.extra ? ' · extra practice' : '') + '</div>' +
        '<div class="word">' + rdEsc(w.word) + '</div>';
      if (R.shown) {
        h += '<div class="back">' +
          (w.mark ? '<img class="rvsnap" alt="The area you marked">' : '') + (w.meaning ? '<div class="mean mdtext">' + md(w.meaning) + '</div>' : '') + '</div>';
      }
      h += '</div>';
      if (!R.shown) h += '<button class="btn solid reveal" type="button" data-a="show">Show answer <kbd>Space</kbd></button>';
      else {
        h += '<div class="grades">' + [[1, "Again"], [2, "Hard"], [3, "Good"], [4, "Easy"]].map(([g, l]) =>
          '<button type="button" class="g' + g + '" data-g="' + g + '">' + l + '<small>' + fmtIvl(srsNext(w.srs, g).ivl) + ' · ' + g + '</small></button>').join("") + '</div>';
      }
      h += '<div class="hintk">' + (R.shown ? 'How well did you know it? Press 1–4.' : 'Try to recall the answer, then reveal.') + ' Esc closes.</div>';
    }
    h += '</div>';
    ov.innerHTML = h;
    { const im = ov.querySelector("img.rvsnap"); if (im && w && w.mark) snapOf(w.mark).then(sn => { if (sn) im.src = sn.url; else im.remove(); }); }
    ov.querySelectorAll("[data-a]").forEach(b => b.onclick = () => {
      const a = b.dataset.a;
      if (a === "close") closeReview();
      else if (a === "show") { R.shown = true; paintReview(); }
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
    try { if (nw.mark) await saveMark(nw.mark.id, { srs: nw.srs }); } catch (e) { rdSay("That review couldn't be saved. Check your connection."); }
  }

  function refreshHome() {}

  // ---------- Exports ----------
  async function rdCopy(text, okMsg, out) {
    try { await navigator.clipboard.writeText(text); (out || rdSay)(okMsg); }
    catch (e) { (out || rdSay)("Copying isn't allowed here. Try again from a click."); }
  }
  function marksMarkdown() {
    const scope = $("mScope").value, bid = book ? book.id : null;
    const list = marks.filter(m => scope === "all" || (scope === "page" ? here(m) : m.bookId === bid))
      .sort((a, b) => (a.bookTitle || "").localeCompare(b.bookTitle || "") || a.page - b.page || a.y - b.y);
    if (!list.length) return "";
    const byBook = new Map();
    list.forEach(m => { const k = m.bookId || ""; if (!byBook.has(k)) byBook.set(k, []); byBook.get(k).push(m); });
    const out = [];
    for (const [k, ms] of byBook) {
      const b = books.find(x => x.id === k);
      out.push("# " + ((b && b.title) || ms[0].bookTitle || "Course file"), "");
      for (const c of ["green", "yellow", "pink", "blue"]) {
        const items = ms.filter(m => (m.color || "green") === c); if (!items.length) continue;
        out.push("## " + (CCATS[c] || CCATS.green).label, "");
        items.forEach(m => {
          out.push("- **p. " + m.page + "** " + (m.text ? "“" + String(m.text).replace(/\s*\n\s*/g, " ").trim() + "”" : "(area on the page)"));
          if (m.note) out.push(String(m.note).split("\n").map(l => "  " + l).join("\n"));
        });
        out.push("");
      }
    }
    return out.join("\n").trim() + "\n";
  }

