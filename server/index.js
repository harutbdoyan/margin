// Margin (study-manager): local web server.
// Serves the app behind an email + password login, stores your data in SQLite and a
// private folder of files, and proxies Claude requests with your API key.
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { db, assetPath, getPrefs, setPrefs, monthStart } from "./db.js";
import { PROVIDERS, TIERS, TIER_LABEL, ANTHROPIC_KEY_RE, KEY_RE, cleanBaseURL, customAllowed, LOCAL_ONLY, parseTrustProxy, aiSettings, saveAiSettings, keyFor, aiStatus, listModels, guessTiers, providerReady, connectedProviders, resolveRoute, modelsFor, rememberModels } from "./providers.js";
import { MODELS, EFFORTS, TASKS } from "./models.js";
import {
  createToken, listTokens, revokeToken, setTokenScope, TOKEN_SCOPES,
  COOKIE, checkLogin, createSession, readSession, destroySession, cookieOptions, parseCookies, safeEqual,
  createUser, signupAllowed, hasUsers, setPassword, setUserApiKey, MIN_PASSWORD
} from "./auth.js";
import { monthlyCap, claudeRoute, MAX_IMAGES, evictAnthropicClient } from "./claude.js";
import { mcpRouter } from "./mcp.js";
import { listChanges, undoChange } from "./edits.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, "..", "public");
const DIST = path.join(here, "..", "dist"); // the main interface, built from src/ by Vite
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 5178);
const defaultHosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`, ...(HOST === "::1" ? [`[::1]:${PORT}`] : [])];
const ALLOWED_HOSTS = new Set([...defaultHosts, ...String(process.env.ALLOWED_HOSTS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean)]);
const QUOTA_BYTES = Number(process.env.QUOTA_GB || 20) * 1024 ** 3;
// Sites (e.g. your university eLearning) that may send slides to the app with postMessage
const IMPORT_ORIGINS = String(process.env.ELEARNING_ORIGINS || "").split(",").map(s => { try { const u = new URL(s.trim()); return u.protocol === "https:" ? u.origin : null; } catch { return null; } }).filter(Boolean);
const ASSET_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif", "text/markdown", "application/json", "text/plain"]);

for (const f of [path.join(PUBLIC, "app.html"), path.join(DIST, "index.html")]) {
  if (!fs.existsSync(f)) {
    console.error(`${path.relative(path.join(here, ".."), f)} is missing. Run \`npm run build\` (npm start does it for you).`);
    process.exit(1);
  }
}

const app = express();
app.disable("x-powered-by");
// TRUST_PROXY: a number of proxy hops ("1"), or addresses/subnets ("loopback", "10.0.0.0/8"). "false"/"0" disables it.
const tp = parseTrustProxy(process.env.TRUST_PROXY);
if (tp !== false) app.set("trust proxy", tp);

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
      "frame-ancestors": ["'self'"] // the main interface shows the study workspace in a frame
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

function isAllowedOrigin(origin, req) {
  let u;
  try { u = new URL(origin); } catch { return false; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if ((process.env.COOKIE_SECURE === "1" || req?.secure) && u.protocol !== "https:") return false;
  return ALLOWED_HOSTS.has(u.host.toLowerCase());
}

// State-changing API calls must come from this origin and carry the session's CSRF token.
function csrf(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin, req)) return res.status(403).json({ code: "bad_origin" });
  if (req.user && !safeEqual(req.headers["x-csrf-token"], req.user.csrf)) return res.status(403).json({ code: "bad_csrf" });
  next();
}
app.use("/api", csrf);

// ---------- Auth ----------
const loginLimiter = rateLimit({ windowMs: 15 * 60e3, limit: Number(process.env.LOGIN_RATE_LIMIT || 10), standardHeaders: "draft-7", legacyHeaders: false, message: { code: "too_many", message: "Too many attempts. Wait 15 minutes and try again." } });
const failures = new Map(); // email -> {n, until}: slows down guessing one account from many IPs
setInterval(() => { const now = Date.now(); for (const [k, f] of failures) if (f.last < now - 3600e3 && f.until < now) failures.delete(k); }, 600e3).unref();
const json = (limit = "64kb") => express.json({ limit });

