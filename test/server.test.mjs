// End-to-end checks of the server's security rules. Each run uses a throwaway data folder,
// random ports and a mock Anthropic API, so nothing touches your real data or spends money.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "sm-test-"));
const PW = "correct horse battery staple";
let PORT, MOCK_PORT, server, mock;

const freePort = () => new Promise(res => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const waitFor = (proc, text) => new Promise((res, rej) => {
  let out = "";
  const t = setTimeout(() => rej(new Error("timed out waiting for: " + text + "\n" + out)), 15000);
  const on = d => { out += d; if (out.includes(text)) { clearTimeout(t); res(); } };
  proc.stdout.on("data", on); proc.stderr.on("data", on);
  proc.on("exit", c => { clearTimeout(t); rej(new Error(`exited with ${c}\n${out}`)); });
});

// Raw HTTP so the tests can send any Host / Origin / Cookie header they like.
function req(method, p, { body, headers = {}, cookie, raw } = {}) {
  return new Promise((res, rej) => {
    const data = body == null ? null : raw ? body : Buffer.from(JSON.stringify(body));
    const h = { host: `127.0.0.1:${PORT}`, ...(data && !raw ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...headers };
    if (data) h["content-length"] = data.length;
    const r = http.request({ host: "127.0.0.1", port: PORT, method, path: p, headers: h }, resp => {
      const chunks = []; resp.on("data", c => chunks.push(c));
      resp.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null; try { json = JSON.parse(text); } catch {}
        res({ status: resp.statusCode, headers: resp.headers, text, json, buf: Buffer.concat(chunks) });
      });
    });
    r.on("error", rej); if (data) r.write(data); r.end();
  });
}

