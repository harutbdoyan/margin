// Create an account, or reset its password:  npm run user:add -- you@example.com
import readline from "node:readline";
import { Writable } from "node:stream";
import { db } from "../server/db.js";
import { createUser, setPassword, normEmail, validEmail, MIN_PASSWORD } from "../server/auth.js";

const email = normEmail(process.argv[2]);
if (!validEmail(email)) { console.error("Usage: npm run user:add -- you@example.com"); process.exit(1); }

// read the password without echoing it
const muted = new Writable({ write(chunk, enc, cb) { cb(); } });
const ask = q => new Promise(res => { process.stdout.write(q); const rl = readline.createInterface({ input: process.stdin, output: muted, terminal: true }); rl.question("", a => { rl.close(); process.stdout.write("\n"); res(a); }); });

const pw = process.env.NEW_PASSWORD || await ask(`Password for ${email} (at least ${MIN_PASSWORD} characters): `);
if (!process.env.NEW_PASSWORD && pw !== await ask("Repeat it: ")) { console.error("The passwords don't match."); process.exit(1); }
try {
  const u = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (u) { await setPassword(u.id, pw); console.log(`Password reset for ${email}.`); }
  else { await createUser(email, pw); console.log(`Account created for ${email}. Sign in at http://localhost:${process.env.PORT || 5178}`); }
} catch (e) { console.error(e.message); process.exit(1); }
