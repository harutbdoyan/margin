// Import your Studies data (exported into data/export/) into an account:
//   npm run import -- you@example.com [--force]
// Safe to run again: skips Shelf/Vocab data, preserves newer in-app edits unless --force,
// copies only assets referenced by imported/active study docs, and skips files already stored.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { db, DATA_DIR, assetPath } from "../server/db.js";
import { normEmail } from "../server/auth.js";
import { legacyScript } from "./legacy-source.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const force = args.includes("--force");
const emailArg = args.find(a => !a.startsWith("--")) || "";
const email = normEmail(emailArg);
const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
if (!user) {
  console.error(`No account for "${email}". Create it first: run npm start and create your account in the browser`);
  process.exit(1);
}

const EXPORT = path.join(DATA_DIR, "export");
const COLS = path.join(EXPORT, "data", "users", "me");
const ASSETS = path.join(EXPORT, "assets");
const TYPES = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", md: "text/markdown", json: "application/json", txt: "text/plain" };
const ALLOWED_COLS = ["library", "marks", "schedule"];
const isShelfBook = doc => doc && (doc.kind == null || doc.kind === "book");

// Load ASSET_REMAP from the workspace source, legacy/src/00-setup.js (fallback: public/app.js)
const remap = Object.create(null);
let remapLoaded = false;
for (const [rel, read] of [["legacy/src", () => legacyScript(ROOT)], ["public/app.js", () => fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8")]]) {
  try {
    const m = read().match(/const ASSET_REMAP = (\{[^}]*\})/);
    if (m) {
      Object.assign(remap, JSON.parse(m[1]));
      remapLoaded = true;
      break;
    }
  } catch (e) {
    console.warn(`Warning: failed to read ASSET_REMAP from ${rel}: ${e.message}`);
  }
}
if (!remapLoaded) console.warn("Warning: ASSET_REMAP not found in legacy/src or public/app.js.");
const resolveAssetId = id => (typeof id === "string" && Object.hasOwn(remap, id) && typeof remap[id] === "string") ? remap[id] : id;

const fileKeysOf = doc => (Array.isArray(doc?.files) ? doc.files : [])
  .filter(f => f && (f.assetId || (Array.isArray(f.parts) && f.parts.length)))
  .map(f => String(f.key || "") + ":" + (f.assetId || f.parts.join(",")));

const assetIdsOf = doc => {
  const out = [];
  for (const f of Array.isArray(doc?.files) ? doc.files : []) {
    if (!f) continue;
    if (f.assetId) out.push(resolveAssetId(f.assetId));
    if (Array.isArray(f.parts)) for (const p of f.parts) if (p) out.push(resolveAssetId(p));
  }
  return out.filter(id => typeof id === "string" && /^[a-f0-9]{32}$/.test(id));
};

// ---------- Prepare records from export ----------
const skippedCols = [];
const staged = { library: [], marks: [], schedule: [] };
let nShelfBooks = 0, nShelfMarks = 0;

if (fs.existsSync(COLS)) {
  const entries = fs.readdirSync(COLS);
  const colDirs = Object.create(null);
  for (const col of entries) {
    const lc = col.toLowerCase();
    if (!ALLOWED_COLS.includes(lc)) {
      if (fs.existsSync(path.join(COLS, col, "items"))) skippedCols.push(col);
      continue;
    }
    colDirs[lc] = path.join(COLS, col, "items");
  }

  // Track valid non-Shelf library IDs already in DB + newly read from export
  const validBookIds = new Set();
  for (const r of db.prepare("SELECT id, data FROM docs WHERE user_id = ? AND collection = 'library'").all(user.id)) {
    try {
      const d = JSON.parse(r.data);
      if (!isShelfBook(d)) validBookIds.add(r.id);
    } catch {}
  }

  // Read in deterministic order: library -> marks -> schedule
  for (const col of ALLOWED_COLS) {
    const dir = colDirs[col];
    if (!dir || !fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter(name => name.endsWith(".json")).sort()) {
      const filePath = path.join(dir, f);
      const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const id = String(doc.id || f.replace(/\.json$/, ""));
      const stat = fs.statSync(filePath);
      const exportTs = Math.max(Number(doc.updated) || 0, Number(doc.added) || 0, Math.round(stat.mtimeMs));

      if (col === "library") {
        if (isShelfBook(doc)) { nShelfBooks++; continue; }
        validBookIds.add(id);
      } else if (col === "marks") {
        if (!doc.bookId || !validBookIds.has(doc.bookId)) { nShelfMarks++; continue; }
      }
      staged[col].push({ id, doc, exportTs });
    }
  }
}

// ---------- Write records in one transaction ----------
const getExisting = db.prepare("SELECT data, updated FROM docs WHERE user_id = ? AND collection = ? AND id = ?");
const upsert = db.prepare(`INSERT INTO docs (user_id, collection, id, data, updated) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(user_id, collection, id) DO UPDATE SET data = excluded.data, updated = excluded.updated`);
const delPageText = db.prepare("DELETE FROM page_text WHERE user_id = ? AND file_key = ?");

let nDocs = 0, nNewerSkipped = 0;
const byCol = Object.create(null);
const personalMsgs = [];

db.exec("BEGIN IMMEDIATE");
try {
  for (const col of ALLOWED_COLS) {
    for (const { id, doc, exportTs } of staged[col]) {
      const existing = getExisting.get(user.id, col, id);
      if (existing && !force && existing.updated >= exportTs) {
        nNewerSkipped++;
        continue;
      }
      if (existing && col === "library") {
        let oldDoc = null;
        try { oldDoc = JSON.parse(existing.data); } catch {}
        for (const k of new Set([...fileKeysOf(oldDoc), ...fileKeysOf(doc)])) {
          delPageText.run(user.id, k);
        }
      }
      upsert.run(user.id, col, id, JSON.stringify(doc), force ? Date.now() : exportTs);
      nDocs++;
      byCol[col] = (byCol[col] || 0) + 1;
    }
  }

  // ---------- Your timetable and study program (data/export/personal.json: {schedule, program}) ----------
  // Only added when your account doesn't have one yet (unless --force), so a timetable set up in the app is kept.
  const PERSONAL = path.join(EXPORT, "personal.json");
  if (fs.existsSync(PERSONAL)) {
    const p = JSON.parse(fs.readFileSync(PERSONAL, "utf8"));
    for (const kind of ["schedule", "program"]) {
      if (!p[kind]) continue;
      const has = db.prepare("SELECT 1 FROM docs WHERE user_id = ? AND collection = 'personal' AND id = ?").get(user.id, kind);
      if (has && !force) { personalMsgs.push(`Your ${kind}: already in your account, left as it is.`); continue; }
      upsert.run(user.id, "personal", kind, JSON.stringify(p[kind]), Date.now());
      personalMsgs.push(`Your ${kind}: ${has ? "overwritten (--force)" : "added"}.`);
    }
  }

  db.exec("COMMIT");
} catch (e) {
  try { db.exec("ROLLBACK"); } catch {}
  throw e;
}

console.log(`Records: ${nDocs} written (${Object.entries(byCol).map(([c, n]) => `${c} ${n}`).join(", ") || "none"}), ${nNewerSkipped} kept newer in DB.`);
if (skippedCols.length || nShelfBooks || nShelfMarks) {
  console.log(`Filtered out: ${nShelfBooks} Shelf books, ${nShelfMarks} orphaned/Shelf marks${skippedCols.length ? `, skipped collections [${skippedCols.join(", ")}]` : ""}.`);
}
for (const msg of personalMsgs) console.log(msg);

// ---------- Files (only assets referenced by active non-Shelf library docs, post-ASSET_REMAP) ----------
const wantedAssets = new Set();
const activeLibraryDocs = [];
for (const r of db.prepare("SELECT id, data FROM docs WHERE user_id = ? AND collection = 'library'").all(user.id)) {
  try {
    const d = JSON.parse(r.data);
    if (isShelfBook(d)) continue;
    activeLibraryDocs.push(d);
    for (const id of assetIdsOf(d)) wantedAssets.add(id);
  } catch {}
}

const have = new Set(db.prepare("SELECT id FROM assets WHERE user_id = ?").all(user.id).map(r => r.id));
const addAsset = db.prepare("INSERT OR IGNORE INTO assets (id, user_id, type, size, sha256, created) VALUES (?, ?, ?, ?, ?, ?)");
let nNew = 0, nSkip = 0, nRestored = 0, nUnused = 0;
const skippedNonMatching = [];

if (fs.existsSync(ASSETS)) {
  for (const f of fs.readdirSync(ASSETS).sort()) {
    const m = f.match(/^([a-f0-9]{32})\.(\w+)$/);
    if (!m) {
      skippedNonMatching.push(f);
      continue;
    }
    const [, id, ext] = m;
    if (!wantedAssets.has(id)) { nUnused++; continue; }
    const dest = assetPath(user.id, id);
    if (have.has(id)) {
      if (fs.existsSync(dest)) { nSkip++; continue; }
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
      fs.copyFileSync(path.join(ASSETS, f), dest);
      fs.chmodSync(dest, 0o600);
      nRestored++;
      continue;
    }
    const src = path.join(ASSETS, f);
    const buf = fs.readFileSync(src);
    fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
    fs.copyFileSync(src, dest);
    fs.chmodSync(dest, 0o600);
    const extKey = ext.toLowerCase();
    const info = addAsset.run(
      id, user.id, Object.hasOwn(TYPES, extKey) ? TYPES[extKey] : "application/octet-stream",
      buf.length, crypto.createHash("sha256").update(buf).digest("hex"), Date.now()
    );
    if (info.changes > 0) {
      have.add(id);
      nNew++;
    } else {
      fs.rmSync(dest, { force: true });
      console.warn(`Warning: asset ${id} was not inserted into DB (skipped).`);
    }
  }
}
console.log(`Files: ${nNew} added, ${nSkip} already there${nRestored ? `, ${nRestored} restored on disk` : ""}${nUnused ? `, ${nUnused} unreferenced skipped` : ""}.`);
if (skippedNonMatching.length) {
  const sample = skippedNonMatching.slice(0, 5).join(", ");
  console.warn(`Warning: skipped ${skippedNonMatching.length} non-matching file(s) in export/assets (${sample}${skippedNonMatching.length > 5 ? ", ..." : ""}).`);
}

// ---------- What's still missing ----------
const missing = [];
for (const d of activeLibraryDocs) {
  for (const f of Array.isArray(d.files) ? d.files : []) {
    if (!f) continue;
    const ids = [f.assetId, ...(Array.isArray(f.parts) ? f.parts : [])].filter(Boolean).map(resolveAssetId);
    if (ids.some(x => typeof x !== "string" || !/^[a-f0-9]{32}$/.test(x) || !have.has(x) || !fs.existsSync(assetPath(user.id, x)))) {
      missing.push(`${d.title || d.id} → ${f.name}`);
    }
  }
}
if (missing.length) {
  console.log(`\n${missing.length} files are not here yet (open each in the app and choose the PDF again, or re-run after exporting them):`);
  missing.forEach(x => console.log("  - " + x));
} else {
  console.log("Every file your records point to is here.");
}
