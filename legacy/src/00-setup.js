(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const isPhone = () => window.matchMedia("(max-width: 820px)").matches;
  const rid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // Course material (slides, lecture notes, exercise sheets) mark kinds
  const CCATS = {
    blue: { label: "Unclear", short: "?", hint: "something you don't understand yet: Claude explains it", key: "1" },
    green: { label: "Learn", short: "Learn", hint: "a definition, theorem, formula or method to learn", key: "2" },
    pink: { label: "Exam", short: "Exam", hint: "something likely to come up in the exam", key: "3" },
    yellow: { label: "Learn", short: "Learn", hint: "a definition, theorem, formula or method to learn", alias: "green" }
  };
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
  async function idbPutLocal(key, val) { try { const db = await idb(); await new Promise((res, rej) => { const t = db.transaction("files", "readwrite"); t.objectStore("files").put(val, key); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch (e) {} }
  async function idbPut(key, val) {
    if (typeof key === "string" && key.startsWith("tx:") && typeof val === "string" && window.lsAccount) lsAccount.putText(key, val);
    return idbPutLocal(key, val);
  }
  async function idbGet(key) {
    let localVal;
    try { const db = await idb(); localVal = await new Promise((res, rej) => { const r = db.transaction("files").objectStore("files").get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); } catch (e) { localVal = undefined; }
    if (localVal != null) return localVal;
    if (typeof key === "string" && key.startsWith("tx:") && window.lsAccount) {
      const v = await lsAccount.getText(key);
      if (v != null) { idbPutLocal(key, v); return v; }
    }
    return undefined;
  }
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