// Who can create an account on the sign-in page:
// - the very first account, always;
// - with ALLOWED_EMAILS set, only those emails;
// - otherwise anyone, but only while the server is reachable from this computer alone: loopback HOST, no extra
//   ALLOWED_HOSTS and no TRUST_PROXY (a reverse proxy or tunnel on this machine also connects from 127.0.0.1),
//   and the request itself is addressed to localhost. (LOCAL_ONLY is in providers.js.)
const LOCAL_HOSTS = new Set(defaultHosts);
const allowList = () => String(process.env.ALLOWED_EMAILS || "").split(",").map(s => s.trim()).filter(Boolean);
const openSignup = req => !allowList().length && LOCAL_ONLY && LOCAL_HOSTS.has(String(req.headers.host || "").toLowerCase());
const cleanUni = v => String(v || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
app.get("/api/auth/config", (req, res) => {
  const firstRun = !hasUsers();
  res.set("Cache-Control", "no-store").json({ firstRun, signup: firstRun || openSignup(req) || allowList().length > 0, minPassword: MIN_PASSWORD });
});

app.post("/api/auth/login", loginLimiter, json(), async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const f = failures.get(email);
  if (f && f.until > Date.now()) return res.status(429).json({ code: "locked", message: "Too many wrong passwords for this account. Try again in a few minutes." });
  const u = await checkLogin(email, req.body?.password);
  if (!u) {
    const now = Date.now();
    const n = (f?.n || 0) + 1;
    if (!failures.has(email) && failures.size >= 10000) {
      for (const [k, v] of failures) if (v.last < now - 3600e3 && v.until < now) failures.delete(k);
      while (failures.size >= 10000) failures.delete(failures.keys().next().value);
    }
    failures.delete(email);
    failures.set(email, { n, last: now, until: n >= 5 ? now + Math.min(60, 2 ** (n - 5)) * 60e3 : 0 });
    return res.status(401).json({ code: "bad_login", message: "That email and password don't match." });
  }
  failures.delete(email);
  if (req.user) closeStreams(req.user.userId, req.sessionToken);
  destroySession(req.sessionToken);
  const s = createSession(u.id);
  res.cookie(COOKIE, s.token, cookieOptions(req));
  res.json({ ok: true });
});

app.post("/api/auth/signup", loginLimiter, json(), async (req, res) => {
  const email = String(req.body?.email || "");
  // See openSignup above: the first account, ALLOWED_EMAILS, or anyone while the server is local-only
  const firstRun = !hasUsers();
  if (!firstRun && !openSignup(req) && !signupAllowed(email)) return res.status(403).json({ code: "not_allowed", message: "Sign-up is limited on this app, and this email isn't on the list. Ask whoever runs it to add you." });
  try {
    const u = await createUser(email, req.body?.password, { firstOnly: firstRun });
    const uni = cleanUni(req.body?.university);
    if (uni) setPrefs(u.id, { ...getPrefs(u.id), university: uni });
    if (req.user) closeStreams(req.user.userId, req.sessionToken);
    destroySession(req.sessionToken);
    const s = createSession(u.id);
    res.cookie(COOKIE, s.token, cookieOptions(req));
    res.json({ ok: true });
  } catch (e) { res.status(e.code === "not_allowed" ? 403 : 400).json({ code: e.code || "bad_signup", message: e.message }); }
});

app.post("/api/auth/logout", (req, res) => {
  destroySession(req.sessionToken);
  if (req.user) closeStreams(req.user.userId, req.sessionToken);
  const { maxAge, ...clearOpts } = cookieOptions(req);
  res.clearCookie(COOKIE, clearOpts);
  res.json({ ok: true });
});