const env = () => ({ ...process.env, DATA_DIR: DATA, PORT: String(PORT), HOST: "127.0.0.1", ANTHROPIC_API_KEY: "sk-ant-test-not-a-real-key-000000", ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`, ALLOWED_EMAILS: "", APP_SECRET: "", LOGIN_RATE_LIMIT: "100" });
const addUser = email => execFileSync(process.execPath, ["--no-warnings", "scripts/add-user.mjs", email], { cwd: root, env: { ...env(), NEW_PASSWORD: PW } });

async function login(email, password = PW) {
  const r = await req("POST", "/api/auth/login", { body: { email, password }, headers: { origin: `http://127.0.0.1:${PORT}` } });
  if (r.status !== 200) return { r };
  const cookie = r.headers["set-cookie"][0].split(";")[0];
  const me = await req("GET", "/api/me", { cookie });
  return { r, cookie, csrf: me.json.csrf, me: me.json };
}
const authed = (s, extra = {}) => ({ cookie: s.cookie, headers: { "x-csrf-token": s.csrf, origin: `http://127.0.0.1:${PORT}`, ...extra } });

let A, B;
before(async () => {
  PORT = await freePort(); MOCK_PORT = await freePort();
  // always build, so the tests never run against an old build
  execFileSync(process.execPath, ["scripts/build-client.mjs"], { cwd: root });
  execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--logLevel", "error"], { cwd: root });
  mock = spawn(process.execPath, ["test/mock-anthropic.mjs"], { cwd: root, env: { ...process.env, MOCK_PORT: String(MOCK_PORT) } });
  addUser("alice@example.com"); addUser("bob@example.com"); addUser("locked@example.com");
  server = spawn(process.execPath, ["--no-warnings", "server/index.js"], { cwd: root, env: env() });
  await waitFor(server, "is running at");
  A = await login("alice@example.com"); B = await login("bob@example.com");
});
after(() => { server?.kill(); mock?.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

test("signed out: pages redirect, the app and APIs refuse", async () => {
  const r = await req("GET", "/");
  assert.equal(r.status, 302); assert.equal(r.headers.location, "/login");
  assert.equal((await req("GET", "/login")).status, 200);
  assert.equal((await req("GET", "/app.js")).status, 401);
  const frame = await req("GET", "/app.html"); // the study workspace page: to sign-in, also inside the main interface's frame
  assert.equal(frame.status, 302); assert.equal(frame.headers.location, "/login");
  assert.equal((await req("GET", "/assets/index.js")).status, 401);
  assert.equal((await req("GET", "/api/db/library")).status, 401);
  assert.equal((await req("GET", "/api/me")).status, 401);
});

test("local server: anyone can sign up, but the server's .env key is only for the first account", async () => {
  const c = await req("GET", "/api/auth/config");
  assert.equal(c.json.firstRun, false); assert.equal(c.json.signup, true);
  const o = { origin: `http://127.0.0.1:${PORT}` };
  const r = await req("POST", "/api/auth/signup", { body: { email: "mallory@example.com", password: PW }, headers: o });
  assert.equal(r.status, 200);
  assert.equal((await req("POST", "/api/auth/signup", { body: { email: "mallory@example.com", password: PW }, headers: o })).status, 400, "no duplicate accounts");
  const M = await login("mallory@example.com");
  assert.equal(M.me.ai.ready, false); assert.equal(M.me.ai.source, null);
  assert.equal(A.me.ai.ready, true); assert.equal(A.me.ai.source, "env");
  const x = await req("POST", "/api/claude", { body: { prompt: "hi", task: "chat" }, ...authed(M) });
  assert.equal(x.status, 400); assert.equal(x.json.code, "no_key");
});

// Start a second server on its own data folder, for tests that need a fresh install
async function freshServer(extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-first-"));
  const port = await freePort();
  const srv = spawn(process.execPath, ["--no-warnings", "server/index.js"], { cwd: root, env: { ...env(), DATA_DIR: dir, PORT: String(port), ...extraEnv } });
  await waitFor(srv, "is running at");
  const call = (method, p, body, extra = {}, { raw = false } = {}) => new Promise((res, rej) => {
    const data = body == null ? null : raw ? body : Buffer.from(JSON.stringify(body));
    const h = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...extra, ...(data ? (raw ? { "content-length": data.length } : { "content-type": "application/json", "content-length": data.length }) : {}) };
    const r = http.request({ host: "127.0.0.1", port, method, path: p, headers: h }, resp => {
      let t = ""; resp.on("data", d => t += d); resp.on("end", () => { let json = null; try { json = JSON.parse(t || "null"); } catch { /* a stream, not JSON */ } res({ status: resp.statusCode, headers: resp.headers, json, text: t }); });
    });
    r.on("error", rej); if (data) r.write(data); r.end();
  });
  return { port, dir, call, stop: () => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test("fresh install: the first account is created in the browser", async () => {
  const s = await freshServer();
  try {
    const c = await s.call("GET", "/api/auth/config");
    assert.equal(c.json.firstRun, true); assert.equal(c.json.signup, true);
    assert.equal((await s.call("POST", "/api/auth/signup", { email: "first@example.com", password: "short" })).status, 400, "password rules still apply");
    const ok = await s.call("POST", "/api/auth/signup", { email: "first@example.com", password: PW });
    assert.equal(ok.status, 200); assert.match(ok.headers["set-cookie"][0], /HttpOnly/i);
    assert.equal((await s.call("GET", "/api/auth/config")).json.firstRun, false);
  } finally { s.stop(); }
});

test("behind a proxy (ALLOWED_HOSTS or TRUST_PROXY), sign-up isn't open to everyone", async () => {
  for (const extra of [{ ALLOWED_HOSTS: "study.example.com" }, { TRUST_PROXY: "1" }]) {
    const s = await freshServer(extra);
    try {
      assert.equal((await s.call("POST", "/api/auth/signup", { email: "owner@example.com", password: PW })).status, 200, "first account");
      assert.equal((await s.call("GET", "/api/auth/config")).json.signup, false);
      assert.equal((await s.call("POST", "/api/auth/signup", { email: "stranger@example.com", password: PW })).status, 403);
    } finally { s.stop(); }
  }
});

test("own AI server: once the app is reachable from elsewhere, only the first account can use one", async () => {
  const s = await freshServer({ ALLOWED_HOSTS: "study.example.com", ALLOWED_EMAILS: "bob@example.com" });
  try {
    const first = await s.call("POST", "/api/auth/signup", { email: "owner@example.com", password: PW });
    const bob = await s.call("POST", "/api/auth/signup", { email: "bob@example.com", password: PW });
    for (const [who, r, allowed] of [["owner", first, true], ["bob", bob, false]]) {
      const cookie = r.headers["set-cookie"][0].split(";")[0];
      const me = await s.call("GET", "/api/me", null, { cookie });
      assert.equal((await s.call("GET", "/api/ai/providers", null, { cookie })).json.providers.some(p => p.id === "custom"), allowed, who);
      const put = await s.call("PUT", "/api/settings/ai", { provider: "custom", baseURL: `http://127.0.0.1:${MOCK_PORT}/v1` }, { cookie, "x-csrf-token": me.json.csrf });
      assert.equal(put.status === 403, !allowed, who + ": " + put.status);
    }
  } finally { s.stop(); }
});

test("with ALLOWED_EMAILS, only those emails can sign up after the first account", async () => {
  const s = await freshServer({ ALLOWED_EMAILS: "listed@example.com" });
  try {
    assert.equal((await s.call("POST", "/api/auth/signup", { email: "owner@example.com", password: PW })).status, 200, "first account");
    assert.equal((await s.call("POST", "/api/auth/signup", { email: "other@example.com", password: PW })).status, 403);
    assert.equal((await s.call("POST", "/api/auth/signup", { email: "listed@example.com", password: PW })).status, 200);
  } finally { s.stop(); }
});

test("unknown Host header is refused (DNS rebinding)", async () => {
  const r = await req("GET", "/login", { headers: { host: "evil.example:80" } });
  assert.equal(r.status, 421);
});

test("security headers are set", async () => {
  const r = await req("GET", "/login");
  assert.match(r.headers["content-security-policy"], /default-src 'self'/);
  assert.match(r.headers["content-security-policy"], /frame-ancestors 'self'/); // only the app itself may frame the study workspace
  assert.equal(r.headers["x-content-type-options"], "nosniff");
  assert.equal(r.headers["x-powered-by"], undefined);
});

test("login: right password gives an HttpOnly, SameSite=Strict session; wrong password doesn't", async () => {
  assert.equal(A.r.status, 200);
  assert.match(A.r.headers["set-cookie"][0], /HttpOnly/i);
  assert.match(A.r.headers["set-cookie"][0], /SameSite=Strict/i);
  assert.equal(A.me.email, "alice@example.com");
  const bad = await login("alice@example.com", "wrong password here");
  assert.equal(bad.r.status, 401);
  const ghost = await login("nobody@example.com", "whatever password");
  assert.equal(ghost.r.status, 401);
  assert.equal((await req("GET", "/app.js", { cookie: A.cookie })).status, 200);
});

test("an account locks after repeated wrong passwords", async () => {
  let last;
  for (let i = 0; i < 6; i++) last = await login("locked@example.com", "wrong password " + i);
  assert.equal(last.r.status, 429);
  const right = await login("locked@example.com");
  assert.equal(right.r.status, 429, "even the right password is refused while locked");
});

test("a malformed cookie doesn't break the server", async () => {
  const r = await req("GET", "/login", { cookie: "junk=%E0%A4%A; other=1" });
  assert.equal(r.status, 200);
});

test("state-changing calls need the CSRF token and this origin", async () => {
  const put = (opts) => req("PUT", "/api/db/notes/n1", { body: { t: 1 }, ...opts });
  assert.equal((await put({ cookie: A.cookie })).status, 403, "no token");
  assert.equal((await put({ cookie: A.cookie, headers: { "x-csrf-token": "wrong" } })).status, 403, "wrong token");
  assert.equal((await put({ cookie: A.cookie, headers: { "x-csrf-token": A.csrf, origin: "https://evil.example" } })).status, 403, "foreign origin");
  assert.equal((await put(authed(A))).status, 200);
});

test("documents: path validation and user isolation", async () => {
  assert.equal((await req("PUT", "/api/db/library/secret-1", { body: { title: "Alice's course" }, ...authed(A) })).status, 200);
  const mine = await req("GET", "/api/db/library", { cookie: A.cookie });
  assert.ok(mine.json.some(d => d.id === "secret-1"));
  const theirs = await req("GET", "/api/db/library", { cookie: B.cookie });
  assert.ok(!theirs.json.some(d => d.id === "secret-1"), "Bob can't list Alice's docs");
  assert.equal((await req("GET", "/api/db/library/secret-1", { cookie: B.cookie })).status, 404, "Bob can't read it");
  await req("DELETE", "/api/db/library/secret-1", authed(B));
  assert.equal((await req("GET", "/api/db/library/secret-1", { cookie: A.cookie })).status, 200, "Bob can't delete it");
  assert.equal((await req("GET", "/api/db/Bad..Col", { cookie: A.cookie })).status, 400);
  assert.equal((await req("PUT", "/api/db/library/x", { body: [1, 2], ...authed(A) })).status, 400, "arrays aren't documents");
});

test("files: type allowlist, PDF check, sandboxed and private downloads", async () => {
  const up = (buf, type, s = A) => req("POST", "/api/assets", { body: buf, raw: true, ...authed(s, { "content-type": type }) });
  assert.equal((await up(Buffer.from("<script>alert(1)</script>"), "text/html")).status, 415);
  assert.equal((await up(Buffer.from("<svg onload=alert(1)>"), "image/svg+xml")).status, 415);
  assert.equal((await up(Buffer.from("not a pdf at all"), "application/pdf")).status, 415);
  const ok = await up(Buffer.from("%PDF-1.4\n%test\n"), "application/pdf");
  assert.equal(ok.status, 200);
  const id = ok.json.id;
  const dl = await req("GET", "/_blob/" + id, { cookie: A.cookie });
  assert.equal(dl.status, 200);
  assert.match(dl.headers["content-security-policy"], /sandbox/);
  assert.equal(dl.buf.toString(), "%PDF-1.4\n%test\n");
  assert.equal((await req("GET", "/_blob/" + id, { cookie: B.cookie })).status, 404, "Bob can't download Alice's file");
  assert.equal((await req("GET", "/_blob/" + id)).status, 401);
  assert.equal((await req("DELETE", "/api/assets/" + id, authed(B))).status, 404, "Bob can't delete it");
  assert.equal((await req("GET", "/_blob/../../secret.key", { cookie: A.cookie })).status, 404);
});

test("API key: validated, stored encrypted, never sent back", async () => {
  assert.equal((await req("PUT", "/api/settings/ai", { body: { provider: "anthropic", key: "hello" }, ...authed(A) })).status, 400);
  const revoked = await req("PUT", "/api/settings/ai", { body: { provider: "anthropic", key: "sk-ant-api03-revoked-" + "x".repeat(30) }, ...authed(A) });
  assert.equal(revoked.status, 400); assert.equal(revoked.json.code, "bad_key");
  assert.equal((await req("GET", "/api/me", { cookie: A.cookie })).json.ai.source, "env", "a key the provider rejects isn't saved");
  const key = "sk-ant-api03-" + "x".repeat(40);
  const r = await req("PUT", "/api/settings/ai", { body: { provider: "anthropic", key }, ...authed(A) });
  assert.equal(r.status, 200); assert.equal(r.json.ai.source, "settings"); assert.equal(r.json.ai.ready, true);
  const me = await req("GET", "/api/me", { cookie: A.cookie });
  assert.ok(!me.text.includes(key)); assert.equal(me.json.ai.source, "settings");
  const { DatabaseSync } = await import("node:sqlite");
  const row = new DatabaseSync(path.join(DATA, "library.db")).prepare("SELECT key_enc FROM provider_keys p JOIN users u ON u.id = p.user_id WHERE u.email = ? AND provider = 'anthropic'").get("alice@example.com");
  assert.ok(row.key_enc && !row.key_enc.includes("sk-ant"), "stored encrypted");
  assert.equal((await req("DELETE", "/api/settings/ai/anthropic", authed(A))).json.ai.source, "env", "removing the saved key falls back to the .env key");
});

test("other providers: an OpenAI-compatible server, its models per tier, and streaming", async () => {
  const B2 = await login("bob@example.com"); // Bob isn't the owner: no .env key
  assert.equal(B2.me.ai.ready, false);
  const base = `http://127.0.0.1:${MOCK_PORT}/v1`;
  assert.ok((await req("GET", "/api/ai/providers", { cookie: B2.cookie })).json.providers.some(p => p.id === "custom"), "a local-only app lets every account use its own AI server");
  assert.equal((await req("PUT", "/api/settings/ai", { body: { provider: "custom", baseURL: "http://169.254.169.254/v1" }, ...authed(B2) })).json.code, "bad_url", "never cloud metadata");
  const S = A; // the owner
  assert.equal((await req("PUT", "/api/settings/ai", { body: { provider: "custom", baseURL: "file:///etc/passwd" }, ...authed(S) })).status, 400, "only http(s) addresses");
  assert.equal((await req("PUT", "/api/settings/ai", { body: { provider: "custom", baseURL: base, key: "revoked-key-123" }, ...authed(S) })).json.code, "bad_key");
  const r = await req("PUT", "/api/settings/ai", { body: { provider: "custom", baseURL: base }, ...authed(S) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.models, ["local-large-70b", "local-medium", "local-mini"], "chat models only, no embeddings");
  const custom = r.json.ai.providers.find(p => p.id === "custom");
  assert.equal(custom.ready, true);
  assert.deepEqual(custom.tiers, { smart: "local-large-70b", balanced: "local-medium", fast: "local-mini" });
  assert.equal(r.json.ai.provider, "anthropic", "Claude was connected already, so it stays the default");
  // Models lists both providers' models, and a feature can use either
  const m = await req("GET", "/api/models", { cookie: S.cookie });
  assert.deepEqual(m.json.groups.map(g => g.provider), ["anthropic", "custom"]);
  assert.deepEqual(m.json.groups[1].models.map(x => x.id), ["local-large-70b", "local-medium", "local-mini"]);
  const chat = m.json.tasks.find(t => t.task === "chat");
  assert.deepEqual(chat.current, { provider: "anthropic", model: "claude-opus-5-5", effort: "high" });
  let x = await req("POST", "/api/claude", { body: { prompt: "hi", task: "chat" }, ...authed(S) });
  assert.match(x.text, /"model":"claude-opus-5-5"/, "the default provider answers");
  assert.equal((await req("PUT", "/api/models", { body: { tasks: { chat: { provider: "custom", model: "local-medium", effort: "high" } } }, ...authed(S) })).status, 200);
  x = await req("POST", "/api/claude", { body: { prompt: "hi", task: "chat" }, ...authed(S) });
  assert.match(x.text, /Hello from local-medium/, "chat now goes to the other provider");
  x = await req("POST", "/api/claude", { body: { prompt: "hi", task: "explainMark" }, ...authed(S) });
  assert.match(x.text, /"model":"claude-sonnet-5-5"/, "other features stay on the default");
  // a model choice for a provider that isn't connected is ignored
  assert.equal((await req("PUT", "/api/models", { body: { tasks: { chat: { provider: "openai", model: "gpt-x" } } }, ...authed(S) })).status, 200);
  assert.equal((await req("GET", "/api/models", { cookie: S.cookie })).json.tasks.find(t => t.task === "chat").current.provider, "anthropic");
  // make the custom server the default: JSON mode on its Fast model
  assert.equal((await req("PUT", "/api/settings/ai/default", { body: { provider: "custom" }, ...authed(S) })).json.ai.provider, "custom");
  assert.equal((await req("PUT", "/api/settings/ai/default", { body: { provider: "openai" }, ...authed(S) })).status, 400, "not connected");
  x = await req("POST", "/api/claude", { body: { prompt: "details", task: "courseDetails", json: true }, ...authed(S) });
  const done = JSON.parse(x.text.split("\n\n").find(l => l.includes('"done"')).slice(6));
  assert.deepEqual(done.json, { ok: true, from: "openai" }); assert.equal(done.model, "local-mini");
  // a model the server doesn't have: a clear error, not a crash
  assert.equal((await req("PUT", "/api/settings/ai/tiers", { body: { provider: "custom", smart: "missing-model", balanced: "local-medium", fast: "local-mini" }, ...authed(S) })).status, 200);
  x = await req("POST", "/api/claude", { body: { prompt: "hi", task: "chat" }, ...authed(S) });
  assert.match(x.text, /"type":"error"/); assert.match(x.text, /bad_request/); assert.match(x.text, /Your AI server couldn.t use this request \(model not found\). The model missing-model may not exist/);
  // no credit left: says so, instead of "try again"
  assert.equal((await req("PUT", "/api/settings/ai/tiers", { body: { provider: "custom", smart: "broke-model", balanced: "local-medium", fast: "local-mini" }, ...authed(S) })).status, 200);
  x = await req("POST", "/api/claude", { body: { prompt: "hi", task: "chat" }, ...authed(S) });
  assert.match(x.text, /"code":"no_credit"/); assert.match(x.text, /no credit left/);
  // saving Models keeps the provider settings
  assert.equal((await req("PUT", "/api/models", { body: { tasks: {}, monthlyCapUSD: 5 }, ...authed(S) })).status, 200);
  const me = await req("GET", "/api/me", { cookie: S.cookie });
  assert.equal(me.json.ai.provider, "custom"); assert.equal(me.json.ai.tiers.balanced, "local-medium");
  const usage = await req("GET", "/api/usage", { cookie: S.cookie });
  assert.ok(usage.json.rows.some(u => u.model === "local-medium" && u.input === 50));
  // a key saved for one server is never sent to another address
  assert.equal((await req("PUT", "/api/settings/ai", { body: { provider: "custom", baseURL: base, key: "local-key-1234" }, ...authed(S) })).json.ai.source, "settings");
  const moved = await req("PUT", "/api/settings/ai", { body: { provider: "custom", baseURL: `http://localhost:${MOCK_PORT}/v1` }, ...authed(S) });
  assert.equal(moved.status, 200); assert.equal(moved.json.ai.source, null, "old key dropped for the new address");
  // disconnecting the default falls back to another connected provider
  const off = await req("DELETE", "/api/settings/ai/custom", authed(S));
  assert.equal(off.json.ai.provider, "anthropic"); assert.ok(!off.json.ai.providers.some(p => p.id === "custom"));
});

test("AI proxy (Anthropic): streams from the server's model choice, rejects bad input", async () => {
  const r = await req("POST", "/api/claude", { body: { prompt: "Explain this slide", task: "chat" }, ...authed(A) });
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /event-stream/);
  const done = r.text.split("\n").filter(l => l.startsWith("data: ")).map(l => JSON.parse(l.slice(6))).find(e => e.type === "done");
  assert.ok(done, "a done event"); assert.ok(done.text.length > 0);
  assert.ok(!r.text.includes("sk-ant"), "the key never reaches the browser");
  const forged = await req("POST", "/api/claude", { body: { prompt: "hi", task: "chat", model: "some-unlisted-model" }, ...authed(A) });
  assert.ok(!forged.text.includes("some-unlisted-model"), "the browser can't pick an arbitrary model");
  assert.equal((await req("POST", "/api/claude", { body: { task: "chat" }, ...authed(A) })).status, 400);
  assert.equal((await req("POST", "/api/claude", { body: { prompt: "x", images: [{ media_type: "text/html", data: "AAAA" }] }, ...authed(A) })).status, 400);
  assert.equal((await req("POST", "/api/claude", { body: { prompt: "x" } , cookie: A.cookie })).status, 403, "needs CSRF");
  // a reply that should be JSON but isn't valid gets one repair pass
  const broken = await req("POST", "/api/claude", { body: { prompt: "BROKENJSON please", task: "courseDetails", json: true }, ...authed(A) });
  const fixed = broken.text.split("\n").filter(l => l.startsWith("data: ")).map(l => JSON.parse(l.slice(6))).find(e => e.type === "done");
  assert.deepEqual(fixed.json, { word: "fixed" });
});

test("signed in: the main interface is served, with its scripts", async () => {
  const page = await req("GET", "/", { cookie: A.cookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /<div id="root">/);
  const src = page.text.match(/src="(\/assets\/[^"]+\.js)"/);
  assert.ok(src, "the page loads a script from /assets");
  const js = await req("GET", src[1], { cookie: A.cookie });
  assert.equal(js.status, 200);
  assert.match(js.headers["content-type"], /javascript/);
  assert.equal((await req("GET", "/assets/missing.js", { cookie: A.cookie })).status, 404);
  assert.equal((await req("GET", "/app.html", { cookie: A.cookie })).status, 200);
});

test("logout ends the session", async () => {
  const s = await login("bob@example.com");
  assert.equal((await req("POST", "/api/auth/logout", authed(s))).status, 200);
  assert.equal((await req("GET", "/api/me", { cookie: s.cookie })).status, 401);
});

test("the client build applies every patch cleanly", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "sm-build-"));
  try {
    execFileSync(process.execPath, ["scripts/build-client.mjs"], { cwd: root, env: { ...process.env, BUILD_OUT: out } });
    const html = fs.readFileSync(path.join(out, "app.html"), "utf8");
    assert.ok(!/<script>(?!\s*<\/script>)/.test(html), "no inline scripts (CSP)");
    assert.ok(!html.includes('data-lv="shelf"'), "the Shelf is left out");
    assert.match(html, /<title>Study Manager<\/title>/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test("behind a proxy (TRUST_PROXY=1), the login limit counts each client separately", async () => {
  const s = await freshServer({ TRUST_PROXY: "1", LOGIN_RATE_LIMIT: "3" });
  try {
    const tryLogin = ip => s.call("POST", "/api/auth/login", { email: "nobody@example.com", password: "wrong-password-123" }, { "x-forwarded-for": ip });
    for (let i = 0; i < 3; i++) assert.notEqual((await tryLogin("203.0.113.7")).status, 429);
    assert.equal((await tryLogin("203.0.113.7")).status, 429, "the same client is limited");
    assert.notEqual((await tryLogin("198.51.100.9")).status, 429, "another client behind the same proxy is not");
  } finally { s.stop(); }
});

test("the monthly Claude limit stops requests once it's reached, and 0 means no limit", async () => {
  const s = await freshServer({ MONTHLY_CAP_USD: "" });
  try {
    const su = await s.call("POST", "/api/auth/signup", { email: "capped@example.com", password: PW });
    const cookie = su.headers["set-cookie"][0].split(";")[0];
    const me = (await s.call("GET", "/api/me", null, { cookie })).json;
    const H = { cookie, "x-csrf-token": me.csrf };
    const ask = () => s.call("POST", "/api/claude", { prompt: "hi", task: "chat" }, H); // streams; .json only on errors
    // the mock bills 1,000 input + 200 output tokens: $0.008 on Opus. Under a $0.005 limit the first request
    // still runs (nothing spent yet) and takes the month over the limit, so the next one is refused.
    assert.equal((await s.call("PUT", "/api/models", { monthlyCapUSD: 0.005 }, H)).status, 200);
    assert.equal((await ask()).status, 200);
    const blocked = await ask();
    assert.equal(blocked.status, 402); assert.equal(blocked.json.code, "cap_reached");
    assert.equal((await s.call("PUT", "/api/models", { monthlyCapUSD: 0 }, H)).status, 200);
    assert.equal((await s.call("GET", "/api/models", null, H)).json.monthlyCapUSD, 0);
    assert.equal((await ask()).status, 200, "0 removes the limit");
  } finally { s.stop(); }
});

// Opens a live-update stream; resolves once the server answers, with a promise for when it closes.
function openStream(cookie, port = PORT) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port, path: "/api/events", headers: { host: `127.0.0.1:${port}`, cookie } }, resp => {
      const closed = new Promise(done => { resp.on("end", done); resp.on("close", done); resp.resume(); });
      res({ status: resp.statusCode, closed, stop: () => r.destroy() });
    });
    r.on("error", rej); r.end();
  });
}
const settle = (p, ms = 3000) => Promise.race([p.then(() => true), new Promise(r => setTimeout(() => r(false), ms))]);

