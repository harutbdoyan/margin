// The page an upload link (create_upload_link in server/mcp.js) opens: pick one PDF, send it, done.
// Plain HTML with one script served from /mcp/upload.js, since the CSP allows no inline scripts.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const STYLE = `
:root { --page: #F6F4EC; --card: #FFFDF8; --line: #E1DDD0; --field: #858D7C; --ink: #1F2E25; --muted: #5C695F; --acc: #4A6650; --acc-ink: #fff; --ok: #3E5844; --err: #A3352B; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --page: #131813; --card: #1D241E; --line: #2E382F; --field: #657466; --ink: #E3EADC; --muted: #A3B09F; --acc: #A8C699; --acc-ink: #131813; --ok: #A8C699; --err: #F0A49A; } }
:root[data-theme="dark"] { --page: #131813; --card: #1D241E; --line: #2E382F; --field: #657466; --ink: #E3EADC; --muted: #A3B09F; --acc: #A8C699; --acc-ink: #131813; --ok: #A8C699; --err: #F0A49A; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; background: var(--page); color: var(--ink);
  font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
main { width: min(460px, 100%); background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 28px; display: grid; gap: 16px; }
h1 { margin: 0; font-size: 22px; line-height: 1.25; }
p { margin: 0; }
.muted { color: var(--muted); font-size: 14px; }
.target { border-left: 3px solid var(--acc); padding: 4px 0 4px 12px; }
.target b { display: block; overflow-wrap: anywhere; }
label.pick { display: grid; gap: 6px; font-weight: 600; font-size: 14px; }
input[type=file] { width: 100%; padding: 10px; border: 1px dashed var(--field); border-radius: 10px; background: transparent; color: var(--ink); font: inherit; min-height: 48px; }
button { min-height: 44px; border: 0; border-radius: 10px; background: var(--acc); color: var(--acc-ink); font: 600 15px/1 inherit; font-family: inherit; cursor: pointer; }
button:disabled { opacity: .55; cursor: default; }
button:focus-visible, input:focus-visible { outline: 3px solid var(--acc); outline-offset: 2px; }
progress { width: 100%; height: 8px; accent-color: var(--acc); }
progress[hidden] { display: none; }
#status { min-height: 1.5em; font-size: 15px; }
#status.ok { color: var(--ok); font-weight: 600; }
#status.err { color: var(--err); }
`;

export function uploadPage(info) {
  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>Upload a PDF</title><style>${STYLE}</style></head><body><main>`;
  if (!info) return head + `<h1>This link doesn't work any more</h1>
<p class="muted">Upload links work once, for 30 minutes. Ask the AI app for a new one.</p></main></body></html>`;
  const mb = Math.round(info.maxBytes / 1048576);
  return head + `<h1>Upload a PDF</h1>
<p class="muted">${esc(info.app)} made this link to add one file to your study workspace.</p>
<div class="target"><b>${esc(info.title)}</b><span class="muted">${esc(info.kind)} · ${esc(info.course)}</span></div>
<form id="form" data-max="${info.maxBytes}">
  <label class="pick">PDF file, up to ${mb} MB<input id="file" type="file" accept="application/pdf,.pdf" required></label>
</form>
<button id="send" type="submit" form="form">Upload</button>
<progress id="bar" max="1" value="0" hidden></progress>
<p id="status" role="status" aria-live="polite"></p>
</main><script src="/mcp/upload.js"></script></body></html>`;
}

export const UPLOAD_SCRIPT = `(() => {
  const form = document.getElementById("form"); if (!form) return;
  const file = document.getElementById("file"), send = document.getElementById("send"), bar = document.getElementById("bar"), status = document.getElementById("status");
  const say = (t, cls) => { status.textContent = t; status.className = cls || ""; };
  form.addEventListener("submit", e => {
    e.preventDefault();
    const f = file.files[0];
    if (!f) return say("Choose a PDF first.", "err");
    if (!/\\.pdf$/i.test(f.name) && f.type !== "application/pdf") return say("That isn't a PDF.", "err");
    if (f.size > +form.dataset.max) return say("That file is too big.", "err");
    send.disabled = file.disabled = true; bar.hidden = false; bar.value = 0; say("Uploading…");
    const x = new XMLHttpRequest();
    x.open("PUT", location.pathname);
    x.setRequestHeader("Content-Type", "application/pdf");
    x.setRequestHeader("X-Filename", encodeURIComponent(f.name));
    x.upload.onprogress = ev => { if (ev.lengthComputable) bar.value = ev.loaded / ev.total; };
    x.onload = () => {
      let r = {}; try { r = JSON.parse(x.responseText); } catch (e) {}
      bar.hidden = true;
      if (x.status === 200) { say((r.message || "Uploaded.") + " You can close this tab and tell the AI app it's done.", "ok"); send.hidden = true; return; }
      say(r.error || "That didn't work. Try again.", "err");
      if (x.status !== 404) { send.disabled = file.disabled = false; }
    };
    x.onerror = () => { bar.hidden = true; say("The upload stopped. Check that the app is still running, then try again.", "err"); send.disabled = file.disabled = false; };
    x.send(f);
  });
})();`;
