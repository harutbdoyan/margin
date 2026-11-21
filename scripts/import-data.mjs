// Import your Library and Studies data (exported from the artifact into data/export/) into an account:
//   npm run import -- you@example.com
// Safe to run again: records are upserted and files already stored are skipped.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { db, DATA_DIR, assetPath } from "../server/db.js";
import { normEmail } from "../server/auth.js";

const email = normEmail(process.argv[2]);
const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
if (!user) { console.error(`No account for "${email}". Create it first: run npm start and create your account in the browser`); process.exit(1); }

const EXPORT = path.join(DATA_DIR, "export");
const COLS = path.join(EXPORT, "data", "users", "me");
const ASSETS = path.join(EXPORT, "assets");
const TYPES = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", md: "text/markdown", json: "application/json", txt: "text/plain" };

// ---------- Records ----------
const upsert = db.prepare(`INSERT INTO docs (user_id, collection, id, data, updated) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(user_id, collection, id) DO UPDATE SET data = excluded.data, updated = excluded.updated`);
let nDocs = 0;
const byCol = {};
if (fs.existsSync(COLS)) for (const col of fs.readdirSync(COLS)) {
  const dir = path.join(COLS, col, "items");
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".json"))) {
    const doc = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const id = doc.id || f.replace(/\.json$/, "");
    upsert.run(user.id, col.toLowerCase(), id, JSON.stringify(doc), Date.now());
    nDocs++; byCol[col] = (byCol[col] || 0) + 1;
  }
}
console.log(`Records: ${nDocs} (${Object.entries(byCol).map(([c, n]) => `${c} ${n}`).join(", ")})`);

// ---------- Your timetable and study program (data/export/personal.json: {schedule, program}) ----------
// Only added when your account doesn't have one yet, so a timetable you set up in the app is never overwritten.
const PERSONAL = path.join(EXPORT, "personal.json");
if (fs.existsSync(PERSONAL)) {
  const p = JSON.parse(fs.readFileSync(PERSONAL, "utf8"));
  for (const kind of ["schedule", "program"]) {
    if (!p[kind]) continue;
    const has = db.prepare("SELECT 1 FROM docs WHERE user_id = ? AND collection = 'personal' AND id = ?").get(user.id, kind);
    if (has) { console.log(`Your ${kind}: already in your account, left as it is.`); continue; }
    upsert.run(user.id, "personal", kind, JSON.stringify(p[kind]), Date.now());
    console.log(`Your ${kind}: added.`);
  }
}

// ---------- Files ----------
const have = new Set(db.prepare("SELECT id FROM assets WHERE user_id = ?").all(user.id).map(r => r.id));
const addAsset = db.prepare("INSERT OR IGNORE INTO assets (id, user_id, type, size, sha256, created) VALUES (?, ?, ?, ?, ?, ?)");
let nNew = 0, nSkip = 0;
const stored = new Set(have);
if (fs.existsSync(ASSETS)) for (const f of fs.readdirSync(ASSETS)) {
  const m = f.match(/^([a-f0-9]{32})\.(\w+)$/); if (!m) continue;
  const [, id, ext] = m;
  if (have.has(id)) { nSkip++; continue; }
  const src = path.join(ASSETS, f), buf = fs.readFileSync(src), dest = assetPath(user.id, id);
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
  fs.copyFileSync(src, dest); fs.chmodSync(dest, 0o600);
  addAsset.run(id, user.id, TYPES[ext.toLowerCase()] || "application/octet-stream", buf.length, crypto.createHash("sha256").update(buf).digest("hex"), Date.now());
  stored.add(id); nNew++;
}
console.log(`Files: ${nNew} added, ${nSkip} already there.`);

// ---------- What's still missing ----------
// Records can name a file by an id from the original artifact; the app maps those (ASSET_REMAP in app.js).
let remap = {};
try { remap = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "public", "app.js"), "utf8").match(/const ASSET_REMAP = (\{[^}]*\})/)[1]); } catch {}
const missing = [];
for (const r of db.prepare("SELECT data FROM docs WHERE user_id = ? AND collection = 'library'").all(user.id)) {
  const d = JSON.parse(r.data);
  for (const f of d.files || []) {
    const ids = [f.assetId, ...(f.parts || [])].filter(Boolean).map(x => remap[x] || x);
    if (ids.some(x => !stored.has(x))) missing.push(`${d.title || d.id} → ${f.name}`);
  }
}
if (missing.length) { console.log(`\n${missing.length} files are not here yet (open each in the app and choose the PDF again, or re-run after exporting them):`); missing.forEach(x => console.log("  - " + x)); }
else console.log("Every file your records point to is here.");