app.get("/api/me", needUser, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ userId: req.user.userId, email: req.user.email, csrf: req.user.csrf, ai: aiStatus(req.user.userId), university: getPrefs(req.user.userId).university || "", importOrigins: IMPORT_ORIGINS, maxImages: MAX_IMAGES });
});

app.post("/api/settings/password", needUser, loginLimiter, json(), async (req, res) => {
  const row = db.prepare("SELECT email FROM users WHERE id = ?").get(req.user.userId);
  if (!(await checkLogin(row.email, req.body?.current))) return res.status(403).json({ code: "bad_login", message: "Your current password is wrong." });
  try {
    await setPassword(req.user.userId, req.body?.next);
    closeStreams(req.user.userId); // every session just ended
    const s = createSession(req.user.userId);
    res.cookie(COOKIE, s.token, cookieOptions(req));
    res.json({ ok: true, csrf: s.csrf });
  } catch (e) { res.status(400).json({ code: "bad_password", message: e.message }); }
});

// ---------- AI provider and key ----------
app.get("/api/ai/providers", needUser, (req, res) => {
  res.json({ providers: Object.entries(PROVIDERS).filter(([, p]) => !p.needsBase || customAllowed(req.user.userId)).map(([id, p]) => ({ id, label: p.label, keyUrl: p.keyUrl || null, keyHint: p.keyHint, keyOptional: !!p.keyOptional, needsBase: !!p.needsBase })), tiers: TIERS.map(t => ({ id: t, label: TIER_LABEL[t] })) });
});

// Connect a provider (or update its key, address or models). The key is checked with a free models listing
// before it's saved. Body: { provider, key?, baseURL?, makeDefault? }. Without a key, the key saved earlier for
// that provider is used. Several providers can be connected; the default is used unless Models picks another.
async function connectProvider(req, res) {
  const userId = req.user.userId;
  const provider = String(req.body?.provider || "anthropic");
  const info = Object.hasOwn(PROVIDERS, provider) ? PROVIDERS[provider] : null;
  if (!info) return res.status(400).json({ code: "bad_provider", message: "Unknown AI provider." });
  if (info.needsBase && !customAllowed(userId)) return res.status(403).json({ code: "not_allowed", message: "Only the first account can connect its own AI server while this app is reachable from other computers." });
  let baseURL = info.base || "";
  if (info.needsBase) {
    baseURL = cleanBaseURL(req.body?.baseURL);
    if (!baseURL) return res.status(400).json({ code: "bad_url", message: "Enter the server address, e.g. http://localhost:11434/v1" });
  }
  const typed = String(req.body?.key || "").trim();
  if (typed && !(provider === "anthropic" ? ANTHROPIC_KEY_RE : KEY_RE).test(typed))
    return res.status(400).json({ code: "bad_key", message: "That doesn't look like a valid API key. Check that you copied all of it, with no spaces." });
  // a key saved for a custom server is only ever sent to that same address
  const key = typed || keyFor(userId, provider, info.needsBase ? baseURL : undefined).key;
  if (!key && !info.keyOptional) return res.status(400).json({ code: "bad_key", message: "Paste your API key." });
  let models;
  try { models = await listModels({ provider, key, baseURL }); }
  catch (e) {
    const Name = info.name[0].toUpperCase() + info.name.slice(1);
    if (e?.status === 401 || e?.status === 403) return res.status(400).json({ code: "bad_key", message: key ? `${Name} rejected this key. Check that you copied all of it and that it hasn't been revoked.` : `${Name} needs an API key. Paste it and try again.` });
    if (e?.status === 404 && info.needsBase) return res.status(400).json({ code: "bad_url", message: "There's no AI API at this address. It usually ends in /v1, e.g. http://localhost:11434/v1" });
    return res.status(502).json({ code: "unreachable", message: `Couldn't reach ${info.name} to check the key, so nothing was saved. Check ${info.needsBase ? "the address and that the server is running" : "your internet connection"} and try again.` });
  }
  if (provider !== "anthropic" && !models.length) return res.status(400).json({ code: "no_models", message: `${info.name[0].toUpperCase() + info.name.slice(1)} didn't list any chat models for this key.` });
  const prev = aiSettings(userId), hadDefault = providerReady(userId, prev.provider);
  const patch = {};
  if (info.needsBase) {
    patch.baseURL = baseURL; patch.keyBase = prev.keyBase;
    if (typed) patch.keyBase = baseURL;
    else if (prev.keyBase !== baseURL) { setUserApiKey(userId, null, provider); patch.keyBase = undefined; } // new address, no key typed: forget the old server's key
  }
  if (typed) {
    if (provider === "anthropic") evictAnthropicClient(keyFor(userId, "anthropic").key);
    setUserApiKey(userId, typed, provider);
  }
  if (provider !== "anthropic") {
    const old = prev.tiersBy[provider];
    const keep = old && (!info.needsBase || prev.baseURL === baseURL) && TIERS.every(t => old[t]) ? old : null;
    patch.tiersBy = { ...prev.tiersBy, [provider]: keep || guessTiers(models, provider) };
    rememberModels(userId, provider, baseURL, models);
  }
  if (req.body?.makeDefault === true || !hadDefault) patch.provider = provider;
  saveAiSettings(userId, patch);
  res.json({ ok: true, ai: aiStatus(userId), models: provider === "anthropic" ? [] : models.slice(0, 500) });
}
app.put("/api/settings/ai", needUser, json(), connectProvider);

