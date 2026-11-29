// Bridge: gives the app the same `window.claude.use(...)` services it had as an artifact
// (user, db, assets, sample, downloads), now backed by this server.
// Light or dark, as picked in the main interface ("ls.theme"; nothing saved: follow the system)
(() => {
  const apply = () => { let t = null; try { t = localStorage.getItem("ls.theme"); } catch (e) {} if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; };
  apply(); window.addEventListener("storage", e => { if (e.key === "ls.theme" || e.key === null) apply(); });
})();
(() => {
  "use strict";
  const TAB = Math.random().toString(36).slice(2);
  // Signed out: show the sign-in page in the whole window, also when this page is the main interface's study workspace
  const toLogin = () => { let w = window; try { if (window.top.location.origin === location.origin) w = window.top; } catch (e) {} w.location.replace("/login"); };
  let me = null;
  const meReady = fetch("/api/me", { credentials: "same-origin" }).then(r => {
    if (r.status === 401) { toLogin(); throw new Error("signed out"); }
    return r.json();
  }).then(m => (me = m));

  async function api(method, url, body, headers) {
    await meReady;
    const r = await fetch(url, {
      method, credentials: "same-origin",
      headers: Object.assign({ "X-CSRF-Token": me.csrf, "X-Tab-Id": TAB }, body !== undefined && !(body instanceof Blob) ? { "Content-Type": "application/json" } : {}, headers || {}),
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body)
    });
    if (r.status === 401) { toLogin(); throw { code: "signed_out" }; }
    if (!r.ok) { let e = {}; try { e = await r.json(); } catch (x) {} throw Object.assign(new Error(e.message || "Something went wrong. Try again."), { code: e.code || "failed", status: r.status }); }
    return r;
  }

  // ---------- db: a small Firestore-like surface ----------
  // "data/users/<uid>/<name>" + collection("items") maps to the server collection <name>; collection("inbox") to "inbox".
  const colName = p => {
    const parts = String(p).split("/").filter(Boolean);
    const name = parts[0] === "data" && parts[1] === "users" ? parts[3] : parts[parts.length - 1];
    return String(name || "misc").toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  };
  const caches = new Map();   // col -> Map(id -> data)
  const subs = new Map();     // col -> Set(cb)
  const snap = col => {
    const m = caches.get(col) || new Map();
    const docs = [...m.entries()].map(([id, data]) => ({ id, data: () => data, exists: true }));
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
  };
  const emit = col => (subs.get(col) || new Set()).forEach(cb => { try { cb(snap(col)); } catch (e) { console.error(e); } });
  async function load(col) {
    const rows = await (await api("GET", "/api/db/" + col)).json();
    caches.set(col, new Map(rows.map(r => [r.id, r.data])));
    return snap(col);
  }
  function collection(col) {
    return {
      doc: id => docRef(col, id),
      get: () => load(col),
      onSnapshot(cb, onErr) {
        const set = subs.get(col) || new Set(); subs.set(col, set); set.add(cb);
        load(col).then(() => cb(snap(col))).catch(e => onErr && onErr(e));
        return () => set.delete(cb);
      }
    };
  }
  function docRef(col, id) {
    id = String(id);
    return {
      id,
      async set(data) {
        const clean = JSON.parse(JSON.stringify(data));
        await api("PUT", "/api/db/" + col + "/" + encodeURIComponent(id), clean);
        (caches.get(col) || caches.set(col, new Map()).get(col)).set(id, clean); emit(col);
      },
      async delete() {
        await api("DELETE", "/api/db/" + col + "/" + encodeURIComponent(id));
        const m = caches.get(col); if (m) { m.delete(id); emit(col); }
      },
      async get() {
        const r = await fetch("/api/db/" + col + "/" + encodeURIComponent(id), { credentials: "same-origin" });
        if (r.status === 404) return { id, exists: false, data: () => undefined };
        if (r.status === 401) { toLogin(); throw { code: "signed_out" }; }
        if (!r.ok) throw Object.assign(new Error("Something went wrong. Try again."), { code: "failed", status: r.status });
        const d = await r.json(); return { id, exists: true, data: () => d };
      }
    };
  }
  const dbApi = {
    doc: path => ({ collection: () => collection(colName(path)), set: d => docRef("misc", path).set(d), delete: () => docRef(colName(path.split("/").slice(0, -1).join("/") || "misc"), path.split("/").pop()).delete() }),
    collection: name => collection(colName(name))
  };
  // Changes from your other tabs and devices. col "*": the connection was lost for a while, so reload everything.
  function onChange(m) {
    if (!m || m.tab === TAB) return;
    const cols = m.col === "*" ? [...subs.keys()] : subs.has(m.col) ? [m.col] : [];
    for (const col of cols) load(col).then(() => emit(col)).catch(() => {});
    try { window.dispatchEvent(new CustomEvent("ls-col-change", { detail: m })); } catch (e) {}
  }
  // Inside the main interface (src/), that page holds the tab's one connection and passes each message on,
  // so a tab never uses two of the browser's few connections per site.
  const inShell = (() => { try { return window.top !== window && window.top.location.origin === location.origin; } catch (e) { return false; } })();
  let sse = null, sseTimer = 0, sseLost = false;
  function openSse() {
    clearTimeout(sseTimer); sseTimer = 0;
    if (sse) { try { sse.close(); } catch (e) {} sse = null; }
    const es = new EventSource("/api/events");
    sse = es;
    es.onopen = () => { if (sseLost) { sseLost = false; onChange({ col: "*" }); } };
    es.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } onChange(m); };
    es.onerror = () => {
      if (sse !== es) return;
      es.close(); sse = null; sseLost = true;
      fetch("/api/me", { credentials: "same-origin" }).then(r => { if (r.status === 401) toLogin(); }).catch(() => {});
      sseTimer = setTimeout(openSse, 5000);
    };
  }
  function reconnectSse() {
    if (inShell) return;
    sseLost = false;
    openSse();
  }
  function setCsrf(csrf) {
    if (!csrf || typeof csrf !== "string") return;
    if (me) me.csrf = csrf;
    if (inShell) {
      try { window.parent.postMessage({ type: "ls-csrf", csrf }, location.origin); } catch (e) {}
    } else {
      reconnectSse();
    }
  }
  if (inShell) {
    window.addEventListener("message", e => {
      if (e.origin !== location.origin || e.source !== window.top || !e.data || e.data.type !== "ls-change") return;
      onChange(e.data.msg);
    });
  } else meReady.then(openSse).catch(() => {});

  // ---------- assets ----------
  // the server takes two uploads at a time per account, so queue the rest here
  let uploadsRunning = 0; const uploadQueue = [];
  const nextUpload = () => { if (uploadsRunning < 2 && uploadQueue.length) { uploadsRunning++; uploadQueue.shift()(); } };
  const assetsApi = {
    async upload(blob, opts) {
      const type = (opts && opts.type) || blob.type || "application/octet-stream";
      await new Promise(go => { uploadQueue.push(go); nextUpload(); });
      try {
        const r = await api("POST", "/api/assets", blob instanceof Blob ? blob : new Blob([blob]), { "Content-Type": type });
        return r.json();
      } finally { uploadsRunning--; nextUpload(); }
    },
    async delete(id) { await api("DELETE", "/api/assets/" + encodeURIComponent(id)); }
  };

  // ---------- sample: Claude through the server ----------
  const b64 = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  async function toImage(im) {
    let blob = im instanceof Blob ? im : im && im.blob instanceof Blob ? im.blob : null;
    if (!blob && typeof im === "string" && im.startsWith("data:")) blob = await (await fetch(im)).blob();
    if (!blob) return null;
    let type = blob.type;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(type)) { type = "image/png"; }
    return { media_type: type, data: await b64(blob) };
  }
  // Claude requests in flight, so the Stop button can end them (which also stops the billing)
  const active = new Set();
  const notify = () => window.dispatchEvent(new CustomEvent("ls-claude-active", { detail: { count: active.size } }));
  const stopAll = () => { for (const c of [...active]) c.abort(); };
  // AI work the app starts by itself (reading the details of slides you add, finding slide topics).
  // Without an AI key these just skip quietly, and the app fills in what it can without AI.
  // A call can also say { background: true } (e.g. course details read automatically after you pick files,
  // while the "Fill in with AI" button for the same task is something you clicked).
  const BACKGROUND = new Set(["topics", "lectureDetails", "importDetails"]);
  const isBackground = (task, opts) => opts.background === true || (opts.background !== false && BACKGROUND.has(task));
  const noKey = () => Object.assign(new Error("Connect an AI provider to use this, under Account → AI providers."), { code: "no_key" });
  // The app mostly says just "Couldn't … Try again.", so show the server's reason (no credit, wrong model, ...) beside it.
  const EXPLAIN = new Set(["no_credit", "overloaded", "bad_request", "too_large", "refused", "cap_reached", "bad_json", "failed"]);
  let noteT = 0;
  function explain(e) {
    if (!e || !EXPLAIN.has(e.code) || !e.message) return;
    let n = document.getElementById("lsAiNote");
    if (!n) { n = document.createElement("div"); n.id = "lsAiNote"; n.className = "ls-ai-note"; n.setAttribute("role", "alert"); n.addEventListener("click", () => (n.hidden = true)); document.body.appendChild(n); }
    n.textContent = e.message; n.hidden = false;
    clearTimeout(noteT); noteT = setTimeout(() => (n.hidden = true), 9000);
  }
  // Everything else is something you clicked: if no AI is connected yet, ask for a key first, then carry on.
  async function ensureAI(bg) {
    await meReady;
    if (me.ai && me.ai.ready) return;
    if (bg || !window.lsAccount.requestKey) throw noKey();
    if (!(await window.lsAccount.requestKey())) throw noKey();
  }
  async function run(input, opts, json) {
    opts = opts || {};
    const task = opts.task || "other", bg = isBackground(task, opts);
    await ensureAI(bg);
    // stopped while the Connect window was open: don't send it afterwards
    if (opts.signal && opts.signal.aborted) throw Object.assign(new Error("Stopped."), { name: "AbortError", code: "aborted" });
    try { return await run1(input, opts, json, task); }
    catch (e) {
      // the server lost or rejected the key: ask again once, for things you clicked
      if ((e.code === "no_key" || e.code === "bad_key") && !bg && window.lsAccount.requestKey) {
        if (me.ai) me.ai.ready = false;
        if (await window.lsAccount.requestKey(e.message)) return run1(input, opts, json, task);
      }
      if (!bg && opts.explain !== false) explain(e);
      throw e;
    }
  }
  async function run1(input, opts, json, task) {
    const body = { json: !!json, task };
    if (Array.isArray(input)) body.messages = input.map(m => ({ role: m.role, content: typeof m.content === "string" ? m.content : String(m.content && m.content.text || "") }));
    else body.prompt = String(input);
    if (opts.images && opts.images.length) body.images = (await Promise.all(opts.images.slice(0, (me && me.maxImages) || 20).map(toImage))).filter(Boolean);
    const ctl = new AbortController();
    if (opts.signal) { if (opts.signal.aborted) ctl.abort(); else opts.signal.addEventListener("abort", () => ctl.abort()); }
    active.add(ctl); notify();
    try { return await stream(body, opts, ctl); }
    catch (e) { if (ctl.signal.aborted) throw Object.assign(new Error("Stopped."), { name: "AbortError", code: "aborted" }); throw e; }
    finally { active.delete(ctl); notify(); }
  }
  async function stream(body, opts, ctl) {
    await meReady;
    const r = await fetch("/api/claude", { method: "POST", credentials: "same-origin", signal: ctl.signal, headers: { "Content-Type": "application/json", "X-CSRF-Token": me.csrf, "X-Tab-Id": TAB }, body: JSON.stringify(body) });
    if (r.status === 401) { toLogin(); throw { code: "signed_out" }; }
    if (!r.ok) { let e = {}; try { e = await r.json(); } catch (x) {} throw Object.assign(new Error(e.message || "The AI couldn't answer."), { code: e.code || "failed", status: r.status }); }
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = "", done = null;
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (!line.startsWith("data: ")) continue;
        const ev = JSON.parse(line.slice(6));
        if (ev.type === "text" && opts.onText) opts.onText({ text: ev.text });
        else if (ev.type === "done") done = ev;
        else if (ev.type === "error") throw Object.assign(new Error(ev.message), { code: ev.code });
      }
    }
    if (!done) throw Object.assign(new Error("No answer came back."), { code: "failed" });
    if (opts.onText) opts.onText({ text: done.text });
    return done;
  }
  const sample = (input, opts) => run(input, opts, false).then(d => ({ text: d.text }));
  sample.json = (input, opts) => run(input, opts, true).then(d => {
    if (d.json != null) return d.json;
    const e = Object.assign(new Error("The AI's answer wasn't in the expected format. Try again, or pick a stronger model under Account → Models."), { code: "bad_json" });
    if (!isBackground((opts && opts.task) || "other", opts || {}) && !(opts && opts.explain === false)) explain(e);
    throw e;
  });
  sample.limits = async () => { await meReady; return { images: { maxCount: me.maxImages || 20 } }; };

  // ---------- downloads ----------
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = filename || "download"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  };

  const services = {
    user: { id: async () => (await meReady).userId, email: async () => (await meReady).email },
    db: dbApi, assets: assetsApi, sample, downloads
  };
  window.claude = { use: async name => { await meReady; if (!(name in services)) throw { code: "unavailable" }; return services[name]; } };

  // ---------- Page transcripts (Claude's reading of a page) are kept in your account ----------
  const textId = k => encodeURIComponent(String(k).replace(/[^A-Za-z0-9._:@-]/g, "_").slice(0, 200));
  async function getText(key) {
    try { await meReady; const r = await fetch("/api/db/pagetext/" + textId(key), { credentials: "same-origin" }); if (!r.ok) return null; const d = await r.json(); return typeof d.v === "string" ? d.v : null; }
    catch (e) { return null; }
  }
  function putText(key, v) { api("PUT", "/api/db/pagetext/" + textId(key), { v }).catch(() => {}); }

  // ---------- Settings kept in localStorage that should follow you across devices ----------
  const SYNCED = ["tbr.chats"];
  const timers = {};
  const rawSet = Storage.prototype.setItem;
  function pushKey(k) {
    clearTimeout(timers[k]);
    timers[k] = setTimeout(() => {
      let v = null; try { v = JSON.parse(localStorage.getItem(k)); } catch (e) {}
      api("PUT", "/api/db/sync/" + encodeURIComponent(k), { v, updated: Date.now() }).catch(() => {});
    }, 1500);
  }
  Storage.prototype.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (this === window.localStorage && SYNCED.includes(k)) pushKey(k);
  };
  // Leaving the page: send anything still waiting
  window.addEventListener("pagehide", () => {
    for (const k of Object.keys(timers)) {
      clearTimeout(timers[k]); delete timers[k];
      let v = null; try { v = JSON.parse(localStorage.getItem(k)); } catch (e) {}
      if (me) fetch("/api/db/sync/" + encodeURIComponent(k), { method: "PUT", keepalive: true, credentials: "same-origin", headers: { "Content-Type": "application/json", "X-CSRF-Token": me.csrf, "X-Tab-Id": TAB }, body: JSON.stringify({ v, updated: Date.now() }) }).catch(() => {});
    }
  });
  async function pullSynced() {
    await Promise.all(SYNCED.map(async k => {
      try {
        const r = await fetch("/api/db/sync/" + encodeURIComponent(k), { credentials: "same-origin" });
        if (r.ok) { const d = await r.json(); if (d && d.v != null) rawSet.call(localStorage, k, JSON.stringify(d.v)); }
        else if (r.status === 404 && localStorage.getItem(k) != null) pushKey(k); // first run on this device: upload what's here
      } catch (e) {}
    }));
  }

  // Your university's name for labels in the app (app.js starts after /api/me has loaded)
  window.lsUniName = () => (me && me.university) || "University";
  // Sites allowed to send slides to the app (ELEARNING_ORIGINS in .env)
  Object.defineProperty(window, "lsImportOrigins", { get: () => (me && me.importOrigins) || [] });

  window.lsAccount = { toLogin, me: () => meReady, api, setCsrf, getText, putText, stopAll, activeCount: () => active.size };

  // Start the app once your account, synced settings, and self-hosted PDF.js are loaded
  // This browser's stored app data (chats, unsent records, last opened course…) belongs to one account.
  // When a different account signs in here, clear it first, so nothing of the previous person's is shown
  // or uploaded into the new account. The theme choice stays (the sign-in page uses it too).
  function adoptBrowserStorage() {
    try {
      const prev = localStorage.getItem("ls.owner");
      if (prev && prev !== me.userId) {
        for (const k of Object.keys(localStorage)) if (k.startsWith("tbr.") && k !== "tbr.skin") localStorage.removeItem(k);
      }
      localStorage.setItem("ls.owner", me.userId);
    } catch (e) { /* storage blocked: nothing stored to leak */ }
  }
  const pdfReady = window.pdfjsLib ? Promise.resolve() : new Promise(res => {
    const done = () => { clearTimeout(t); res(); };
    window.addEventListener("ls-pdfjs-ready", done, { once: true });
    const t = setTimeout(done, 5000);
  });
  meReady.then(() => { adoptBrowserStorage(); return Promise.all([pullSynced(), window.lsPersonal ? window.lsPersonal.load() : null, pdfReady]); }).catch(() => {}).finally(() => {
    const s = document.createElement("script"); s.src = "/app.js"; document.body.appendChild(s);
  });
})();