test("live updates: a stream closes when its session signs out, and an account can't open endless streams", async () => {
  const s = await login("bob@example.com"), other = await login("bob@example.com");
  const mine = await openStream(s.cookie), theirs = await openStream(other.cookie);
  assert.equal(mine.status, 200);
  assert.equal((await req("POST", "/api/auth/logout", authed(s))).status, 200);
  assert.equal(await settle(mine.closed), true, "the signed-out session's stream is closed");
  assert.equal(await settle(theirs.closed, 500), false, "another session's stream stays open");
  const more = [];
  try {
    for (let i = 1; i < 20; i++) more.push(await openStream(other.cookie)); // 20 with theirs
    assert.ok(more.every(m => m.status === 200));
    const extra = await openStream(other.cookie);
    assert.equal(extra.status, 429); extra.stop();
  } finally { theirs.stop(); more.forEach(m => m.stop()); }
});

// Starts an upload that declares `length` bytes but only sends a few, so it stays in progress.
function startUpload(s, length) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, method: "POST", path: "/api/assets", headers: {
      host: `127.0.0.1:${PORT}`, cookie: s.cookie, "x-csrf-token": s.csrf, origin: `http://127.0.0.1:${PORT}`, "content-type": "image/png", "content-length": length } }, resp => {
      const chunks = []; resp.on("data", c => chunks.push(c)); resp.on("end", () => res({ status: resp.statusCode, text: Buffer.concat(chunks).toString() }));
    });
    r.on("error", () => {}); r.write(Buffer.alloc(16));
    setTimeout(() => res({ status: "pending", stop: () => r.destroy() }), 300);
  });
}

