// Quiz evaluation: writes a quiz for each case through the real app (the quiz prompt from the study workspace,
// the /api/claude proxy and the server's profession card), then scores it: mechanical checks in code, and a
// per-question checklist answered by a grader model (Claude Opus 5.5, fixed, called directly with your key).
//
//   ANTHROPIC_API_KEY=sk-ant-... npm run eval:quiz                      # with the profession card (as the app runs)
//   ANTHROPIC_API_KEY=sk-ant-... npm run eval:quiz -- --no-card         # without it, for comparison
//   options: --model claude-sonnet-5-5 --effort medium --only eigen,folgen --out file.json --label text
//   npm run eval:quiz -- --mock                                         # no key, no cost: checks the harness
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
import { judgePrompt, JUDGE_SYSTEM, scoreQuiz, summarize } from "./score.mjs";
import { costUSD } from "../../server/models.js";
import { legacyScript } from "../../scripts/legacy-source.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "..");
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf("--" + name); return i < 0 ? dflt : args[i + 1]; };
const MOCK = args.includes("--mock"), NO_CARD = args.includes("--no-card");
const MODEL = opt("model", ""), EFFORT = opt("effort", ""), OUT = opt("out", ""), LABEL = opt("label", "");
const ONLY = opt("only", "") ? opt("only").split(",") : null;
const JUDGE_MODEL = "claude-opus-5-5";

