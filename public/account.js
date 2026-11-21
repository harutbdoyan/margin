// Account menu (who is signed in, API key, password, sign out), Models (which Claude model
// each feature uses), Usage (what Claude cost this month), and a Stop button for running requests.
(() => {
  "use strict";
  const A = window.lsAccount;
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v; else if (k.startsWith("on")) n[k] = v; else n.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids) if (c != null) n.append(c);
    return n;
  };
  const usd = x => "$" + (x < 0.01 && x > 0 ? x.toFixed(4) : x.toFixed(2));
  const KEY_TEXT = { settings: "Using the key you saved here.", env: "Using ANTHROPIC_API_KEY from the server's .env file.", null: "No key yet: Claude features won't work until you add one." };

  // ---------- Account tab ----------
  function accountTab(me) {
    const status = el("p", { class: "status" }, KEY_TEXT[me.apiKey] || KEY_TEXT.null);
    const keyIn = el("input", { class: "field", type: "password", placeholder: "sk-ant-…", autocomplete: "off", spellcheck: "false", "aria-label": "Anthropic API key" });
    const keyMsg = el("p", { class: "status", role: "status" });
    const removeKey = el("button", { class: "btn outline", type: "button", hidden: me.apiKey !== "settings" }, "Remove saved key");
    const saveKey = el("button", { class: "btn solid", type: "button" }, "Save key");
    saveKey.onclick = async () => {
      keyMsg.className = "status"; keyMsg.textContent = "Saving…";
      try { const r = await (await A.api("PUT", "/api/settings/api-key", { key: keyIn.value.trim() })).json(); me.apiKey = r.apiKey; keyIn.value = ""; status.textContent = KEY_TEXT[r.apiKey]; keyMsg.textContent = "Saved. It's stored encrypted on the server; the browser never sees it again."; removeKey.hidden = false; }
      catch (e) { keyMsg.className = "status err"; keyMsg.textContent = e.message; }
    };
    removeKey.onclick = async () => {
      const r = await (await A.api("DELETE", "/api/settings/api-key")).json(); me.apiKey = r.apiKey; status.textContent = KEY_TEXT[r.apiKey] || KEY_TEXT.null; removeKey.hidden = true; keyMsg.textContent = "Removed.";
    };
    const cur = el("input", { class: "field", type: "password", autocomplete: "current-password", "aria-label": "Current password", placeholder: "Current password" });
    const nxt = el("input", { class: "field", type: "password", autocomplete: "new-password", "aria-label": "New password", placeholder: "New password (12+ characters)" });
    const pwMsg = el("p", { class: "status", role: "status" });
    const savePw = el("button", { class: "btn outline", type: "button" }, "Change password");
    savePw.onclick = async () => {
      pwMsg.className = "status"; pwMsg.textContent = "Saving…";
      try { await A.api("POST", "/api/settings/password", { current: cur.value, next: nxt.value }); cur.value = nxt.value = ""; pwMsg.textContent = "Password changed. Other devices are signed out."; }
      catch (e) { pwMsg.className = "status err"; pwMsg.textContent = e.message; }
    };
    const signOut = el("button", { class: "btn outline danger", type: "button" }, "Sign out");
    signOut.onclick = async () => { try { await A.api("POST", "/api/auth/logout"); } finally { location.replace("/login"); } };
    return el("div", { class: "acct-pane" },
      el("p", { class: "sub" }, "Signed in as ", el("b", {}, me.email)),
      el("div", { class: "fl" }, el("span", {}, "Anthropic API key"), status, keyIn, el("div", { class: "dlg-actions" }, removeKey, el("div", { class: "right" }, saveKey)), keyMsg),
      el("div", { class: "fl" }, el("span", {}, "Password"), cur, nxt, el("div", { class: "dlg-actions" }, el("div", { class: "right" }, savePw)), pwMsg),
      el("div", { class: "dlg-actions" }, signOut));
  }

  // ---------- Models tab ----------
  function modelsTab() {
    const box = el("div", { class: "acct-pane" }, el("p", { class: "status" }, "Loading…"));
    A.api("GET", "/api/models").then(r => r.json()).then(d => {
      const rows = d.tasks.map(t => {
        const ms = el("select", { class: "btn", "aria-label": t.label + " model" }, ...d.models.map(m => el("option", { value: m.id, selected: m.id === t.model }, m.label)));
        const es = el("select", { class: "btn", "aria-label": t.label + " effort" }, ...d.efforts.map(x => el("option", { value: x, selected: x === t.effort }, x)));
        const changed = () => tr.classList.toggle("changed", ms.value !== t.default.model || es.value !== t.default.effort);
        ms.onchange = es.onchange = changed;
        const tr = el("tr", {}, el("td", {}, t.label), el("td", {}, ms), el("td", {}, es));
        tr._get = () => [t.task, { model: ms.value, effort: es.value }];
        tr._reset = () => { ms.value = t.default.model; es.value = t.default.effort; changed(); };
        changed();
        return tr;
      });
      const cap = el("input", { class: "field", type: "number", min: "0", step: "1", value: d.monthlyCapUSD || "", placeholder: "No limit", "aria-label": "Monthly limit in US dollars" });
      const msg = el("p", { class: "status", role: "status" });
      const save = el("button", { class: "btn solid", type: "button" }, "Save");
      const reset = el("button", { class: "btn outline", type: "button" }, "Reset to recommended");
      reset.onclick = () => rows.forEach(r => r._reset());
      save.onclick = async () => {
        msg.className = "status"; msg.textContent = "Saving…";
        try { await A.api("PUT", "/api/models", { tasks: Object.fromEntries(rows.map(r => r._get())), monthlyCapUSD: Number(cap.value) || 0 }); msg.textContent = "Saved. New requests use these models."; }
        catch (e) { msg.className = "status err"; msg.textContent = e.message; }
      };
      const prices = d.models.map(m => `${m.label} $${m.in}/$${m.out}`).join(" · ");
      box.replaceChildren(
        el("p", { class: "sub" }, "Which Claude model each feature uses. Highlighted rows differ from the recommended setting."),
        el("div", { class: "acct-table" }, el("table", { class: "vtable" }, el("thead", {}, el("tr", {}, el("th", {}, "Feature"), el("th", {}, "Model"), el("th", {}, "Effort"))), el("tbody", {}, ...rows))),
        el("p", { class: "status" }, "Price per million tokens, input/output: " + prices + "."),
        el("div", { class: "fl" }, el("span", {}, "Monthly limit (USD)"), cap, el("small", {}, "Claude stops answering once this month's cost reaches the limit. Leave empty for no limit.")),
        el("div", { class: "dlg-actions" }, reset, el("div", { class: "right" }, save)), msg);
    }).catch(e => { box.replaceChildren(el("p", { class: "status err" }, e.message)); });
    return box;
  }

  // ---------- Usage tab ----------
  function usageTab() {
    const box = el("div", { class: "acct-pane" }, el("p", { class: "status" }, "Loading…"));
    A.api("GET", "/api/usage").then(r => r.json()).then(d => {
      const month = new Date(d.since).toLocaleDateString(undefined, { month: "long", year: "numeric" });
      box.replaceChildren(
        el("p", { class: "sub" }, `${month}: `, el("b", {}, usd(d.total)), " so far."),
        d.rows.length
          ? el("div", { class: "acct-table" }, el("table", { class: "vtable" },
              el("thead", {}, el("tr", {}, el("th", {}, "Feature"), el("th", {}, "Model"), el("th", {}, "Calls"), el("th", {}, "Cost"))),
              el("tbody", {}, ...d.rows.map(r => el("tr", {}, el("td", {}, r.label), el("td", {}, r.model.replace("claude-", "")), el("td", {}, String(r.calls)), el("td", {}, usd(r.cost)))))))
          : el("p", { class: "status" }, "No Claude requests yet this month."),
        el("p", { class: "status" }, "Costs are estimated from token counts at list prices."));
    }).catch(e => { box.replaceChildren(el("p", { class: "status err" }, e.message)); });
    return box;
  }

  function openDialog(tab) {
    A.me().then(me => {
      const panes = { account: () => accountTab(me), models: modelsTab, usage: usageTab };
      const holder = el("div");
      const tabs = el("div", { class: "seg acct-tabs", role: "tablist" });
      const show = name => {
        tabs.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.t === name)));
        holder.replaceChildren(panes[name]());
      };
      for (const [t, label] of [["account", "Account"], ["models", "Models"], ["usage", "Usage"]]) {
        const b = el("button", { type: "button", role: "tab", "data-t": t }, label); b.onclick = () => show(t); tabs.append(b);
      }
      const close = el("button", { class: "btn solid", type: "button" }, "Done");
      const form = el("form", { onsubmit: e => e.preventDefault() }, el("h2", {}, "Account"), tabs, holder, el("div", { class: "dlg-actions" }, el("div", { class: "right" }, close)));
      const dlg = el("div", { class: "dialog acct-dialog" }, form);
      const ov = el("div", { class: "overlay", role: "dialog", "aria-modal": "true", "aria-label": "Account" }, dlg);
      const done = () => { ov.remove(); document.removeEventListener("keydown", esc); };
      const esc = e => { if (e.key === "Escape") done(); };
      close.onclick = done; ov.onclick = e => { if (e.target === ov) done(); };
      document.addEventListener("keydown", esc);
      document.body.append(ov);
      show(tab || "account");
    });
  }

  const css = document.createElement("style");
  css.textContent = `
    .acct-dialog { width: min(680px, 100%); }
    .acct-tabs { justify-self: start; }
    .acct-pane { display: grid; gap: 14px; }
    .acct-table { max-height: 46vh; overflow: auto; border: 1px solid var(--line); border-radius: 10px; padding: 0 8px; }
    .acct-table .vtable { table-layout: auto; }
    .acct-table td { vertical-align: middle; padding: 6px; }
    .acct-table select.btn { height: 30px; font-size: 13px; max-width: 140px; }
    .acct-table tr.changed td:first-child { color: var(--accent-text); font-weight: 600; }
    .ls-stop { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 90; display: inline-flex; align-items: center; gap: 8px;
      height: 36px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--ink);
      box-shadow: var(--shadow); font: 500 13.5px var(--font-ui); cursor: pointer; }
    .ls-stop::before { content: ""; width: 10px; height: 10px; border-radius: 2px; background: var(--danger, #b3261e); }
    .ls-stop:hover { border-color: var(--danger, #b3261e); }
    .ls-stop[hidden] { display: none; }
    .ks-overlay { z-index: 200; }
    .ks-dialog { width: min(520px, 100%); }
    .ks-form { display: grid; gap: 14px; }
    .ks-steps { margin: 0; padding-left: 20px; display: grid; gap: 12px; }
    .ks-steps a { color: var(--accent-text); }
    .ks-row { display: flex; gap: 8px; margin-top: 8px; }
    .ks-row .field { flex: 1; min-width: 0; }
    .ks-form .status.ok { color: var(--ok, #2e7d32); }`;
  document.head.append(css);

  // ---------- Stop button: shown while Claude is answering ----------
  const stop = el("button", { class: "ls-stop", type: "button", hidden: true, title: "Stop the answer Claude is writing" }, "Stop Claude");
  stop.onclick = () => A.stopAll();
  let showTimer = null;
  window.addEventListener("ls-claude-active", e => {
    clearTimeout(showTimer);
    if (e.detail.count > 0) showTimer = setTimeout(() => { stop.hidden = A.activeCount() === 0; }, 700); // not for quick requests
    else stop.hidden = true;
  });

  function addButtons() {
    document.body.append(stop);
    document.querySelectorAll("header.bar [data-skin-btn]").forEach(skin => {
      if (skin.parentElement.querySelector(".acct-btn")) return;
      const b = el("button", { class: "btn icon acct-btn", type: "button", "aria-label": "Account, models and usage", title: "Account, models and usage", onclick: () => openDialog() });
      b.innerHTML = '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>';
      skin.after(b);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addButtons); else addButtons();

  // ---------- First run with no key: a setup screen that checks the key before saving ----------
  const SKIP = "ls.keySetupSkipped";
  const skipped = () => { try { return sessionStorage.getItem(SKIP) === "1"; } catch (e) { return false; } };
  function keySetup(me) {
    const keyIn = el("input", { class: "field", type: "password", placeholder: "sk-ant-…", autocomplete: "off", spellcheck: "false", "aria-label": "Anthropic API key", required: true });
    const showB = el("button", { class: "btn outline", type: "button", "aria-pressed": "false" }, "Show");
    showB.onclick = () => { const s = keyIn.type === "password"; keyIn.type = s ? "text" : "password"; showB.textContent = s ? "Hide" : "Show"; showB.setAttribute("aria-pressed", String(s)); keyIn.focus(); };
    const msg = el("p", { class: "status", role: "status", "aria-live": "polite" });
    const go = el("button", { class: "btn solid", type: "submit" }, "Check and save");
    const skip = el("button", { class: "linkbtn", type: "button" }, "Skip for now");
    const done = () => { ov.remove(); };
    skip.onclick = () => { try { sessionStorage.setItem(SKIP, "1"); } catch (e) {} done(); };
    const form = el("form", { class: "ks-form", onsubmit: async e => {
      e.preventDefault();
      const key = keyIn.value.trim();
      if (!key) { msg.className = "status err"; msg.textContent = "Paste your key first."; keyIn.focus(); return; }
      go.disabled = true; msg.className = "status"; msg.textContent = "Checking your key with Anthropic…";
      try {
        const r = await (await A.api("PUT", "/api/settings/api-key", { key })).json();
        me.apiKey = r.apiKey; keyIn.value = "";
        msg.className = "status ok"; msg.textContent = "Connected. Claude is ready.";
        setTimeout(done, 1100);
      } catch (x) { msg.className = "status err"; msg.textContent = x.message || "That didn't work. Try again."; go.disabled = false; keyIn.focus(); }
    } },
      el("h2", {}, "Connect Claude"),
      el("p", { class: "sub" }, "Chat, explanations and quizzes use your own Anthropic API key. It's checked, then stored encrypted on this computer. The browser never sees it again."),
      el("ol", { class: "ks-steps" },
        el("li", {}, "Create a key at ", el("a", { href: "https://console.anthropic.com/settings/keys", target: "_blank", rel: "noopener noreferrer" }, "console.anthropic.com"), ". Choose Create Key and copy it."),
        el("li", {}, "Paste it here:", el("div", { class: "ks-row" }, keyIn, showB))),
      msg,
      el("div", { class: "dlg-actions" }, skip, el("div", { class: "right" }, go)),
      el("p", { class: "status" }, "You can change or remove the key later under Account."));
    const ov = el("div", { class: "overlay ks-overlay", role: "dialog", "aria-modal": "true", "aria-label": "Connect Claude" }, el("div", { class: "dialog ks-dialog" }, form));
    document.body.append(ov);
    setTimeout(() => keyIn.focus(), 50);
  }
  A.me().then(me => {
    if (me.apiKey || skipped()) return;
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => keySetup(me)); else keySetup(me);
  }).catch(() => {});
})();