test("uploads: too large or too many at once are refused before the file is read", async () => {
  const s = await login("alice@example.com");
  assert.equal((await startUpload(s, 201 * 1024 * 1024)).status, 413, "over 200 MB");
  const a = await startUpload(s, 1e6), b = await startUpload(s, 1e6);
  assert.equal(a.status, "pending"); assert.equal(b.status, "pending");
  try {
    assert.equal((await startUpload(s, 1e6)).status, 429, "a third upload at the same time");
  } finally { a.stop(); b.stop(); }
  await new Promise(r => setTimeout(r, 200));
  const ok = await req("POST", "/api/assets", { ...authed(s, { "content-type": "image/png" }), body: Buffer.from("png-bytes"), raw: true });
  assert.equal(ok.status, 200, "slots are freed when uploads end");
});

test("signed out: URL-encoded or normalized paths cannot bypass auth for app.html or app.js", async () => {
  for (const p of ["/%61pp.html", "//app.html", "/./app.html", "/%61pp.js", "//app.js", "/./app.js", "/shim.js"]) {
    const r = await req("GET", p);
    assert.notEqual(r.status, 200, `${p} must not be served unauthenticated`);
    assert.ok([302, 401, 403, 404].includes(r.status), `${p} returned ${r.status}`);
  }
  assert.equal((await req("GET", "/login.css")).status, 200, "login assets stay reachable");
  assert.equal((await req("GET", "/login.js")).status, 200);
});