// Which model each tier (Smart / Balanced / Fast) uses for a provider other than Anthropic. Body: { provider?, smart, balanced, fast }
app.put("/api/settings/ai/tiers", needUser, json(), (req, res) => {
  const userId = req.user.userId, s = aiSettings(userId);
  const provider = String(req.body?.provider || s.provider);
  if (!Object.hasOwn(PROVIDERS, provider) || provider === "anthropic") return res.status(400).json({ code: "bad_provider", message: "Pick Claude models per feature under Account → Models." });
  if (provider === "custom" && !customAllowed(userId)) return res.status(403).json({ code: "not_allowed", message: "Only the first account can use its own AI server while this app is reachable from other computers." });
  const tiers = {};
  for (const t of TIERS) {
    const v = String(req.body?.[t] || "").trim();
    if (!v || v.length > 200 || /[\s"<>]/.test(v)) return res.status(400).json({ code: "bad_model", message: `Choose a model for ${TIER_LABEL[t]}.` });
    tiers[t] = v;
  }
  saveAiSettings(userId, { tiersBy: { ...s.tiersBy, [provider]: tiers } });
  res.json({ ok: true, ai: aiStatus(userId) });
});

// Use a connected provider by default
app.put("/api/settings/ai/default", needUser, json(), (req, res) => {
  const userId = req.user.userId, provider = String(req.body?.provider || "");
  if (!Object.hasOwn(PROVIDERS, provider) || !providerReady(userId, provider)) return res.status(400).json({ code: "not_connected", message: "Connect that provider first, under Account → AI providers." });
  saveAiSettings(userId, { provider });
  res.json({ ok: true, ai: aiStatus(userId) });
});

// Disconnect one provider (its saved key; for the custom server also its address)
app.delete("/api/settings/ai/:provider", needUser, (req, res) => {
  const userId = req.user.userId, provider = req.params.provider;
  if (!Object.hasOwn(PROVIDERS, provider)) return res.status(400).json({ code: "bad_provider", message: "Unknown AI provider." });
  if (provider === "anthropic") evictAnthropicClient(keyFor(userId, "anthropic").key);
  setUserApiKey(userId, null, provider);
  if (provider === "custom") saveAiSettings(userId, { baseURL: undefined, keyBase: undefined });
  res.json({ ok: true, ai: aiStatus(userId) });
});

// ---------- Models and usage ----------
// Every connected provider's models, grouped; each feature can use any of them
app.get("/api/models", needUser, async (req, res) => {
  const userId = req.user.userId, prefs = getPrefs(userId);
  const connected = connectedProviders(userId);
  const groups = await Promise.all(connected.map(async p => ({
    provider: p, label: PROVIDERS[p].label,
    models: (await modelsFor(userId, p)).map(id => ({ id, label: p === "anthropic" && Object.hasOwn(MODELS, id) ? MODELS[id].label : id }))
  })));
  const tasks = Object.entries(TASKS).filter(([t]) => t !== "jsonRepair").map(([task, d]) => {
    const cur = resolveRoute(userId, task, prefs), def = resolveRoute(userId, task, {});
    // a model in use that the provider no longer lists still shows up
    for (const r of [cur, def]) { const g = groups.find(x => x.provider === r.provider); if (g && r.model && !g.models.some(m => m.id === r.model)) g.models.unshift({ id: r.model, label: r.model }); }
    return { task, label: d.label, current: { provider: cur.provider, model: cur.model, effort: cur.effort }, default: { provider: def.provider, model: def.model, effort: d.effort } };
  });
  res.set("Cache-Control", "no-store").json({
    groups, tasks, efforts: EFFORTS, defaultProvider: aiSettings(userId).provider,
    prices: connected.includes("anthropic") ? Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label, in: m.in, out: m.out })) : [],
    monthlyCapUSD: monthlyCap(prefs)
  });
});
// Body: { tasks: { [task]: { provider, model, effort } }, monthlyCapUSD }
app.put("/api/models", needUser, json(), (req, res) => {
  const userId = req.user.userId, prefs = getPrefs(userId);
  const connected = new Set(connectedProviders(userId));
  // keep everything that isn't a per-task model choice (AI provider settings, monthly limit, ...)
  const next = Object.fromEntries(Object.entries(prefs).filter(([k]) => !Object.hasOwn(TASKS, k)));
  for (const [task, v] of Object.entries(req.body?.tasks || {})) {
    if (!Object.hasOwn(TASKS, task) || task === "jsonRepair" || !v || typeof v !== "object") continue;
    const def = resolveRoute(userId, task, {}), r = {};
    const model = typeof v.model === "string" ? v.model.trim() : "";
    const okModel = model && model.length <= 200 && !/[\s"<>]/.test(model) && (v.provider !== "anthropic" || Object.hasOwn(MODELS, model));
    if (connected.has(v.provider) && okModel && (v.provider !== def.provider || model !== def.model)) { r.provider = v.provider; r.model = model; }
    if (EFFORTS.includes(v.effort) && v.effort !== TASKS[task].effort) r.effort = v.effort;
    if (Object.keys(r).length) next[task] = r;
  }
  if (req.body && "monthlyCapUSD" in req.body) {
    const c = Number(req.body.monthlyCapUSD);
    next.monthlyCapUSD = Number.isFinite(c) && c > 0 ? Math.min(c, 100000) : 0;
  }
  setPrefs(userId, next);
  res.json({ ok: true });
});
app.get("/api/usage", needUser, (req, res) => {
  const since = monthStart();
  const rows = db.prepare(`SELECT task, model, COUNT(*) AS calls, SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cost_usd) AS cost
                           FROM usage WHERE user_id = ? AND ts >= ? GROUP BY task, model ORDER BY cost DESC`).all(req.user.userId, since);
  res.set("Cache-Control", "no-store").json({ since, total: rows.reduce((s, r) => s + r.cost, 0), rows: rows.map(r => ({ ...r, label: (Object.hasOwn(TASKS, r.task) ? TASKS[r.task] : TASKS.other).label })) });
});

// ---------- Claude ----------
const claudeLimiter = rateLimit({ windowMs: 60e3, limit: 60, keyGenerator: req => req.user.userId /* runs after needUser, so there is always a user */, standardHeaders: "draft-7", legacyHeaders: false, message: { code: "rate_limited" } });
app.post("/api/claude", needUser, claudeLimiter, json("60mb"), claudeRoute);

// ---------- MCP: AI apps read (and, if allowed, add to) your study data with a personal access token ----------
app.use("/mcp", mcpRouter({ allowedOrigin: (o, req) => isAllowedOrigin(o, req), onChange: (userId, msg) => broadcast(userId, { ...msg, tab: null }) }));
app.get("/api/settings/tokens", needUser, (req, res) => res.set("Cache-Control", "no-store").json({ tokens: listTokens(req.user.userId) }));
app.post("/api/settings/tokens", needUser, json(), (req, res) => {
  try { res.set("Cache-Control", "no-store").json(createToken(req.user.userId, req.body?.name, req.body?.scope)); }
  catch (e) { res.status(400).json({ code: e.code || "bad_token", message: e.message }); }
});
app.delete("/api/settings/tokens/:id", needUser, (req, res) =>
  revokeToken(req.user.userId, req.params.id) ? res.json({ ok: true }) : res.status(404).json({ code: "not_found" }));
app.patch("/api/settings/tokens/:id", needUser, json(), (req, res) => {
  if (!TOKEN_SCOPES.includes(req.body?.scope)) return res.status(400).json({ code: "bad_scope", message: "Scope must be 'read' or 'write'." });
  return setTokenScope(req.user.userId, req.params.id, req.body.scope) ? res.json({ ok: true }) : res.status(404).json({ code: "not_found" });
});
// what AI apps changed, and undo
app.get("/api/settings/ai-changes", needUser, (req, res) => res.set("Cache-Control", "no-store").json({ changes: listChanges(req.user.userId) }));
app.post("/api/settings/ai-changes/:id/undo", needUser, (req, res) => {
  try { res.json(undoChange(req.user.userId, req.params.id, { onChange: (userId, msg) => broadcast(userId, { ...msg, tab: null }) })); }
  catch (e) {
    if (e?.friendly) return res.status(409).json({ code: "cant_undo", message: e.message });
    console.error("[undo]", e);
    res.status(500).json({ code: "server_error", message: "Something went wrong. Try again." });
  }
});

// ---------- Live updates (other tabs and devices see your changes) ----------
const listeners = new Map(); // userId -> Set(res); each res remembers the session it was opened with
const MAX_STREAMS = Number(process.env.MAX_STREAMS || 20); // per account: plenty of tabs and devices
app.get("/api/events", needUser, (req, res) => {
  const set = listeners.get(req.user.userId) || new Set();
  if (set.size >= MAX_STREAMS) return res.status(429).json({ code: "too_many_streams", message: "Too many open tabs for this account. Close a few and reload." });
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  res.write(": hi\n\n");
  res.sessionToken = req.sessionToken;
  listeners.set(req.user.userId, set); set.add(res);
  // a stream only lives as long as its session: checked on every ping (without extending expiry), and closed at once on sign-out
  const ping = setInterval(() => {
    if (res.writableEnded || res.destroyed) return;
    if (readSession(res.sessionToken, { touch: false })) res.write(": ping\n\n");
    else res.end();
  }, 25e3);
  res.on("close", () => { clearInterval(ping); set.delete(res); if (!set.size) listeners.delete(req.user.userId); });
});
// close a user's live-update streams: those of one session, or all of them
function closeStreams(userId, token) {
  for (const r of listeners.get(userId) || []) if ((!token || r.sessionToken === token) && !r.writableEnded && !r.destroyed) r.end();
}
function broadcast(userId, msg, except) {
  for (const r of listeners.get(userId) || []) if (r !== except && !r.writableEnded && !r.destroyed) r.write("data: " + JSON.stringify(msg) + "\n\n");
}

// ---------- Documents ----------
const COL_RE = /^[a-z][a-z0-9_-]{0,40}$/;
const ID_RE = /^[A-Za-z0-9._:@-]{1,200}$/;
const MAX_DOC = 8 * 1024 * 1024;
const MAX_DOCS_COUNT = 50000;
const MAX_DOCS_BYTES = 100 * 1024 * 1024;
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
  const newBytes = Buffer.byteLength(text);
  const prev = db.prepare("SELECT LENGTH(CAST(data AS BLOB)) AS b FROM docs WHERE user_id = ? AND collection = ? AND id = ?").get(req.user.userId, req.params.col, req.params.id);
  const stats = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(CAST(data AS BLOB))), 0) AS b FROM docs WHERE user_id = ?").get(req.user.userId);
  if ((!prev && stats.n >= MAX_DOCS_COUNT) || stats.b - (prev?.b || 0) + newBytes > MAX_DOCS_BYTES) {
    return res.status(413).json({ code: "quota_exceeded", message: "Document storage limit reached." });
  }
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
// Uploads are read into memory, so before reading one: refuse it if its declared size won't fit the quota, and
// let each account send only a couple at a time (several 200 MB uploads at once could exhaust the server's memory).
const MAX_UPLOAD = 200 * 1024 * 1024, PARALLEL_UPLOADS = 2;
const uploading = new Map(); // userId -> uploads in progress
function uploadGate(req, res, next) {
  const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!ASSET_TYPES.has(type)) return res.status(415).json({ code: "bad_type", message: "Only PDFs, images, Markdown and JSON can be stored." });
  const userId = req.user.userId;
  const rawLen = req.headers["content-length"];
  const declared = rawLen != null && /^\d+$/.test(String(rawLen).trim()) ? Number(rawLen) : NaN;
  if (!Number.isSafeInteger(declared)) return res.status(411).json({ code: "length_required", message: "Upload the file again." });
  if (declared <= 0) return res.status(400).json({ code: "empty" });
  if (declared > MAX_UPLOAD) return res.status(413).json({ code: "too_large", message: "That file is over 200 MB." });
  const used = db.prepare("SELECT COALESCE(SUM(size), 0) AS s FROM assets WHERE user_id = ?").get(userId).s;
  if (used + declared > QUOTA_BYTES) return res.status(413).json({ code: "quota_exceeded" });
  const n = uploading.get(userId) || 0;
  if (n >= PARALLEL_UPLOADS) return res.status(429).json({ code: "busy", message: "Another upload is still running. Try again in a moment." });
  uploading.set(userId, n + 1);
  let done = false;
  const release = () => { if (done) return; done = true; const m = (uploading.get(userId) || 1) - 1; m ? uploading.set(userId, m) : uploading.delete(userId); };
  res.on("finish", release); res.on("close", release);
  next();
}
app.post("/api/assets", needUser, uploadGate, express.raw({ type: () => true, limit: MAX_UPLOAD, inflate: false }), (req, res) => {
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
  try {
    db.prepare("INSERT INTO assets (id, user_id, type, size, sha256, created) VALUES (?, ?, ?, ?, ?, ?)").run(id, req.user.userId, type, buf.length, sha256, Date.now());
  } catch (e) {
    fs.rmSync(file, { force: true });
    throw e;
  }
  res.json({ id, size: buf.length, sha256 });
});

