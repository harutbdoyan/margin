// AI proxy. The browser never sees an API key: it posts a prompt and a task name, the server
// picks the model for that task (server/models.js, mapped to the user's provider in
// server/providers.js), adds the key, streams the text back and logs the usage.
import crypto from "node:crypto";
import { safeFetch } from "./netguard.js";
import { cardFor } from "./prompts.js";
import Anthropic from "@anthropic-ai/sdk";
import { db, getPrefs, monthSpend } from "./db.js";
import { costUSD } from "./models.js";
import { PROVIDERS, aiSettings, baseFor, keyFor, providerReady, resolveRoute } from "./providers.js";

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
export const MAX_IMAGES = 20;
const MAX_TOKENS = 32000;
const MAX_TEXT_CHARS = 4 * 1024 * 1024;
const MAX_IMAGE_CHARS = 15 * 1024 * 1024;
const MAX_CONCURRENT_AI = 4;
const OPENAI_OVERALL_MS = 5 * 60e3;
const OPENAI_IDLE_MS = 60e3;
const MAX_SSE_BUF = 2 * 1024 * 1024;
const MAX_REPLY_CHARS = 2 * 1024 * 1024;

const keyHash = key => crypto.createHash("sha256").update(String(key)).digest("hex");
const clients = new Map();
function anthropicFor(key) {
  const h = keyHash(key);
  let c = clients.get(h);
  if (c) {
    clients.delete(h);
    clients.set(h, c);
    return c;
  }
  if (clients.size >= 50) clients.delete(clients.keys().next().value);
  c = new Anthropic({ apiKey: key, maxRetries: 2 });
  clients.set(h, c);
  return c;
}
export function evictAnthropicClient(key) {
  if (key) clients.delete(keyHash(key));
}

function bad(msg) { return Object.assign(new Error(msg), { status: 400 }); }

// -> [{ role, text, images: [{media_type, data}] }]
function buildMessages(body) {
  const { prompt, messages, images } = body || {};
  let msgs;
  if (Array.isArray(messages)) {
    if (!messages.length) throw bad("There was nothing to send to the AI.");
    if (messages.length > 60) throw bad("This conversation is too long. Start a new one.");
    msgs = messages.map(m => {
      if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") throw bad("The request was malformed. Reload the page and try again.");
      return { role: m.role, text: m.content, images: [] };
    });
  } else if (typeof prompt === "string" && prompt.length) {
    msgs = [{ role: "user", text: prompt, images: [] }];
  } else throw bad("There was nothing to send to the AI.");
  if (msgs[msgs.length - 1].role !== "user") throw bad("The request was malformed. Reload the page and try again.");
  const totalText = msgs.reduce((n, m) => n + m.text.length, 0);
  if (totalText > MAX_TEXT_CHARS) throw bad("That's too much text to send at once. Try fewer pages.");

  if (images != null) {
    if (!Array.isArray(images)) throw bad("The request was malformed. Reload the page and try again.");
    if (images.length > MAX_IMAGES) throw bad(`The AI can look at up to ${MAX_IMAGES} images at once. Try fewer pages.`);
    msgs[msgs.length - 1].images = images.map(im => {
      if (!im || !IMAGE_TYPES.has(im.media_type) || typeof im.data !== "string" || im.data.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/=]+$/.test(im.data)) throw bad("One of the images couldn't be read. Try another file.");
      return { media_type: im.media_type, data: im.data };
    });
  }
  return msgs;
}

const JSON_SYSTEM = "Reply with a single JSON object only: no prose, no code fences. Use the exact keys the request asks for.";
// The system prompt: the feature's profession card (server/prompts.js), then the JSON rule when JSON is wanted
const systemFor = (task, json) => [cardFor(task), json ? JSON_SYSTEM : ""].filter(Boolean).join("\n\n");

export function parseJsonLoose(text) {
  const t = String(text || "");
  const a = t.indexOf("{"), z = t.lastIndexOf("}");
  if (a < 0 || z <= a) throw new Error("no JSON in reply");
  return JSON.parse(t.slice(a, z + 1));
}