test("files: missing disk file on /_blob/:id returns 404 without crashing the server", async () => {
  const up = await req("POST", "/api/assets", { body: Buffer.from("%PDF-1.4\n%gone\n"), raw: true, ...authed(A, { "content-type": "application/pdf" }) });
  assert.equal(up.status, 200);
  const id = up.json.id;
  fs.unlinkSync(path.join(DATA, "assets", A.me.userId, id));
  const missing = await req("GET", "/_blob/" + id, { cookie: A.cookie });
  assert.equal(missing.status, 404);
  assert.equal((await req("GET", "/api/me", { cookie: A.cookie })).status, 200, "server stays healthy after missing blob");
});

test("files: missing Content-Length (411), empty upload (400), owner delete and QUOTA_GB enforcement", async () => {
  // Missing Content-Length (chunked transfer) -> 411
  const noLen = await new Promise((res, rej) => {
    const r = http.request({
      host: "127.0.0.1", port: PORT, method: "POST", path: "/api/assets",
      headers: { host: `127.0.0.1:${PORT}`, cookie: A.cookie, "x-csrf-token": A.csrf, origin: `http://127.0.0.1:${PORT}`, "content-type": "image/png", "transfer-encoding": "chunked" }
    }, resp => { resp.resume(); resp.on("end", () => res(resp.statusCode)); });
    r.on("error", rej); r.write("hello"); r.end();
  });
  assert.equal(noLen, 411);

  // Empty upload -> 400
  const empty = await req("POST", "/api/assets", { body: Buffer.alloc(0), raw: true, ...authed(A, { "content-type": "image/png" }) });
  assert.equal(empty.status, 400);

  // Owner asset delete removes both DB record and disk file
  const up = await req("POST", "/api/assets", { body: Buffer.from("png-owner-del"), raw: true, ...authed(A, { "content-type": "image/png" }) });
  assert.equal(up.status, 200);
  const fileOnDisk = path.join(DATA, "assets", A.me.userId, up.json.id);
  assert.equal(fs.existsSync(fileOnDisk), true);
  assert.equal((await req("DELETE", "/api/assets/" + up.json.id, authed(A))).status, 200);
  assert.equal((await req("GET", "/_blob/" + up.json.id, { cookie: A.cookie })).status, 404);
  assert.equal(fs.existsSync(fileOnDisk), false);

  // QUOTA_GB enforcement on a fresh server (~1073 bytes quota)
  const s = await freshServer({ QUOTA_GB: "0.000001" });
  try {
    const su = await s.call("POST", "/api/auth/signup", { email: "quota@example.com", password: PW });
    const cookie = su.headers["set-cookie"][0].split(";")[0];
    const me = (await s.call("GET", "/api/me", null, { cookie })).json;
    const H = { cookie, "x-csrf-token": me.csrf, "content-type": "image/png" };
    const first = await s.call("POST", "/api/assets", Buffer.alloc(600, 1), H, { raw: true });
    assert.equal(first.status, 200);
    const second = await s.call("POST", "/api/assets", Buffer.alloc(600, 2), H, { raw: true });
    assert.equal(second.status, 413); assert.equal(second.json.code, "quota_exceeded");
    assert.equal((await s.call("DELETE", "/api/assets/" + first.json.id, null, { cookie, "x-csrf-token": me.csrf })).status, 200);
    const again = await s.call("POST", "/api/assets", Buffer.alloc(600, 3), H, { raw: true });
    assert.equal(again.status, 200, "deleting frees quota");
  } finally { s.stop(); }
});

