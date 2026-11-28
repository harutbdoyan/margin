// Cloud metadata addresses are refused however they're written; local AI servers stay allowed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedHost, blockedIp, assertSafeUrl } from "../server/netguard.js";
import { cleanBaseURL } from "../server/providers.js";

test("netguard: metadata addresses are refused in every spelling", () => {
  for (const u of [
    "http://169.254.169.254/latest", "http://[::ffff:169.254.169.254]/", "http://[::ffff:a9fe:a9fe]/",
    "http://0xa9fea9fe/", "http://2852039166/", "http://metadata.google.internal/", "http://metadata.google.internal./",
    "http://100.100.100.200/", "http://[fe80::1]/", "http://[fd00:ec2::254]/", "http://0.0.0.0/"
  ]) assert.equal(cleanBaseURL(u), null, u);
});

test("netguard: local and normal servers are still allowed", () => {
  for (const u of ["http://localhost:11434/v1", "http://127.0.0.1:1234/v1", "http://[::1]:8080/v1", "http://192.168.1.20:11434/v1", "https://api.openai.com/v1"])
    assert.ok(cleanBaseURL(u), u);
  assert.equal(blockedIp("10.0.0.5"), false);
  assert.equal(blockedHost("my-gpu-box.local"), false);
});

test("netguard: the check before a request refuses blocked literals", async () => {
  await assert.rejects(assertSafeUrl("http://[::ffff:169.254.169.254]/v1"), { code: "blocked_address" });
  await assert.doesNotReject(assertSafeUrl("http://localhost:11434/v1"));
});