// ---------- The study workspace's own quiz prompt, taken from its source (legacy/src/13-materials-quiz.js) ----------
const legacy = legacyScript(root);
const qpExpr = legacy.match(/const qp = ("You are writing a quiz[\s\S]*?textBlock\("TEXT"\));/);
const mathConst = legacy.match(/const MATH = ("[^\n]*");/);
if (!qpExpr || !mathConst) { console.error("Couldn't find the quiz prompt in legacy/src."); process.exit(2); }
const KIND_NOUN = { lecture: "lecture notes", slides: "slides", exercise: "exercise sheet" };
function quizPrompt(c, text) {
  const it = c.item;
  // the same shape bookLine() gives in the workspace: lecture notes "Title" (lecture of the course "Course") by Author
  const bookLine = () => `${KIND_NOUN[it.kind] || ""} "${it.title}" (the course "${it.course}") by ${it.author}`;
  const ctx = { bookLine, gb: {}, scopeDesc: "the whole " + (it.kind === "slides" ? "slide deck" : it.kind === "exercise" ? "exercise sheet" : "lecture notes"),
    extra: "", srcSentence: "", shortened: false, text, textBlock: label => label + ":\n\"\"\"" + text + "\n\"\"\"" };
  vm.runInNewContext("MATH = " + mathConst[1] + "; qp = " + qpExpr[1] + ";", ctx);
  return ctx.qp;
}
const materialOf = c => c.pages.map((p, i) => `[page ${i + 1}]\n${p}`).join("\n\n");

const cases = JSON.parse(fs.readFileSync(path.join(here, "cases.json"), "utf8")).filter(c => !ONLY || ONLY.includes(c.id));
if (!cases.length) { console.error("No cases match --only."); process.exit(2); }
if (!MOCK && !process.env.ANTHROPIC_API_KEY) { console.error("Set ANTHROPIC_API_KEY, or pass --mock to check the harness without one."); process.exit(2); }

const freePort = () => new Promise(res => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });

// --mock: a stand-in for the Anthropic API that returns a well-formed quiz, and a grader that passes everything
function mockQuiz(c) {
  return { title: "Quiz: " + c.item.title, questions: c.topics.slice(0, 10).map((t, i) => ({
    question: `Which statement about ${t} is right?`, options: ["first", "second", "third", "fourth"].map(o => `${o} statement about ${t}`), answer: i % 4, explanation: `See p. ${1 + (i % c.pages.length)}.` })) };
}
let current = null;
function startMock() {
  return new Promise((res, rej) => {
    const srv = http.createServer((req, rq) => {
      req.resume(); req.on("end", () => {
        const text = JSON.stringify(mockQuiz(current));
        const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
        rq.writeHead(200, { "content-type": "text/event-stream" });
        const ev = (t, d) => rq.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
        ev("message_start", { message: { id: "m", type: "message", role: "assistant", model: "mock", content: [], stop_reason: null, stop_sequence: null, usage } });
        ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        ev("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
        ev("content_block_stop", { index: 0 }); ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 0 } }); ev("message_stop", {}); rq.end();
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

async function judge(c, quiz) {
  if (MOCK) return { verdict: { questions: quiz.questions.map((_, i) => ({ i, correct_key: true, single_answer: true, grounded: true, understanding: true, plausible_distractors: 3, explanation_ok: true })), topics_covered: c.topics }, cost: 0 };
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2 });
  const msg = await client.messages.create({ model: JUDGE_MODEL, max_tokens: 16000, thinking: { type: "adaptive" }, output_config: { effort: "high" },
    system: JUDGE_SYSTEM, messages: [{ role: "user", content: judgePrompt(materialOf(c), c.topics, quiz) }] });
  const text = msg.content.filter(b => b.type === "text").map(b => b.text).join("");
  const verdict = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  return { verdict, cost: costUSD(JUDGE_MODEL, msg.usage) };
}

async function main() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "sm-quiz-eval-"));
  let server = null, mock = null;
  const stop = () => { server?.kill(); mock?.close(); fs.rmSync(data, { recursive: true, force: true }); };
  try {
    const env = { ...process.env, DATA_DIR: data, OPEN_BROWSER: "0", PROMPT_CARDS: NO_CARD ? "off" : "", ALLOWED_EMAILS: "", ALLOWED_HOSTS: "", TRUST_PROXY: "", APP_SECRET: "" };
    if (MOCK) { const m = await startMock(); mock = m.server; Object.assign(env, { ANTHROPIC_API_KEY: "sk-ant-mock-not-a-real-key-000000", ANTHROPIC_BASE_URL: `http://127.0.0.1:${m.port}` }); }
    const started = await startServer(env);
    server = started.server;
    const base = started.base;
    const headers = { "Content-Type": "application/json", Origin: base };
    const su = await fetch(base + "/api/auth/signup", { method: "POST", headers, body: JSON.stringify({ email: "eval@example.test", password: "eval-" + Math.random().toString(36).slice(2) + "-pw" }) });
    if (!su.ok) throw new Error("Sign-up failed: " + await su.text());
    const cookie = su.headers.get("set-cookie").split(";")[0];
    const me = await (await fetch(base + "/api/me", { headers: { cookie } })).json();
    const H = { ...headers, cookie, "X-CSRF-Token": me.csrf };
    if (MODEL || EFFORT) {
      await fetch(base + "/api/models", { method: "PUT", headers: H, body: JSON.stringify({ tasks: { quiz: { provider: "anthropic", model: MODEL || "claude-opus-5-5", ...(EFFORT ? { effort: EFFORT } : {}) } } }) });
      const cur = (await (await fetch(base + "/api/models", { headers: H })).json()).tasks.find(t => t.task === "quiz").current;
      if ((MODEL && cur.model !== MODEL) || (EFFORT && cur.effort !== EFFORT)) throw new Error(`The app didn't accept --model ${JSON.stringify(MODEL)} --effort ${JSON.stringify(EFFORT)}.`);
    }

    // all cases at once: each quiz takes a while, and the grader runs as soon as its quiz is ready
    const pct = x => x == null ? "  - " : String(Math.round(x * 100)).padStart(3) + "%";
    // (one at a time with --mock, where the stand-in answers for the current case)
    const runAll = async f => MOCK ? cases.reduce(async (acc, c) => [...await acc, await f(c)], Promise.resolve([])) : Promise.all(cases.map(f));
    const results = await runAll(async c => {
      const t0 = Date.now();
      try {
        if (MOCK) current = c;
        const r = await fetch(base + "/api/claude", { method: "POST", headers: H, body: JSON.stringify({ json: true, task: "quiz", prompt: quizPrompt(c, materialOf(c)) }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || "HTTP " + r.status);
        let done = null;
        for (const block of (await r.text()).split("\n\n")) {
          if (!block.startsWith("data: ")) continue;
          const ev = JSON.parse(block.slice(6));
          if (ev.type === "done") done = ev;
          if (ev.type === "error") throw new Error(ev.message);
        }
        if (!done || done.json == null) throw new Error("No usable quiz came back.");
        const quiz = done.json;
        const { verdict, cost: judgeCost } = await judge(c, quiz);
        return { id: c.id, model: done.model, ms: Date.now() - t0, cost: done.cost || 0, judgeCost, quiz, verdict, score: scoreQuiz(quiz, verdict, c.topics) };
      } catch (e) { return { id: c.id, error: e.message || String(e), ms: Date.now() - t0 }; }
    });
    if (MOCK) current = null;

    for (const r of results) {
      if (r.error) { console.log(`${r.id.padEnd(14)} ERROR: ${r.error}`); continue; }
      const s = r.score;
      console.log(`${r.id.padEnd(14)} good ${pct(s.good)}  key ${pct(s.correctKey)}  single ${pct(s.singleAnswer)}  grounded ${pct(s.grounded)}  understanding ${pct(s.understanding)}  distractors ${pct(s.distractors)}  coverage ${pct(s.coverage)}  page refs ${pct(s.pageRef)}`);
      for (const p of s.problems) console.log("    " + p);
    }
    const t = summarize(results);
    const model = results.find(r => r.model)?.model || MODEL || "default";
    console.log(`\n${t.cases} quizzes${t.errors ? `, ${t.errors} errors` : ""} · ${NO_CARD ? "no card" : "with card"} · ${MOCK ? "mock" : model}` +
      `\n  good questions ${pct(t.good)} · right key ${pct(t.correctKey)} · single answer ${pct(t.singleAnswer)} · grounded ${pct(t.grounded)} · understanding ${pct(t.understanding)}` +
      `\n  plausible distractors ${pct(t.distractors)} · explanations ${pct(t.explanation)} · page refs ${pct(t.pageRef)} · coverage ${pct(t.coverage)}` +
      `\n  answer longest ${pct(t.lengthGiveaway)} · most-used answer position ${pct(t.maxPositionShare)} · format errors ${t.formatErrors} · banned options ${t.banned}` +
      `\n  quiz cost $${t.costUSD.toFixed(3)} · grading cost $${t.judgeUSD.toFixed(3)}`);
    const report = { at: new Date().toISOString(), mock: MOCK, card: !NO_CARD, model, effort: EFFORT || "default", judge: JUDGE_MODEL, label: LABEL, total: t, results };
    const out = OUT || (MOCK ? "" : path.join(here, "results", `${report.at.slice(0, 16).replace(/[:T]/g, "-")}-${model}-${NO_CARD ? "nocard" : "card"}.json`));
    if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n"); console.log("Report: " + path.relative(process.cwd(), out)); }
    return report;
  } finally { stop(); }
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
