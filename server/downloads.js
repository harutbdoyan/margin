// Download links (create_download_link in server/mcp.js): a short-lived secret address that hands out one course
// file (the PDF or Markdown itself), so an AI app can pull the real file into a chat or onto disk. Claude Code
// fetches it with curl; in a chat app the student opens it and drags the file into the conversation.
// A link is for one file, works for 30 minutes and a few downloads (a browser may fetch twice), stops working
// as soon as the token that made it is revoked, and is kept only in memory and only as a hash.
import crypto from "node:crypto";
import { db } from "./db.js";
import { findItem } from "./study.js";

const LINK_MINUTES = 30, MAX_DOWNLOADS = 3, MAX_OPEN_LINKS = 20;
const links = new Map(); // sha256(secret) -> link
const hash = s => crypto.createHash("sha256").update(String(s)).digest("hex");
const fail = message => Object.assign(new Error(message), { friendly: true });
function sweep() { const now = Date.now(); for (const [k, l] of links) if (l.expires < now) links.delete(k); }
const tokenAlive = (userId, tokenId) => !!db.prepare("SELECT 1 FROM tokens WHERE id = ? AND user_id = ?").get(tokenId, userId);

export function createDownloadLink(userId, tokenId, itemId) {
  sweep();
  const it = findItem(userId, itemId);
  if (!it) throw fail("There's no course file with that id. Call list_courses for the ids.");
  if (!it.file) throw fail("That file isn't stored in the account, so it can't be downloaded.");
  const open = [...links.values()].filter(l => l.userId === userId).length;
  if (open >= MAX_OPEN_LINKS) throw fail(`There are ${open} download links open already. Wait for them to expire.`);
  const secret = crypto.randomBytes(24).toString("base64url");
  links.set(hash(secret), { userId, tokenId, itemId, expires: Date.now() + LINK_MINUTES * 60e3, left: MAX_DOWNLOADS });
  return { secret, minutes: LINK_MINUTES, downloads: MAX_DOWNLOADS, title: it.record.title || "Untitled", course: it.course };
}

// Use up one download of a link: { userId, itemId } or null for an unknown, used up, expired or revoked link.
export function takeDownload(secret) {
  const key = typeof secret === "string" && secret.length <= 64 ? hash(secret) : null;
  const l = key && links.get(key);
  if (!l) return null;
  if (l.expires < Date.now() || l.left <= 0 || !tokenAlive(l.userId, l.tokenId)) { links.delete(key); return null; }
  if (--l.left <= 0) links.delete(key);
  return { userId: l.userId, itemId: l.itemId };
}