test("password change returns a working new csrf token, closes active SSE streams, and is rate-limited", async () => {
  const s = await freshServer({ LOGIN_RATE_LIMIT: "4" });
  try {
    const su = await s.call("POST", "/api/auth/signup", { email: "pw@example.com", password: PW });
    assert.equal(su.status, 200);
    const cookie1 = su.headers["set-cookie"][0].split(";")[0];
    const me1 = (await s.call("GET", "/api/me", null, { cookie: cookie1 })).json;
    const stream = await openStream(cookie1, s.port);
    assert.equal(stream.status, 200);

    const nextPw = PW + "-rotated";
    const changed = await s.call("POST", "/api/settings/password", { current: PW, next: nextPw }, { cookie: cookie1, "x-csrf-token": me1.csrf });
    assert.equal(changed.status, 200, changed.text);
    assert.equal(changed.json.ok, true);
    assert.ok(typeof changed.json.csrf === "string" && changed.json.csrf.length > 10 && changed.json.csrf !== me1.csrf, "returns a fresh CSRF token");
    assert.equal(await settle(stream.closed), true, "active SSE stream closes on password change");

    const cookie2 = changed.headers["set-cookie"][0].split(";")[0];
    assert.equal((await s.call("PUT", "/api/db/notes/pw-check", { ok: 1 }, { cookie: cookie2, "x-csrf-token": me1.csrf })).status, 403, "old CSRF is rejected");
    assert.equal((await s.call("PUT", "/api/db/notes/pw-check", { ok: 1 }, { cookie: cookie2, "x-csrf-token": changed.json.csrf })).status, 200, "new CSRF works immediately");

    let limited = false;
    for (let i = 0; i < 6; i++) {
      const r = await s.call("POST", "/api/settings/password", { current: "wrong-password-123", next: PW + "-nope" }, { cookie: cookie2, "x-csrf-token": changed.json.csrf });
      if (r.status === 429) { limited = true; break; }
    }
    assert.equal(limited, true, "password changes are rate-limited");
  } finally { s.stop(); }
});

