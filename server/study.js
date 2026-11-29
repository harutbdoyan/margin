// Read-only views of one account's study data, for the MCP tools (server/mcp.js; changes are in edits.js): courses and their files,
// the text of PDF pages (extracted once with pdf.js and cached), search, the timetable with its announced
// changes, marks and due flashcards. Every query is limited to the given user.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, assetPath } from "./db.js";
import { legacyScript } from "../scripts/legacy-source.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// ---------- Library ----------
const COURSE_ITEM = new Set(["lecture", "slides", "exslides", "exercise", "doc"]);
export const KIND_LABEL = { slides: "Slides", exslides: "Exercise slides", lecture: "Lecture notes", exercise: "Exercise sheet", doc: "Document" };
const isMerged = r => !!(r && r.merged && Array.isArray(r.merged.sources)); // "All lectures": the same decks again

function docs(userId, col) {
  return db.prepare("SELECT id, data FROM docs WHERE user_id = ? AND collection = ?").all(userId, col)
    .map(r => { try { return { ...JSON.parse(r.data), id: r.id }; } catch { return null; } }).filter(Boolean);
}
const library = userId => docs(userId, "library");

const pagesRead = r => Math.max(0, ...Object.values(r.progress || {}).filter(n => typeof n === "number"));

// The file a record is read from: its main PDF or Markdown file.
function mainFile(r) {
  const files = Array.isArray(r.files) ? r.files.filter(f => f && (f.assetId || (Array.isArray(f.parts) && f.parts.length))) : [];
  const readable = f => /pdf|markdown/.test(f.type || "") || /\.(pdf|md)$/i.test(f.name || "");
  return files.find(f => f.role === "main" && readable(f)) || files.find(readable) || null;
}

// Sections ("Part of the course" in the app, at most 16 characters): the same rules as the study workspace's normPart,
// so "part b" and "B" are one section and "Interpolation" stays as written.
export const MAX_PART = 16;
export function normPart(v) {
  v = String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().replace(/^part\s+/i, "");
  if (!v) return "";
  return /^[a-z]$/i.test(v) || /^[ivx]+$/i.test(v) ? v.toUpperCase() : v;
}
// The section a new file most likely belongs to: that of the same-kind file with the nearest lower number (lecture
// 10 follows lecture 9), else of the latest same-kind file that has one. "" when the course has no sections yet.
export function inheritPart(items, kind, number) {
  const withPart = items.filter(i => i.kind === kind && i.part && !isMerged(i));
  const n = Number(number), num = i => Number(i.number);
  const below = Number.isFinite(n) ? withPart.filter(i => Number.isFinite(num(i)) && num(i) < n).sort((a, b) => num(b) - num(a)) : [];
  if (below.length) return below[0].part;
  const latest = withPart.sort((a, b) => (num(b) || 0) - (num(a) || 0) || (b.added || 0) - (a.added || 0));
  return latest.length ? latest[0].part : "";
}
// each section of a course with its files' numbers, in the order the app shows them (named sections first)
function sectionsOf(items) {
  const m = new Map();
  for (const i of items) if (i.part) { if (!m.has(i.part)) m.set(i.part, []); m.get(i.part).push(i); }
  return [...m].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([name, its]) => ({
    name, files: its.length, numbers: [...new Set(its.map(i => i.number).filter(x => x != null && x !== ""))].sort((a, b) => a - b) }));
}

export function listCourses(userId) {
  const all = library(userId);
  const items = all.filter(r => COURSE_ITEM.has(r.kind) && !isMerged(r));
  const itemView = i => ({ id: i.id, kind: Object.hasOwn(KIND_LABEL, i.kind) ? KIND_LABEL[i.kind] : i.kind, title: i.title || "Untitled", ...(i.number != null && i.number !== "" ? { number: i.number } : {}),
    ...(i.part ? { section: i.part } : {}),
    ...(i.pages ? { pages: i.pages, pagesRead: Math.min(pagesRead(i), i.pages) } : {}), readable: !!mainFile(i) });
  const byOrder = (a, b) => (Number(a.number) || 0) - (Number(b.number) || 0) || String(a.title).localeCompare(String(b.title));
  const courseIds = new Set(all.filter(r => r.kind === "course").map(c => c.id));
  const courses = all.filter(r => r.kind === "course").map(c => ({
    id: c.id, title: c.title || "Untitled course", ...(c.author ? { lecturer: c.author } : {}), ...(c.year ? { year: c.year } : {}),
    ...(() => {
      const its = items.filter(i => i.courseId === c.id), secs = sectionsOf(its), unsorted = secs.length ? its.filter(i => !i.part).length : 0;
      return { ...(secs.length ? { sections: secs } : {}), ...(unsorted ? { notInASection: unsorted } : {}), items: its.sort(byOrder).map(itemView) };
    })()
  }));
  const loose = items.filter(i => !courseIds.has(i.courseId));
  if (loose.length) courses.push({ id: null, title: "Not in a course", items: loose.sort(byOrder).map(itemView) });
  return courses;
}