app.delete("/api/assets/:id", needUser, (req, res) => {
  const r = db.prepare("SELECT id FROM assets WHERE id = ? AND user_id = ?").get(req.params.id, req.user.userId);
  if (!r) return res.status(404).json({ code: "not_found" });
  db.prepare("DELETE FROM assets WHERE id = ? AND user_id = ?").run(r.id, req.user.userId);
  fs.rmSync(assetPath(req.user.userId, r.id), { force: true });
  res.json({ ok: true });
});

app.get("/_blob/:id", needUser, (req, res) => {
  const r = /^[a-f0-9]{32}$/.test(req.params.id) && db.prepare("SELECT id, type, size FROM assets WHERE id = ? AND user_id = ?").get(req.params.id, req.user.userId);
  if (!r) return res.status(404).end();
  const file = assetPath(req.user.userId, r.id);
  let st;
  try { st = fs.statSync(file); } catch { return res.status(404).end(); }
  if (!st.isFile()) return res.status(404).end();
  res.set({
    "Content-Type": r.type === "text/markdown" || r.type === "text/plain" ? r.type + "; charset=utf-8" : r.type,
    "Content-Length": st.size,
    "Content-Security-Policy": "sandbox; default-src 'none'", // a stored file can never run script on this origin
    "Content-Disposition": "inline",
    "Cache-Control": "private, max-age=31536000, immutable"
  });
  pipeline(fs.createReadStream(file), res, err => {
    if (err && err.code !== "ERR_STREAM_PREMATURE_CLOSE") {
      if (!res.headersSent) res.status(404).end();
      else if (!res.destroyed) res.destroy();
    }
  });
});

