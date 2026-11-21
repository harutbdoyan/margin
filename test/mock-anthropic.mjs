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
      res.end(JSON.stringify({ data: [{ id: "claude-opus-5-5", type: "model", display_name: "Opus 5.5", created_at: "2026-01-01T00:00:00Z" }], has_more: false, first_id: "claude-opus-5-5", last_id: "claude-opus-5-5" })); return;
    }
    const user = JSON.stringify(body.messages);
    const text = user.includes('\\"armenian\\"') ? '{"word":"die Imputation","pos":"noun","en":"imputation","meaning":"Filling in missing values with estimates.","context":"","armenian":"լրացում","armenianAlt":""}' : user.includes("Fix this into") ? '{"word":"fixed"}' : user.includes("BROKENJSON") ? '{"word": "x",, }' : 'Hello {"word":"Haus"}';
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
