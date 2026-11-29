// Checks claude-plugin/ before it's packaged or merged (npm run check:plugin, also run in CI):
// - every skills/*/SKILL.md has frontmatter with a name matching its folder and a description, and the
//   description has no < or > (Claude refuses to install it: "description cannot contain XML tags")
// - plugin.json and .mcp.json are valid JSON with the fields Claude needs
// - no access token (smt_...) is written into any plugin file: the token belongs in ~/.config/study-manager/token
import fs from "node:fs";
import path from "node:path";

const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "claude-plugin");
const problems = [];
const rel = f => path.relative(path.join(root, ".."), f);
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

// tiny YAML frontmatter reader: top-level `key: value` lines, values plain or double-quoted (with \" and \n escapes)
function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith('"') && v.endsWith('"')) { try { v = JSON.parse(v); } catch { v = v.slice(1, -1); } }
    else if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1).replace(/''/g, "'");
    out[kv[1]] = v;
  }
  return out;
}

const json = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { problems.push(`${rel(f)}: not valid JSON (${e.message})`); return null; } };
const manifest = json(path.join(root, ".claude-plugin/plugin.json"));
if (manifest && (!manifest.name || !/^\d+\.\d+\.\d+$/.test(manifest.version || ""))) problems.push("plugin.json: needs a name and a version like 1.2.3");
const mcp = json(path.join(root, ".mcp.json"));
if (mcp && !mcp.mcpServers?.["study-manager"]) problems.push(".mcp.json: no \"study-manager\" server");

const skills = path.join(root, "skills");
for (const dir of fs.existsSync(skills) ? fs.readdirSync(skills) : []) {
  const f = path.join(skills, dir, "SKILL.md");
  if (!fs.existsSync(f)) { problems.push(`skills/${dir}: no SKILL.md`); continue; }
  const fm = frontmatter(fs.readFileSync(f, "utf8"));
  if (!fm) { problems.push(`${rel(f)}: no frontmatter`); continue; }
  if (fm.name !== dir) problems.push(`${rel(f)}: name "${fm.name}" should match its folder "${dir}"`);
  if (!fm.description) problems.push(`${rel(f)}: no description`);
  else {
    if (/[<>]/.test(fm.description)) problems.push(`${rel(f)}: description contains < or > ("${fm.description.match(/.{0,20}[<>].{0,20}/)[0]}"); Claude refuses XML tags in descriptions. Write "COURSE" or "the course" instead.`);
    if (fm.description.length > 1024) problems.push(`${rel(f)}: description is ${fm.description.length} characters (at most 1024)`);
  }
}

for (const f of walk(root)) {
  if (/smt_[A-Za-z0-9_-]{40,}/.test(fs.readFileSync(f, "utf8"))) problems.push(`${rel(f)}: contains an access token. Keep it in ~/.config/study-manager/token instead.`);
}

if (problems.length) { console.error("claude-plugin has problems:\n- " + problems.join("\n- ")); process.exit(1); }
console.log(`claude-plugin OK (${fs.readdirSync(skills).length} skills).`);