export function findItem(userId, itemId) {
  const all = library(userId);
  const r = all.find(x => x.id === itemId && COURSE_ITEM.has(x.kind));
  if (!r) return null;
  const c = all.find(x => x.kind === "course" && x.id === r.courseId);
  return { record: r, course: c ? c.title : "", file: mainFile(r) };
}

// ---------- File bytes ----------
// Records copied from the original artifact can name old asset ids; the workspace maps them (ASSET_REMAP).
let remap = null;
function assetId(id) {
  if (typeof id !== "string") return null;
  if (!remap) {
    remap = Object.create(null);
    try {
      const m = legacyScript(ROOT).match(/const ASSET_REMAP = (\{[^}]*\})/); // legacy/src/00-setup.js
      if (m) Object.assign(remap, JSON.parse(m[1]));
    } catch {}
  }
  return Object.hasOwn(remap, id) && typeof remap[id] === "string" ? remap[id] : id;
}
const PART_TAG = Buffer.from("%TBR-PART\n");
function readAsset(userId, id) {
  const real = assetId(id);
  if (!real || !db.prepare("SELECT 1 FROM assets WHERE id = ? AND user_id = ?").get(real, userId)) return null;
  try { return fs.readFileSync(assetPath(userId, real)); } catch { return null; }
}
function fileBytes(userId, f) {
  if (f.assetId) return readAsset(userId, f.assetId);
  const bufs = [];
  for (const id of f.parts) { const b = readAsset(userId, id); if (!b) return null; bufs.push(b.subarray(b.subarray(0, PART_TAG.length).equals(PART_TAG) ? PART_TAG.length : 0)); }
  return Buffer.concat(bufs);
}

// The stored file itself (PDF or Markdown) of one course file, for get_file, download links and MCP resources.
// null when there's no such file, it isn't stored in the account, or its bytes are missing.
const safeName = s => String(s || "").replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
export function fileContent(userId, itemId) {
  const it = findItem(userId, itemId);
  if (!it || !it.file) return null;
  const bytes = fileBytes(userId, it.file);
  if (!bytes || !bytes.length) return null;
  const md = isMarkdownFile(it.file), ext = md ? ".md" : ".pdf";
  const title = it.record.title || "Untitled";
  const base = safeName(it.file.name).replace(/\.(pdf|md)$/i, "") || safeName(title) || "file";
  return { bytes, type: md ? "text/markdown" : "application/pdf", name: base + ext, title, course: it.course,
    kind: Object.hasOwn(KIND_LABEL, it.record.kind) ? KIND_LABEL[it.record.kind] : it.record.kind, pages: it.record.pages || null };
}
// every course file that has a stored file, for the MCP resource list
export function listFiles(userId) {
  return listCourses(userId).flatMap(c => c.items.filter(i => i.readable).map(i => ({ ...i, course: c.title })));
}

// ---------- Page text ----------
let pdfjs = null;
async function loadPdfjs() {
  if (!pdfjs) {
    pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = import.meta.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
  }
  return pdfjs;
}
const MAX_PAGES = 3000;
const MAX_PDF_CONCURRENCY = 2;
let pdfActive = 0;
const pdfQueue = [];
async function withPdfSlot(fn) {
  if (pdfActive >= MAX_PDF_CONCURRENCY) await new Promise(res => pdfQueue.push(res));
  pdfActive++;
  try { return await fn(); }
  finally {
    pdfActive--;
    const next = pdfQueue.shift();
    if (next) next();
  }
}
const isMarkdownFile = f => /markdown/.test(f?.type || "") || /\.md$/i.test(f?.name || "");
const fileKey = f => String(f.key || "") + ":" + (f.assetId || f.parts.join(","));
const inFlightPageTexts = new Map();

