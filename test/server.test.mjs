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
  if (!fs.existsSync(path.join(root, "public", "app.html"))) execFileSync(process.execPath, ["scripts/build-client.mjs"], { cwd: root });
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
  assert.equal((await req("GET", "/app.html")).status, 401);
  assert.equal((await req("GET", "/api/db/library")).status, 401);
  assert.equal((await req("GET", "/api/me")).status, 401);
});

test("unknown Host header is refused (DNS rebinding)", async () => {
  const r = await req("GET", "/login", { headers: { host: "evil.example:80" } });
  assert.equal(r.status, 421);
});

test("security headers are set", async () => {
  const r = await req("GET", "/login");
  assert.match(r.headers["content-security-policy"], /default-src 'self'/);
  assert.match(r.headers["content-security-policy"], /frame-ancestors 'none'/);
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
  assert.equal((await req("PUT", "/api/settings/api-key", { body: { key: "hello" }, ...authed(A) })).status, 400);
  const revoked = await req("PUT", "/api/settings/api-key", { body: { key: "sk-ant-api03-revoked-" + "x".repeat(30) }, ...authed(A) });
  assert.equal(revoked.status, 400); assert.equal(revoked.json.code, "bad_key");
  assert.equal((await req("GET", "/api/me", { cookie: A.cookie })).json.apiKey, "env", "a key Anthropic rejects isn't saved");
  const key = "sk-ant-api03-" + "x".repeat(40);
  const r = await req("PUT", "/api/settings/api-key", { body: { key }, ...authed(A) });
  assert.equal(r.status, 200); assert.equal(r.json.apiKey, "settings");
  const me = await req("GET", "/api/me", { cookie: A.cookie });
  assert.ok(!me.text.includes(key)); assert.equal(me.json.apiKey, "settings");
  const { DatabaseSync } = await import("node:sqlite");
  const row = new DatabaseSync(path.join(DATA, "library.db")).prepare("SELECT api_key_enc FROM users WHERE email = ?").get("alice@example.com");
  assert.ok(row.api_key_enc && !row.api_key_enc.includes("sk-ant"), "stored encrypted");
  assert.equal((await req("DELETE", "/api/settings/api-key", authed(A))).status, 200);
});

test("Claude proxy: streams from the server's model choice, rejects bad input", async () => {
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