test("AI routing: prototype-property task and model names are rejected safely", async () => {
  const r = await req("POST", "/api/claude", { body: { prompt: "hi", task: "toString" }, ...authed(A) });
  assert.equal(r.status, 200);
  assert.match(r.text, /"type":"done"/, "toString task falls back cleanly without crashing");
  assert.equal((await req("PUT", "/api/models", { body: { tasks: {
    chat: { provider: "anthropic", model: "constructor", effort: "high" },
    toString: { provider: "anthropic", model: "claude-opus-5-5" }
  } }, ...authed(A) })).status, 200);
  const models = await req("GET", "/api/models", { cookie: A.cookie });
  const chat = models.json.tasks.find(t => t.task === "chat");
  assert.notEqual(chat.current.model, "constructor", "prototype key cannot be saved as an Anthropic model");
  assert.ok(!models.json.tasks.some(t => t.task === "toString"));
});

test("tokens: PATCH returns 404 on unknown token id and 400 on invalid scope", async () => {
  assert.equal((await req("PATCH", "/api/settings/tokens/0000000000000000", { body: { scope: "write" }, ...authed(A) })).status, 404);
  const created = await req("POST", "/api/settings/tokens", { body: { name: "scope-check" }, ...authed(A) });
  assert.equal(created.status, 200);
  assert.equal((await req("PATCH", "/api/settings/tokens/" + created.json.id, { body: { scope: "superuser" }, ...authed(A) })).status, 400);
  assert.equal((await req("DELETE", "/api/settings/tokens/" + created.json.id, authed(A))).status, 200);
});

test("backup script creates a consistent standalone backup while the server is running", async () => {
  const out = execFileSync(process.execPath, ["--no-warnings", "scripts/backup.mjs"], { cwd: root, env: { ...env(), DATA_DIR: DATA }, encoding: "utf8" });
  assert.match(out, /Backup written to/);
  const backupsDir = path.join(DATA, "backups");
  const entries = fs.readdirSync(backupsDir);
  assert.equal(entries.length, 1);
  const snap = path.join(backupsDir, entries[0]);
  assert.equal(fs.statSync(snap).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(snap, "library.db")).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.join(snap, "secret.key")).mode & 0o777, 0o600);
  const { DatabaseSync } = await import("node:sqlite");
  const copy = new DatabaseSync(path.join(snap, "library.db"));
  try {
    assert.equal(copy.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.ok(copy.prepare("SELECT email FROM users WHERE email = ?").get("alice@example.com"));
  } finally { copy.close(); }
});
