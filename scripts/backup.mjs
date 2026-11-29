// Back up DATA_DIR (library.db, assets/ and secret.key) into a timestamped folder under DATA_DIR/backups/
// (or a target folder passed as the first argument). Safe to run while the server is running: uses SQLite's
// VACUUM INTO to write a consistent, standalone copy of the database.
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.resolve(process.env.DATA_DIR || "data");
const dbFile = path.join(DATA_DIR, "library.db");
const srcAssets = path.join(DATA_DIR, "assets");
if (!fs.existsSync(dbFile)) {
  console.error(`No database found at ${dbFile}. Nothing to back up.`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
const backupsRoot = path.join(DATA_DIR, "backups");
let dest = process.argv[2] ? path.resolve(process.argv[2]) : path.join(backupsRoot, stamp);

const relToAssets = path.relative(srcAssets, dest);
if (relToAssets === "" || (!relToAssets.startsWith("..") && !path.isAbsolute(relToAssets))) {
  console.error(`Backup destination cannot be inside ${srcAssets}.`);
  process.exit(1);
}

if (!process.argv[2]) {
  fs.mkdirSync(backupsRoot, { recursive: true, mode: 0o700 });
  fs.chmodSync(backupsRoot, 0o700);
  if (fs.existsSync(dest)) dest = path.join(backupsRoot, `${stamp}-${crypto.randomBytes(2).toString("hex")}`);
} else if (fs.existsSync(dest) && fs.readdirSync(dest).length > 0) {
  console.error(`Destination folder already exists and is not empty: ${dest}`);
  process.exit(1);
}

fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
fs.chmodSync(dest, 0o700);

// 1. Consistent standalone copy of library.db (safe while WAL server is running)
const destDb = path.join(dest, "library.db");
const db = new DatabaseSync(dbFile);
try {
  db.exec("PRAGMA busy_timeout = 5000;");
  db.prepare("VACUUM INTO ?").run(destDb);
} finally {
  db.close();
}
fs.chmodSync(destDb, 0o600);

// 2. Copy secret.key if present (needed to decrypt stored API keys unless APP_SECRET is used)
const srcKey = path.join(DATA_DIR, "secret.key");
let copiedKey = false;
if (fs.existsSync(srcKey)) {
  const destKey = path.join(dest, "secret.key");
  fs.copyFileSync(srcKey, destKey);
  fs.chmodSync(destKey, 0o600);
  copiedKey = true;
}

// 3. Copy assets/ recursively with private permissions (0o700 dirs, 0o600 files)
function copyDirSecure(src, dst) {
  fs.mkdirSync(dst, { recursive: true, mode: 0o700 });
  fs.chmodSync(dst, 0o700);
  let files = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) files += copyDirSecure(s, d);
    else if (entry.isFile()) {
      fs.copyFileSync(s, d);
      fs.chmodSync(d, 0o600);
      files++;
    }
  }
  return files;
}

const assetCount = fs.existsSync(srcAssets) ? copyDirSecure(srcAssets, path.join(dest, "assets")) : 0;
const dbBytes = fs.statSync(destDb).size;

console.log(`Backup written to ${dest}`);
console.log(`  library.db: ${(dbBytes / 1024).toFixed(1)} kB`);
console.log(`  assets/: ${assetCount} file${assetCount === 1 ? "" : "s"}`);
console.log(`  secret.key: ${copiedKey ? "copied" : "not present (APP_SECRET in .env?)"}`);
