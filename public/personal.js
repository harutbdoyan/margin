// Your own timetable and study program. They live in your account (collection "personal"),
// never in the app's code: everyone adds their own by uploading files, which the AI reads.
// app.js reads them through lsPersonal.schedule() / lsPersonal.program(); shim.js waits for load().
(() => {
  "use strict";
  const SCHED = { term: "", courses: {}, slots: [], notes: {}, buildings: [] };
  const PROG = { title: "", plan: "", areas: {}, sems: [], tally: [], total: ["", ""], milestones: [] };
  const KINDS = {
    schedule: { obj: SCHED, task: "scheduleImport", title: "Add your timetable", noun: "timetable",
      text: "Upload your timetable (a PDF, a screenshot or a photo), or paste it as text. The AI reads it and builds your weekly schedule. Only you can see it." },
    program: { obj: PROG, task: "programImport", title: "Add your study program", noun: "study program",
      text: "Upload your study plan, module overview or exam regulations (PDFs, screenshots or text). The AI reads them and lays out your semesters, modules and credits. Only you can see it." }
  };

  // ---------- Cleaning (data comes from an AI and from storage: never trust its shape) ----------
  const str = (v, n) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) : "");
  const num = (v, lo, hi) => { const x = typeof v === "string" ? parseFloat(v.replace(",", ".")) : v; return typeof x === "number" && isFinite(x) && x >= lo && x <= hi ? x : null; };
  const color = v => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : null);
  const iso = v => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const toRe = v => { const s = str(v, 200); if (!s) return null; try { return new RegExp(s, "i"); } catch (e) { return new RegExp(escRe(s), "i"); } };
  const nameRe = name => new RegExp(escRe(name), "i"); // a course name is plain text, never a pattern
  const keyOf = k => String(k == null ? "" : k).toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const PALETTE = ["#3474d4", "#17958f", "#c99a06", "#7a5bd1", "#cf4688", "#3f9a3a", "#d9692b", "#6b7686", "#b5523b", "#2f8fb5"];
  const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);

  function cleanSchedule(d) {
    d = d && typeof d === "object" ? d : {};
    const out = { term: str(d.term, 40), courses: Object.create(null), slots: [], notes: Object.create(null), buildings: [] };
    let i = 0;
    for (const [k0, c] of Object.entries(d.courses && typeof d.courses === "object" ? d.courses : {}).slice(0, 40)) {
      const k = keyOf(k0);
      const name = str(c && c.name, 120);
      if (!k || !name || has(out.courses, k)) continue;
      const el = num(c.el, 1, 1e12);
      out.courses[k] = { name, re: toRe(c.match) || nameRe(name), color: color(c.color) || PALETTE[i++ % PALETTE.length], ...(el ? { el } : {}) };
    }
    for (const sl of arr(d.slots, 120)) {
      const c = sl && keyOf(sl.c);
      if (!c || !has(out.courses, c)) continue;
      const day = num(sl.day, 0, 6), s = num(sl.s, 0, 24), e = num(sl.e, 0, 24);
      if (day == null || s == null || e == null || e <= s) continue;
      const o = { c, day: Math.round(day), s, e, what: str(sl.what, 60) || "Class", room: str(sl.room, 80) };
      const only = str(sl.only, 60); if (only) o.only = only;
      const dates = arr(sl.dates, 60).map(iso).filter(Boolean); if (dates.length) o.dates = dates;
      out.slots.push(o);
    }
    for (const [k0, n] of Object.entries(d.notes && typeof d.notes === "object" ? d.notes : {})) { const k = keyOf(k0); if (has(out.courses, k)) { const t = str(n, 400); if (t) out.notes[k] = t; } }
    for (const b of arr(d.buildings, 30)) if (Array.isArray(b)) { const a = str(b[0], 80), r = str(b[1], 160); if (a) out.buildings.push([a, r]); }
    return out;
  }

  function cleanProgram(d) {
    d = d && typeof d === "object" ? d : {};
    const out = { title: str(d.title, 160), plan: /^https:\/\//.test(str(d.plan, 400)) ? str(d.plan, 400) : "", areas: Object.create(null), sems: [], tally: [], total: ["", ""], milestones: [] };
    let i = 0;
    for (const [k0, a] of Object.entries(d.areas && typeof d.areas === "object" ? d.areas : {}).slice(0, 20)) {
      const k = str(k0, 6); if (!k) continue;
      out.areas[k] = [str(Array.isArray(a) ? a[0] : a, 60) || k, color(Array.isArray(a) ? a[1] : null) || PALETTE[i++ % PALETTE.length]];
    }
    for (const se of arr(d.sems, 16)) {
      if (!se) continue;
      const m = [];
      for (const x of arr(se.m, 40)) {
        if (!Array.isArray(x)) continue;
        const name = str(x[1], 140); if (!name) continue;
        let area = str(x[4], 6) || "X";
        if (!has(out.areas, area)) out.areas[area] = [area === "X" ? "Other" : area, PALETTE[i++ % PALETTE.length]];
        m.push([str(x[0], 30), name, num(x[2], 0, 120), num(x[3], 0, 10) ?? 1, area, toRe(x[5]), str(x[6], 120) || null]);
      }
      out.sems.push({ t: str(se.t, 60) || "Semester " + (out.sems.length + 1), st: ["done", "now"].includes(se.st) ? se.st : "", cr: num(se.cr, 0, 300) ?? m.reduce((s, x) => s + (x[2] || 0), 0), m });
    }
    for (const t of arr(d.tally, 20)) if (Array.isArray(t)) { const a = str(t[0], 30), b = str(t[1], 80); if (a || b) out.tally.push([a, b]); }
    if (Array.isArray(d.total)) out.total = [str(d.total[0], 30), str(d.total[1], 80)];
    out.milestones = arr(d.milestones, 20).map(t => str(t, 240)).filter(Boolean);
    return out;
  }
  const CLEAN = { schedule: cleanSchedule, program: cleanProgram };
  const replaceIn = (target, src) => { for (const k of Object.keys(target)) delete target[k]; Object.assign(target, src); };

  // ---------- Loading and saving ----------
  async function load() {
    try {
      const r = await fetch("/api/db/personal", { credentials: "same-origin" });
      if (!r.ok) return;
      const rows = await r.json();
      const seen = new Set();
      for (const row of rows) {
        if (KINDS[row.id]) { replaceIn(KINDS[row.id].obj, CLEAN[row.id](row.data)); seen.add(row.id); }
      }
      for (const k of Object.keys(KINDS)) {
        if (!seen.has(k)) replaceIn(KINDS[k].obj, CLEAN[k]({}));
      }
      if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent("ls-personal-updated"));
      }
    } catch (e) { /* the app still starts, with an empty schedule and program */ }
  }
  if (typeof window.addEventListener === "function") {
    window.addEventListener("ls-col-change", e => {
      const col = e && e.detail && e.detail.col;
      if (col === "personal" || col === "*") load();
    });
  }
  async function save(kind, raw) {
    const clean = CLEAN[kind](raw);
    await window.lsAccount.api("PUT", "/api/db/personal/" + kind, raw);
    replaceIn(KINDS[kind].obj, clean);
    return clean;
  }
  async function remove(kind) {
    await window.lsAccount.api("DELETE", "/api/db/personal/" + kind);
    replaceIn(KINDS[kind].obj, CLEAN[kind]({}));
  }

  // ---------- Reading files for the AI ----------
  const MAX_IMAGES = 8;
  async function pageJpeg(doc, n) {
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2, 1600 / Math.max(v1.width, v1.height)) });
    const c = document.createElement("canvas"); c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
    await page.render({ canvasContext: c.getContext("2d"), viewport }).promise;
    return new Promise(res => c.toBlob(b => { c.width = 0; res(b); }, "image/jpeg", 0.85));
  }
  async function readFiles(files, pasted, say) {
    let text = pasted ? "[pasted text]\n" + pasted + "\n" : "";
    const images = [];
    for (const f of files) {
      const name = f.name || "file", type = f.type || "";
      say("Reading " + name + "…");
      if (/pdf/i.test(type) || /\.pdf$/i.test(name)) {
        if (!window.pdfjsLib) throw new Error("The PDF reader didn't load. Check your connection and reload the page.");
        const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
        try {
          text += "\n[file: " + name + "]\n";
          for (let n = 1; n <= Math.min(doc.numPages, 60); n++) {
            const tc = await (await doc.getPage(n)).getTextContent();
            text += "\n[page " + n + "]\n" + tc.items.map(it => it.str).join(" ");
            if (images.length < MAX_IMAGES && n <= 4) { const b = await pageJpeg(doc, n); if (b) images.push(b); }
          }
        } finally { try { doc.destroy(); } catch (e) {} }
      } else if (/^image\//.test(type)) {
        if (images.length < MAX_IMAGES) images.push(f);
      } else {
        text += "\n[file: " + name + "]\n" + (await f.text()).slice(0, 200000);
      }
    }
    return { text: text.slice(0, 300000), images };
  }

  const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const PROMPT = {
    schedule: () =>
      "Read this university student's timetable from the attached images and/or text, and return it as one JSON object. Today is " + today() + ".\n" +
      "Schema:\n" +
      "{\"term\": short name of the semester as written (e.g. \"WS 26/27\", \"Spring 2027\"), or \"\",\n" +
      " \"courses\": {\"<key>\": {\"name\": course name as written, \"match\": a case-insensitive regular expression with the course name's distinctive words in every language it appears in (alternatives separated by |), \"color\": a distinct hex colour like \"#3474d4\"}},\n" +
      " \"slots\": [{\"c\": course key, \"day\": 1=Monday … 5=Friday (6=Saturday, 0=Sunday), \"s\": start hour, \"e\": end hour (decimals for minutes, e.g. 10.25 for 10:15), \"what\": \"Lecture\", \"Practical\", \"Exercise session\", \"Seminar\" or \"Tutorial\", \"room\": room and building as written, or \"\", \"only\": e.g. \"Every 2 weeks\" when it isn't weekly, else leave out, \"dates\": [\"YYYY-MM-DD\", …] the dates it takes place when it isn't every week, else leave out}],\n" +
      " \"notes\": {\"<course key>\": short note worth seeing, e.g. exceptions}, \"buildings\": [[building name, rooms used there]]}\n" +
      "Course keys: short lowercase ids made of letters and digits (e.g. \"num\", \"phys1\"). One slot per weekly session. Don't invent anything that isn't in the files.\n" +
      "Times marked \"c.t.\" (cum tempore, common in German-speaking universities) start 15 minutes after the stated hour and end 15 minutes before the stated end: \"10–12 c.t.\" is s 10.25, e 11.75. Times marked \"s.t.\" (sine tempore) are exactly as stated. Apply this to each time on its own: only the times marked c.t. move.\n" +
      "If the files announce a change that has already taken effect by today (a new room or time from a date that has passed), use the new value in the slot; put changes that start later in notes.\n" +
      "If there's no timetable in the files, return {\"courses\": {}, \"slots\": []}.",
    program: () =>
      "Read this university student's study program (study plan, module overview, regulations) from the attached images and/or text, and return it as one JSON object. Today is " + today() + ".\n" +
      "Schema:\n" +
      "{\"title\": the degree and any specialisation or track, e.g. \"B.Sc. Computer Science\",\n" +
      " \"areas\": {\"<code>\": [area name, distinct hex colour]}: the module groups of the program (use their codes if the documents have them, else A, B, C …),\n" +
      " \"sems\": [{\"t\": e.g. \"Sem 1 · WS 25/26\", \"st\": \"done\" if that semester is over, \"now\" if it's the current one, else \"\", \"cr\": credits in that semester, \"m\": [[module code or \"\", module name, credits (number, or null if unknown), weight in the final grade (number, 1 if not stated), area code, a case-insensitive regular expression matching the module name in any language it appears in (or null), a short note or null]]}],\n" +
      " \"tally\": [[\"earned/required\" or \"required\", \"<area code> · <area name>\"]], \"total\": [\"credits\", \"required credits\"], \"milestones\": [important dates and deadlines from the documents, one short sentence each]}\n" +
      "If the documents give a recommended plan by semester, follow it. Don't invent modules, grades or dates that aren't in the files.\n" +
      "If there's no study program in the files, return {\"sems\": []}."
  };

  // ---------- The "Add your timetable / study program" step ----------
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k === "class") n.className = v; else if (k.startsWith("on")) n[k] = v; else n.setAttribute(k, v === true ? "" : v); }
    for (const c of kids) if (c != null) n.append(c);
    return n;
  }
  function renderSetup(kind, v, rerender, back, replacing) {
    const K = KINDS[kind];
    v.textContent = "";
    v.append(el("button", { type: "button", class: "btn outline backbtn", onclick: replacing ? rerender : back }, replacing ? "Cancel" : "All courses"));
    v.append(el("div", { class: "lib-title" }, el("div", {}, el("h1", {}, replacing ? "Replace your " + K.noun : K.title), el("p", {}, K.text))));
    let files = [];
    const list = el("ul", { class: "lsp-files" });
    const fileIn = el("input", { type: "file", multiple: true, hidden: true, accept: "application/pdf,.pdf,image/*,.txt,.md,.csv,.html,text/plain" });
    const status = el("p", { class: "status", role: "status", "aria-live": "polite" });
    const paint = () => list.replaceChildren(...files.map((f, i) => el("li", {}, f.name, " ", el("button", { type: "button", class: "linkbtn", onclick: () => { files.splice(i, 1); paint(); } }, "Remove"))));
    fileIn.onchange = () => { files = files.concat([...fileIn.files]).slice(0, 10); fileIn.value = ""; paint(); };
    const ta = el("textarea", { class: "field", rows: "6", placeholder: "Or paste it here as text" });
    const go = el("button", { type: "button", class: "btn solid" }, "Read with AI");
    go.onclick = async () => {
      const pasted = ta.value.trim();
      if (!files.length && !pasted) { status.className = "status err"; status.textContent = "Add a file or paste the text first."; return; }
      go.disabled = true; status.className = "status";
      try {
        const input = await readFiles(files, pasted, t => { status.textContent = t; });
        status.textContent = "The AI is reading your " + K.noun + "… This can take a minute.";
        const sample = await window.claude.use("sample");
        const prompt = PROMPT[kind]() + (input.text ? "\n\nTEXT OF THE FILES:\n\"\"\"\n" + input.text + "\n\"\"\"" : "");
        const raw = await sample.json(prompt, { task: K.task, cache: false, explain: false, ...(input.images.length ? { images: input.images } : {}) });
        const clean = CLEAN[kind](raw);
        if (kind === "schedule" ? !clean.slots.length : !clean.sems.length) throw new Error("The AI couldn't find a " + K.noun + " in that. Try a clearer file, or paste the text.");
        await save(kind, raw);
        rerender();
      } catch (e) {
        status.className = "status err";
        status.textContent = (e && e.message) || "That didn't work. Try again.";
        go.disabled = false;
      }
    };
    v.append(el("section", { class: "lsp-card" },
      el("div", { class: "lsp-row" }, el("button", { type: "button", class: "btn outline", onclick: () => fileIn.click() }, "Choose files"), el("span", { class: "hint" }, "PDF, images or text, up to 10 files"), fileIn),
      list, ta, el("div", { class: "lsp-row" }, go), status));
  }
  // At the bottom of the Schedule / Program page: replace or remove
  function addReplace(kind, v, rerender) {
    if (!v.isConnected || v.querySelector(".lsp-replace")) return;
    const K = KINDS[kind];
    const rm = el("button", { type: "button", class: "btn outline sm" }, "Remove");
    rm.onclick = async () => {
      if (rm.dataset.sure !== "1") { rm.dataset.sure = "1"; rm.textContent = "Click again to remove your " + K.noun; return; }
      try { await remove(kind); rerender(); } catch (e) { rm.textContent = "Couldn't remove it. Try again."; }
    };
    v.append(el("section", { class: "lsp-replace" }, el("h2", {}, "Update"),
      el("p", { class: "hint" }, "Has your " + K.noun + " changed? Upload the new files and the AI replaces it."),
      el("div", { class: "lsp-row" }, el("button", { type: "button", class: "btn outline sm", onclick: () => renderSetup(kind, v, rerender, null, true) }, "Replace from files"), rm)));
  }

  const css = document.createElement("style");
  css.textContent = `
    .lsp-card { display: grid; gap: 12px; max-width: 720px; padding: 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
    .lsp-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .lsp-files { margin: 0; padding-left: 18px; }
    .lsp-files:empty { display: none; }
    .lsp-card textarea { width: 100%; resize: vertical; }
    .lsp-replace { margin-top: 28px; }`;
  document.head.append(css);

  window.lsPersonal = { load, schedule: () => SCHED, program: () => PROG, renderSetup, addReplace,
    // the exact prompt and cleaning the import uses, for the timetable evaluation (evals/timetable)
    prompt: kind => PROMPT[kind](), clean: (kind, raw) => CLEAN[kind](raw) };
})();
