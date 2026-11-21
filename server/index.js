// Study Manager: local web server.
// Serves the app behind an email + password login, stores your data in SQLite and a
// private folder of files, and proxies Claude requests with your API key.
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import Anthropic from "@anthropic-ai/sdk";
import { db, assetPath, getPrefs, setPrefs, monthStart } from "./db.js";
import { MODELS, EFFORTS, TASKS, routeFor } from "./models.js";
import {
  COOKIE, checkLogin, createSession, readSession, destroySession, cookieOptions, parseCookies, safeEqual,
  createUser, signupAllowed, setPassword, setUserApiKey, MIN_PASSWORD
} from "./auth.js";
import { claudeRoute, keySource, MAX_IMAGES } from "./claude.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, "..", "public");
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 5178);
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, ...String(process.env.ALLOWED_HOSTS || "").split(",").map(s => s.trim()).filter(Boolean)]);
const QUOTA_BYTES = Number(process.env.QUOTA_GB || 20) * 1024 ** 3;
const ASSET_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif", "text/markdown", "application/json", "text/plain"]);

if (!fs.existsSync(path.join(PUBLIC, "app.html"))) {
  console.error("public/app.html is missing. Run `npm run build` (npm start does it for you).");
  process.exit(1);
}

const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY) app.set("trust proxy", process.env.TRUST_PROXY);

// ---------- Host check (blocks DNS-rebinding attacks against a localhost server) ----------
app.use((req, res, next) => {
  if (!ALLOWED_HOSTS.has(String(req.headers.host || "").toLowerCase())) return res.status(421).type("text").send("Unknown host.");
  next();
});

// ---------- Security headers ----------
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      "default-src": ["'self'"],
      "script-src": ["'self'", "https://cdnjs.cloudflare.com"],
      "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
      "font-src": ["'self'", "https://fonts.gstatic.com", "https://cdnjs.cloudflare.com", "data:"],
      "img-src": ["'self'", "blob:", "data:"],
      "connect-src": ["'self'", "https://cdnjs.cloudflare.com"],
      "worker-src": ["'self'", "blob:"],
      "object-src": ["'none'"],
      "base-uri": ["'none'"],
      "form-action": ["'self'"],
      "frame-ancestors": ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: "no-referrer" },
  hsts: false // local http server; set up HTTPS (and COOKIE_SECURE=1) if you expose it
}));
app.use((req, res, next) => { res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()"); next(); });

// ---------- Session ----------
app.use((req, res, next) => {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  req.sessionToken = token;
  req.user = readSession(token);
  next();
});
const needUser = (req, res, next) => req.user ? next() : res.status(401).json({ code: "signed_out" });

// State-changing API calls must come from this origin and carry the session's CSRF token.
function csrf(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const origin = req.headers.origin;
  if (origin && !ALLOWED_HOSTS.has(origin.replace(/^https?:\/\//, "").toLowerCase())) return res.status(403).json({ code: "bad_origin" });
  if (req.user && !safeEqual(req.headers["x-csrf-token"], req.user.csrf)) return res.status(403).json({ code: "bad_csrf" });
  next();
}
app.use("/api", csrf);

// ---------- Auth ----------
const loginLimiter = rateLimit({ windowMs: 15 * 60e3, limit: Number(process.env.LOGIN_RATE_LIMIT || 10), standardHeaders: "draft-7", legacyHeaders: false, message: { code: "too_many", message: "Too many attempts. Wait 15 minutes and try again." } });
const failures = new Map(); // email -> {n, until}: slows down guessing one account from many IPs
setInterval(() => { const now = Date.now(); for (const [k, f] of failures) if (f.last < now - 3600e3 && f.until < now) failures.delete(k); }, 600e3).unref();
const json = (limit = "64kb") => express.json({ limit });

app.get("/api/auth/config", (req, res) => res.json({ signup: !!String(process.env.ALLOWED_EMAILS || "").trim(), minPassword: MIN_PASSWORD }));

app.post("/api/auth/login", loginLimiter, json(), async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const f = failures.get(email);
  if (f && f.until > Date.now()) return res.status(429).json({ code: "locked", message: "Too many wrong passwords for this account. Try again in a few minutes." });
  const u = await checkLogin(email, req.body?.password);
  if (!u) {
    const n = (f?.n || 0) + 1;
    if (failures.size > 10000) failures.clear(); // bounded: the per-IP limiter still applies
    failures.set(email, { n, last: Date.now(), until: n >= 5 ? Date.now() + Math.min(60, 2 ** (n - 5)) * 60e3 : 0 });
    return res.status(401).json({ code: "bad_login", message: "That email and password don't match." });
  }
  failures.delete(email);
  destroySession(req.sessionToken);
  const s = createSession(u.id);
  res.cookie(COOKIE, s.token, cookieOptions(req));
  res.json({ ok: true });
});

app.post("/api/auth/signup", loginLimiter, json(), async (req, res) => {
  const email = String(req.body?.email || "");
  if (!signupAllowed(email)) return res.status(403).json({ code: "not_allowed", message: "This email can't create an account here." });
  try {
    const u = await createUser(email, req.body?.password);
    const s = createSession(u.id);
    res.cookie(COOKIE, s.token, cookieOptions(req));
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ code: "bad_signup", message: e.message }); }
});

app.post("/api/auth/logout", (req, res) => {
  destroySession(req.sessionToken);
  res.clearCookie(COOKIE, { path: "/" });
  res.json({ ok: true });
});

app.get("/api/me", needUser, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ userId: req.user.userId, email: req.user.email, csrf: req.user.csrf, apiKey: keySource(req.user.userId), maxImages: MAX_IMAGES });
});

