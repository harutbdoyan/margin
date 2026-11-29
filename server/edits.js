// Changes an AI app makes through /mcp with a "Read and add" token (server/mcp.js). They only add: a flashcard
// review, text appended to a mark's note, a new flashcard, a new course, a new file in a course (Markdown text, a PDF
// or Markdown file on this computer, a base64 PDF, or a PDF link the server downloads), and a file's new title, number
// or kind. Nothing is deleted, and file contents are never overwritten. Each change is
// logged in ai_changes with the document before and after, so the student (or the app itself) can undo it.
// Every query is limited to the given user.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { db, assetPath } from "./db.js";
import { findItem, locateQuote, filePageCount, KIND_LABEL, normPart, inheritPart, MAX_PART } from "./study.js";
import { publicFetch } from "./netguard.js";

const DAY = 864e5;
const HOUR = 36e5;
const MAX_NOTE = 4000, KEEP_LOG = 300;
export const GRADES = { again: 1, hard: 2, good: 3, easy: 4 };
const writeLimit = () => {
  const raw = process.env.MCP_WRITE_LIMIT;
  if (raw == null || String(raw).trim() === "") return 60;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 60;
}; // changes per token per hour

const fail = message => Object.assign(new Error(message), { friendly: true });
// what whoami reports: how many changes this token may still make this hour
export function writesLeft(ctx) {
  const used = db.prepare("SELECT COUNT(*) AS n FROM ai_changes WHERE user_id = ? AND token_id = ? AND ts > ?").get(ctx.userId, ctx.tokenId, Date.now() - HOUR).n;
  return { perHour: writeLimit(), usedThisHour: used, left: Math.max(0, writeLimit() - used) };
}
function getDoc(userId, col, id) {
  const r = db.prepare("SELECT data FROM docs WHERE user_id = ? AND collection = ? AND id = ?").get(userId, col, id);
  if (!r) return null;
  try { return JSON.parse(r.data); } catch { return null; }
}
const putDoc = (userId, col, id, text) => db.prepare(`INSERT INTO docs (user_id, collection, id, data, updated) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(user_id, collection, id) DO UPDATE SET data = excluded.data, updated = excluded.updated`).run(userId, col, id, text, Date.now());

