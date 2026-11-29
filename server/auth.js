// Accounts, passwords, sessions, CSRF and the encrypted per-user API key.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { db, DATA_DIR } from "./db.js";

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SESSION_DAYS = 30;
export const COOKIE = "ls_session";
export const MIN_PASSWORD = 12;

// ---------- Server secret (encrypts stored API keys) ----------
function loadSecret() {
  if (process.env.APP_SECRET) {
    const k = Buffer.from(process.env.APP_SECRET, "hex");
    if (k.length !== 32) throw new Error("APP_SECRET must be 64 hex characters (32 bytes).");
    return k;
  }
  const file = path.join(DATA_DIR, "secret.key");
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  const k = Buffer.from(fs.readFileSync(file, "utf8").trim(), "hex");
  if (k.length !== 32) throw new Error("secret.key must be 64 hex characters (32 bytes).");
  return k;
}
const SECRET = loadSecret();

export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", SECRET, iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString("base64")).join(".");
}
export function decrypt(blob) {
  const [iv, tag, enc] = blob.split(".").map(s => Buffer.from(s, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", SECRET, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

// ---------- Passwords ----------
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw.normalize("NFKC"), salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}
async function verifyPassword(pw, stored) {
  const [alg, N, r, p, salt, key] = stored.split("$");
  if (alg !== "scrypt") return false;
  const want = Buffer.from(key, "base64");
  const got = await scrypt(pw.normalize("NFKC"), Buffer.from(salt, "base64"), want.length, { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem });
  return crypto.timingSafeEqual(want, got);
}
// Used for unknown emails so a login takes the same time whether or not the account exists
const DUMMY_HASH = await hashPassword(crypto.randomBytes(16).toString("hex"));

export const normEmail = e => String(e || "").trim().toLowerCase();
export const validEmail = e => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);

export function passwordProblem(pw) {
  if (typeof pw !== "string" || pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 256) return "That password is too long.";
  return null;
}

export const hasUsers = () => !!db.prepare("SELECT 1 FROM users LIMIT 1").get();

// firstOnly: only succeed if there is no account yet (first-run sign-up from the browser).
// The checks and the insert run in one synchronous step after hashing, so two requests can't both win.
export async function createUser(email, password, { firstOnly = false } = {}) {
  email = normEmail(email);
  if (!validEmail(email)) throw new Error("Enter a valid email address.");
  const prob = passwordProblem(password); if (prob) throw new Error(prob);
  const hash = await hashPassword(password);
  if (firstOnly && hasUsers()) throw Object.assign(new Error("An account already exists here. Sign in instead."), { code: "not_allowed" });
  if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) throw new Error("An account with this email already exists.");
  const id = "u_" + crypto.randomBytes(16).toString("base64url");
  db.prepare("INSERT INTO users (id, email, pw_hash, created) VALUES (?, ?, ?, ?)").run(id, email, hash, Date.now());
  return { id, email };
}

export async function setPassword(userId, password) {
  const prob = passwordProblem(password); if (prob) throw new Error(prob);
  db.prepare("UPDATE users SET pw_hash = ? WHERE id = ?").run(await hashPassword(password), userId);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId); // sign out everywhere
  db.prepare("DELETE FROM tokens WHERE user_id = ?").run(userId);   // and disconnect every MCP client
}

export async function checkLogin(email, password) {
  if (typeof password !== "string" || password.length > 256) return null;
  const u = db.prepare("SELECT id, email, pw_hash FROM users WHERE email = ?").get(normEmail(email));
  const ok = await verifyPassword(password, u ? u.pw_hash : DUMMY_HASH);
  return ok && u ? { id: u.id, email: u.email } : null;
}

export function signupAllowed(email) {
  const list = String(process.env.ALLOWED_EMAILS || "").split(",").map(normEmail).filter(Boolean);
  return list.includes(normEmail(email));
}

// ---------- Sessions ----------
const sha = t => crypto.createHash("sha256").update(t).digest("hex");

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const csrf = crypto.randomBytes(24).toString("base64url");
  const now = Date.now();
  db.prepare("INSERT INTO sessions (token_hash, user_id, csrf, created, expires) VALUES (?, ?, ?, ?, ?)")
    .run(sha(token), userId, csrf, now, now + SESSION_DAYS * 864e5);
  db.prepare("DELETE FROM sessions WHERE expires < ?").run(now);
  return { token, csrf };
}

