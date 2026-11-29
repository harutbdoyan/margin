// Connect Claude on this computer to your Study Manager, the way the claude-plugin/ expects:
//   npm run connect:claude -- you@example.com           write a "Read and add" token to ~/.config/study-manager/token
//   npm run connect:claude -- you@example.com --read    the same with a read-only token
//   npm run connect:claude -- you@example.com --new     make a new token even if the file holds a working one
//   npm run connect:claude -- --check                   find out why Claude can't connect (changes nothing)
//   add --claude-code to also register the server in Claude Code (all projects), reading the same file
//
// The token goes only into ~/.config/study-manager/token (folder 700, file 600, the raw smt_ value, no "Bearer", no
// newline). The plugin's .mcp.json and the Claude Code entry read it when they start, so it's never written into a
// config. Any older entry for this server in claude_desktop_config.json is removed (kept as .bak): with the plugin
// installed it would define "study-manager" twice. The token itself is never printed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { db } from "../server/db.js";
import { createToken, readToken, normEmail } from "../server/auth.js";

const args = process.argv.slice(2);
const flag = f => args.includes(f);
const port = process.env.PORT || 5178;
const url = `http://localhost:${port}/mcp`;
const tokenDir = path.join(os.homedir(), ".config/study-manager"), tokenFile = path.join(tokenDir, "token");
const desktopConfig = process.platform === "darwin" ? path.join(os.homedir(), "Library/Application Support/Claude/claude_desktop_config.json")
  : process.platform === "win32" ? path.join(process.env.APPDATA || "", "Claude/claude_desktop_config.json")
  : path.join(os.homedir(), ".config/Claude/claude_desktop_config.json");
const bridge = `exec npx -y mcp-remote ${url} --header "Authorization:Bearer $(cat "$HOME/.config/study-manager/token")"`;
const ours = (k, v) => k === "study-manager" || k === "my-server" && /mcp-remote/.test(JSON.stringify(v)) || /\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+\/mcp\b/.test(JSON.stringify(v));
const readDesktop = () => { try { return JSON.parse(fs.readFileSync(desktopConfig, "utf8")); } catch { return null; } };
const tokenInFile = () => { try { return fs.readFileSync(tokenFile, "utf8"); } catch { return null; } };

if (flag("--check")) await check();
else connect();

