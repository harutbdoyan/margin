// Cloud metadata addresses are refused however they're written; local AI servers stay allowed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedHost, blockedIp, assertSafeUrl, safeLookup, safeFetch } from "../server/netguard.js";
import http from "node:http";
import { cleanBaseURL } from "../server/providers.js";

test("netguard: metadata addresses are refused in every spelling", () => {
  for (const u of [
    "http://169.254.169.254/latest", "http://[::ffff:169.254.169.254]/", "http://[::ffff:a9fe:a9fe]/",
    "http://[64:ff9b::a9fe:a9fe]/", "http://[64:ff9b::169.254.169.254]/", "http://[64:ff9b:1::a9fe:a9fe]/",
    "http://[::ffff:0:a9fe:a9fe]/", "http://[::ffff:0:169.254.169.254]/",
    "http://0xa9fea9fe/", "http://2852039166/", "http://metadata.google.internal/", "http://metadata.google.internal./",
    "http://100.100.100.200/", "http://[fe80::1]/", "http://[fd00:ec2::254]/", "http://0.0.0.0/"
  ]) assert.equal(cleanBaseURL(u), null, u);
  assert.equal(blockedIp("64:ff9b::a9fe:a9fe"), true, "NAT64 metadata IPv6");
  assert.equal(blockedIp("::ffff:0:a9fe:a9fe"), true, "IPv4-translated metadata IPv6");
});

test("netguard: malformed IPv4/IPv6 addresses and URL credentials are rejected", () => {
  for (const bad of ["169..169.254", "169.254..254", "1.2.3.", "1.2.3.256", "2001::1::1", ":::1", ""])
    assert.equal(blockedIp(bad), true, bad);
  for (const cred of [
    "http://user:pass@localhost:11434/v1",
    "https://token@api.openai.com/v1",
    "http://:secret@127.0.0.1:1234/v1"
  ]) assert.equal(cleanBaseURL(cred), null, cred);
});

test("netguard: local and normal servers are still allowed", () => {
  for (const u of ["http://localhost:11434/v1", "http://127.0.0.1:1234/v1", "http://[::1]:8080/v1", "http://192.168.1.20:11434/v1", "https://api.openai.com/v1"])
    assert.ok(cleanBaseURL(u), u);
  assert.equal(blockedIp("10.0.0.5"), false);
  assert.equal(blockedHost("my-gpu-box.local"), false);
});

test("netguard: the check before a request refuses blocked literals", async () => {
  await assert.rejects(assertSafeUrl("http://[::ffff:169.254.169.254]/v1"), { code: "blocked_address" });
  await assert.rejects(assertSafeUrl("http://[64:ff9b::a9fe:a9fe]/v1"), { code: "blocked_address" });
  await assert.rejects(assertSafeUrl("http://[::ffff:0:a9fe:a9fe]/v1"), { code: "blocked_address" });
  await assert.doesNotReject(assertSafeUrl("http://localhost:11434/v1"));
});

test("netguard: the address a connection uses is checked when it connects and redirects are refused", async () => {
  const look = (h, o) => new Promise(res => safeLookup(h, o, (err, a) => res(err ? err.code : a)));
  assert.equal(await look("169.254.169.254", {}), "blocked_address");
  assert.equal(await look("::ffff:169.254.169.254", { all: true }), "blocked_address");
  assert.equal(await look("127.0.0.1", {}), "127.0.0.1");
  const srv = http.createServer((q, r) => {
    if (q.url === "/redirect") {
      r.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
      return r.end();
    }
    r.end("ok");
  }).listen(0, "127.0.0.1");
  await new Promise(r => srv.once("listening", r));
  try {
    const port = srv.address().port;
    const r = await safeFetch(`http://localhost:${port}/v1/models`);
    assert.equal(await r.text(), "ok", "a local AI server still works through the pinned connection");
    await assert.rejects(safeFetch("http://169.254.169.254/latest"), { code: "blocked_address" });
    await assert.rejects(safeFetch(`http://localhost:${port}/redirect`), "HTTP redirects must be refused");
  } finally { srv.close(); }
});

test("downloads for MCP uploads reach only public addresses", async () => {
  const { nonPublicIp, publicFetch } = await import("../server/netguard.js");
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.10", "100.64.0.1", "169.254.169.254", "0.0.0.0", "224.0.0.1", "::1", "::", "fd00::1", "fe80::1", "::ffff:192.168.0.1", "::ffff:7f00:1"])
    assert.equal(nonPublicIp(ip), true, ip);
  for (const ip of ["93.184.216.34", "1.1.1.1", "172.32.0.1", "2606:4700::1111"]) assert.equal(nonPublicIp(ip), false, ip);
  for (const u of ["https://localhost/x.pdf", "https://127.0.0.1/x.pdf", "https://[::1]/x.pdf", "https://nas.local/x.pdf", "https://192.168.0.2/x.pdf"])
    await assert.rejects(publicFetch(u), { code: "blocked_address" }, u);
});