app.post("/api/settings/password", needUser, json(), async (req, res) => {
  const row = db.prepare("SELECT email FROM users WHERE id = ?").get(req.user.userId);
  if (!(await checkLogin(row.email, req.body?.current))) return res.status(403).json({ code: "bad_login", message: "Your current password is wrong." });
  try {
    await setPassword(req.user.userId, req.body?.next);
    const s = createSession(req.user.userId);
    res.cookie(COOKIE, s.token, cookieOptions(req));
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ code: "bad_password", message: e.message }); }
});

app.put("/api/settings/api-key", needUser, json(), async (req, res) => {
  const key = String(req.body?.key || "").trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(key)) return res.status(400).json({ code: "bad_key", message: "That doesn't look like an Anthropic API key (it starts with sk-ant-)." });
  // Check the key before saving it: listing models is free and needs a valid key
  try { await new Anthropic({ apiKey: key, maxRetries: 0, timeout: 10e3 }).models.list({ limit: 1 }); }
  catch (e) {
    if (e?.status === 401 || e?.status === 403) return res.status(400).json({ code: "bad_key", message: "Anthropic rejected this key. Check that you copied all of it and that it hasn't been revoked." });
    return res.status(502).json({ code: "unreachable", message: "Couldn't reach Anthropic to check the key, so it wasn't saved. Check your connection and try again." });
  }
  setUserApiKey(req.user.userId, key);
  res.json({ ok: true, apiKey: keySource(req.user.userId) });
});
app.delete("/api/settings/api-key", needUser, (req, res) => { setUserApiKey(req.user.userId, null); res.json({ ok: true, apiKey: keySource(req.user.userId) }); });

// ---------- Models and usage ----------
app.get("/api/models", needUser, (req, res) => {
  const prefs = getPrefs(req.user.userId);
  res.json({
    models: Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label, in: m.in, out: m.out })),
    efforts: EFFORTS,
    tasks: Object.entries(TASKS).filter(([t]) => t !== "jsonRepair").map(([task, d]) => ({ task, label: d.label, default: { model: d.model, effort: d.effort }, ...routeFor(task, prefs) })),
    monthlyCapUSD: Number(prefs.monthlyCapUSD || 0)
  });
});
app.put("/api/models", needUser, json(), (req, res) => {
  const prefs = getPrefs(req.user.userId);
  const next = { monthlyCapUSD: prefs.monthlyCapUSD };
  for (const [task, v] of Object.entries(req.body?.tasks || {})) {
    if (!TASKS[task] || !v || typeof v !== "object") continue;
    const d = TASKS[task], r = {};
    if (MODELS[v.model] && v.model !== d.model) r.model = v.model;
    if (EFFORTS.includes(v.effort) && v.effort !== d.effort) r.effort = v.effort;
    if (Object.keys(r).length) next[task] = r;
  }
  if (req.body && "monthlyCapUSD" in req.body) {
    const c = Number(req.body.monthlyCapUSD);
    next.monthlyCapUSD = Number.isFinite(c) && c > 0 ? Math.min(c, 100000) : 0;
  }
  setPrefs(req.user.userId, next);
  res.json({ ok: true });
});
app.get("/api/usage", needUser, (req, res) => {
  const since = monthStart();
  const rows = db.prepare(`SELECT task, model, COUNT(*) AS calls, SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cost_usd) AS cost
                           FROM usage WHERE user_id = ? AND ts >= ? GROUP BY task, model ORDER BY cost DESC`).all(req.user.userId, since);
  res.set("Cache-Control", "no-store").json({ since, total: rows.reduce((s, r) => s + r.cost, 0), rows: rows.map(r => ({ ...r, label: (TASKS[r.task] || TASKS.other).label })) });
});