function connect() {
  const users = db.prepare("SELECT id, email FROM users ORDER BY created").all();
  const email = normEmail(args.find(a => !a.startsWith("--")) || (users.length === 1 ? users[0].email : ""));
  const user = users.find(u => u.email === email);
  if (!user) { console.error("Usage: npm run connect:claude -- you@example.com [--read] [--new] [--claude-code]\n       npm run connect:claude -- --check" + (email ? `\nThere's no account for ${email}.` : "")); process.exit(1); }

  // 1. the token file: keep a working token of this account, else make one
  const old = readToken(tokenInFile()?.trim());
  if (old && old.userId === user.id && !flag("--new") && !flag("--read")) console.log(`Token file: keeps the working token "${old.tokenName}" (${old.scope === "write" ? "Read and add" : "Read only"}). Pass --new for a new one.`);
  else {
    const t = createToken(user.id, "Claude on this computer (connect:claude)", flag("--read") ? "read" : "write");
    fs.mkdirSync(tokenDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(tokenFile, t.token, { mode: 0o600 });
    fs.chmodSync(tokenFile, 0o600);
    console.log(`Token file: wrote a new ${t.scope === "write" ? "Read and add" : "Read only"} token to ~/.config/study-manager/token.${old ? " Revoke the old one under Account → AI apps." : ""}`);
  }

  // 2. no second definition in Claude Desktop's own config
  const cfg = readDesktop();
  const dupes = cfg?.mcpServers ? Object.keys(cfg.mcpServers).filter(k => ours(k, cfg.mcpServers[k])) : [];
  if (dupes.length) {
    fs.copyFileSync(desktopConfig, desktopConfig + ".bak");
    for (const k of dupes) delete cfg.mcpServers[k];
    fs.writeFileSync(desktopConfig, JSON.stringify(cfg, null, 2));
    console.log(`Claude Desktop: removed ${dupes.map(k => `"${k}"`).join(", ")} from claude_desktop_config.json (old file kept as .bak), so the plugin is the only definition.`);
  }

  // 3. optionally Claude Code, reading the same file
  if (flag("--claude-code")) {
    try {
      try { execFileSync("claude", ["mcp", "remove", "--scope", "user", "study-manager"], { stdio: "ignore" }); } catch {}
      execFileSync("claude", ["mcp", "add", "--scope", "user", "study-manager", "--", "sh", "-c", bridge], { stdio: "ignore" });
      console.log("Claude Code: added \"study-manager\" for all projects (reads the token file). Start a new session.");
    } catch (e) { console.log(e?.code === "ENOENT" ? "Claude Code (the `claude` command) isn't installed; skipped." : "Claude Code: couldn't add the server."); }
  }

  console.log(`\nNext: install the plugin (npm run package:plugin, then open study-manager.plugin with the Claude desktop app),
keep Study Manager running, and restart Claude (Cmd+Q, then reopen). If it doesn't connect: npm run connect:claude -- --check`);
}

async function check() {
  let bad = 0;
  const ok = m => console.log("✓ " + m), no = m => { bad++; console.log("✗ " + m); };
  const raw = tokenInFile();
  if (raw == null) no("~/.config/study-manager/token doesn't exist. Run npm run connect:claude -- you@example.com");
  else {
    const mode = fs.statSync(tokenFile).mode & 0o777;
    mode & 0o077 ? no(`The token file can be read by others (mode ${mode.toString(8)}). Run: chmod 600 ~/.config/study-manager/token`) : ok("Token file exists and only you can read it");
    if (/^Bearer\s/i.test(raw)) no('The token file starts with "Bearer". Keep only the smt_ value; the plugin adds "Bearer".');
    if (/\s$/.test(raw)) no("The token file ends with a newline or space. Write it with printf '%s', not echo.");
    const who = readToken(raw.trim().replace(/^Bearer\s+/i, ""));
    who ? ok(`The token works: "${who.tokenName}" for ${who.email}, ${who.scope === "write" ? "Read and add" : "Read only"}`)
      : no("The token isn't valid (revoked, from another account database, or mistyped; a password change revokes all tokens). Run npm run connect:claude -- you@example.com --new");
  }
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}", signal: AbortSignal.timeout(3000) });
    r.status === 401 ? ok(`Study Manager is running at ${url}`) : no(`${url} answered ${r.status}; is something else using port ${port}?`);
  } catch { no(`Study Manager isn't running at ${url}. Start it with npm start (and keep it running while you use Claude).`); }
  const cfg = readDesktop();
  const dupes = cfg?.mcpServers ? Object.keys(cfg.mcpServers).filter(k => ours(k, cfg.mcpServers[k])) : [];
  dupes.length ? no(`claude_desktop_config.json also defines ${dupes.map(k => `"${k}"`).join(", ")}; with the plugin that's a second definition. Remove it (connect:claude does) and restart Claude.`)
    : ok("No second definition in claude_desktop_config.json");
  if (fs.existsSync(path.join(os.homedir(), ".mcp-auth"))) console.log("• ~/.mcp-auth exists: left over from mcp-remote trying OAuth after a bad token. It's safe to delete: rm -rf ~/.mcp-auth");
  try { execFileSync("npx", ["--version"], { stdio: "ignore" }); ok("npx is available (the plugin runs mcp-remote with it)"); } catch { no("npx isn't on the PATH; install Node.js 22 or newer."); }
  console.log(bad ? `\n${bad} problem${bad > 1 ? "s" : ""} found. After fixing, restart Claude (Cmd+Q, then reopen).` : "\nEverything looks right. If Claude still can't connect, restart it (Cmd+Q, then reopen).");
  process.exit(bad ? 1 : 0);
}
