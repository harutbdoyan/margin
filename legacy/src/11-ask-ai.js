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
  const marksBtn = $("marksBtn"), resizer = $("resizer");
  const tabMarks = $("tabMarks"), tabMat = $("tabMat"), marksPanel = $("marksPanel"), matPanel = $("matPanel"), matBtn = $("matBtn");
  const studyPanel = $("studyPanel"), studyBtn = $("studyBtn");
  const STUDY_TABS = ["sprac", "squiz", "snotes", "svis", "sex"];
  const STUDY_TAB_EL = { squiz: $("tabSquiz"), snotes: $("tabSnotes"), svis: $("tabSvis"), sex: $("tabSex"), sprac: $("tabSprac") };
  const studyTabShown = k => !!book && isCourseItem(book) && (k === "sprac" ? (book.kind === "exercise" || book.kind === "exslides") : k === "sex" ? false : true);
  const defaultStudyTab = () => { if (book && book.kind === "exercise") return "sprac"; const t = LS.get("tbr.studyTab", "snotes"); return studyTabShown(t) ? t : "snotes"; };
  let sideTab = LS.get("tbr.tab", "marks"); if (!["marks", "mat"].concat(STUDY_TABS).includes(sideTab)) sideTab = "marks";
  function setSideWidth(w) { const max = Math.max(300, Math.min(900, window.innerWidth - 360)); w = Math.max(280, Math.min(max, Math.round(w))); document.documentElement.style.setProperty("--side-w", w + "px"); return w; }
  let sideW = setSideWidth(LS.get("tbr.sideW", 380));
  // In study mode, Notes is one tab whose sub-row holds Notes, Quizzes, Marks and Visuals
  const NOTE_SUBS = ["squiz", "marks", "svis"], NOTE_GROUP = ["snotes"].concat(NOTE_SUBS);
  const noteSub = $("noteSub");
  const tabEl = k => (k === "marks" ? tabMarks : STUDY_TAB_EL[k]);
  function arrangeTabs(st) {
    const tabs = tabMat.parentNode;
    if (st) NOTE_SUBS.forEach(k => noteSub.appendChild(tabEl(k)));
    else {
      tabs.insertBefore(STUDY_TAB_EL.squiz, STUDY_TAB_EL.snotes);
      tabs.insertBefore(tabMarks, tabMat); tabs.insertBefore(STUDY_TAB_EL.svis, STUDY_TAB_EL.sex);
      noteSub.hidden = true;
    }
  }
  function showTab(which) {
    if (!["marks", "mat"].concat(STUDY_TABS).includes(which)) which = "marks";
    sideTab = which;
    const isStudy = STUDY_TABS.includes(which);
    [["marks", tabMarks, marksPanel], ["mat", tabMat, matPanel]].forEach(([k, t, p]) => {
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
  function applyPanelMode() {
    const st = !!book && isCourseItem(book);
    if (st && sideW < 420 && !isPhone()) setSideWidth(Math.min(420, window.innerWidth - 360)); else if (!st) setSideWidth(sideW);
    tabMat.hidden = st; STUDY_TABS.forEach(k => (STUDY_TAB_EL[k].hidden = !studyTabShown(k)));
    matBtn.hidden = st; studyBtn.hidden = !st;
    side.classList.toggle("studymode", st); arrangeTabs(st);
    side.setAttribute("aria-label", st ? "Study tools" : "Marks and materials");
    setColor(markColor);
    if (st && (sideTab === "mat" || (STUDY_TABS.includes(sideTab) && !studyTabShown(sideTab)) || (book.kind === "exercise" && side.dataset.forBook !== book.id))) { side.dataset.forBook = book.id; showTab(studyTabShown(LS.get("tbr.studyTab", "snotes")) && book.kind !== "exercise" ? LS.get("tbr.studyTab", "snotes") : defaultStudyTab()); }
    else if (!st && STUDY_TABS.includes(sideTab)) showTab("marks");
    else showTab(sideTab);
  }
  function syncSideButtons() {
    const open = side.classList.contains("open");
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
  function toggleSide(tab) { const open = side.classList.contains("open"); if (open && sideTab === tab) openSide(false); else openSide(true, tab); }
  marksBtn.onclick = () => toggleSide("marks");
  matBtn.onclick = () => toggleSide("mat");
  studyBtn.onclick = () => { const open = side.classList.contains("open"); if (open && STUDY_TABS.includes(sideTab)) openSide(false); else openSide(true, STUDY_TABS.includes(sideTab) && studyTabShown(sideTab) ? sideTab : defaultStudyTab()); };
  STUDY_TABS.forEach(k => (STUDY_TAB_EL[k].onclick = () => showTab(k)));
  tabMarks.onclick = () => showTab("marks"); tabMat.onclick = () => showTab("mat");
  $("widenSide").onclick = () => {
    const wide = Math.min(900, window.innerWidth - 360);
    sideW = setSideWidth(sideW < wide - 40 ? wide : 380); LS.set("tbr.sideW", sideW); render();
  };
  $("closeSide").onclick = () => openSide(false);
  dragWith(resizer, ev => { sideW = setSideWidth(window.innerWidth - ev.clientX); }, () => { LS.set("tbr.sideW", sideW); render(); });
  resizer.addEventListener("keydown", e => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault(); sideW = setSideWidth(sideW + (e.key === "ArrowLeft" ? 40 : -40)); LS.set("tbr.sideW", sideW); render(); });

  function updateCounts() {
    const bid = book ? book.id : null;
    const nm = marks.filter(m => m.bookId === bid).length;
    const nn = book ? Math.max(0, (book.files || []).length - 1) : 0;
    $("mCountBtn").textContent = nm; $("matCountBtn").textContent = nn;
    $("mCount").textContent = nm ? "(" + nm + ")" : ""; $("matCount").textContent = nn ? "(" + nn + ")" : "";
    if (book && isCourseItem(book) && typeof STYPES !== "undefined") {
      let tot = 0;
      STUDY_TABS.forEach(k => { const c = (book.files || []).filter(f => f.role !== "main" && STYPES[k].match(f)).length; tot += c; $(k + "Count").textContent = c ? "(" + c + ")" : ""; });
      $("stCountBtn").textContent = tot;
    }
  }