// Text of every page of a record's main file, as an array (page 1 first). Extracted once, then cached.
export async function pageTexts(userId, f) {
  const key = fileKey(f);
  const hit = db.prepare("SELECT pages FROM page_text WHERE user_id = ? AND file_key = ?").get(userId, key);
  if (hit) return JSON.parse(hit.pages);
  const dedupKey = userId + "\0" + key;
  const existing = inFlightPageTexts.get(dedupKey);
  if (existing) return existing;
  const p = (async () => {
    const bytes = fileBytes(userId, f);
    if (!bytes) return null;
    let pages;
    if (isMarkdownFile(f)) pages = [bytes.toString("utf8")];
    else {
      pages = await withPdfSlot(async () => {
        const { getDocument } = await loadPdfjs();
        const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, verbosity: 0 });
        try {
          const pdf = await task.promise;
          const out = [];
          for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
            let t = "";
            try {
              const tc = await (await pdf.getPage(n)).getTextContent();
              t = tc.items.map(i => (i.str || "") + (i.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
            } catch {}
            out.push(t);
          }
          return out;
        } finally { await task.destroy().catch(() => {}); }
      });
    }
    db.prepare("INSERT OR REPLACE INTO page_text (user_id, file_key, pages) VALUES (?, ?, ?)").run(userId, key, JSON.stringify(pages));
    return pages;
  })();
  inFlightPageTexts.set(dedupKey, p);
  try { return await p; }
  finally { inFlightPageTexts.delete(dedupKey); }
}

// Actual page count for a file (1 for Markdown; cached page_text or PDF numPages).
export async function filePageCount(userId, f) {
  if (!f) return null;
  if (isMarkdownFile(f)) return 1;
  const key = fileKey(f);
  const hit = db.prepare("SELECT pages FROM page_text WHERE user_id = ? AND file_key = ?").get(userId, key);
  if (hit) { try { return JSON.parse(hit.pages).length; } catch {} }
  const bytes = fileBytes(userId, f);
  if (!bytes) return null;
  return withPdfSlot(async () => {
    const { getDocument } = await loadPdfjs();
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, verbosity: 0 });
    try {
      const pdf = await task.promise;
      return pdf.numPages;
    } finally { await task.destroy().catch(() => {}); }
  });
}

// Where a quote sits on a PDF page, as a box in page fractions (x, y from the top-left), like a mark drawn in the
// reader. null if the file isn't a PDF or the words aren't on that page.
const squash = s => fold(s).replace(/[^\p{L}\p{N}]+/gu, "");
export async function locateQuote(userId, f, pageNo, quote) {
  const want = squash(quote).slice(0, 200);
  if (want.length < 4 || isMarkdownFile(f)) return null;
  const bytes = fileBytes(userId, f);
  if (!bytes) return null;
  return withPdfSlot(async () => {
    const { getDocument } = await loadPdfjs();
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, verbosity: 0 });
    try {
      const pdf = await task.promise;
      if (pageNo < 1 || pageNo > pdf.numPages) return null;
      const page = await pdf.getPage(pageNo);
      const vp = page.getViewport({ scale: 1 });
      if (!vp.width || !vp.height) return null;
      const items = (await page.getTextContent()).items.filter(i => i.str);
      let all = ""; const owner = [];
      items.forEach((it, k) => { const t = squash(it.str); all += t; for (let i = 0; i < t.length; i++) owner.push(k); });
      const at = all.indexOf(want);
      if (at < 0) return null;
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      for (const k of new Set(owner.slice(at, at + want.length))) {
        const it = items[k], [a, b, c, d, e, fy] = pdfjs.Util.transform(vp.transform, it.transform);
        const h = Math.hypot(c, d) || Math.hypot(a, b) || 10, w = Math.abs(it.width * vp.scale);
        x0 = Math.min(x0, e / vp.width); x1 = Math.max(x1, (e + w) / vp.width);
        y0 = Math.min(y0, (fy - h) / vp.height); y1 = Math.max(y1, (fy + h * 0.25) / vp.height);
      }
      const clamp01 = n => Math.min(1, Math.max(0, n));
      const r4 = n => Math.round(n * 1e4) / 1e4;
      const left = r4(clamp01(x0 - 0.005)), right = r4(clamp01(x1 + 0.005));
      const top = r4(clamp01(y0 - 0.005)), bottom = r4(clamp01(y1 + 0.005));
      const box = { x: left, y: top, w: r4(Math.max(0, right - left)), h: r4(Math.max(0, bottom - top)) };
      return box.w > 0 && box.h > 0 ? box : null;
    } finally { await task.destroy().catch(() => {}); }
  });
}

