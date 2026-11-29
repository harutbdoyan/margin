// Download links (server/downloads.js) in-process, with a fake clock: they really stop working after 30 minutes,
// after 3 downloads, or when their token is revoked, and they only ever hand out the token's own account's file.
import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "sm-dl-"));
process.env.DATA_DIR = DATA;
const { db } = await import("../server/db.js");
const { createToken, revokeToken } = await import("../server/auth.js");
const { createDownloadLink, takeDownload } = await import("../server/downloads.js");

const put = (userId, id, data) => db.prepare("INSERT INTO docs (user_id, collection, id, data, updated) VALUES (?, 'library', ?, ?, ?)").run(userId, id, JSON.stringify({ id, ...data }), Date.now());
let alice, bob, tok;
before(() => {
  for (const [id, email] of [["u-a", "a@example.com"], ["u-b", "b@example.com"]])
    db.prepare("INSERT INTO users (id, email, pw_hash, created) VALUES (?, ?, 'x', ?)").run(id, email, Date.now());
  alice = "u-a"; bob = "u-b";
  put(alice, "c1", { kind: "course", title: "Numerics" });
  put(alice, "s1", { kind: "slides", courseId: "c1", title: "Lecture 1", files: [{ key: "f", name: "l1.pdf", type: "application/pdf", role: "main", assetId: "a1" }] });
  tok = createToken(alice, "Test", "read");
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-29T10:00:00Z") });
});
after(() => { mock.timers.reset(); fs.rmSync(DATA, { recursive: true, force: true }); });
const MIN = 60e3;

test("download links expire after 30 minutes", () => {
  const a = createDownloadLink(alice, tok.id, "s1"), b = createDownloadLink(alice, tok.id, "s1");
  assert.equal(a.minutes, 30);
  mock.timers.tick(29 * MIN);
  assert.deepEqual(takeDownload(a.secret), { userId: alice, itemId: "s1" }, "still works at 29 minutes");
  mock.timers.tick(2 * MIN);
  assert.equal(takeDownload(a.secret), null, "used once, but expired at 31 minutes");
  assert.equal(takeDownload(b.secret), null, "never used, expired at 31 minutes");
});

test("download links allow 3 downloads, then stop", () => {
  const l = createDownloadLink(alice, tok.id, "s1");
  for (let i = 0; i < 3; i++) assert.ok(takeDownload(l.secret));
  assert.equal(takeDownload(l.secret), null);
});

test("download links die with their token, and only reach the token's own account", () => {
  const l = createDownloadLink(alice, tok.id, "s1");
  assert.throws(() => createDownloadLink(bob, tok.id, "s1"), /no course file/, "Bob can't link Alice's file");
  assert.equal(takeDownload("not-a-secret"), null);
  assert.equal(takeDownload("x".repeat(500)), null);
  revokeToken(alice, tok.id);
  assert.equal(takeDownload(l.secret), null);
});
