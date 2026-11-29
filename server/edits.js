// Changes an AI app makes through /mcp with a "Read and add" token (server/mcp.js). They only add: a flashcard
// review, text appended to a mark's note, a new flashcard. Nothing is deleted or overwritten. Each change is
// logged in ai_changes with the document before and after, so the student (or the app itself) can undo it.
// Every query is limited to the given user.
import crypto from "node:crypto";
import { db } from "./db.js";
import { findItem, locateQuote, filePageCount } from "./study.js";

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
  let c;
  db.exec("BEGIN IMMEDIATE");
  try {
    c = db.prepare("SELECT * FROM ai_changes WHERE user_id = ? AND id = ?").get(userId, cid);
    if (!c || (onlyToken && c.token_id !== onlyToken)) throw fail("There's no change with that id.");
    if (c.undone) throw fail("That change was undone already.");
    const now = db.prepare("SELECT data FROM docs WHERE user_id = ? AND collection = ? AND id = ?").get(userId, c.collection, c.doc_id);
    if (!now || now.data !== c.after) throw fail("That has been changed since, so it can't be undone automatically. Change it in the app instead.");
    if (c.before == null) db.prepare("DELETE FROM docs WHERE user_id = ? AND collection = ? AND id = ?").run(userId, c.collection, c.doc_id);
    else putDoc(userId, c.collection, c.doc_id, c.before);
    db.prepare("UPDATE ai_changes SET undone = 1 WHERE user_id = ? AND id = ?").run(userId, c.id);
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch {}
    throw e;
  }
  onChange?.(userId, { col: c.collection, id: c.doc_id, op: c.before == null ? "delete" : "set" });
  return { undone: c.summary };
}