// ---------- Pages ----------
const noStore = res => res.set("Cache-Control", "no-store");
// dotfiles: "allow" because the project folder itself may sit inside a dot-folder (e.g. a git worktree)
const PAGE = { dotfiles: "allow" };
app.get("/login", (req, res) => { if (req.user) return res.redirect("/"); noStore(res); res.sendFile(path.join(PUBLIC, "login.html"), PAGE); });
app.get(["/", "/index.html"], (req, res) => { if (!req.user) return res.redirect("/login"); noStore(res); res.sendFile(path.join(DIST, "index.html"), PAGE); });
// the main interface's scripts and styles (file names carry a content hash, so they can be cached for good)
app.use("/assets", (req, res, next) => req.user ? next() : res.status(401).type("text").send("Sign in first."),
  express.static(path.join(DIST, "assets"), { index: false, fallthrough: false, immutable: true, maxAge: "1y" }));
// Everything in PUBLIC except the login page's own assets requires a signed-in session (normalized path prevents
// /%61pp.html, //app.html, /./app.html, and case-variant bypasses on case-insensitive filesystems).
const PUBLIC_UNAUTH = new Set(["/login.html", "/login.css", "/login.js", "/favicon.svg"]);
function normalizedPublicPath(p) {
  let decoded;
  try { decoded = decodeURIComponent(p); } catch { return null; }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  return path.posix.normalize("/" + decoded);
}
app.use((req, res, next) => {
  if (req.user) return next();
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const norm = normalizedPublicPath(req.path);
  if (norm && PUBLIC_UNAUTH.has(norm)) return next();
  if (norm && norm.toLowerCase() === "/app.html") return res.redirect("/login");
  if (norm && (norm === "/api" || norm.startsWith("/api/") || norm === "/mcp" || norm.startsWith("/mcp/"))) return next();
  return res.status(401).type("text").send("Sign in first.");
});
app.use(express.static(PUBLIC, { index: false, extensions: false, setHeaders: r => r.setHeader("Cache-Control", "no-cache") }));
app.use("/api", (req, res) => res.status(404).json({ code: "not_found" }));