// ---------- Search ----------
const fold = s => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const terms = q => [...new Set(fold(q).match(/[\p{L}\p{N}]{2,}/gu) || [])].slice(0, 12);

// Search across a course (or all of them) with citations. Pages are ranked with BM25 over the searched pages, so a
// word that's rare in the course counts for more than one on every slide. Long words also match their other forms
// ("interpolating" finds "interpolation"); pages with the whole phrase, or the words in the slide's first line or the
// file's title or section, rank higher. At most `perFile` pages per file, so the answer spans the course. Every
// result carries a citation ("Numerics · Slides 10 “Newton Interpolation” (Interpolation), p. 12").
const stem = t => t.length >= 6 ? t.slice(0, Math.max(5, t.length - 3)) : t;
const countOf = (text, t, max = 20) => { let n = 0, at = text.indexOf(t); while (at >= 0 && n < max) { n++; at = text.indexOf(t, at + t.length); } return n; };
export function citeOf(r, courseTitle, page) {
  const kind = Object.hasOwn(KIND_LABEL, r.kind) ? KIND_LABEL[r.kind] : "File";
  const num = r.number != null && r.number !== "" ? " " + r.number : "";
  return `${courseTitle ? courseTitle + " · " : ""}${kind}${num} “${r.title || "Untitled"}”${r.part ? ` (${r.part})` : ""}, p. ${page}`;
}
export async function searchMaterials(userId, query, { courseId = null, section = null, kind = null, limit = 8, perFile = 2 } = {}) {
  const ts = terms(query);
  if (!ts.length) return { results: [], searched: 0 };
  const stems = ts.map(stem), phrase = ts.length > 1 ? fold(query).replace(/[^\p{L}\p{N}]+/gu, " ").trim() : "";
  const all = library(userId);
  const courseTitle = id => (all.find(c => c.kind === "course" && c.id === id) || {}).title || "";
  const sec = section ? normPart(section).toLowerCase() : null;
  const items = all.filter(r => COURSE_ITEM.has(r.kind) && !isMerged(r) && (!courseId || r.courseId === courseId) && mainFile(r) &&
    (!kind || r.kind === kind) && (!sec || String(r.part || "").toLowerCase() === sec));
  const docs = []; let searched = 0, unreadable = 0;
  for (const r of items) {
    let pages = null;
    try { pages = await pageTexts(userId, mainFile(r)); } catch { pages = null; }
    if (!pages) { unreadable++; continue; }
    searched++;
    const meta = fold(`${r.title || ""} ${r.part || ""}`);
    pages.forEach((text, i) => { const t = fold(text); docs.push({ r, page: i + 1, text, t, len: Math.max(1, t.length / 6), meta }); });
  }
  if (!docs.length) return { results: [], searched, ...(unreadable ? { unreadable } : {}) };
  // BM25 (k1 1.2, b 0.75) over the searched pages
  const N = docs.length, avg = docs.reduce((s, d) => s + d.len, 0) / N;
  const tf = docs.map(d => stems.map(st => countOf(d.t, st)));
  const idf = stems.map((_, j) => { const df = tf.filter(row => row[j] > 0).length; return Math.log(1 + (N - df + 0.5) / (df + 0.5)); });
  const hits = [];
  docs.forEach((d, k) => {
    let matched = 0, score = 0, first = -1;
    stems.forEach((st, j) => {
      const f = tf[k][j];
      if (!f) { if (d.meta.includes(st)) score += 0.3 * idf[j]; return; }
      matched++;
      score += idf[j] * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.len / avg));
      if (d.t.slice(0, 100).includes(st)) score += 0.5 * idf[j];   // the slide's header
      if (d.meta.includes(st)) score += 0.3 * idf[j];              // the file's title or section
      if (d.t.includes(ts[j])) score += 0.1;                       // the exact word, not just its stem
      const at = d.t.indexOf(st); if (at >= 0 && (first < 0 || at < first)) first = at;
    });
    if (!matched) return;
    if (phrase && d.t.replace(/[^\p{L}\p{N}]+/gu, " ").includes(phrase)) score += 2;
    hits.push({ ...d, matched, score, first });
  });
  hits.sort((a, b) => b.matched - a.matched || b.score - a.score);
  const perItem = new Map(), picked = [];
  for (const h of hits) {
    const n = perItem.get(h.r.id) || 0;
    if (n >= perFile) continue;
    perItem.set(h.r.id, n + 1); picked.push(h);
    if (picked.length >= limit) break;
  }
  const results = picked.map(h => {
    const from = Math.max(0, h.first - 120), c = courseTitle(h.r.courseId);
    return { itemId: h.r.id, title: h.r.title || "Untitled", course: c, ...(h.r.part ? { section: h.r.part } : {}), page: h.page,
      cite: citeOf(h.r, c, h.page), matchedTerms: h.matched + "/" + ts.length, score: Math.round(h.score * 100) / 100,
      snippet: (from ? "…" : "") + h.text.slice(from, from + 360).replace(/\s+/g, " ").trim() + (h.text.length > from + 360 ? "…" : "") };
  });
  return { results, searched, ...(unreadable ? { unreadable } : {}), ...(hits.length > picked.length ? { morePages: hits.length - picked.length } : {}) };
}