// ---------- Claude ----------
const claudeLimiter = rateLimit({ windowMs: 60e3, limit: 60, keyGenerator: req => req.user.userId /* runs after needUser, so there is always a user */, standardHeaders: "draft-7", legacyHeaders: false, message: { code: "rate_limited" } });
app.post("/api/claude", needUser, claudeLimiter, json("60mb"), claudeRoute);

// ---------- Live updates (other tabs and devices see your changes) ----------
const listeners = new Map(); // userId -> Set(res)
app.get("/api/events", needUser, (req, res) => {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  res.write(": hi\n\n");
  const set = listeners.get(req.user.userId) || new Set();
  listeners.set(req.user.userId, set); set.add(res);
  const ping = setInterval(() => res.write(": ping\n\n"), 25e3);
  res.on("close", () => { clearInterval(ping); set.delete(res); });
});
function broadcast(userId, msg, except) {
  for (const r of listeners.get(userId) || []) if (r !== except) r.write("data: " + JSON.stringify(msg) + "\n\n");
}

// ---------- Documents ----------
const COL_RE = /^[a-z][a-z0-9_-]{0,40}$/;
const ID_RE = /^[A-Za-z0-9._:@-]{1,200}$/;
const MAX_DOC = 8 * 1024 * 1024;
function checkColId(req, res) {
  if (!COL_RE.test(req.params.col) || (req.params.id != null && !ID_RE.test(req.params.id))) { res.status(400).json({ code: "bad_path" }); return false; }
  return true;
}

app.get("/api/db/:col", needUser, (req, res) => {
  if (!checkColId(req, res)) return;
  const rows = db.prepare("SELECT id, data FROM docs WHERE user_id = ? AND collection = ?").all(req.user.userId, req.params.col);
  res.set("Cache-Control", "no-store");
  res.type("json").send("[" + rows.map(r => `{"id":${JSON.stringify(r.id)},"data":${r.data}}`).join(",") + "]");
});

app.put("/api/db/:col/:id", needUser, express.json({ limit: MAX_DOC }), (req, res) => {
  if (!checkColId(req, res)) return;
  const data = req.body;
  if (!data || typeof data !== "object" || Array.isArray(data)) return res.status(400).json({ code: "bad_doc" });
  const text = JSON.stringify(data);
  db.prepare(`INSERT INTO docs (user_id, collection, id, data, updated) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(user_id, collection, id) DO UPDATE SET data = excluded.data, updated = excluded.updated`)
    .run(req.user.userId, req.params.col, req.params.id, text, Date.now());
  broadcast(req.user.userId, { col: req.params.col, id: req.params.id, op: "set", tab: req.headers["x-tab-id"] || null });
  res.json({ ok: true });
});

app.delete("/api/db/:col/:id", needUser, (req, res) => {
  if (!checkColId(req, res)) return;
  db.prepare("DELETE FROM docs WHERE user_id = ? AND collection = ? AND id = ?").run(req.user.userId, req.params.col, req.params.id);
  broadcast(req.user.userId, { col: req.params.col, id: req.params.id, op: "delete", tab: req.headers["x-tab-id"] || null });
  res.json({ ok: true });
});

app.get("/api/db/:col/:id", needUser, (req, res) => {
  if (!checkColId(req, res)) return;
  const r = db.prepare("SELECT data FROM docs WHERE user_id = ? AND collection = ? AND id = ?").get(req.user.userId, req.params.col, req.params.id);
  if (!r) return res.status(404).json({ code: "not_found" });
  res.set("Cache-Control", "no-store").type("json").send(r.data);
});