// Read, check hourly write cap, save one document and log it, all inside one BEGIN IMMEDIATE transaction.
// ctx: { userId, tokenId, tokenName, onChange }.
function commitTx(ctx, build) {
  let changeId, col, id, extra;
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    const used = db.prepare("SELECT COUNT(*) AS n FROM ai_changes WHERE user_id = ? AND token_id = ? AND ts > ?").get(ctx.userId, ctx.tokenId, now - HOUR).n;
    if (used >= writeLimit()) throw fail(`This app has made ${used} changes in the last hour, the most allowed. Try again later.`);
    const plan = build();
    col = plan.col; id = plan.id; extra = plan.result;
    plan.also?.();
    const beforeText = plan.before == null ? null : JSON.stringify(plan.before);
    const afterText = JSON.stringify(plan.after);
    putDoc(ctx.userId, col, id, afterText);
    changeId = Number(db.prepare(`INSERT INTO ai_changes (user_id, token_id, app, tool, summary, collection, doc_id, before, after, ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(ctx.userId, ctx.tokenId, ctx.tokenName, plan.tool, plan.summary, col, id, beforeText, afterText, now).lastInsertRowid);
    // Keep at least KEEP_LOG most recent rows AND never prune rows newer than 1 hour (preserves hourly caps & recent undo)
    db.prepare(`DELETE FROM ai_changes WHERE user_id = ? AND ts < ? AND id NOT IN (SELECT id FROM ai_changes WHERE user_id = ? ORDER BY id DESC LIMIT ${KEEP_LOG})`).run(ctx.userId, now - HOUR, ctx.userId);
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch {}
    throw e;
  }
  ctx.onChange?.(ctx.userId, { col, id, op: "set" });
  return { changeId, ...(extra || {}) };
}

// ---------- Flashcard review: the same spaced-repetition rule as the study workspace (srsNext) ----------
export function srsNext(s0, g, now = Date.now()) {
  const s = Object.assign({ ease: 2.5, ivl: 0, reps: 0, lapses: 0 }, s0 || {});
  let ivl;
  if (g === 1) { s.lapses++; s.reps = 0; s.ease = Math.max(1.3, s.ease - 0.2); ivl = 10 / 1440; }
  else if (g === 2) { s.ease = Math.max(1.3, s.ease - 0.15); ivl = s.reps === 0 ? 0.5 : Math.max(1, s.ivl * 1.2); s.reps++; }
  else if (g === 3) { ivl = s.reps === 0 ? 1 : s.reps === 1 ? 3 : Math.max(s.ivl + 1, s.ivl * s.ease); s.reps++; }
  else { ivl = s.reps === 0 ? 4 : Math.max(s.ivl + 2, s.ivl * s.ease * 1.3); s.ease = Math.min(3.2, s.ease + 0.15); s.reps++; }
  s.ivl = Math.round(ivl * 1000) / 1000; s.due = now + ivl * DAY; s.last = now;
  return s;
}
const isCard = m => m && (!m.color || m.color === "yellow" || m.color === "green") && typeof m.ai === "string" && m.ai.trim().length > 0;
const when = days => days < 1 / 24 ? Math.max(1, Math.round(days * 1440)) + " minutes" : days < 1 ? Math.round(days * 24) + " hours" : Math.round(days) + (Math.round(days) === 1 ? " day" : " days");
const label = m => (m.text || m.section || "a marked passage").replace(/\s+/g, " ").trim().slice(0, 60);

export function recordReview(ctx, cardId, grade) {
  if (typeof grade !== "string" || !Object.hasOwn(GRADES, grade)) throw fail("Unknown review grade. Use again, hard, good, or easy.");
  const g = GRADES[grade];
  return commitTx(ctx, () => {
    const m = getDoc(ctx.userId, "marks", cardId);
    if (!isCard(m)) throw fail("There's no flashcard with that id. Call due_flashcards for the ids.");
    const after = { ...m, srs: srsNext(m.srs, g), updated: Date.now() };
    return {
      tool: "record_review", summary: `Reviewed “${label(m)}”: ${grade}`, col: "marks", id: cardId, before: m, after,
      result: { nextReviewIn: when(after.srs.ivl), reviews: after.srs.reps }
    };
  });
}

// ---------- Notes: appended to a mark's note, never replacing what the student wrote ----------
export function addNote(ctx, markId, text) {
  const add = typeof text === "string" ? text.replace(/\r\n?/g, "\n").trim() : "";
  if (!add) throw fail("Write something to add to the note.");
  return commitTx(ctx, () => {
    const m = getDoc(ctx.userId, "marks", markId);
    if (!m) throw fail("There's no mark with that id. Call get_marks for the ids.");
    const prev = typeof m.note === "string" ? m.note.trimEnd() : "";
    const note = prev ? prev + "\n\n" + add : add;
    if (note.length > MAX_NOTE) throw fail(`That note would be over ${MAX_NOTE} characters. Write a shorter one.`);
    const after = { ...m, note, updated: Date.now() };
    return { tool: "add_note", summary: `Added to the note on “${label(m)}”`, col: "marks", id: markId, before: m, after };
  });
}

// ---------- New flashcard: a Learn mark on a page of a course file ----------
// If `quote` is found on the page, the mark covers it; otherwise it's a small tag in the page's top-left corner.
const CORNER = { x: 0.02, y: 0.02, w: 0.1, h: 0.035 };
export async function addFlashcard(ctx, { itemId, page, front, back, quote }) {
  const cleanFront = typeof front === "string" ? front.trim() : "";
  const cleanBack = typeof back === "string" ? back.trim() : "";
  if (cleanFront.length < 2) throw fail("The front of the flashcard must be at least 2 characters.");
  if (!cleanBack.length) throw fail("The back of the flashcard can't be empty.");
  if (!Number.isInteger(page) || page < 1) throw fail("Page must be a positive whole number.");
  const it = findItem(ctx.userId, itemId);
  if (!it) throw fail("There's no course file with that id. Call list_courses for the ids.");
  if (!it.file) throw fail("That file isn't stored in the account, so a flashcard can't be placed on it.");
  const isMd = /markdown/.test(it.file.type || "") || /\.md$/i.test(it.file.name || "");
  let maxPages = isMd ? 1 : (Number.isInteger(it.record.pages) && it.record.pages > 0 ? it.record.pages : 0);
  if (!maxPages) {
    try { maxPages = (await filePageCount(ctx.userId, it.file)) || 0; } catch { maxPages = 0; }
  }
  if (!maxPages) throw fail("That file couldn't be read.");
  if (page > maxPages) throw fail(`That file has ${maxPages} ${maxPages === 1 ? "page" : "pages"}.`);
  let box = null;
  if (quote) { try { box = await locateQuote(ctx.userId, it.file, page, quote); } catch { box = null; } }
  const r = box || CORNER;
  const id = "m-" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
  const m = {
    id, bookId: it.record.id, bookTitle: it.record.title || "", docKey: it.file.key || "", page,
    x: r.x, y: r.y, w: r.w, h: r.h, color: "green", section: "",
    text: cleanFront, ai: cleanBack, note: "", source: ctx.tokenName, added: Date.now()
  };
  return commitTx(ctx, () => ({
    tool: "add_flashcard", summary: `New flashcard “${label(m)}” on p. ${page} of ${m.bookTitle || "a file"}`, col: "marks", id, before: null, after: m,
    result: { cardId: id, placed: box ? "on the quoted text" : "in the top-left corner of the page" }
  }));
}

// ---------- New course ----------
const cleanText = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n) : "");
const rid = p => p + Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const libraryDocs = userId => db.prepare("SELECT id, data FROM docs WHERE user_id = ? AND collection = 'library'").all(userId)
  .map(r => { try { return { ...JSON.parse(r.data), id: r.id }; } catch { return null; } }).filter(Boolean);

export function createCourse(ctx, { title, lecturer, term }) {
  const t = cleanText(title, 200);
  if (t.length < 2) throw fail("Give the course a title.");
  if (libraryDocs(ctx.userId).some(r => r.kind === "course" && String(r.title || "").toLowerCase() === t.toLowerCase()))
    throw fail("There's a course with that title already. Call list_courses for its id.");
  const id = rid("c-");
  const c = { id, kind: "course", origin: "own", title: t, author: cleanText(lecturer, 120), year: cleanText(term, 60), place: "", themes: [], files: [], source: ctx.tokenName, added: Date.now() };
  return commitTx(ctx, () => ({ tool: "create_course", summary: `New course “${t}”`, col: "library", id, before: null, after: c, result: { courseId: id } }));
}

// a section name from a tool call: "" or null clears it, anything else is normalized and at most MAX_PART characters
function cleanPart(v) {
  if (v === null) return "";
  const p = normPart(v);
  if (p.length > MAX_PART) throw fail(`Section names are at most ${MAX_PART} characters (e.g. "Interpolation", "LSE"). Use a shorter one.`);
  return p;
}

// ---------- Rename a course file or move it to a section ----------
// Changes only a file's title, number, kind and section (e.g. a placeholder "Lecture10" to "Newton Interpolation",
// in the "Interpolation" section). The file itself, its pages, marks and progress stay as they are, and the old
// values are logged so it can be undone.
export function updateItem(ctx, { itemId, title, number, kind, part }) {
  if (title === undefined && number === undefined && kind === undefined && part === undefined) throw fail("Send at least one of title, number, kind or section.");
  const newPart = part === undefined ? undefined : cleanPart(part);
  if (kind !== undefined && !Object.hasOwn(KIND_LABEL, kind)) throw fail("Unknown kind. Use slides, exslides, lecture, exercise or doc.");
  return commitTx(ctx, () => {
    const id = String(itemId || "");
    const before = getDoc(ctx.userId, "library", id);
    if (!before || before.kind === "course" || !Object.hasOwn(KIND_LABEL, before.kind)) throw fail("There's no course file with that id. Call list_courses for the ids.");
    const after = { ...before };
    if (title !== undefined) {
      const t = cleanText(title, 200);
      if (t.length < 2) throw fail("Give the file a title.");
      after.title = t;
    }
    if (number !== undefined) after.number = number === null ? null : number;
    if (kind !== undefined) after.kind = kind;
    if (newPart !== undefined) { if (newPart) after.part = newPart; else delete after.part; }
    const changed = ["title", "number", "kind", "part"].filter(k => (after[k] ?? null) !== (before[k] ?? null));
    if (!changed.length) throw fail("Nothing to change: the file already has those values.");
    const was = before.title || "Untitled";
    return { tool: "update_item", col: "library", id, before, after,
      summary: changed.includes("title") ? `Renamed “${was}” to “${after.title}”`
        : changed.length === 1 && changed[0] === "part" ? (after.part ? `Moved “${was}” to section “${after.part}”` : `Took “${was}” out of its section`)
        : `Updated ${changed.map(k => k === "part" ? "section" : k).join(" and ")} of “${was}”`,
      result: { itemId: id, title: after.title, number: after.number ?? null, kind: after.kind, section: after.part || null } };
  });
}

// ---------- Upload a file into a course ----------
// links and files on this computer take PDFs up to MCP_MAX_UPLOAD_MB; base64 inside a tool call only small ones, since the
// AI app has to write every character of it
export const MAX_MCP_UPLOAD = () => { const n = Number(process.env.MCP_MAX_UPLOAD_MB); return (Number.isFinite(n) && n > 0 ? Math.min(n, 200) : 100) * 1048576; };
export const MAX_BASE64_PDF = 10 * 1048576;
const QUOTA = () => Number(process.env.QUOTA_GB || 20) * 1024 ** 3;
const MAX_MARKDOWN = 1048576;
const isPdf = buf => buf.subarray(0, 1024).indexOf("%PDF") >= 0;

// Download a PDF from a public https address: local and private addresses refused (netguard publicFetch), no redirects
// (the address the student gave is the one fetched), size capped while reading, 60 s at most.
async function download(url) {
  let u;
  try { u = new URL(url); } catch { throw fail("That isn't a valid link."); }
  if (u.protocol !== "https:") throw fail("Only https links can be downloaded.");
  if (u.username || u.password) throw fail("Links with a user name or password aren't allowed.");
  let r;
  try { r = await publicFetch(u.href, { signal: AbortSignal.timeout(60e3), headers: { accept: "application/pdf" } }); }
  catch (e) { throw fail(e?.code === "blocked_address" ? "That server address isn't allowed." : "That link couldn't be downloaded. If it redirects or needs a sign-in, download the file and send it instead."); }
  if (!r.ok) throw fail(`That link answered with an error (${r.status}). If it needs a sign-in, download the file and send it instead.`);
  const max = MAX_MCP_UPLOAD();
  if (Number(r.headers.get("content-length")) > max) throw fail(`That file is over ${Math.round(max / 1048576)} MB.`);
  const chunks = []; let size = 0;
  for await (const ch of r.body) {
    size += ch.length;
    if (size > max) { try { await r.body.cancel(); } catch {} throw fail(`That file is over ${Math.round(max / 1048576)} MB.`); }
    chunks.push(ch);
  }
  return Buffer.concat(chunks);
}

// A file on this computer, for an AI app on the same computer (Claude Desktop, Claude Code): the app names the path
// and the server reads it, so no browser window or upload link is needed. Only PDFs and Markdown files, only in the
// home folder, never in a hidden folder (.ssh, .config, ...) or ~/Library, and a PDF must really be a PDF.
// server/mcp.js offers it only to requests from this computer that came through no proxy.
const LOCAL_EXT = { ".pdf": "pdf", ".md": "md", ".markdown": "md" };
export function readLocalFile(p) {
  if (typeof p !== "string" || !p.trim()) throw fail("Give the full path of the file.");
  const home = fs.realpathSync(os.homedir());
  let want = p.trim().replace(/^~(?=$|[\\/])/, home);
  if (!path.isAbsolute(want)) throw fail("Give the full path of the file, for example /Users/you/Downloads/Lecture09.pdf.");
  let real;
  try { real = fs.realpathSync(want); } catch { throw fail("There's no file at that path."); }
  const rel = path.relative(home, real);
  const parts = rel.split(path.sep);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || parts.some(x => x.startsWith(".")) || parts[0] === "Library")
    throw fail("Only files in your home folder can be uploaded, not ones in hidden folders or Library.");
  const kind = LOCAL_EXT[path.extname(real).toLowerCase()];
  if (!kind) throw fail("Only PDF and Markdown (.md) files can be uploaded this way.");
  const st = fs.statSync(real);
  if (!st.isFile()) throw fail("That isn't a file.");
  const max = kind === "md" ? MAX_MARKDOWN : MAX_MCP_UPLOAD();
  if (st.size > max) throw fail(`That file is over ${Math.round(max / 1048576)} MB.`);
  const buf = fs.readFileSync(real);
  return { name: path.basename(real), ...(kind === "md" ? { markdown: buf.toString("utf8") } : { pdfBytes: buf }) };
}

// one upload at a time per account: each one is held in memory while it's checked
const uploading = new Set();
export async function uploadFile(ctx, args) {
  if (uploading.has(ctx.userId)) throw fail("Another upload is still running. Try again in a moment.");
  uploading.add(ctx.userId);
  try { return await uploadOne(ctx, args); } finally { uploading.delete(ctx.userId); }
}
// the course and title a new file goes to, checked before anything is stored
function target(userId, { courseId, kind, title }) {
  if (!Object.hasOwn(KIND_LABEL, kind)) throw fail("Unknown kind. Use slides, exslides, lecture, exercise or doc.");
  const course = libraryDocs(userId).find(r => r.kind === "course" && r.id === courseId);
  if (!course) throw fail("There's no course with that id. Call list_courses, or create_course first.");
  const t = cleanText(title, 200);
  if (t.length < 2) throw fail("Give the file a title.");
  return { course, t };
}
async function uploadOne(ctx, { courseId, kind, title, number, filename, markdown, pdfBase64, url, localPath, part, allowDuplicate = false }) {
  const givenPart = part === undefined ? undefined : cleanPart(part);
  const sources = [markdown, pdfBase64, url, localPath].filter(v => typeof v === "string" && v.length).length;
  if (sources !== 1) throw fail("Send exactly one of path, markdown, url or pdf_base64.");
  const { course, t } = target(ctx.userId, { courseId, kind, title });
  let pdfBytes = null;
  if (localPath) {
    if (!ctx.local) throw fail("Files on the computer can only be uploaded by an AI app running on the same computer as Study Manager.");
    const f = readLocalFile(localPath);
    filename = filename || f.name; markdown = f.markdown; pdfBytes = f.pdfBytes || null;
  }

  let buf, type;
  if (typeof markdown === "string" && markdown.length) {
    buf = Buffer.from(markdown.replace(/\r\n?/g, "\n"), "utf8"); type = "text/markdown";
    if (buf.length > MAX_MARKDOWN) throw fail("That Markdown is over 1 MB. Split it into several files.");
  } else {
    if (pdfBase64) {
      const b64 = pdfBase64.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(b64)) throw fail("pdf_base64 isn't valid base64.");
      buf = Buffer.from(b64, "base64");
      if (buf.length > MAX_BASE64_PDF) throw fail("That PDF is too big to send in a message. Upload it by its path on the computer instead.");
    } else if (pdfBytes) {
      buf = pdfBytes;
      if (buf.length > MAX_MCP_UPLOAD()) throw fail(`That file is over ${Math.round(MAX_MCP_UPLOAD() / 1048576)} MB.`);
    } else buf = await download(url);
    type = "application/pdf";
    if (!isPdf(buf)) throw fail("That file isn't a PDF.");
  }
  if (!buf.length) throw fail("That file is empty.");
  // the same file already in this course: refuse unless the AI says the student wants a second copy
  const sha = crypto.createHash("sha256").update(buf).digest("hex");
  const sameBytes = new Set(db.prepare("SELECT id FROM assets WHERE user_id = ? AND sha256 = ?").all(ctx.userId, sha).map(r => r.id));
  const inCourse = libraryDocs(ctx.userId).filter(r => r.courseId === course.id && r.kind !== "course");
  const twin = sameBytes.size && inCourse.find(r => (r.files || []).some(f => sameBytes.has(f.assetId)));
  if (twin && !allowDuplicate) throw fail(`This exact file is already in ${course.title || "the course"} as “${twin.title || "Untitled"}” (item_id ${twin.id}). Tell the student; send allow_duplicate: true only if they want a second copy.`);
  const n0 = Number.isFinite(number) ? number : null;
  const sameSlot = n0 != null && inCourse.find(r => r.kind === kind && Number(r.number) === n0);
  const used = db.prepare("SELECT COALESCE(SUM(size), 0) AS s FROM assets WHERE user_id = ?").get(ctx.userId).s;
  if (used + buf.length > QUOTA()) throw fail("Your storage is full. Remove some files in the app first.");

  // store the bytes like /api/assets does, then check a PDF really opens before it becomes a course file
  const assetId = crypto.randomBytes(16).toString("hex"), file = assetPath(ctx.userId, assetId);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, buf, { mode: 0o600 });
  db.prepare("INSERT INTO assets (id, user_id, type, size, sha256, created) VALUES (?, ?, ?, ?, ?, ?)")
    .run(assetId, ctx.userId, type, buf.length, sha, Date.now());
  const drop = () => { db.prepare("DELETE FROM assets WHERE id = ? AND user_id = ?").run(assetId, ctx.userId); fs.rmSync(file, { force: true }); };
  try {
    const ext = type === "text/markdown" ? ".md" : ".pdf";
    const name = (cleanText(filename, 120).replace(/[\\/:*?"<>|]+/g, " ").trim() || t.replace(/[\\/:*?"<>|]+/g, " ")).replace(/\.(pdf|md)$/i, "") + ext;
    const fr = { key: rid("f-"), name, type, size: buf.length, role: "main", assetId };
    let pages = 0;
    if (type === "application/pdf") {
      try { pages = (await filePageCount(ctx.userId, fr)) || 0; } catch { pages = 0; }
      if (!pages) throw fail("That PDF couldn't be opened. It may be damaged or password-protected.");
    }
    const n = Number.isFinite(number) ? number : null;
    const id = rid("b-");
    // no section given: the one the neighbouring lecture is in (the study workspace does the same)
    const sec = givenPart !== undefined ? givenPart : inheritPart(libraryDocs(ctx.userId).filter(r => r.courseId === course.id), kind, n);
    const rec = { id, kind, courseId: course.id, title: t, author: course.author || "", year: "", number: n, themes: [], period: "", edition: "",
      files: [fr], pages, progress: {}, source: ctx.tokenName, added: Date.now(), ...(sec ? { part: sec } : {}) };
    return commitTx(ctx, () => ({
      tool: "upload_file", summary: `Uploaded ${KIND_LABEL[kind].toLowerCase()} “${t}” to ${course.title || "a course"}`, col: "library", id, before: null, after: rec,
      result: { itemId: id, pages: pages || 1, size: buf.length, section: sec || null,
        sectionChosen: givenPart !== undefined ? "given" : sec ? "same as the neighbouring lecture; confirm with the student or change it with update_item" : "none (the course has no sections)",
        ...(sameSlot ? { warning: `The course already had ${KIND_LABEL[kind].toLowerCase()} ${n0}: “${sameSlot.title || "Untitled"}” (item_id ${sameSlot.id}). Check with the student that both should stay; undo_change removes this upload.` } : {}) }
    }));
  } catch (e) { drop(); throw e; }
}

// ---------- Change log and undo ----------
export function listChanges(userId, limit = 50) {
  return db.prepare("SELECT id, token_id AS tokenId, app, tool, summary, ts, undone FROM ai_changes WHERE user_id = ? ORDER BY id DESC LIMIT ?")
    .all(userId, limit).map(r => ({ ...r, undone: !!r.undone }));
}

// Undo only while the document is exactly as the change left it; otherwise the student changed it since,
// and putting the old version back would lose their work. onlyToken: an app may undo only its own changes.
export function undoChange(userId, changeId, { onlyToken = null, onChange = null } = {}) {
  const cid = typeof changeId === "number" ? changeId : /^\d+$/.test(String(changeId ?? "").trim()) ? Number(changeId) : NaN;
  if (!Number.isSafeInteger(cid) || cid < 1) throw fail("There's no change with that id.");
  let c; const dropFiles = [];
  db.exec("BEGIN IMMEDIATE");
  try {
    c = db.prepare("SELECT * FROM ai_changes WHERE user_id = ? AND id = ?").get(userId, cid);
    if (!c || (onlyToken && c.token_id !== onlyToken)) throw fail("There's no change with that id.");
    if (c.undone) throw fail("That change was undone already.");
    const now = db.prepare("SELECT data FROM docs WHERE user_id = ? AND collection = ? AND id = ?").get(userId, c.collection, c.doc_id);
    if (!now || now.data !== c.after) throw fail("That has been changed since, so it can't be undone automatically. Change it in the app instead.");
    if (c.tool === "create_course" && libraryDocs(userId).some(r => r.courseId === c.doc_id)) throw fail("That course has files in it now, so it can't be undone. Undo the uploads first, or remove it in the app.");
    if (c.before == null) db.prepare("DELETE FROM docs WHERE user_id = ? AND collection = ? AND id = ?").run(userId, c.collection, c.doc_id);
    else putDoc(userId, c.collection, c.doc_id, c.before);
    db.prepare("UPDATE ai_changes SET undone = 1 WHERE user_id = ? AND id = ?").run(userId, c.id);
    if (c.tool === "upload_file") {
      for (const f of JSON.parse(c.after).files || []) if (f.assetId) {
        db.prepare("DELETE FROM assets WHERE id = ? AND user_id = ?").run(f.assetId, userId);
        dropFiles.push(assetPath(userId, f.assetId));
      }
    }
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch {}
    throw e;
  }
  for (const f of dropFiles) fs.rmSync(f, { force: true });
  onChange?.(userId, { col: c.collection, id: c.doc_id, op: c.before == null ? "delete" : "set" });
  return { undone: c.summary };
}
