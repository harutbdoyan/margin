// Timetable import evaluation: sends each case through the real app (the same prompt, the /api/claude proxy,
// the JSON repair pass and the app's cleaning) and scores what comes back against the expected timetable.
//
//   ANTHROPIC_API_KEY=sk-ant-... npm run eval:timetable                  # the default model for this task
//   ANTHROPIC_API_KEY=sk-ant-... npm run eval:timetable -- --model claude-sonnet-5-5 --effort medium
//   npm run eval:timetable -- --mock                                     # no key, no cost: checks the harness
//   options: --only id1,id2   --min-f1 0.9 (exit 1 below it)   --out file.json
//
// It runs its own server on a throwaway data folder and a free port, so it never touches ./data.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { scoreCase, summarize } from "./score.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "..");
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf("--" + name); return i < 0 ? dflt : args[i + 1]; };
const MOCK = args.includes("--mock");
const MODEL = opt("model", ""), EFFORT = opt("effort", ""), MIN_F1 = Number(opt("min-f1", 0));
const ONLY = opt("only", "") ? opt("only").split(",") : null;
const OUT = opt("out", "");

// ---------- The app's own prompt and cleaning (public/personal.js), so the evaluation can't drift from it ----------
function loadPersonal() {
  const stub = { textContent: "", append() {} };
  const ctx = { window: {}, document: { createElement: () => ({ ...stub }), head: stub }, console };
  vm.runInNewContext(fs.readFileSync(path.join(root, "public", "personal.js"), "utf8"), ctx);
  return ctx.window.lsPersonal;
}
const personal = loadPersonal();

const cases = JSON.parse(fs.readFileSync(path.join(here, "cases.json"), "utf8")).filter(c => !ONLY || ONLY.includes(c.id));
if (!cases.length) { console.error("No cases match --only."); process.exit(2); }
if (!MOCK && !process.env.ANTHROPIC_API_KEY) {
  console.error("Set ANTHROPIC_API_KEY to run against the real model, or pass --mock to check the harness without one.");
  process.exit(2);
}

const freePort = () => new Promise(res => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });

// --mock: a stand-in for the Anthropic API that answers with each case's expected timetable (it should score 100%)
let current = null;
function startOracle() {
  return new Promise((res, rej) => {
    const srv = http.createServer((req, rq) => {
      req.resume(); req.on("end", () => {
        const exp = current.expected, keys = {};
        exp.courses.forEach((n, i) => { keys[n] = "c" + i; });
        const answer = JSON.stringify({
          courses: Object.fromEntries(exp.courses.map(n => [keys[n], { name: n }])),
          slots: exp.slots.map(s => ({ c: keys[s.course], day: s.day, s: s.s, e: s.e, room: s.room, what: s.what[0], ...(s.notWeekly ? { only: "Every 2 weeks" } : {}) }))
        });
        const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
        const msg = { id: "m", type: "message", role: "assistant", model: "mock", content: [], stop_reason: null, stop_sequence: null, usage };
        rq.writeHead(200, { "content-type": "text/event-stream" });
        const ev = (t, d) => rq.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
        ev("message_start", { message: msg });
        ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: answer } });
        ev("content_block_stop", { index: 0 });
        ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 0 } });
        ev("message_stop", {}); rq.end();
      });
    });
    srv.once("error", rej);
    srv.listen(0, "127.0.0.1", () => res({ server: srv, port: srv.address().port }));
  });
}