// ---------- Timetable (same rules as src/data.ts: cleanSchedule and occurrencesOn) ----------
const str = (v, n) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, n) : "");
const num = (v, lo, hi) => { const x = typeof v === "string" ? parseFloat(v.replace(",", ".")) : v; return typeof x === "number" && isFinite(x) && x >= lo && x <= hi ? x : null; };
const keyOf = k => String(k ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);

function cleanSchedule(d) {
  const src = d && typeof d === "object" ? d : {};
  const out = { courses: Object.create(null), slots: [] };
  for (const [k0, c] of Object.entries(src.courses && typeof src.courses === "object" ? src.courses : {}).slice(0, 40)) {
    const k = keyOf(k0), name = str(c && c.name, 120);
    if (k && name && !out.courses[k]) out.courses[k] = { name };
  }
  for (const sl of Array.isArray(src.slots) ? src.slots.slice(0, 120) : []) {
    const s0 = sl || {}, c = keyOf(s0.c), day = num(s0.day, 0, 6), s = num(s0.s, 0, 24), e = num(s0.e, 0, 24);
    if (!out.courses[c] || day == null || s == null || e == null || e <= s) continue;
    const dates = Array.isArray(s0.dates) ? s0.dates.filter(x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)) : [];
    const only = dates.length ? "" : str(s0.only, 60);
    out.slots.push({ c, day: Math.round(day), s, e, what: (str(s0.what, 60) || "Class") + (only ? " · " + only : ""), room: str(s0.room, 80), ...(dates.length ? { dates } : {}) });
  }
  return out;
}
const isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hhmm = h => { const m = Math.round(h * 60); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

function occurrencesOn(sched, ch, d) {
  const iso = isoDate(d), out = [];
  const inRange = c => (!c.from || iso >= c.from) && (!c.to || iso <= c.to);
  for (const sl0 of sched.slots) {
    const sl = { ...sl0 }; let status = "", note = "";
    for (const c of ch.filter(c => c.type === "slot" && c.course === sl0.c && (c.day == null || +c.day === sl0.day) && (c.start == null || +c.start === sl0.s) && inRange(c))) {
      if (c.newDay != null) sl.day = +c.newDay;
      if (c.newStart != null) sl.s = +c.newStart;
      if (c.newEnd != null) sl.e = +c.newEnd;
      if (c.room) sl.room = c.room;
      status = "changed"; note = c.note || "";
    }
    if (d.getDay() !== sl.day || (sl0.dates && !sl0.dates.includes(iso))) continue;
    const hit = c => c.course === sl0.c && (c.start == null || +c.start === sl0.s);
    const room = ch.filter(c => c.type === "room" && hit(c) && (c.date ? c.date === iso : inRange(c))).pop();
    if (room) { sl.room = room.room || sl.room; status = status || "room"; note = room.note || note; }
    const cancel = ch.find(c => c.type === "cancel" && hit(c) && c.date === iso);
    const moved = ch.find(c => c.type === "move" && hit(c) && c.date === iso);
    out.push({ slot: sl, status: cancel ? "cancelled" : moved ? "moved" : status, note: (cancel || moved)?.note || note });
  }
  for (const c of ch.filter(c => (c.type === "extra" || c.type === "exam") && c.date === iso && c.course && sched.courses[c.course])) {
    const s = +(c.start ?? 8) || 8;
    out.push({ slot: { c: c.course, day: d.getDay(), s, e: +(c.end ?? 0) || s + 2, what: c.what || (c.type === "exam" ? "Exam" : "Extra session"), room: c.room || "" }, status: c.type, note: c.note || "" });
  }
  for (const c of ch.filter(c => c.type === "move" && (c.newDate || c.date) === iso && c.course && sched.courses[c.course])) {
    const base = sched.slots.find(x => x.c === c.course && (c.start == null || x.s === +c.start));
    const s = c.newStart != null ? +c.newStart : base?.s ?? 8;
    out.push({ slot: { c: c.course, day: d.getDay(), s, e: c.newEnd != null ? +c.newEnd : base?.e ?? s + 2, what: base?.what || "Session", room: c.room || base?.room || "" }, status: "movedin", note: c.note || "" });
  }
  return out.sort((a, b) => a.slot.s - b.slot.s);
}
const STATUS = { cancelled: "cancelled", moved: "moved to another day", room: "room changed", changed: "changed", extra: "extra session", exam: "exam", movedin: "moved here" };
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function timetable(userId, from, days) {
  const personal = docs(userId, "personal").find(r => r.id === "schedule");
  const sched = cleanSchedule(personal);
  const changes = docs(userId, "schedule").flatMap(a => Array.isArray(a.changes) ? a.changes.filter(c => c && typeof c === "object") : []);
  if (!sched.slots.length) return { days: [], note: "No timetable saved yet. Import one in the app under Timetable." };
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const classes = occurrencesOn(sched, changes, d).map(o => ({
      course: sched.courses[o.slot.c]?.name || o.slot.c, start: hhmm(o.slot.s), end: hhmm(o.slot.e), what: o.slot.what,
      ...(o.slot.room ? { room: o.slot.room } : {}), ...(o.status ? { status: Object.hasOwn(STATUS, o.status) ? STATUS[o.status] : o.status } : {}), ...(o.note ? { note: o.note } : {})
    }));
    out.push({ date: isoDate(d), day: DAY[d.getDay()], classes });
  }
  return { days: out };
}