// ---------- Files (PDFs, images, notes) ----------
app.post("/api/assets", needUser, express.raw({ type: () => true, limit: "200mb" }), (req, res) => {
  const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!ASSET_TYPES.has(type)) return res.status(415).json({ code: "bad_type", message: "Only PDFs, images, Markdown and JSON can be stored." });
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ code: "empty" });
  if (type === "application/pdf" && buf.subarray(0, 1024).indexOf("%PDF") < 0 && buf.subarray(0, 16).indexOf("%TBR-PART") < 0) return res.status(415).json({ code: "bad_type", message: "That file isn't a PDF." });
  const used = db.prepare("SELECT COALESCE(SUM(size), 0) AS s FROM assets WHERE user_id = ?").get(req.user.userId).s;
  if (used + buf.length > QUOTA_BYTES) return res.status(413).json({ code: "quota_exceeded" });
  const id = crypto.randomBytes(16).toString("hex");
  const file = assetPath(req.user.userId, id);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, buf, { mode: 0o600 });
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  db.prepare("INSERT INTO assets (id, user_id, type, size, sha256, created) VALUES (?, ?, ?, ?, ?, ?)").run(id, req.user.userId, type, buf.length, sha256, Date.now());
  res.json({ id, size: buf.length, sha256 });
});

app.delete("/api/assets/:id", needUser, (req, res) => {
  const r = db.prepare("SELECT id FROM assets WHERE id = ? AND user_id = ?").get(req.params.id, req.user.userId);
  if (!r) return res.status(404).json({ code: "not_found" });
  db.prepare("DELETE FROM assets WHERE id = ?").run(r.id);
  fs.rmSync(assetPath(req.user.userId, r.id), { force: true });
  res.json({ ok: true });
});

app.get("/_blob/:id", needUser, (req, res) => {
  const r = /^[a-f0-9]{32}$/.test(req.params.id) && db.prepare("SELECT id, type, size FROM assets WHERE id = ? AND user_id = ?").get(req.params.id, req.user.userId);
  if (!r) return res.status(404).end();
  res.set({
    "Content-Type": r.type === "text/markdown" || r.type === "text/plain" ? r.type + "; charset=utf-8" : r.type,
    "Content-Length": r.size,
    "Content-Security-Policy": "sandbox; default-src 'none'", // a stored file can never run script on this origin
    "Content-Disposition": "inline",
    "Cache-Control": "private, max-age=31536000, immutable"
  });
  fs.createReadStream(assetPath(req.user.userId, r.id)).pipe(res);
});

// ---------- Pages ----------
const noStore = res => res.set("Cache-Control", "no-store");
app.get("/login", (req, res) => { if (req.user) return res.redirect("/"); noStore(res); res.sendFile(path.join(PUBLIC, "login.html")); });
app.get(["/", "/index.html"], (req, res) => { if (!req.user) return res.redirect("/login"); noStore(res); res.sendFile(path.join(PUBLIC, "app.html")); });
// the app itself (it carries your course list and timetable) is only served once you're signed in
app.get(["/app.js", "/app.html"], (req, res, next) => req.user ? next() : res.status(401).type("text").send("Sign in first."));
app.use(express.static(PUBLIC, { index: false, extensions: false, setHeaders: r => r.setHeader("Cache-Control", "no-cache") }));
app.use("/api", (req, res) => res.status(404).json({ code: "not_found" }));

app.use((err, req, res, next) => {
  if (err.type === "entity.too.large") return res.status(413).json({ code: "too_large" });
  if (err.type === "entity.parse.failed") return res.status(400).json({ code: "bad_json" });
  console.error(err);
  res.status(500).json({ code: "server_error" });
});

app.listen(PORT, HOST, () => {
  const users = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  console.log(`Study Manager is running at http://localhost:${PORT}`);
  if (!users) console.log("No account yet. Create one with:  npm run user:add -- you@example.com");
  if (!process.env.ANTHROPIC_API_KEY) console.log("ANTHROPIC_API_KEY isn't set; the app will ask for your key after you sign in.");
  // npm start passes --open: open the app (or its sign-in page) in your default browser
  if (process.argv.includes("--open") && process.env.OPEN_BROWSER !== "0") {
    const url = `http://localhost:${PORT}/`;
    const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
    try { spawn(cmd, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref(); } catch {}
  }
});
