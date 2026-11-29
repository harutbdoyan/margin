// Connect Claude Desktop and Claude Code on this computer to your Study Manager in one step:
//   npm run connect:claude -- you@example.com            ("Read and add" token: pull files, upload files by path, …)
//   npm run connect:claude -- you@example.com --read     (read-only token)
//   npm run connect:claude -- you@example.com --print    (only print the config, change nothing on disk but the token)
// It makes a new access token (see Account → AI apps; revoke it there), then:
//  - Claude Desktop: replaces any entry in claude_desktop_config.json that points at this server (often one added
//    without a token, which can't connect) with "study-manager", run through mcp-remote with the token in a header.
//    The old config is kept next to it as claude_desktop_config.json.bak.
//  - Claude Code: `claude mcp add --scope user` (replacing an older "study-manager" entry), if `claude` is installed.
// The token is written only into those two configs and is never printed unless you pass --print.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { db } from "../server/db.js";
import { createToken, normEmail } from "../server/auth.js";

const args = process.argv.slice(2);
const flag = f => args.includes(f);
const users = db.prepare("SELECT id, email FROM users ORDER BY created").all();
const email = normEmail(args.find(a => !a.startsWith("--")) || (users.length === 1 ? users[0].email : ""));
const user = users.find(u => u.email === email);
if (!user) { console.error("Usage: npm run connect:claude -- you@example.com [--read] [--print]" + (email ? `\nThere's no account for ${email}.` : "")); process.exit(1); }

const port = process.env.PORT || 5178;
const url = `http://localhost:${port}/mcp`;
const { token, scope } = createToken(user.id, "Claude on this Mac (connect:claude)", flag("--read") ? "read" : "write");
const auth = `Bearer ${token}`;
const desktopEntry = { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:${STUDY_MANAGER_AUTH}"], env: { STUDY_MANAGER_AUTH: auth } };

if (flag("--print")) {
  console.log(`Token made (${scope === "write" ? "Read and add" : "Read only"}). Claude Desktop, under "mcpServers":\n` + JSON.stringify({ "study-manager": desktopEntry }, null, 2));
  console.log(`\nClaude Code:\n  claude mcp add --scope user --transport http study-manager ${url} --header "Authorization: ${auth}"`);
  process.exit(0);
}

// Claude Desktop
const desktopConfig = process.platform === "darwin" ? path.join(os.homedir(), "Library/Application Support/Claude/claude_desktop_config.json")
  : process.platform === "win32" ? path.join(process.env.APPDATA || "", "Claude/claude_desktop_config.json")
  : path.join(os.homedir(), ".config/Claude/claude_desktop_config.json");
if (fs.existsSync(path.dirname(desktopConfig))) {
  let cfg = {};
  if (fs.existsSync(desktopConfig)) {
    try { cfg = JSON.parse(fs.readFileSync(desktopConfig, "utf8")); } catch { console.error(`Couldn't read ${desktopConfig}; fix or remove it, then run this again.`); process.exit(1); }
    fs.copyFileSync(desktopConfig, desktopConfig + ".bak");
  }
  cfg.mcpServers ||= {};
  const ours = /\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+\/mcp\b/;
  const replaced = Object.keys(cfg.mcpServers).filter(k => k === "study-manager" || JSON.stringify(cfg.mcpServers[k]).match(ours));
  for (const k of replaced) delete cfg.mcpServers[k];
  cfg.mcpServers["study-manager"] = desktopEntry;
  fs.writeFileSync(desktopConfig, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  console.log(`Claude Desktop: added "study-manager"${replaced.filter(k => k !== "study-manager").length ? ` (replacing ${replaced.filter(k => k !== "study-manager").map(k => `"${k}"`).join(", ")})` : ""}. Quit and reopen Claude Desktop.`);
} else console.log("Claude Desktop isn't installed here; skipped.");

// Claude Code
try {
  try { execFileSync("claude", ["mcp", "remove", "--scope", "user", "study-manager"], { stdio: "ignore" }); } catch {}
  execFileSync("claude", ["mcp", "add", "--scope", "user", "--transport", "http", "study-manager", url, "--header", `Authorization: ${auth}`], { stdio: "ignore" });
  console.log("Claude Code: added \"study-manager\" for all your projects. Start a new session to use it.");
} catch (e) {
  console.log(e?.code === "ENOENT" ? "Claude Code (the `claude` command) isn't installed here; skipped." : "Claude Code: couldn't add it. Run with --print and add it by hand.");
}
console.log(`\nKeep Study Manager running (npm start) while you use it. The token is under Account → AI apps; revoke it there to disconnect.`);
