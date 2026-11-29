  // ---------- Library rendering ----------
  const libSearch = $("libSearch"), shelves = $("shelves");
  libSearch.addEventListener("input", renderLibrary);

  // Parts of a course: "b" or "part b" -> "B"; longer names are kept as typed
  function normPart(v) { v = String(v || "").trim().replace(/^part\s+/i, ""); if (!v) return ""; return /^[a-z]$/i.test(v) || /^[ivx]+$/i.test(v) ? v.toUpperCase() : v.slice(0, 16); }
  const PART_TONES = ["#1f5b57", "#5d2a4c", "#6b4a16", "#2f5a2c", "#5b2f22", "#34407a"]; // B, C, D, E, F, G
  function partTone(p, courseTone) {
    if (!p) return courseTone;
    if (/^[A-Z]$/.test(p)) { const i = p.charCodeAt(0) - 65; return i === 0 ? courseTone : PART_TONES[(i - 1) % PART_TONES.length]; }
    return PART_TONES[Math.abs([...p].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0)) % PART_TONES.length];
  }
  // a new deck goes into the part of the same-kind deck with the nearest lower number (lecture 10 follows lecture 9),
  // else into the part of the latest one; extra: decks saved in this batch that aren't in books yet
  function lastPartOf(courseId, kind, number, extra) {
    const l = books.concat(extra || []).filter(x => isCourseItem(x) && x.courseId === courseId && x.kind === kind && x.part && !isMerged(x)).sort((a, b) => (+a.number || 0) - (+b.number || 0) || (a.added || 0) - (b.added || 0));
    const n = +number, below = Number.isFinite(n) && number !== "" && number != null ? l.filter(x => Number.isFinite(+x.number) && +x.number < n) : [];
    return below.length ? below[below.length - 1].part : l.length ? l[l.length - 1].part : "";
  }
  function coursePartsOf(courseId, kind, extra) {
    const its = books.concat(extra || []).filter(x => isCourseItem(x) && x.courseId === courseId && x.kind === kind && !isMerged(x));
    return [...new Set(its.filter(x => x.part).map(x => x.part))].map(p => ({ name: p, its: its.filter(x => x.part === p).sort((a, b) => (+a.number || 0) - (+b.number || 0)) }));
  }
  // what the AI is told about the course's parts, so it can pick the section of a new deck
  function sectionsPrompt(courseId, kind, extra) {
    const parts = coursePartsOf(courseId, kind, extra);
    if (!parts.length) return "";
    return "\n\nThe course's decks are sorted into sections: " + parts.map(p => "\"" + p.name + "\" (" + p.its.map(x => (x.number != null && x.number !== "" ? x.number + ". " : "") + x.title).join("; ") + ")").join(", ") +
      ". Also return \"section\": the existing section this deck belongs to (a lecture usually continues the section of the lecture before it), or a new short section name of at most 16 characters only if this deck clearly starts a new topic.";
  }
  // the AI's section if it's one the course has; a new one only if the student agrees; else the neighbouring deck's
  function partForNewDeck(courseId, kind, number, suggested, title, extra) {
    const parts = coursePartsOf(courseId, kind, extra).map(p => p.name), s = normPart(suggested || "");
    const same = s && parts.find(p => p.toLowerCase() === s.toLowerCase());
    if (same) return same;
    if (s && parts.length && confirm("The AI suggests a new section “" + s + "” for “" + title + "” (this course has " + parts.map(p => "“" + p + "”").join(", ") + ").\n\nOK creates it. Cancel puts the lecture with the one before it.")) return s;
    return lastPartOf(courseId, kind, number, extra);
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
    p.textContent = b.year || " ";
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
    if (libSection === "schedule") return renderSchedule();
    if (libSection === "program") return renderProgram();
    return renderCourses();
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
      const sc = document.createElement("script"); sc.src = LIBS[name]; sc.onload = () => res(); sc.onerror = () => { libLoads[name] = null; rej(new Error("load")); };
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

