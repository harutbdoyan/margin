  // ---------- Marks ----------
  const markBtn = $("markBtn"), layer = $("markLayer");
  const mList = $("mList"), mEmpty = $("mEmpty"), mStatus = $("mStatus"), mScope = $("mScope"), mFilter = $("mFilter");
  let marks = [], markStore = null, markMode = false, markColor = LS.get("tbr.color", "green");
  const setMStatus = (t, err) => { mStatus.textContent = t || ""; mStatus.classList.toggle("err", !!err); };
  const courseMode = () => true;
  const catsNow = () => CCATS;
  function setColor(c) {
    markColor = CCATS[c] && c !== "yellow" ? c : "green"; LS.set("tbr.color", markColor);
    document.querySelectorAll(".sw").forEach(b => { b.setAttribute("aria-checked", String(b.dataset.c === markColor)); b.title = CCATS[b.dataset.c].label + ": " + CCATS[b.dataset.c].hint; });
    $("catLabel").textContent = CCATS[markColor].label;
  }
  document.querySelectorAll(".sw").forEach(b => b.onclick = () => { setColor(b.dataset.c); if (pdf && !markMode) setMarkMode(true); });
  setColor(markColor);
  function setMarkMode(on) { markMode = on && !!pdf; document.body.classList.toggle("marking-on", markMode); markBtn.setAttribute("aria-pressed", String(markMode)); sheet.classList.toggle("marking", markMode); $("scrollDoc").classList.toggle("marking", markMode); }
  markBtn.onclick = () => setMarkMode(!markMode);

  const here = m => m.bookId === (book && book.id) && m.docKey === (doc && doc.key) && (m.page === current || shown(m.page) === current);
  const onPage = (m, n) => m.bookId === (book && book.id) && m.docKey === (doc && doc.key) && m.page === n;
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
    const n = book && doc && pdf && isPdf(doc) ? marks.filter(m => noted(m) && m.bookId === book.id && m.docKey === doc.key).length : 0;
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
    const cards = [];
    for (const m of list.filter(noted).sort((a, b) => a.y - b.y)) {
      const c = m.color || "green", cat = CCATS[c] || CCATS.green;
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
    const layerSeq = (into._seq = (into._seq || 0) + 1);
    for (const m of marks.filter(m => onPage(m, n) || (vis() && m.page !== n && frameEnd[m.page] === n && onPage(m, m.page)))) {
      const c = m.color || "green", cat = CCATS[c] || CCATS.green;
      const d = addHlx("cm c-" + c, m, m.id, cat.label + (m.note ? " · has a note" : "") + " (tap to open)", () => focusMark(m.id));
      const tg = document.createElement("span"); tg.className = "ctag"; tg.textContent = cat.short + (m.note ? " ✎" : ""); d.appendChild(tg);
    }
    drawMargin(marks.filter(m => onPage(m, n)), into);
    drawBadges(n, into, layerSeq);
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
      const color = await pickIntent(el, r);
      if (!color) return;
      setColor(color);
      const m = Object.assign({ id: rid("m-"), section: (sectionFor(n) || {}).name || "", bookTitle: book.title, color, text, note: "", added: Date.now() }, box);
      marks = marks.concat([m]); renderMarks(); renderMarkList(); updateCounts();
      toast("Added to Marks · " + CCATS[color].label, 1800);
      if (color === "blue") setTimeout(() => autoExplain(m.id), 350);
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
      };
      const onOut = e => { if (!pop.contains(e.target)) finish(null); };
      for (const [c, k] of Object.entries(CCATS)) {
        if (k.alias) continue;
        const b = document.createElement("button"); b.type = "button"; b.className = "ip c-" + c;
        b.innerHTML = '<i class="dotc"></i><span></span><kbd></kbd>'; b.querySelector("span").textContent = k.label; b.querySelector("kbd").textContent = k.key;
        b.title = k.hint; b.onclick = e => { e.stopPropagation(); finish(c); };
        pop.appendChild(b);
      }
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
    { const noun = book && KINDS[book.kind] ? KINDS[book.kind].noun : "file"; const o = mScope.querySelector('option[value="book"]'), a = mScope.querySelector('option[value="all"]'); if (o) o.textContent = "This " + (noun === "lecture notes" ? "lecture" : noun); if (a) a.textContent = "All my material"; }
    return renderCourseMarks();
  }
  // ---------- Marks for course material: a picture of the marked area, study categories, Claude explanations ----------
  const SNAP_MAX = 60;
  const snapCache = new Map(), snapDocs = new Map();
  function snapTouch(k, val) {
    snapCache.delete(k);
    snapCache.set(k, val);
    while (snapCache.size > SNAP_MAX) {
      const [oldK, oldV] = snapCache.entries().next().value;
      snapCache.delete(oldK);
      Promise.resolve(oldV).then(r => { if (r && r.url) try { URL.revokeObjectURL(r.url); } catch (e) {} });
    }
  }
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
    if (snapCache.has(k)) { const hit = snapCache.get(k); snapTouch(k, hit); return hit; }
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
    snapTouch(k, job);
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
    const b = books.find(x => x.id === m.bookId) || book;
    btn.disabled = true; const old = ta.value; ta.value = ""; ta.placeholder = "Claude is writing a note…"; ta.classList.add("pending");
    let pageCtx = "", nimgs = null;
    try {
      const slots = await imageSlots(sample);
      if (slots) {
        nimgs = [];
        const sn = await snapOf(m, 1200); if (sn) nimgs.push(sn.blob);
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
    if (away) goTo(m.bookId, m.docKey, m.page);
    if (isPhone()) openSide(false);
    const q = m.text ? "Explain this, which I marked on page " + m.page + ":\n\"" + m.text + "\"" + (m.note ? "\nMy note: " + m.note : "") : "Explain the part of page " + m.page + " I marked." + (m.note ? " My note: " + m.note : "");
    setTimeout(() => ask(q), away ? 600 : 0);
  }
  const markReady = makeStore("marks", "tbr.marks", items => { marks = items.map(m => (!m.color || m.color === "yellow") ? Object.assign({}, m, { color: "green" }) : m); renderMarks(); renderMarkList(); if (!$("libView").hidden) renderLibrary(); try { p2Remark(); } catch (e) {} if (typeof renderSlider === "function") try { renderSlider(); } catch (e) {} try { syncReviewButtons(); } catch (e) {} },
    () => setMStatus("Your saved marks couldn't be loaded right now. New marks are kept in this browser.", true)).then(s => (markStore = s));

