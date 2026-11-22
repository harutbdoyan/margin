// A stand-in for the Anthropic API, so tests and manual checks never spend money.
// Run: node test/mock-anthropic.mjs, then start the app with ANTHROPIC_BASE_URL=http://127.0.0.1:5300
import http from "node:http";
const log = [];
http.createServer((req, res) => {
  let b = ""; req.on("data", c => b += c); req.on("end", () => {
    const body = JSON.parse(b || "{}");
    log.push({ model: body.model, effort: body.output_config?.effort, fallbacks: body.fallbacks, system: !!body.system, stream: !!body.stream, imgs: JSON.stringify(body.messages||[]).split('"image"').length - 1 });
    if (req.url === "/log") { res.end(JSON.stringify(log)); return; }
    if (req.url.startsWith("/v1/models")) { // key check: a key containing "revoked" is rejected
      res.setHeader("content-type", "application/json");
      if (String(req.headers["x-api-key"] || req.headers.authorization || "").includes("revoked")) { res.statusCode = 401; res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } })); return; }
      const ids = req.headers["anthropic-version"] ?["claude-opus-5-5"] : ["local-large-70b", "local-mini", "local-medium", "text-embedding-3"];
      res.end(JSON.stringify({ data: ids.map(id => ({ id, type: "model", object: "model", display_name: id, created_at: "2026-01-01T00:00:00Z" })), has_more: false, first_id: ids[0], last_id: ids[ids.length - 1] })); return;
    }
    if (req.url.endsWith("/chat/completions")) { // OpenAI-compatible streaming
      if (String(req.headers.authorization || "").includes("revoked")) { res.statusCode = 401; res.end(JSON.stringify({ error: { message: "bad key" } })); return; }
      if (body.model === "missing-model") { res.statusCode = 404; res.end(JSON.stringify({ error: { message: "model not found" } })); return; }
      if (body.model === "broke-model") { res.statusCode = 402; res.end(JSON.stringify({ error: { message: "Insufficient credits", code: 402 } })); return; }
      res.writeHead(200, { "content-type": "text/event-stream" });
      const sys = (body.messages || []).some(m => m.role === "system");
      const said = JSON.stringify(body.messages);
      const out = said.includes("student's timetable") ? JSON.stringify({ term: "Test term", courses: { alg: { name: "Algebra", match: "algebra", color: "#3474d4" }, bad: { name: "<img src=x onerror=alert(1)>" } }, slots: [{ c: "alg", day: 2, s: 10, e: 12, what: "Lecture", room: "H 1" }, { c: "nope", day: 1, s: 8, e: 9 }, { c: "alg", day: 9, s: 1, e: 2 }] })
        : said.includes("study program") ? JSON.stringify({ title: "B.Sc. Test", sems: [{ t: "Sem 1", st: "now", m: [["M1", "Algebra", 8, 1, "A", "algebra", null]] }] })
        : sys ? '{"ok":true,"from":"openai"}' : "Hello from " + body.model;
      for (const piece of [out.slice(0, 5), out.slice(5)]) res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 50, completion_tokens: 7 } })}\n\n`);
      res.end("data: [DONE]\n\n"); return;
    }
    const user = JSON.stringify(body.messages);
    const text = user.includes("Fix this into") ? '{"word":"fixed"}' : user.includes("BROKENJSON") ? '{"word": "x",, }' : 'Hello {"word":"Haus"}';
    const usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const msg = { id: "m1", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage };
    if (!body.stream) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ ...msg, content: [{ type: "text", text }], stop_reason: "end_turn" })); return; }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const ev = (t, d) => res.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
    ev("message_start", { message: msg });
    ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    ev("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
    const fin = () => { ev("content_block_stop", { index: 0 }); ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 200 } }); ev("message_stop", {}); res.end(); };
    if (user.includes("SLOW")) { req.socket.on("close", () => console.log("upstream closed by proxy")); setTimeout(fin, 4000); } else fin();
  });
}).listen(Number(process.env.MOCK_PORT || 5300), "127.0.0.1");