app.use((err, req, res, next) => {
  if (err.type === "entity.too.large") return res.status(413).json({ code: "too_large", message: "That's too much to send at once. Try fewer pages or smaller images." });
  if (err.type === "entity.parse.failed") return res.status(400).json({ code: "bad_json" });
  if (err.status === 404 || err.statusCode === 404) return res.status(404).type("text").send("Not found.");
  console.error(err);
  res.status(500).json({ code: "server_error" });
});

app.listen(PORT, HOST, () => {
  console.log(`Margin is running at http://localhost:${PORT}`);
  // Listening beyond this computer is only meant for running behind an HTTPS reverse proxy (see README)
  if (!["127.0.0.1", "::1", "localhost"].includes(HOST))
    console.warn(`Warning: listening on ${HOST}, so other devices on the network can reach the app (and /mcp). Keep HOST=127.0.0.1 unless HTTPS is in front of it.`);
  if (!hasUsers()) console.log("No account yet: open the app in your browser to create yours.");
  if (!process.env.ANTHROPIC_API_KEY) console.log("ANTHROPIC_API_KEY isn't set; AI tools will ask for a key when you first use one.");
  // npm start passes --open: open the app (or its sign-in page) in your default browser
  if (process.argv.includes("--open") && process.env.OPEN_BROWSER !== "0") {
    const url = `http://localhost:${PORT}/`;
    const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
    try { spawn(cmd, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref(); } catch {}
  }
});
