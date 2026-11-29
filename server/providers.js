// AI providers. Anthropic goes through its SDK; everything else speaks the OpenAI-compatible
// Chat Completions API (OpenAI, Google Gemini's OpenAI endpoint, OpenRouter, or any compatible
// server such as Ollama or LM Studio).
import { getPrefs, setPrefs } from "./db.js";
import { getUserApiKey, isOwner } from "./auth.js";
import { MODELS, TASKS, routeFor } from "./models.js";
import { safeFetch, blockedHost } from "./netguard.js";

export const PROVIDERS = {
  anthropic:  { label: "Anthropic (Claude)", name: "Anthropic", keyUrl: "https://console.anthropic.com/settings/keys", keyHint: "sk-ant-…" },
  openai:     { label: "OpenAI", name: "OpenAI", base: "https://api.openai.com/v1", keyUrl: "https://platform.openai.com/api-keys", keyHint: "sk-…" },
  gemini:     { label: "Google Gemini", name: "Google Gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", keyUrl: "https://aistudio.google.com/apikey", keyHint: "AIza…" },
  openrouter: { label: "OpenRouter", name: "OpenRouter", base: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys", keyHint: "sk-or-…" },
  custom:     { label: "Other (OpenAI-compatible)", name: "your AI server", keyHint: "Optional for local servers", keyOptional: true, needsBase: true }
};

// Features name one of three tiers through the Claude model they default to (server/models.js).
export const TIERS = ["smart", "balanced", "fast"];
export const TIER_OF = { "claude-opus-5-5": "smart", "claude-sonnet-5-5": "balanced", "claude-haiku-5-5": "fast" };
export const TIER_LABEL = { smart: "Smart", balanced: "Balanced", fast: "Fast" };

export const ANTHROPIC_KEY_RE = /^sk-ant-[A-Za-z0-9_-]{20,300}$/;
export const KEY_RE = /^[\x21-\x7e]{8,400}$/; // printable ASCII, no spaces

export function cleanBaseURL(u) {
  let url;
  try { url = new URL(String(u || "").trim()); } catch { return null; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  // never cloud metadata services (they hand out credentials to anything on the machine)
  if (blockedHost(url.hostname)) return null;
  url.hash = ""; url.search = "";
  return url.toString().replace(/\/+$/, "");
}

// The user's AI settings, in prefs.ai:
//   { provider: the default provider, baseURL: the custom server's address, keyBase: the address the custom key was
//     saved for, tiersBy: { [provider]: { smart, balanced, fast } } }  (older settings had one `tiers` map)
// Several providers can be connected at once (one key each); features use the default provider unless
// Account → Models picks another provider's model for them.
function rawAi(userId) { const a = getPrefs(userId).ai; return a && typeof a === "object" ? a : {}; }
// A custom server address makes this server send requests wherever it points, so only the owner may set one
// (or everyone, with ALLOW_CUSTOM_AI=1 in .env).
// TRUST_PROXY: a number of proxy hops ("1"), or addresses/subnets ("loopback", "10.0.0.0/8").
// "false", "0", and empty string mean no proxy.
export function parseTrustProxy(raw) {
  const v = String(raw ?? "").trim();
  if (!v || v === "0" || v.toLowerCase() === "false") return false;
  if (/^\d+$/.test(v)) return Number(v);
  if (v.toLowerCase() === "true") return true;
  return v;
}
// True while the server can only be reached from this computer: loopback HOST, no extra ALLOWED_HOSTS and no
// TRUST_PROXY (a reverse proxy or tunnel on this machine also connects from 127.0.0.1).
export const LOCAL_ONLY = ["127.0.0.1", "localhost", "::1"].includes(process.env.HOST || "127.0.0.1") && !String(process.env.ALLOWED_HOSTS || "").trim() && parseTrustProxy(process.env.TRUST_PROXY) === false;
// The custom provider makes the server fetch any address. Everyone using a local-only app is on this computer
// anyway, so they may all use it; once the app is reachable from elsewhere, only the first account (or everyone
// with ALLOW_CUSTOM_AI=1).
export const customAllowed = userId => LOCAL_ONLY || process.env.ALLOW_CUSTOM_AI === "1" || isOwner(userId);
const okProvider = (userId, p) => typeof p === "string" && Object.hasOwn(PROVIDERS, p) && (p !== "custom" || customAllowed(userId));
function tiersOf(a, p) {
  const t = (a.tiersBy && typeof a.tiersBy === "object" && Object.hasOwn(a.tiersBy, p) && a.tiersBy[p]) || (a.provider === p && a.tiers) || {};
  return t && typeof t === "object" ? t : {};
}
export const baseFor = (a, p) => (p === "custom" ? (typeof a.baseURL === "string" ? a.baseURL : "") : PROVIDERS[p].base || "");

// Connected = everything needed to call it: a key (unless optional), the custom address, and its three models
export function providerReady(userId, p, a = rawAi(userId)) {
  if (!okProvider(userId, p)) return false;
  if (p === "custom" && !baseFor(a, p)) return false;
  if (p !== "anthropic" && !TIERS.every(t => typeof tiersOf(a, p)[t] === "string" && tiersOf(a, p)[t])) return false;
  return !!keyFor(userId, p).key || !!PROVIDERS[p].keyOptional;
}
export function connectedProviders(userId) {
  const a = rawAi(userId);
  return Object.keys(PROVIDERS).filter(p => providerReady(userId, p, a));
}

export function aiSettings(userId) {
  const a = rawAi(userId);
  let provider = okProvider(userId, a.provider) ? a.provider : "anthropic";
  if (!providerReady(userId, provider, a)) { const c = connectedProviders(userId)[0]; if (c) provider = c; } // the default lost its key: use another
  const tiersBy = {};
  for (const p of Object.keys(PROVIDERS)) if (p !== "anthropic") { const t = tiersOf(a, p); if (Object.keys(t).length) tiersBy[p] = t; }
  return { provider, baseURL: baseFor(a, "custom"), keyBase: a.keyBase, tiersBy, tiers: tiersBy[provider] || {} };
}
// Merge changes into prefs.ai (and drop the older single `tiers` map once it's been carried over)
export function saveAiSettings(userId, patch) {
  const prefs = getPrefs(userId);
  const cur = aiSettings(userId), raw = rawAi(userId);
  const next = { provider: raw.provider, baseURL: raw.baseURL, keyBase: raw.keyBase, tiersBy: cur.tiersBy, ...patch };
  prefs.ai = next;
  setPrefs(userId, prefs);
}

// The key to use and where it came from ("settings", "env", or null)
export function keyFor(userId, provider, baseURL) {
  let own = getUserApiKey(userId, provider);
  if (own && provider === "custom") {
    const s = rawAi(userId);
    if (s.keyBase !== (baseURL ?? s.baseURL)) own = null; // only for the server it was saved for
  }
  if (own) return { key: own, source: "settings" };
  if (provider === "anthropic" && process.env.ANTHROPIC_API_KEY && isOwner(userId)) return { key: process.env.ANTHROPIC_API_KEY, source: "env" };
  return { key: null, source: null };
}

// Which provider and model a task uses: the user's choice in Account → Models if that provider is connected,
// otherwise the default provider (Claude: the task's model; others: the model picked for the task's tier).
export function resolveRoute(userId, task, prefs) {
  const base = routeFor(task, prefs); // { task, model (Claude id), effort }
  const s = aiSettings(userId);
  const taskModel = TASKS[base.task].model;
  const tier = Object.hasOwn(TIER_OF, taskModel) ? TIER_OF[taskModel] : "balanced";
  const o = (prefs && typeof prefs === "object" && Object.hasOwn(prefs, base.task) && prefs[base.task]) || {};
  const def = s.provider === "anthropic"
    ? { provider: "anthropic", model: o.provider ? taskModel : base.model } // older overrides: a Claude model
    : { provider: s.provider, model: s.tiers[tier] };
  let r = def;
  if (typeof o.provider === "string" && typeof o.model === "string" && providerReady(userId, o.provider) && (o.provider !== "anthropic" || Object.hasOwn(MODELS, o.model)))
    r = { provider: o.provider, model: o.model };
  return { task: base.task, provider: r.provider, model: r.model, effort: base.effort, tier, isDefault: r === def };
}

// What the browser may know: providers, whether AI is ready, which models each uses. Never a key.
export function aiStatus(userId) {
  const a = rawAi(userId), s = aiSettings(userId);
  const providers = Object.keys(PROVIDERS).filter(p => okProvider(userId, p)).map(p => {
    const { key, source } = keyFor(userId, p);
    const ready = providerReady(userId, p, a);
    if (!ready && !key && !(p === "custom" && baseFor(a, p))) return null; // nothing set up for it
    return { id: p, label: PROVIDERS[p].label, ready, source, isDefault: ready && p === s.provider,
      ...(p === "custom" ? { baseURL: baseFor(a, p) } : {}), ...(p !== "anthropic" ? { tiers: tiersOf(a, p) } : {}) };
  }).filter(Boolean);
  return {
    provider: s.provider, label: PROVIDERS[s.provider].label, source: keyFor(userId, s.provider).source,
    ready: providerReady(userId, s.provider, a), envKey: !!process.env.ANTHROPIC_API_KEY && isOwner(userId),
    baseURL: s.provider === "custom" ? s.baseURL : undefined, tiers: s.provider === "anthropic" ? undefined : s.tiers,
    providers
  };
}

// The models a connected provider offers (cached for 10 minutes); Claude: the models this app knows prices for
const listCache = new Map();
function cacheModels(ck, ids) {
  if (listCache.has(ck)) listCache.delete(ck);
  else if (listCache.size >= 500) listCache.delete(listCache.keys().next().value);
  listCache.set(ck, { at: Date.now(), ids });
}
export async function modelsFor(userId, p, fresh) {
  if (p === "anthropic") return Object.keys(MODELS);
  const a = rawAi(userId), baseURL = baseFor(a, p), ck = userId + "|" + p + "|" + baseURL;
  const c = listCache.get(ck);
  if (!fresh && c && Date.now() - c.at < 10 * 60e3) return c.ids;
  try {
    const ids = await listModels({ provider: p, key: keyFor(userId, p).key, baseURL });
    cacheModels(ck, ids);
    return ids;
  } catch { return [...new Set(Object.values(tiersOf(a, p)).filter(x => typeof x === "string"))]; }
}
export function rememberModels(userId, p, baseURL, ids) { cacheModels(userId + "|" + p + "|" + baseURL, ids); }

async function readJsonBounded(r, maxBytes) {
  if (!r.body) return {};
  const chunks = []; let total = 0;
  for await (const chunk of r.body) {
    total += chunk.byteLength;
    if (total > maxBytes) { await r.body.cancel().catch(() => {}); throw new Error("Response too large"); }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return {}; }
}

// ---------- Listing models (also checks the key) ----------
// Whole words of the model's own name (after any "vendor/"), so "nousresearch/hermes" isn't a search model.
const NOT_CHAT = /(?<![a-z])(embed|embedding|whisper|tts|dall-e|image|audio|moderation|realtime|transcribe|search|rerank|davinci|babbage|computer-use|veo|imagen|aqa|sora|deep-research|live|guard|safeguard|vision-preview|learnlm)(?![a-z])/i;
// Not on the chat endpoint of OpenAI (Codex) and Google (Gemma); through OpenRouter they work.
const NOT_CHAT_DIRECT = /(?<![a-z])(codex|gemma)(?![a-z])/i;
const isChat = (id, provider) => { const name = id.slice(id.lastIndexOf("/") + 1); return !NOT_CHAT.test(name) && !((provider === "openai" || provider === "gemini") && NOT_CHAT_DIRECT.test(name)); };

export async function listModels({ provider, key, baseURL }) {
  if (provider === "anthropic") {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const page = await new Anthropic({ apiKey: key, maxRetries: 0, timeout: 10e3 }).models.list({ limit: 100 });
    return (page.data || []).map(m => m.id);
  }
  // OpenRouter's model list is public, so check the key itself first
  if (provider === "openrouter") {
    const k = await safeFetch(baseURL + "/key", { headers: { Authorization: "Bearer " + key }, signal: AbortSignal.timeout(10e3), redirect: "error" });
    await k.body?.cancel().catch(() => {});
    if (!k.ok) throw Object.assign(new Error("key check failed"), { status: k.status });
  }
  const r = await safeFetch(baseURL + "/models", { headers: key ? { Authorization: "Bearer " + key } : {}, signal: AbortSignal.timeout(10e3), redirect: "error" });
  if (!r.ok) { await r.body?.cancel().catch(() => {}); throw Object.assign(new Error("models list failed"), { status: r.status }); }
  const d = await readJsonBounded(r, 5 * 1024 * 1024).catch(() => ({}));
  const list = Array.isArray(d.data) ? d.data : Array.isArray(d.models) ? d.models : [];
  return [...new Set(list.map(m => String(m.id || m.name || "").replace(/^models\//, "")).filter(id => id && id.length <= 200 && isChat(id, provider)))].sort();
}

// A sensible first guess for each tier from a provider's model list; the user confirms or changes it.
// Ranks by version number (not alphabetically), prefers the provider's main chat family and stable ids
// (no dates, previews or experiments).
const FAST_RE = /(?<![a-z])(mini|nano|lite|flash|haiku|small|8b|7b|3b|1b)(?![a-z])/i; // whole words: "gemini" isn't "mini"
const LITE_RE = /(?<![a-z])(nano|lite|haiku|small|8b|7b|3b|1b)(?![a-z])/i;
const SMART_RE = /(?<![a-z])(opus|pro|large|ultra|max|70b|405b)(?![a-z])/i;
const FAMILY = { openai: /^(gpt-\d|o\d)/i, gemini: /^gemini-\d/i };
const version = id => (id.match(/\d+(\.\d+)?/g) || []).filter(n => !/^\d{4,}$/.test(n)).map(Number);
const unstable = id => /(preview|exp|\d{4}-\d{2}-\d{2}|-\d{4}$|latest|beta|alpha)/i.test(id);
function best(list) {
  return [...list].sort((a, b) => {
    if (unstable(a) !== unstable(b)) return unstable(a) ? 1 : -1;
    const va = version(a), vb = version(b);
    for (let i = 0; i < Math.max(va.length, vb.length); i++) { const d = (vb[i] ?? -1) - (va[i] ?? -1); if (d) return d; }
    return a.length - b.length || a.localeCompare(b);
  })[0];
}
export function guessTiers(ids, provider) {
  let pool = ids;
  if (provider === "openai") pool = pool.filter(i => !/-pro\b/i.test(i)); // OpenAI's -pro models don't use Chat Completions
  // OpenRouter lists hundreds of models: suggest from the best-known families (Claude, then GPT, then Gemini)
  const fams = provider === "openrouter" ? [/^anthropic\/claude-/i, /^openai\/(gpt-\d|o\d)/i, /^google\/gemini-\d/i] : [Object.hasOwn(FAMILY, provider) ? FAMILY[provider] : null].filter(Boolean);
  const fam = fams.find(f => pool.some(i => f.test(i) && !/:/.test(i)));
  if (fam) pool = pool.filter(i => fam.test(i) && !/:/.test(i)); // skip ":free", ":thinking" and other variants
  if (!pool.length) pool = ids;
  if (!pool.length) return {};
  const big = pool.filter(i => !FAST_RE.test(i));
  const smart = best(big.filter(i => SMART_RE.test(i))) || best(big) || best(pool);
  const balanced = best(pool.filter(i => /flash|sonnet|medium/i.test(i) && !LITE_RE.test(i))) || best(big.filter(i => i !== smart)) || smart;
  const fast = best(pool.filter(i => LITE_RE.test(i) || /(?<![a-z])mini(?![a-z])/i.test(i))) || best(pool.filter(i => FAST_RE.test(i))) || balanced;
  return { smart, balanced, fast };
}
