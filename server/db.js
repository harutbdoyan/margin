// SQLite storage (Node's built-in node:sqlite, so there is nothing native to compile).
// Every row that holds user content carries user_id, and every query filters on it.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export const DATA_DIR = path.resolve(process.env.DATA_DIR || "data");
export const ASSET_DIR = path.join(DATA_DIR, "assets");
fs.mkdirSync(ASSET_DIR, { recursive: true, mode: 0o700 });

export const db = new DatabaseSync(path.join(DATA_DIR, "library.db"));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (
    id          TEXT PRIMARY KEY,
    email       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pw_hash     TEXT NOT NULL,
    api_key_enc TEXT,
    created     INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf       TEXT NOT NULL,
    created    INTEGER NOT NULL,
    expires    INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS docs (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    collection TEXT NOT NULL,
    id         TEXT NOT NULL,
    data       TEXT NOT NULL,
    updated    INTEGER NOT NULL,
    PRIMARY KEY (user_id, collection, id)
  );
  CREATE TABLE IF NOT EXISTS assets (
    id      TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type    TEXT NOT NULL,
    size    INTEGER NOT NULL,
    sha256  TEXT NOT NULL,
    created INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  CREATE INDEX IF NOT EXISTS assets_user ON assets(user_id);
  CREATE TABLE IF NOT EXISTS prefs (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data    TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS usage (
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ts            INTEGER NOT NULL,
    task          TEXT NOT NULL,
    model         TEXT NOT NULL,
    input_tokens  INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    cache_read    INTEGER NOT NULL,
    cost_usd      REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS usage_user_ts ON usage(user_id, ts);
  -- personal access tokens for the MCP endpoint (stored hashed, like sessions)
  CREATE TABLE IF NOT EXISTS tokens (
    token_hash TEXT PRIMARY KEY,
    id         TEXT NOT NULL UNIQUE,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    created    INTEGER NOT NULL,
    last_used  INTEGER
  );
  CREATE INDEX IF NOT EXISTS tokens_user ON tokens(user_id);
  -- text of each page of a stored PDF, extracted once for search (rebuilt from the file whenever needed)
  CREATE TABLE IF NOT EXISTS page_text (
    user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file_key TEXT NOT NULL,
    pages    TEXT NOT NULL,
    PRIMARY KEY (user_id, file_key)
  );
  -- every change an AI app made through /mcp, with the document before and after, so it can be undone
  CREATE TABLE IF NOT EXISTS ai_changes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_id   TEXT NOT NULL,
    app        TEXT NOT NULL,
    tool       TEXT NOT NULL,
    summary    TEXT NOT NULL,
    collection TEXT NOT NULL,
    doc_id     TEXT NOT NULL,
    before     TEXT,
    after      TEXT NOT NULL,
    ts         INTEGER NOT NULL,
    undone     INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS ai_changes_user ON ai_changes(user_id, ts);
`);
// tokens made before access levels existed stay read-only
if (!db.prepare("PRAGMA table_info(tokens)").all().some(c => c.name === "scope"))
  db.exec("ALTER TABLE tokens ADD COLUMN scope TEXT NOT NULL DEFAULT 'read'");

// migrate assets table from global PRIMARY KEY (id) to per-user PRIMARY KEY (user_id, id)
{
  const assetPk = db.prepare("PRAGMA table_info(assets)").all().filter(c => c.pk > 0).sort((a, b) => a.pk - b.pk).map(c => c.name);
  if (assetPk.length === 1 && assetPk[0] === "id") {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`
        CREATE TABLE assets_new (
          id      TEXT NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type    TEXT NOT NULL,
          size    INTEGER NOT NULL,
          sha256  TEXT NOT NULL,
          created INTEGER NOT NULL,
          PRIMARY KEY (user_id, id)
        );
        INSERT INTO assets_new (id, user_id, type, size, sha256, created)
          SELECT id, user_id, type, size, sha256, created FROM assets;
        DROP TABLE assets;
        ALTER TABLE assets_new RENAME TO assets;
        CREATE INDEX IF NOT EXISTS assets_user ON assets(user_id);
      `);
      db.exec("COMMIT");
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch {}
      throw e;
    }
  }
}

export function getPrefs(userId) {
  const r = db.prepare("SELECT data FROM prefs WHERE user_id = ?").get(userId);
  try { return r ? JSON.parse(r.data) : {}; } catch { return {}; }
}
export function setPrefs(userId, data) {
  db.prepare("INSERT INTO prefs (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data").run(userId, JSON.stringify(data));
}
export const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
export function monthSpend(userId) {
  return db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS s FROM usage WHERE user_id = ? AND ts >= ?").get(userId, monthStart()).s;
}

export function assetPath(userId, id) {
  // ids are server-generated hex; re-check anyway so a bad id can never leave the folder
  if (!/^[a-f0-9]{32}$/.test(id) || !/^u_[A-Za-z0-9_-]{10,40}$/.test(userId)) throw new Error("bad asset id");
  return path.join(ASSET_DIR, userId, id);
}