async function startServer(baseEnv) {
  const retryUntil = Date.now() + 10000;
  for (;;) {
    const port = await freePort();
    const server = spawn(process.execPath, ["--no-warnings", "server/index.js"], {
      cwd: root,
      env: { ...baseEnv, PORT: String(port), HOST: "127.0.0.1" },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let log = "";
    const ready = await new Promise(resolve => {
      let settled = false;
      const done = result => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        server.stdout.off("data", onData);
        server.stderr.off("data", onData);
        server.off("exit", onExit);
        server.off("error", onErr);
        resolve(result);
      };
      const timer = setTimeout(() => done({ ok: false, reason: "timeout" }), 15000);
      const onData = d => { log += d; if (log.includes("is running at")) done({ ok: true }); };
      const onExit = code => done({ ok: false, reason: "exit", code });
      const onErr = err => { log += String(err); done({ ok: false, reason: "error" }); };
      server.stdout.on("data", onData);
      server.stderr.on("data", onData);
      server.once("exit", onExit);
      server.once("error", onErr);
    });
    if (ready.ok) {
      server.stdout.resume();
      server.stderr.resume();
      return { server, port, base: `http://127.0.0.1:${port}` };
    }
    server.kill();
    const transient = ready.reason === "exit" && (log.includes("is missing. Run `npm run build`") || log.includes("EADDRINUSE"));
    if (!transient || Date.now() >= retryUntil) throw new Error("The server didn't start:\n" + log);
    await new Promise(r => setTimeout(r, 150));
  }
}

async function main() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "sm-eval-"));
  let server = null, oracle = null;
  const stop = () => { server?.kill(); oracle?.close(); fs.rmSync(data, { recursive: true, force: true }); };
  try {
    const env = { ...process.env, DATA_DIR: data, OPEN_BROWSER: "0", ALLOWED_EMAILS: "", ALLOWED_HOSTS: "", TRUST_PROXY: "", APP_SECRET: "" };
    if (MOCK) {
      const o = await startOracle(); oracle = o.server;
      Object.assign(env, { ANTHROPIC_API_KEY: "sk-ant-mock-not-a-real-key-000000", ANTHROPIC_BASE_URL: `http://127.0.0.1:${o.port}` });
    }
    const started = await startServer(env);
    server = started.server;
    const base = started.base;

    // The first account on a fresh install gets the server's ANTHROPIC_API_KEY
    const headers = { "Content-Type": "application/json", Origin: base };
    const su = await fetch(base + "/api/auth/signup", { method: "POST", headers, body: JSON.stringify({ email: "eval@example.test", password: "eval-" + Math.random().toString(36).slice(2) + "-pw" }) });
    if (!su.ok) throw new Error("Sign-up failed: " + await su.text());
    const cookie = su.headers.get("set-cookie").split(";")[0];
    const me = await (await fetch(base + "/api/me", { headers: { cookie } })).json();
    const H = { ...headers, cookie, "X-CSRF-Token": me.csrf };
    if (MODEL || EFFORT) {
      const r = await fetch(base + "/api/models", { method: "PUT", headers: H, body: JSON.stringify({ tasks: { scheduleImport: { provider: "anthropic", ...(MODEL ? { model: MODEL } : { model: "claude-opus-5-5" }), ...(EFFORT ? { effort: EFFORT } : {}) } } }) });
      if (!r.ok) throw new Error("Couldn't set the model: " + await r.text());
      // the server quietly ignores a model or effort it doesn't accept: check it took, rather than evaluate the wrong model
      const cur = (await (await fetch(base + "/api/models", { headers: H })).json()).tasks.find(t => t.task === "scheduleImport").current;
      if ((MODEL && cur.model !== MODEL) || (EFFORT && cur.effort !== EFFORT))
        throw new Error(`The app didn't accept --model ${JSON.stringify(MODEL)}${EFFORT ? ` --effort ${JSON.stringify(EFFORT)}` : ""} (it would use ${cur.model}, ${cur.effort}). Use a Claude model id from server/models.js, e.g. claude-haiku-5-5, and an effort from: low, medium, high, xhigh, max.`);
    }

    const results = [];
    for (const c of cases) {
      current = c;
      // Built exactly as public/personal.js does for pasted text and uploaded images
      const text = c.text ? "[pasted text]\n" + c.text + "\n" : "";
      const prompt = personal.prompt("schedule") + (text ? "\n\nTEXT OF THE FILES:\n\"\"\"\n" + text + "\n\"\"\"" : "");
      const images = c.image ? [{ media_type: "image/png", data: fs.readFileSync(path.join(here, c.image)).toString("base64") }] : undefined;
      const t0 = Date.now();
      let done = null, error = null;
      try {
        const r = await fetch(base + "/api/claude", { method: "POST", headers: H, body: JSON.stringify({ json: true, task: "scheduleImport", prompt, ...(images ? { images } : {}) }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || "HTTP " + r.status);
        for (const block of (await r.text()).split("\n\n")) {
          if (!block.startsWith("data: ")) continue;
          const ev = JSON.parse(block.slice(6));
          if (ev.type === "done") done = ev;
          if (ev.type === "error") throw new Error(ev.message);
        }
        if (!done) throw new Error("No answer.");
        if (done.json == null) throw new Error("The answer wasn't valid JSON, even after the repair pass.");
      } catch (e) { error = e.message; }
      const cleaned = done && done.json != null ? personal.clean("schedule", done.json) : { courses: {}, slots: [] };
      const score = scoreCase(c.expected, cleaned);
      results.push({ id: c.id, about: c.about, hard: !!c.hard, model: done?.model || "", ms: Date.now() - t0, cost: done?.cost || 0, error, score });
      const pct = x => x == null ? "  -  " : String(Math.round(x * 100)).padStart(3) + "%";
      console.log(`${(c.id + (c.hard ? " *" : "")).padEnd(18)} F1 ${pct(score.f1)}  rooms ${pct(score.room)}  types ${pct(score.what)}  ${score.counts.found}/${score.counts.expected} slots` +
        (score.counts.got > score.counts.found ? `, ${score.counts.got - score.counts.found} extra` : "") + (error ? `  ERROR: ${error}` : ""));
      for (const line of [...score.missed.map(m => "missed  " + m), ...score.extra.map(m => "extra   " + m), ...score.wrongRoom.map(m => "room    " + m),
        ...score.wrongType.map(m => "type    " + m), ...score.invented.map(m => "invented course " + m), ...(score.notWeekly === false ? ["not marked as every-other-week"] : [])]) console.log("    " + line);
    }

    const total = summarize(results);
    const pct = x => x == null ? "-" : (x * 100).toFixed(1) + "%";
    console.log(`\n${total.cases} cases, ${total.perfect} perfect · slot F1 ${pct(total.f1)} (precision ${pct(total.precision)}, recall ${pct(total.recall)})` +
      ` · rooms ${pct(total.room)} · types ${pct(total.what)} · every-other-week ${pct(total.notWeekly)} · invented courses ${total.invented} · errors ${total.errors}` +
      ` · $${total.costUSD.toFixed(3)} · ${total.seconds.toFixed(0)} s` + (MOCK ? " · mock" : ` · ${results.find(r => r.model)?.model || ""}`));

    if (total.hard) for (const [name, t] of [["standard", total.standard], ["hard", total.hard]])
      console.log(`  ${name.padEnd(8)} ${t.cases} cases, ${t.perfect} perfect · slot F1 ${pct(t.f1)} · rooms ${pct(t.room)} · types ${pct(t.what)}`);

    const report = { at: new Date().toISOString(), mock: MOCK, model: results.find(r => r.model)?.model || MODEL || "default", effort: EFFORT || "default", total, results };
    const out = OUT || (MOCK ? "" : path.join(here, "results", `${report.at.slice(0, 16).replace(/[:T]/g, "-")}-${report.model}${EFFORT ? "-" + EFFORT : ""}.json`));
    if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n"); console.log("Report: " + path.relative(process.cwd(), out)); }
    if (MIN_F1 && total.f1 < MIN_F1) { console.error(`Slot F1 ${pct(total.f1)} is below --min-f1 ${MIN_F1}.`); process.exitCode = 1; }
    return report;
  } finally { stop(); }
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
