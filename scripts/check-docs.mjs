// Checks that README.md, CLAUDE.md, .env.example and package.json agree with the code.
// Run: npm run check:docs
// As a Claude Code Stop hook (.claude/settings.json) it exits 2 on a mismatch, which sends
// the errors back to Claude so it fixes them before finishing its reply.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const DOCS = ["README.md", "CLAUDE.md"];
const docs = Object.fromEntries(DOCS.map(f => [f, read(f)]));
const pkg = JSON.parse(read("package.json"));
const envExample = read(".env.example");
const errors = [];

// Code files whose process.env reads are user-facing settings (tests set their own).
const codeFiles = dir => fs.readdirSync(path.join(root, dir)).filter(f => /\.m?js$/.test(f)).map(f => `${dir}/${f}`);
const code = ["server", "scripts"].flatMap(codeFiles).filter(f => f !== "scripts/check-docs.mjs").map(read).join("\n");

// 1. Every `npm run X` / `npm X` in the docs exists in package.json.
const builtin = new Set(["install", "ci", "start", "test"]);
for (const [file, text] of Object.entries(docs)) {
  for (const [, name] of text.matchAll(/\bnpm run ([\w:-]+)/g))
    if (!pkg.scripts[name]) errors.push(`${file} mentions "npm run ${name}", but package.json has no "${name}" script.`);
  for (const [, name] of text.matchAll(/\bnpm (start|test)\b/g))
    if (!pkg.scripts[name]) errors.push(`${file} mentions "npm ${name}", but package.json has no "${name}" script.`);
}
for (const name of Object.keys(pkg.scripts))
  if (!builtin.has(name) && !docs["CLAUDE.md"].includes(`npm run ${name}`))
    errors.push(`package.json script "${name}" is not listed in CLAUDE.md's Commands section.`);

// 2. Settings: what the code reads vs. what .env.example and the docs list.
const INTERNAL = new Set(["BUILD_OUT", "NEW_PASSWORD", "LOGIN_RATE_LIMIT"]); // test and script knobs, not user settings
const used = new Set([...code.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)].map(m => m[1]));
const listed = new Set([...envExample.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map(m => m[1]));
const allDocs = Object.values(docs).join("\n");
for (const v of used)
  if (!INTERNAL.has(v) && !listed.has(v) && !allDocs.includes(v))
    errors.push(`The code reads ${v}, but it is not in .env.example, README.md or CLAUDE.md.`);
for (const v of listed)
  if (!used.has(v)) errors.push(`.env.example lists ${v}, but no code in server/ or scripts/ reads it.`);

// 3. The Node version in package.json "engines" appears in both docs.
const nodeVersion = (pkg.engines?.node || "").replace(/[^\d.]/g, "");
if (nodeVersion) for (const [file, text] of Object.entries(docs))
  if (!text.includes(nodeVersion)) errors.push(`package.json requires Node ${nodeVersion}, but ${file} does not mention that version.`);

// 4. Every repo path in `backticks` in the docs exists (generated / gitignored paths are skipped).
const ignored = p => { try { execFileSync("git", ["check-ignore", "-q", p], { cwd: root }); return true; } catch { return false; } };
for (const [file, text] of Object.entries(docs)) {
  for (let [, p] of text.matchAll(/`((?:\.\/)?[\w.-]+(?:\/[\w.-]+)+\/?)`/g)) {
    p = p.replace(/^\.\//, "");
    if (/^(node_modules|data)(\/|$)/.test(p) || p.includes("..")) continue;
    // Only things that look like repo paths: under an existing top-level folder, or ending in a file extension.
    if (!fs.existsSync(path.join(root, p.split("/")[0])) && !/\.\w+$/.test(p)) continue;
    if (!fs.existsSync(path.join(root, p)) && !ignored(p)) errors.push(`${file} mentions \`${p}\`, but that path does not exist.`);
  }
}

if (!errors.length) { console.log("Docs check passed."); process.exit(0); }

// When run as a Stop hook, stdin carries JSON; stop_hook_active means Claude is already
// fixing an earlier failure, so report without blocking again to avoid an endless loop.
let hook = {};
if (!process.stdin.isTTY) { try { hook = JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch {} }
console.error("Docs are out of sync with the code:\n" + errors.map(e => `- ${e}`).join("\n") +
  "\nFix the docs (README.md, CLAUDE.md, .env.example) or the code so they agree.");
process.exit(hook.stop_hook_active ? 1 : 2);