// ---------- Anthropic ----------
async function runAnthropic({ key, route, msgs, json, signal, onText, partial }) {
  const system = systemFor(route.task, json);
  const p = {
    model: route.model,
    max_tokens: MAX_TOKENS,
    thinking: { type: "adaptive" },
    output_config: { effort: route.effort },
    ...(system ? { system } : {}),
    messages: msgs.map(m => ({ role: m.role, content: m.images.length ? [...m.images.map(im => ({ type: "image", source: { type: "base64", ...im } })), { type: "text", text: m.text }] : m.text }))
  };
  // Opus and Sonnet: if a safety classifier declines, the API retries on a suitable fallback model in the same call
  if (route.model !== "claude-haiku-5-5") { p.betas = ["server-side-fallback-2026-07-01"]; p.fallbacks = "default"; }
  const stream = anthropicFor(key).beta.messages.stream(p, { signal });
  partial.usage = () => { const u = stream.currentMessage && stream.currentMessage.usage; return u ? normAnthropic(u) : null; };
  let text = "";
  for await (const ev of stream) {
    if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") { text += ev.delta.text; onText(text); }
  }
  const final = await stream.finalMessage();
  // priced at the model that answered (a server-side fallback may answer with another one)
  return { text, model: final.model || route.model, stopReason: final.stop_reason === "refusal" ? "refusal" : final.stop_reason, usage: normAnthropic(final.usage), cost: costUSD(final.model, final.usage) || costUSD(route.model, final.usage) };
}
const normAnthropic = u => ({ input: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0 });

async function readTextBounded(r, maxBytes) {
  if (!r.body) return "";
  const chunks = []; let total = 0;
  for await (const chunk of r.body) {
    const take = Math.min(chunk.byteLength, maxBytes - total);
    if (take > 0) chunks.push(chunk.subarray(0, take));
    total += chunk.byteLength;
    if (total >= maxBytes) { await r.body.cancel().catch(() => {}); break; }
  }
  return Buffer.concat(chunks).toString("utf8");
}

// ---------- OpenAI-compatible (OpenAI, Gemini, OpenRouter, Ollama, ...) ----------
async function runOpenAI({ key, base, provider, model, task, msgs, json, signal, onText }) {
  const system = systemFor(task, json);
  const messages = [];
  if (system) messages.push({ role: "system", content: system });
  for (const m of msgs) {
    messages.push({ role: m.role, content: m.images.length
      ? [{ type: "text", text: m.text }, ...m.images.map(im => ({ type: "image_url", image_url: { url: `data:${im.media_type};base64,${im.data}` } }))]
      : m.text });
  }
  const ctl = new AbortController();
  const onParentAbort = () => ctl.abort(signal.reason);
  if (signal) {
    if (signal.aborted) ctl.abort(signal.reason);
    else signal.addEventListener("abort", onParentAbort, { once: true });
  }
  let timedOut = false;
  const overallTimer = setTimeout(() => { timedOut = true; ctl.abort(new Error("AI request timed out")); }, OPENAI_OVERALL_MS);
  let idleTimer = null;
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { timedOut = true; ctl.abort(new Error("AI stream timed out")); }, OPENAI_IDLE_MS);
  };
  resetIdle();
  try {
    // ask for token counts at the end of the stream; a server that rejects the option gets one retry without it
    const send = withUsage => safeFetch(base + "/chat/completions", {
      method: "POST", signal: ctl.signal, redirect: "error",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(key ? { Authorization: "Bearer " + key } : {}) },
      body: JSON.stringify({ model, messages, stream: true, ...(withUsage ? { stream_options: { include_usage: true } } : {}) })
    });
    const errorOf = async r => {
      let msg = "";
      try {
        const raw = await readTextBounded(r, 64 * 1024);
        const e = JSON.parse(raw);
        msg = (e.error && (e.error.message || e.error)) || e.message || "";
        if (Array.isArray(e) && e[0] && e[0].error) msg = e[0].error.message;
      } catch {}
      return String(msg || "HTTP " + r.status).slice(0, 300);
    };
    let r = await send(true);
    if (r.status === 400) {
      const msg = await errorOf(r);
      if (/stream_options|include_usage|unknown (field|name|param)|unrecognized/i.test(msg)) r = await send(false);
      else throw Object.assign(new Error(msg), { status: 400 });
    }
    if (!r.ok) throw Object.assign(new Error(await errorOf(r)), { status: r.status });
    let text = "", usage = null, finish = null, buf = "";
    const dec = new TextDecoder();
    const handle = line => {
      if (!line.startsWith("data:")) return;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") return;
      let ev; try { ev = JSON.parse(data); } catch { return; }
      if (ev.error) { // mid-stream error: codes are numbers on some servers, strings like "rate_limit_exceeded" on others
        const c = ev.error.code ?? ev.error.type ?? "", n = Number(c);
        const status = Number.isInteger(n) && n >= 400 ? n : /insufficient|credit|billing/i.test(c) ? 402 : /rate|quota|limit/i.test(c) ? 429 : /auth|key|permission|unauthori/i.test(c) ? 401 : /invalid|not_found|unsupported/i.test(c) ? 400 : 500;
        throw Object.assign(new Error(String(ev.error.message || "stream error").slice(0, 300)), { status });
      }
      const ch = ev.choices && ev.choices[0];
      if (ch && ch.delta && typeof ch.delta.content === "string" && ch.delta.content) {
        text += ch.delta.content;
        if (text.length > MAX_REPLY_CHARS) throw Object.assign(new Error("AI response exceeded maximum length"), { status: 502 });
        onText(text);
      }
      if (ch && ch.finish_reason) finish = ch.finish_reason;
      if (ev.usage) usage = ev.usage;
    };
    for await (const chunk of r.body) {
      resetIdle();
      buf += dec.decode(chunk, { stream: true });
      if (buf.length > MAX_SSE_BUF) {
        await r.body.cancel().catch(() => {});
        throw Object.assign(new Error("AI stream line exceeded buffer limit"), { status: 502 });
      }
      let i;
      while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).replace(/\r$/, ""); buf = buf.slice(i + 1); handle(line); }
    }
    buf += dec.decode();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).replace(/\r$/, ""); buf = buf.slice(i + 1); handle(line); }
    if (buf.trim()) handle(buf.trim());
    return {
      text, model,
      stopReason: finish === "content_filter" ? "refusal" : finish === "length" ? "max_tokens" : finish || "end_turn",
      usage: usage ? { input: usage.prompt_tokens || 0, output: usage.completion_tokens || 0, cacheRead: (usage.prompt_tokens_details && usage.prompt_tokens_details.cached_tokens) || 0 } : null,
      cost: 0 // prices for other providers aren't known here
    };
  } catch (e) {
    if (timedOut && (!signal || !signal.aborted)) throw Object.assign(new Error("AI request timed out"), { status: 504 });
    throw e;
  } finally {
    clearTimeout(overallTimer);
    clearTimeout(idleTimer);
    if (signal) signal.removeEventListener("abort", onParentAbort);
  }
}

