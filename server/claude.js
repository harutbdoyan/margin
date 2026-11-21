// Claude proxy. The browser never sees an API key: it posts a prompt and a task name,
// the server picks the model for that task (server/models.js), adds the key (yours from
// Account, or ANTHROPIC_API_KEY from .env), streams the text back and logs the cost.
import Anthropic from "@anthropic-ai/sdk";
import { getUserApiKey } from "./auth.js";
import { db, getPrefs, monthSpend } from "./db.js";
import { routeFor, costUSD } from "./models.js";

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
export const MAX_IMAGES = 20;
const MAX_TOKENS = 32000;

const clients = new Map();
function clientFor(key) {
  if (!clients.has(key)) clients.set(key, new Anthropic({ apiKey: key, maxRetries: 2 }));
  return clients.get(key);
}

export function keySource(userId) {
  if (getUserApiKey(userId)) return "settings";
  if (process.env.ANTHROPIC_API_KEY) return "env";
  return null;
}

function bad(msg) { return Object.assign(new Error(msg), { status: 400 }); }

function buildMessages(body) {
  const { prompt, messages, images } = body || {};
  let msgs;
  if (Array.isArray(messages)) {
    if (!messages.length || messages.length > 60) throw bad("messages must have 1-60 entries");
    msgs = messages.map(m => {
      if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") throw bad("invalid message");
      return { role: m.role, content: m.content };
    });
  } else if (typeof prompt === "string" && prompt.length) {
    msgs = [{ role: "user", content: prompt }];
  } else throw bad("prompt or messages required");
  if (msgs[msgs.length - 1].role !== "user") throw bad("last message must be from the user");

  if (images != null) {
    if (!Array.isArray(images) || images.length > MAX_IMAGES) throw bad(`at most ${MAX_IMAGES} images`);
    const blocks = images.map(im => {
      if (!im || !IMAGE_TYPES.has(im.media_type) || typeof im.data !== "string" || !/^[A-Za-z0-9+/=]+$/.test(im.data)) throw bad("invalid image");
      return { type: "image", source: { type: "base64", media_type: im.media_type, data: im.data } };
    });
    const last = msgs[msgs.length - 1];
    last.content = [...blocks, { type: "text", text: last.content }];
  }
  return msgs;
}

const JSON_SYSTEM = "Reply with a single JSON object only: no prose, no code fences. Use the exact keys the request asks for.";

function params(route, messages, json) {
  const p = {
    model: route.model,
    max_tokens: MAX_TOKENS,
    thinking: { type: "adaptive" },
    output_config: { effort: route.effort },
    ...(json ? { system: JSON_SYSTEM } : {}),
    messages
  };
  // Opus and Sonnet: if a safety classifier declines, the API retries on a suitable fallback model in the same call
  if (route.model !== "claude-haiku-5-5") { p.betas = ["server-side-fallback-2026-07-01"]; p.fallbacks = "default"; }
  return p;
}

export function parseJsonLoose(text) {
  const t = String(text || "");
  const a = t.indexOf("{"), z = t.lastIndexOf("}");
  if (a < 0 || z <= a) throw new Error("no JSON in reply");
  return JSON.parse(t.slice(a, z + 1));
}

function logUsage(userId, task, model, usage) {
  if (!usage) return 0;
  const cost = costUSD(model, usage);
  db.prepare("INSERT INTO usage (user_id, ts, task, model, input_tokens, output_tokens, cache_read, cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(userId, Date.now(), task, model, usage.input_tokens || 0, usage.output_tokens || 0, usage.cache_read_input_tokens || 0, cost);
  return cost;
}

// A reply that should have been JSON but doesn't parse: one cheap pass to fix the syntax only.
async function repairJson(client, userId, prefs, text) {
  const route = routeFor("jsonRepair", prefs);
  const p = params(route, [{ role: "user", content: "Fix this into one valid JSON object. Keep every key and value; change only what is needed to make it valid JSON.\n\n" + String(text).slice(0, 60000) }], true);
  const msg = await client.beta.messages.stream(p).finalMessage();
  logUsage(userId, route.task, route.model, msg.usage);
  return parseJsonLoose(msg.content.filter(b => b.type === "text").map(b => b.text).join(""));
}

// POST /api/claude: Server-Sent Events, {type:"text", text: <all text so far>} then {type:"done", text, json?}
export async function claudeRoute(req, res) {
  const userId = req.user.userId;
  const key = getUserApiKey(userId) || process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(400).json({ code: "no_key", message: "Add your Anthropic API key under Account, or set ANTHROPIC_API_KEY in .env." });

  const prefs = getPrefs(userId);
  const cap = Number(prefs.monthlyCapUSD || process.env.MONTHLY_CAP_USD || 0);
  if (cap > 0 && monthSpend(userId) >= cap) return res.status(402).json({ code: "cap_reached", message: `You've reached your monthly Claude limit of $${cap}. Raise it under Account.` });

  let messages;
  try { messages = buildMessages(req.body); }
  catch (e) { return res.status(400).json({ code: "bad_request", message: e.message }); }
  const json = !!req.body.json;
  const route = routeFor(String(req.body.task || ""), prefs);

  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  const send = obj => res.write("data: " + JSON.stringify(obj) + "\n\n");
  const ctl = new AbortController();
  res.on("close", () => ctl.abort());

  const client = clientFor(key);
  let text = "", stream = null;
  try {
    stream = client.beta.messages.stream(params(route, messages, json), { signal: ctl.signal });
    let lastSent = 0;
    for await (const ev of stream) {
      if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
        text += ev.delta.text;
        if (Date.now() - lastSent > 60) { send({ type: "text", text }); lastSent = Date.now(); }
      }
    }
    const final = await stream.finalMessage();
    const cost = logUsage(userId, route.task, final.model || route.model, final.usage);
    if (final.stop_reason === "refusal") { send({ type: "error", code: "refused", message: "Claude declined this request." }); return res.end(); }
    const out = { type: "done", text, stop_reason: final.stop_reason, model: route.model, task: route.task, cost };
    if (json) {
      try { out.json = parseJsonLoose(text); }
      catch { try { out.json = await repairJson(client, userId, prefs, text); } catch { out.json = null; } }
    }
    send(out);
  } catch (e) {
    if (ctl.signal.aborted) {
      // stopped by you: log what was generated so far
      try { const u = stream && stream.currentMessage && stream.currentMessage.usage; if (u) logUsage(userId, route.task, route.model, u); } catch {}
      return;
    }
    const status = e && e.status;
    const code = status === 401 ? "bad_key" : status === 429 ? "rate_limited" : status === 400 ? "bad_request" : status === 529 || status >= 500 ? "overloaded" : "failed";
    console.error("[claude]", route.task, route.model, status || "", e && e.message ? e.message.slice(0, 300) : e);
    send({ type: "error", code, message: code === "bad_key" ? "The Anthropic API key was rejected." : code === "overloaded" ? "Claude is busy right now. Try again in a moment." : "Claude couldn't answer. Try again." });
  }
  res.end();
}