export function readSession(token, { touch = true } = {}) {
  if (!token || token.length > 100) return null;
  const s = db.prepare(`SELECT s.token_hash, s.user_id, s.csrf, s.expires, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(sha(token));
  if (!s || s.expires < Date.now()) return null;
  // sliding expiry, written at most once a day
  if (touch) {
    const fresh = Date.now() + SESSION_DAYS * 864e5;
    if (fresh - s.expires > 864e5) db.prepare("UPDATE sessions SET expires = ? WHERE token_hash = ?").run(fresh, s.token_hash);
  }
  return { userId: s.user_id, email: s.email, csrf: s.csrf };
}

export function destroySession(token) {
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha(token));
}

export function cookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.COOKIE_SECURE === "1" || req.secure,
    path: "/",
    maxAge: SESSION_DAYS * 864e5
  };
}

export function parseCookies(header) {
  const out = Object.create(null);
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || Object.hasOwn(out, name)) continue;
    // a malformed value (any app on another localhost port can set one) must not break every request
    try { out[name] = decodeURIComponent(part.slice(i + 1).trim()); } catch {}
  }
  return out;
}

export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---------- Per-user AI provider keys (one per provider, encrypted) ----------
db.exec(`CREATE TABLE IF NOT EXISTS provider_keys (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  key_enc  TEXT NOT NULL,
  PRIMARY KEY (user_id, provider)
)`);
// Keys saved before providers existed were Anthropic keys
db.exec(`INSERT OR IGNORE INTO provider_keys (user_id, provider, key_enc) SELECT id, 'anthropic', api_key_enc FROM users WHERE api_key_enc IS NOT NULL;
         UPDATE users SET api_key_enc = NULL WHERE api_key_enc IS NOT NULL;`);

export function setUserApiKey(userId, key, provider = "anthropic") {
  if (key) db.prepare("INSERT INTO provider_keys (user_id, provider, key_enc) VALUES (?, ?, ?) ON CONFLICT(user_id, provider) DO UPDATE SET key_enc = excluded.key_enc").run(userId, provider, encrypt(key));
  else db.prepare("DELETE FROM provider_keys WHERE user_id = ? AND provider = ?").run(userId, provider);
}
export function getUserApiKey(userId, provider = "anthropic") {
  const r = db.prepare("SELECT key_enc FROM provider_keys WHERE user_id = ? AND provider = ?").get(userId, provider);
  if (!r) return null;
  try { return decrypt(r.key_enc); } catch { return null; }
}
// The server's ANTHROPIC_API_KEY (from .env) is only for the owner: the first account created
export function isOwner(userId) {
  const r = db.prepare("SELECT id FROM users ORDER BY created, rowid LIMIT 1").get();
  return !!r && r.id === userId;
}

// ---------- Personal access tokens (for MCP clients) ----------
// Shown once when created, stored only as a hash, revocable. They work only on /mcp: the rest of the API only
// accepts a session cookie. Access is "read" (the read tools) or "write" (read, plus tools that add reviews,
// notes and flashcards; every such change is logged and can be undone). It can be changed without a new token.
export const MAX_TOKENS = 10;
export const TOKEN_SCOPES = ["read", "write"];
const cleanScope = s => TOKEN_SCOPES.includes(s) ? s : "read";
export function createToken(userId, name, scope) {
  const clean = String(name || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60) || "MCP client";
  if (db.prepare("SELECT COUNT(*) AS n FROM tokens WHERE user_id = ?").get(userId).n >= MAX_TOKENS)
    throw Object.assign(new Error("You have " + MAX_TOKENS + " tokens already. Revoke one first."), { code: "too_many_tokens" });
  const token = "smt_" + crypto.randomBytes(32).toString("base64url");
  const id = crypto.randomBytes(8).toString("hex");
  db.prepare("INSERT INTO tokens (token_hash, id, user_id, name, created, scope) VALUES (?, ?, ?, ?, ?, ?)").run(sha(token), id, userId, clean, Date.now(), cleanScope(scope));
  return { id, name: clean, scope: cleanScope(scope), token };
}
export const listTokens = userId =>
  db.prepare("SELECT id, name, scope, created, last_used AS lastUsed FROM tokens WHERE user_id = ? ORDER BY created DESC").all(userId).map(r => ({ ...r }));
export const revokeToken = (userId, id) => db.prepare("DELETE FROM tokens WHERE user_id = ? AND id = ?").run(userId, String(id)).changes > 0;
export const setTokenScope = (userId, id, scope) =>
  TOKEN_SCOPES.includes(scope) && db.prepare("UPDATE tokens SET scope = ? WHERE user_id = ? AND id = ?").run(scope, userId, String(id)).changes > 0;
export function readToken(token) {
  if (typeof token !== "string" || !token.startsWith("smt_") || token.length > 100) return null;
  // Looked up by its SHA-256 hash (the token itself is never stored or compared), then the hash is checked again in
  // constant time, so the time an answer takes says nothing about how much of a guess was right.
  const h = sha(token);
  const r = db.prepare("SELECT t.token_hash, t.id, t.name, t.scope, t.user_id, t.last_used, u.email FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?").get(h);
  if (!r || !safeEqual(r.token_hash, h)) return null;
  if (!r.last_used || Date.now() - r.last_used > 60e3) db.prepare("UPDATE tokens SET last_used = ? WHERE token_hash = ?").run(Date.now(), r.token_hash);
  return { userId: r.user_id, email: r.email, tokenId: r.id, tokenName: r.name, scope: cleanScope(r.scope) };
}