// ---------- Marks and flashcards ----------
const colorOf = m => m.color || "yellow";
const kindOf = m => colorOf(m) === "blue" ? "unclear" : colorOf(m) === "pink" ? "exam" : "learn";
const isDue = m => !m.srs || (m.srs.due || 0) <= Date.now();
const clip = (s, n) => { s = String(s || "").trim(); return s.length > n ? s.slice(0, n) + "…" : s; };

function markRows(userId) {
  const all = library(userId);
  const byId = new Map(all.map(r => [r.id, r]));
  const courseOf = m => { const r = byId.get(m.bookId); const c = r && byId.get(r.courseId); return { item: r ? r.title : m.bookTitle || "", courseId: r ? r.courseId || null : null, course: c ? c.title : "" }; };
  return docs(userId, "marks").map(m => ({ m, ...courseOf(m) }));
}

export function marks(userId, { kind = null, courseId = null, itemId = null, limit = 40 } = {}) {
  const rows = markRows(userId).filter(({ m, courseId: cid }) => (!kind || kindOf(m) === kind) && (!courseId || cid === courseId) && (!itemId || m.bookId === itemId))
    .sort((a, b) => (b.m.updated || b.m.added || 0) - (a.m.updated || a.m.added || 0));
  return {
    total: rows.length,
    marks: rows.slice(0, limit).map(({ m, item, course }) => ({
      id: m.id, kind: kindOf(m), course, item, ...(m.page ? { page: m.page } : {}), ...(m.section ? { section: clip(m.section, 120) } : {}),
      ...(m.text ? { text: clip(m.text, 600) } : {}), ...(m.note ? { note: clip(m.note, 600) } : {}), ...(m.ai ? { explanation: clip(m.ai, 1500) } : {})
    }))
  };
}

const isLearnCard = m => m && (!m.color || m.color === "yellow" || m.color === "green") && typeof m.ai === "string" && m.ai.trim().length > 0;
export function dueFlashcards(userId, { courseId = null, limit = 20 } = {}) {
  const rows = markRows(userId).filter(({ m, courseId: cid }) => isLearnCard(m) && isDue(m) && (!courseId || cid === courseId))
    .sort((a, b) => ((a.m.srs && a.m.srs.due) || 0) - ((b.m.srs && b.m.srs.due) || 0));
  return {
    due: rows.length,
    cards: rows.slice(0, limit).map(({ m, item, course }) => ({
      id: m.id, course, item, ...(m.page ? { page: m.page } : {}), front: clip(m.text || m.section || "(a marked area of the page)", 400),
      back: clip(String(m.ai).replace(/^\*\*[^*]+\*\*\s*/, ""), 1500), ...(m.srs && m.srs.reps ? { reviews: m.srs.reps } : { new: true })
    }))
  };
}
