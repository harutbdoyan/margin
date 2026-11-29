// Addresses this server must never fetch for an AI provider: cloud metadata services, which hand out the
// machine's credentials to anything that asks. Local and private addresses stay allowed (Ollama, LM Studio).
// Checked on the address as typed (cleanBaseURL) and again on what the hostname resolves to, before every request.
import dns from "node:dns/promises";
import { lookup as dnsLookup } from "node:dns";
import net from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

const BLOCKED_NAMES = new Set(["metadata", "metadata.google.internal", "metadata.goog", "instance-data", "instance-data.ec2.internal"]);

function v4Parts(ip) {
  const parts = String(ip).split(".");
  if (parts.length !== 4 || !parts.every(s => /^(?:0|[1-9]\d{0,2})$/.test(s))) return null;
  const nums = parts.map(Number);
  return nums.every(n => n >= 0 && n <= 255) ? nums : null;
}

// IPv6 as eight 16-bit groups (handles "::" and an embedded IPv4 tail)
function v6Groups(ip) {
  let s = String(ip).toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const tail = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const p = v4Parts(tail[1]);
    if (!p) return null;
    s = s.slice(0, -tail[1].length) + ((p[0] << 8) | p[1]).toString(16) + ":" + ((p[2] << 8) | p[3]).toString(16);
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  let groups;
  if (halves.length === 2) {
    const a = halves[0] ? halves[0].split(":") : [];
    const b = halves[1] ? halves[1].split(":") : [];
    const missing = 8 - a.length - b.length;
    if (missing < 1) return null;
    groups = [...a, ...Array(missing).fill("0"), ...b];
  } else {
    groups = s ? s.split(":") : [];
  }
  return groups.length === 8 && groups.every(g => /^[0-9a-f]{1,4}$/.test(g)) ? groups.map(g => parseInt(g, 16)) : null;
}

const embeddedV4 = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

export function blockedIp(ip) {
  const v4 = v4Parts(ip);
  if (v4) return v4[0] === 169 && v4[1] === 254         // link-local: AWS, GCP, Azure, ... metadata
    || (v4[0] === 100 && v4[1] === 100 && v4[2] === 100 && v4[3] === 200) // Alibaba Cloud metadata
    || v4[0] === 0;                                       // "this network"
  const g = v6Groups(ip);
  if (!g) return true; // not an address we understand: refuse
  if (g.slice(0, 5).every(x => x === 0) && (g[5] === 0xffff || g[5] === 0)) // IPv4-mapped (::ffff:0:0/96) / -compatible (::/96)
    return g[5] === 0 && g[6] === 0 && g[7] <= 1 ? false /* :: and ::1 */ : blockedIp(embeddedV4(g[6], g[7]));
  if (g.slice(0, 4).every(x => x === 0) && g[4] === 0xffff && g[5] === 0) // IPv4-translated (::ffff:0:0:0/96)
    return blockedIp(embeddedV4(g[6], g[7]));
  if (g[0] === 0x0064 && g[1] === 0xff9b && (g[2] === 0 || g[2] === 1) && g[3] === 0 && g[4] === 0 && g[5] === 0) // NAT64 (64:ff9b::/96, 64:ff9b:1::/96)
    return blockedIp(embeddedV4(g[6], g[7]));
  if ((g[0] & 0xffc0) === 0xfe80) return true;           // link-local
  if (g[0] === 0xfd00 && g[1] === 0x0ec2 && g.slice(2, 7).every(x => x === 0) && g[7] === 0x254) return true; // AWS IPv6 metadata
  return false;
}

export function blockedHost(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!h) return true;
  if (BLOCKED_NAMES.has(h)) return true;
  return net.isIP(h) ? blockedIp(h) : false;
}

// Before a request: refuse if the name, or any address it resolves to, is blocked. This gives a clear error
// early; safeFetch below repeats the check on the address the connection actually uses.
export async function assertSafeUrl(u) {
  const { hostname } = new URL(u);
  const host = hostname.replace(/^\[|\]$/g, "");
  if (blockedHost(host)) throw Object.assign(new Error("That server address isn't allowed."), { code: "blocked_address" });
  if (net.isIP(host)) return;
  let addrs;
  try { addrs = await dns.lookup(host.replace(/\.+$/, ""), { all: true, verbatim: true }); }
  catch { return; } // can't resolve: the request itself will fail with a normal error
  if (addrs.some(a => blockedIp(a.address))) throw Object.assign(new Error("That server address isn't allowed."), { code: "blocked_address" });
}

// The lookup every outgoing connection to an AI server uses: the addresses are checked at the moment of
// connecting, so a DNS server can't answer the check with a safe address and the connection with a blocked one.
// Only the address is pinned; TLS still checks the certificate against the hostname.
export function safeLookup(hostname, options, cb) {
  if (typeof options === "function") { cb = options; options = {}; }
  else if (typeof options === "number") { options = { family: options }; }
  else if (!options || typeof options !== "object") { options = {}; }
  dnsLookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some(a => blockedIp(a.address))) return cb(Object.assign(new Error("That server address isn't allowed."), { code: "blocked_address" }));
    if (options.all) cb(null, addrs); else cb(null, addrs[0].address, addrs[0].family);
  });
}

const agent = new Agent({ connect: { lookup: safeLookup } });

// fetch for user-supplied AI server addresses: name and resolved address checked, redirects refused.
export async function safeFetch(url, init = {}) {
  await assertSafeUrl(url);
  try { return await undiciFetch(url, { ...init, redirect: "error", dispatcher: agent }); }
  catch (e) { throw e?.cause?.code === "blocked_address" ? e.cause : e; }
}