// One model call for a task, whatever the provider
async function runTask({ userId, task, prefs, msgs, json, signal, onText = () => {}, partial = {} }) {
  const route = resolveRoute(userId, task, prefs); // { task, provider, model, effort }
  const { key } = keyFor(userId, route.provider);
  const out = route.provider === "anthropic"
    ? await runAnthropic({ key, route, msgs, json, signal, onText, partial })
    : await runOpenAI({ key, base: baseFor(aiSettings(userId), route.provider), provider: route.provider, model: route.model, task: route.task, msgs, json, signal, onText });
  logUsage(userId, route.task, out.model, out.usage, out.cost);
  return { ...out, task: route.task };
}

function logUsage(userId, task, model, usage, cost) {
  if (!usage) return;
  db.prepare("INSERT INTO usage (user_id, ts, task, model, input_tokens, output_tokens, cache_read, cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(userId, Date.now(), task, String(model).slice(0, 200), usage.input, usage.output, usage.cacheRead, cost || 0);
}

// A reply that should have been JSON but doesn't parse: one cheap pass to fix the syntax only.
async function repairJson(userId, prefs, text, signal) {
  const msgs = [{ role: "user", text: "Fix this into one valid JSON object. Keep every key and value; change only what is needed to make it valid JSON.\n\n" + String(text).slice(0, 60000), images: [] }];
  const out = await runTask({ userId, task: "jsonRepair", prefs, msgs, json: true, signal });
  return parseJsonLoose(out.text);
}

// The monthly Claude limit: the account's own setting (0 = no limit) or else MONTHLY_CAP_USD from .env
export const monthlyCap = prefs => Number(Object.hasOwn(prefs || {}, "monthlyCapUSD") ? prefs.monthlyCapUSD : process.env.MONTHLY_CAP_USD) || 0;
// Cost reserved and active requests still running, per account (estimated: the input, plus 4,000 output tokens)
const reserved = new Map();
const activeAi = new Map();
function estimateCost(model, msgs) {
  const chars = msgs.reduce((n, m) => n + m.text.length, 0), images = msgs.reduce((n, m) => n + m.images.length, 0);
  return costUSD(model, { input_tokens: Math.ceil(chars / 4) + images * 1600, output_tokens: 4000 });
}

// POST /api/claude: Server-Sent Events, {type:"text", text: <all text so far>} then {type:"done", text, json?}
export async function claudeRoute(req, res) {
  const userId = req.user.userId;
  const prefs = getPrefs(userId);
  const task = String(req.body?.task || "");
  const route = resolveRoute(userId, task, prefs);
  const info = PROVIDERS[route.provider];
  if (!providerReady(userId, route.provider)) return res.status(400).json({ code: "no_key", message: "Connect an AI provider to use this, under Account → AI providers." });

  const running = activeAi.get(userId) || 0;
  if (running >= MAX_CONCURRENT_AI) return res.status(429).json({ code: "busy", message: "Too many AI requests running at once. Wait for one to finish." });

  // the limit counts Claude costs (other providers' prices aren't known), so it only applies to Claude requests.
  // Requests still running count with an estimate, so several at once can't run far past the limit.
  const cap = route.provider === "anthropic" ? monthlyCap(prefs) : 0;
  if (cap > 0 && monthSpend(userId) + (reserved.get(userId) || 0) >= cap) return res.status(402).json({ code: "cap_reached", message: `You've reached your monthly Claude limit of $${cap}. Raise it under Account → Models, or pick another provider's model there.` });

  let msgs;
  try { msgs = buildMessages(req.body); }
  catch (e) { return res.status(400).json({ code: "bad_request", message: e.message }); }
  const json = !!req.body.json;
  const estimate = route.provider === "anthropic" ? estimateCost(route.model, msgs) : 0;
  activeAi.set(userId, running + 1);
  reserved.set(userId, (reserved.get(userId) || 0) + estimate);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    const left = (reserved.get(userId) || 0) - estimate;
    if (left > 1e-9) reserved.set(userId, left); else reserved.delete(userId);
    const rem = (activeAi.get(userId) || 1) - 1;
    if (rem > 0) activeAi.set(userId, rem); else activeAi.delete(userId);
  };
  res.on("close", release);
  res.on("finish", release);

  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  const send = obj => { if (!res.writableEnded && !res.destroyed) res.write("data: " + JSON.stringify(obj) + "\n\n"); };
  const endRes = () => { if (!res.writableEnded && !res.destroyed) res.end(); };
  const ctl = new AbortController();
  res.on("close", () => ctl.abort());

  let lastSent = 0;
  const partial = { chars: 0 };
  const onText = text => { partial.chars = text.length; if (Date.now() - lastSent > 60) { send({ type: "text", text }); lastSent = Date.now(); } };
  try {
    const out = await runTask({ userId, task, prefs, msgs, json, signal: ctl.signal, onText, partial });
    if (out.stopReason === "refusal") { send({ type: "error", code: "refused", message: "The AI declined this request." }); return endRes(); }
    const done = { type: "done", text: out.text, stop_reason: out.stopReason, model: out.model, task: out.task, cost: out.cost };
    if (json) {
      try { done.json = parseJsonLoose(out.text); }
      catch { try { done.json = await repairJson(userId, prefs, out.text, ctl.signal); } catch { done.json = null; } }
    }
    send(done);
  } catch (e) {
    if (ctl.signal.aborted) {
      // stopped by you: log what was generated so far, and what it costs (the provider bills it). Mid-stream the
      // output count isn't final, so it's at least the text received so far (about 4 characters per token).
      try {
        const u = partial.usage && partial.usage();
        if (u) {
          u.output = Math.max(u.output, Math.ceil(partial.chars / 4));
          logUsage(userId, route.task, route.model, u, route.provider === "anthropic" ? costUSD(route.model, { input_tokens: u.input, output_tokens: u.output, cache_read_input_tokens: u.cacheRead }) : 0);
        }
      } catch {}
      return;
    }
    const status = e && e.status, detail = e && e.message ? String(e.message).slice(0, 160) : "";
    // out of credit: 402 (OpenRouter), 429 insufficient_quota (OpenAI), 400 "credit balance is too low" (Anthropic)
    const noCredit = status === 402 || /insufficient_quota|credit balance|out of credit|insufficient credits|exceeded your current quota|billing/i.test(detail);
    const code = status === 401 || status === 403 ? "bad_key" : noCredit ? "no_credit" : status === 429 ? "rate_limited" : status === 413 ? "too_large"
      : status === 400 || status === 404 || status === 422 ? "bad_request" : status === 529 || status >= 500 ? "overloaded" : "failed";
    const Name = info.name[0].toUpperCase() + info.name.slice(1);
    console.error("[ai]", route.provider, route.model, task, status || "", e && e.message ? e.message.slice(0, 300) : e);
    send({ type: "error", code, message:
      code === "bad_key" ? `${Name} rejected the API key. Check it under Account → AI providers.` :
      code === "no_credit" ? `${Name} says there's no credit left on this account. Add credit in its dashboard, or pick another provider's model under Account → Models.` :
      code === "overloaded" ? `${Name} is busy right now. Try again in a moment.` :
      code === "rate_limited" ? `${Name} is getting too many requests right now. Wait a minute and try again.` :
      code === "too_large" ? "That's too much to send at once. Try fewer pages or smaller images." :
      code === "bad_request" ? `${Name} couldn't use this request${detail ? " (" + detail.replace(/[.\s]+$/, "") + ")" : ""}. The model ${route.model} may not exist or may not accept images; pick another under Account → Models.` :
      `${Name} couldn't answer. Try again.` });
  } finally {
    release();
  }
  endRes();
}
