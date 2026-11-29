// Account menu (who is signed in, AI provider and key, password, sign out), Models (which model
// each feature uses), Usage (what the AI cost this month), the "Connect an AI" window and a Stop
// button for running requests.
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
  let providersP = null;
  const providers = () => (providersP = providersP || A.api("GET", "/api/ai/providers").then(r => r.json()).catch(e => { providersP = null; throw e; }));

  function aiText(ai) {
    if (!ai || !ai.ready) return "Not connected yet. Everything works without AI; AI tools ask for a key when you use them.";
    const others = (ai.providers || []).filter(p => p.ready && !p.isDefault).length;
    return `AI tools use ${ai.label} by default` + (others ? `. Under Models you can pick models from your other connected provider${others > 1 ? "s" : ""} for any feature.` : ".");
  }
  const sourceText = p => p.source === "env" ? "key from the server's .env file" : p.source === "settings" ? "key saved here" : "no key";

  // ---------- "Connect an AI" window ----------
  // Resolves true once AI is ready to use, false if you close it. Several callers share one window.
  // opts: { fromAccount, provider (open on this provider) }
  let pending = null;
  function requestKey(reason, opts) {
    if (pending) return pending;
    pending = new Promise(resolve => A.me().then(me => connectDialog(me, reason, ok => { pending = null; resolve(ok); }, opts || {})).catch(() => { pending = null; resolve(false); }));
    return pending;
  }
  A.requestKey = requestKey;

  async function connectDialog(me, reason, finish, opts) {
    let info;
    try { info = await providers(); } catch (e) { finish(false); return; }
    const mine = id => ((me.ai && me.ai.providers) || []).find(p => p.id === id);
    const start = opts.provider || (me.ai && me.ai.ready ? (info.providers.find(p => !mine(p.id)) || {}).id : null) || (me.ai && me.ai.provider) || "anthropic";
    const msg = el("p", { class: "status", role: "status", "aria-live": "polite" }, reason || "");
    if (reason) msg.className = "status err";

    const provSel = el("select", { class: "btn ai-prov", "aria-label": "AI provider" }, ...info.providers.map(p => el("option", { value: p.id, selected: p.id === start }, p.label + (mine(p.id) && mine(p.id).ready ? " (connected)" : ""))));
    const link = el("a", { target: "_blank", rel: "noopener noreferrer" });
    const keyStep = el("li", {}, el("span", { class: "ai-keyline" }));
    const baseIn = el("input", { class: "field", type: "url", placeholder: "http://localhost:11434/v1", autocomplete: "off", spellcheck: "false", "aria-label": "Server address", value: (mine("custom") && mine("custom").baseURL) || "" });
    const baseRow = el("li", { hidden: true }, "Server address (OpenAI-compatible, e.g. Ollama, LM Studio):", el("div", { class: "ks-row" }, baseIn));
    const keyIn = el("input", { class: "field", type: "password", autocomplete: "off", spellcheck: "false", "aria-label": "API key" });
    const showB = el("button", { class: "btn outline", type: "button", "aria-pressed": "false" }, "Show");
    showB.onclick = () => { const s = keyIn.type === "password"; keyIn.type = s ? "text" : "password"; showB.textContent = s ? "Hide" : "Show"; showB.setAttribute("aria-pressed", String(s)); keyIn.focus(); };
    const keyRow = el("li", {}, el("span", { class: "ai-pastelabel" }, "Paste it here:"), el("div", { class: "ks-row" }, keyIn, showB));
    // shown when "Other" (a local AI such as Ollama or LM Studio) is chosen
    const localNote = el("aside", { class: "ai-note", hidden: true, "aria-label": "Note about local AI" },
      el("strong", {}, "Note: using a local AI"),
      el("ul", {},
        el("li", {}, "Start its server first. Ollama: ", el("code", {}, "http://localhost:11434/v1"), ". LM Studio (turn on its server): ", el("code", {}, "http://localhost:1234/v1"), "."),
        el("li", {}, "“localhost” is the computer this app runs on. Your requests and files stay there, at no cost."),
        el("li", {}, "Reading pages, screenshots and photos needs a model that can see images, such as Qwen2.5-VL, Gemma 3 or LLaVA."),
        el("li", {}, "Small models make more mistakes in quizzes, timetables and study plans. Bigger models work better but are slower."),
        el("li", {}, "Long files can be cut off: raise the context length in Ollama or LM Studio.")));
    const defBox = el("input", { type: "checkbox" });
    const defRow = el("label", { class: "toggle ai-default" }, defBox, " Use it by default for all AI tools");

    // step 2 (providers other than Anthropic): which model each kind of task uses when this provider is the default
    const tierBox = el("div", { class: "ai-tiers", hidden: true });
    const tierSel = {};
    for (const t of info.tiers) {
      tierSel[t.id] = el("select", { class: "btn", "aria-label": t.label + " model" });
      tierBox.append(el("label", { class: "fl" }, el("span", {}, t.label + (t.id === "smart" ? ": chat, quizzes, study materials, longer explanations, reading your timetable and program" : t.id === "balanced" ? ": short explanations, notes, definitions, timetable updates, page reading, topics" : ": reading file and course details, size checks")), tierSel[t.id]));
    }

    const go = el("button", { class: "btn solid", type: "submit" }, "Check and save");
    const skip = el("button", { class: "linkbtn", type: "button" }, opts.fromAccount ? "Cancel" : "Not now");
    let stage = "key", connectedNow = false;

    function paint() {
      const p = info.providers.find(x => x.id === provSel.value), m = mine(p.id);
      const line = keyStep.querySelector(".ai-keyline");
      if (p.keyUrl) { link.href = p.keyUrl; link.textContent = new URL(p.keyUrl).host; line.replaceChildren("Create an API key at ", link, ", then copy it."); }
      else line.replaceChildren("If your server needs an API key, have it ready. Local servers usually don't.");
      baseRow.hidden = localNote.hidden = !p.needsBase;
      keyIn.placeholder = p.keyHint || "";
      keyRow.querySelector(".ai-pastelabel").textContent =
        p.keyOptional ? "API key (optional):" :
        m && m.source === "settings" ? "Paste a new key, or leave it empty to keep the saved one:" :
        m && m.source === "env" ? "Paste a key, or leave it empty to use the key from the server's .env file:" :
        "Paste it here:";
      // nothing usable yet: it becomes the default anyway; already the default: stays so
      const none = !(me.ai && me.ai.ready), isDef = !!(m && m.isDefault);
      defBox.checked = none || isDef; defBox.disabled = none || isDef;
      defRow.hidden = false;
    }
    provSel.onchange = () => { stage = "key"; tierBox.hidden = true; go.textContent = "Check and save"; msg.textContent = ""; paint(); };

    const prevFocus = document.activeElement;
    const close = ok => {
      ov.remove(); document.removeEventListener("keydown", esc);
      if (prevFocus && prevFocus.focus && prevFocus.isConnected) try { prevFocus.focus(); } catch (e) {}
      finish(ok);
    };
    const esc = e => { if (e.key === "Escape") close(connectedNow || !!(me.ai && me.ai.ready)); };
    skip.onclick = () => close(connectedNow || !!(me.ai && me.ai.ready));

    const form = el("form", { class: "ks-form", onsubmit: async e => {
      e.preventDefault();
      go.disabled = true; msg.className = "status";
      try {
        if (stage === "key") {
          msg.textContent = "Checking with the provider…";
          const r = await (await A.api("PUT", "/api/settings/ai", { provider: provSel.value, key: keyIn.value.trim(), baseURL: baseIn.value.trim(), makeDefault: defBox.checked })).json();
          me.ai = r.ai; keyIn.value = "";
          if (provSel.value === "anthropic") { connectedNow = true; msg.className = "status ok"; msg.textContent = "Connected. AI tools are ready."; setTimeout(() => close(true), 900); return; }
          // other providers: confirm which model each kind of task uses
          const tiers = (mine(provSel.value) || {}).tiers || {};
          for (const t of info.tiers) {
            const want = tiers[t.id], ids = r.models.includes(want) || !want ? r.models : [want].concat(r.models);
            tierSel[t.id].replaceChildren(...ids.map(id => el("option", { value: id, selected: id === want }, id)));
          }
          tierBox.hidden = false; stage = "tiers"; go.textContent = "Use these models";
          msg.className = "status ok"; msg.textContent = "Key works. Check which model each kind of task uses (you can also pick models per feature under Models):";
        } else {
          const body = Object.fromEntries(info.tiers.map(t => [t.id, tierSel[t.id].value]));
          const r = await (await A.api("PUT", "/api/settings/ai/tiers", { provider: provSel.value, ...body })).json();
          me.ai = r.ai; connectedNow = true; msg.className = "status ok"; msg.textContent = "Connected. AI tools are ready.";
          setTimeout(() => close(true), 900); return;
        }
      } catch (x) { msg.className = "status err"; msg.textContent = x.message || "That didn't work. Try again."; }
      go.disabled = false;
    } },
      el("h2", {}, "Connect an AI"),
      el("p", { class: "sub" }, "AI tools (chat, explanations, quizzes, study materials) use your own API key. It's checked, then stored encrypted on this computer. The browser never sees it again. You can connect several providers."),
      el("label", { class: "fl" }, el("span", {}, "Provider"), provSel),
      el("ol", { class: "ks-steps" }, baseRow, keyStep, keyRow),
      localNote, defRow, tierBox, msg,
      el("div", { class: "dlg-actions" }, skip, el("div", { class: "right" }, go)),
      opts.fromAccount ? null : el("p", { class: "status" }, "You can change this any time under Account → AI providers."));
    const ov = el("div", { class: "overlay ks-overlay", role: "dialog", "aria-modal": "true", "aria-label": "Connect an AI" }, el("div", { class: "dialog ks-dialog" }, form));
    document.addEventListener("keydown", esc);
    document.body.append(ov);
    paint();
    setTimeout(() => (baseRow.hidden ? keyIn : baseIn).focus(), 50);
  }

  // ---------- Account tab ----------
  function accountTab(me) {
    const status = el("p", { class: "status" });
    const list = el("div", { class: "ai-list" });
    const keyMsg = el("p", { class: "status", role: "status" });
    const add = el("button", { class: "btn solid", type: "button" });
    const act = async (fn, okText) => {
      try { const r = await fn(); if (r && r.ai) me.ai = r.ai; paintAI(); keyMsg.className = "status"; keyMsg.textContent = okText || ""; }
      catch (e) { keyMsg.className = "status err"; keyMsg.textContent = e.message; }
    };
    function paintAI() {
      status.textContent = aiText(me.ai);
      const rows = ((me.ai && me.ai.providers) || []).map(p => {
        const line = p.ready ? (p.isDefault ? "Default · " : "Connected · ") + sourceText(p) + (p.baseURL ? " · " + p.baseURL : "") : "Not finished: choose its models (Edit)";
        const makeDef = p.ready && !p.isDefault ? el("button", { class: "btn outline sm", type: "button", onclick: () => act(async () => (await A.api("PUT", "/api/settings/ai/default", { provider: p.id })).json(), p.label + " is now the default.") }, "Make default") : null;
        const edit = el("button", { class: "btn outline sm", type: "button", onclick: async () => { await requestKey(null, { fromAccount: true, provider: p.id }); paintAI(); } }, "Edit");
        const rm = p.source === "env" ? null : el("button", { class: "btn outline sm danger", type: "button" }, "Remove");
        if (rm) rm.onclick = () => {
          if (rm.dataset.sure !== "1") { rm.dataset.sure = "1"; rm.textContent = "Click again to remove"; return; }
          act(async () => (await A.api("DELETE", "/api/settings/ai/" + encodeURIComponent(p.id))).json(), p.label + " removed.");
        };
        return el("div", { class: "ai-row" }, el("div", {}, el("b", {}, p.label), el("small", {}, line)), el("div", { class: "ai-btns" }, makeDef, edit, rm));
      });
      list.replaceChildren(...rows);
      list.hidden = !rows.length;
      add.textContent = rows.some(r => r) ? "Add another provider" : "Connect an AI";
    }
    add.onclick = async () => { await requestKey(null, { fromAccount: true }); paintAI(); keyMsg.textContent = ""; };
    paintAI();
    const cur = el("input", { class: "field", type: "password", autocomplete: "current-password", "aria-label": "Current password", placeholder: "Current password" });
    const nxt = el("input", { class: "field", type: "password", autocomplete: "new-password", "aria-label": "New password", placeholder: "New password (12+ characters)" });
    const nxt2 = el("input", { class: "field", type: "password", autocomplete: "new-password", "aria-label": "Repeat new password", placeholder: "Repeat new password" });
    const pwMsg = el("p", { class: "status", role: "status" });
    const savePw = el("button", { class: "btn outline", type: "button" }, "Change password");
    savePw.onclick = async () => {
      if (nxt.value !== nxt2.value) { pwMsg.className = "status err"; pwMsg.textContent = "The two new passwords don't match."; nxt2.focus(); return; }
      savePw.disabled = true; pwMsg.className = "status"; pwMsg.textContent = "Saving…";
      try {
        const r = await (await A.api("POST", "/api/settings/password", { current: cur.value, next: nxt.value })).json();
        if (r && r.csrf && A.setCsrf) A.setCsrf(r.csrf);
        cur.value = nxt.value = nxt2.value = "";
        pwMsg.textContent = "Password changed. Other devices are signed out.";
      } catch (e) {
        pwMsg.className = "status err"; pwMsg.textContent = e.message;
      } finally {
        savePw.disabled = false;
      }
    };
    const signOut = el("button", { class: "btn outline danger", type: "button" }, "Sign out");
    signOut.onclick = async () => { try { await A.api("POST", "/api/auth/logout"); } finally { A.toLogin(); } };
    return el("div", { class: "acct-pane" },
      el("p", { class: "sub" }, "Signed in as ", el("b", {}, me.email)),
      el("div", { class: "fl" }, el("span", {}, "AI providers"), status, list, el("div", { class: "dlg-actions" }, el("div", { class: "right" }, add)), keyMsg),
      el("div", { class: "fl" }, el("span", {}, "Password"), cur, nxt, nxt2, el("div", { class: "dlg-actions" }, el("div", { class: "right" }, savePw)), pwMsg),
      el("div", { class: "dlg-actions" }, signOut));
  }

  // ---------- Models tab ----------
  function modelsTab() {
    const box = el("div", { class: "acct-pane" }, el("p", { class: "status" }, "Loading your providers' models…"));
    A.api("GET", "/api/models").then(r => r.json()).then(d => {
      // an older server (started before an update) answers in its old format
      if (!d || !Array.isArray(d.groups) || !Array.isArray(d.tasks)) {
        box.replaceChildren(el("p", { class: "status err" }, "The app's server is running an older version. Restart it (stop it, then run npm start again) and reload this page."));
        return;
      }
      if (!d.groups.length) {
        const c = el("button", { class: "btn solid", type: "button", onclick: async () => { if (await requestKey(null, { fromAccount: true })) box.replaceWith(modelsTab()); } }, "Connect an AI");
        box.replaceChildren(el("p", { class: "sub" }, "Connect an AI provider first. Then each feature can use any of its models."), el("div", { class: "dlg-actions" }, el("div", { class: "right" }, c)));
        return;
      }
      // one flat list of choices; options are grouped by provider
      const choices = [];
      const optionsFor = sel => d.groups.map(g => el("optgroup", { label: g.label }, ...g.models.map(m => {
        const i = choices.findIndex(c => c.provider === g.provider && c.model === m.id);
        const idx = i >= 0 ? i : choices.push({ provider: g.provider, model: m.id }) - 1;
        return el("option", { value: String(idx), selected: sel && sel.provider === g.provider && sel.model === m.id }, m.label);
      })));
      const find = r => String(choices.findIndex(c => c.provider === r.provider && c.model === r.model));
      const rows = d.tasks.map(t => {
        const ms = el("select", { class: "btn", "aria-label": t.label + " model" }, ...optionsFor(t.current));
        const es = el("select", { class: "btn", "aria-label": t.label + " effort" }, ...d.efforts.map(x => el("option", { value: x, selected: x === t.current.effort }, x)));
        const pick = () => choices[+ms.value] || t.current;
        const changed = () => {
          const c = pick();
          es.disabled = c.provider !== "anthropic"; es.title = es.disabled ? "Effort applies to Claude only" : "";
          tr.classList.toggle("changed", c.provider !== t.default.provider || c.model !== t.default.model || es.value !== t.default.effort);
        };
        ms.onchange = es.onchange = changed;
        const tr = el("tr", {}, el("td", {}, t.label), el("td", {}, ms), el("td", {}, es));
        tr._get = () => [t.task, { ...pick(), effort: es.value }];
        tr._reset = () => { const i = find(t.default); if (i !== "-1") ms.value = i; es.value = t.default.effort; changed(); };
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
      const names = d.groups.map(g => g.label).join(", ");
      const notes = [
        `Models from your connected provider${d.groups.length > 1 ? "s" : ""}: ${names}. Recommended = the default provider's model for that kind of task.`,
        d.prices.length ? "Claude prices per million tokens, input/output: " + d.prices.map(m => `${m.label} $${m.in}/$${m.out}`).join(" · ") + "." : null,
        d.groups.some(g => g.provider !== "anthropic") ? "Costs of other providers aren't known here; Usage shows their token counts." : null
      ].filter(Boolean);
      box.replaceChildren(
        el("p", { class: "sub" }, "Which model each feature uses. Highlighted rows differ from the recommended setting."),
        el("div", { class: "acct-table" }, el("table", { class: "vtable" }, el("thead", {}, el("tr", {}, el("th", {}, "Feature"), el("th", {}, "Model"), el("th", {}, "Effort"))), el("tbody", {}, ...rows))),
        ...notes.map(n => el("p", { class: "status" }, n)),
        el("div", { class: "fl" }, el("span", {}, "Monthly limit for Claude (USD)"), cap, el("small", {}, "Claude requests stop once this month's Claude cost reaches the limit. Leave empty for no limit. Other providers: set a limit in their dashboard.")),
        el("div", { class: "dlg-actions" }, reset, el("div", { class: "right" }, save)), msg);
    }).catch(e => { box.replaceChildren(el("p", { class: "status err" }, e.message)); });
    return box;
  }

  // ---------- Usage tab ----------
  function usageTab() {
    const box = el("div", { class: "acct-pane" }, el("p", { class: "status" }, "Loading…"));
    A.api("GET", "/api/usage").then(r => r.json()).then(d => {
      const month = new Date(d.since).toLocaleDateString(undefined, { month: "long", year: "numeric" });
      box.replaceChildren(...[
        !d.rows.length ? el("p", { class: "sub" }, `${month}: no AI requests yet.`)
          : d.rows.some(r => /^claude-/.test(r.model))
          ? el("p", { class: "sub" }, `${month}: `, el("b", {}, usd(d.total)), " of Claude use so far.")
          : el("p", { class: "sub" }, `${month}: costs aren't tracked for this provider. Token counts are below; see your provider's dashboard for prices.`),
        d.rows.length
          ? el("div", { class: "acct-table" }, el("table", { class: "vtable" },
              el("thead", {}, el("tr", {}, el("th", {}, "Feature"), el("th", {}, "Model"), el("th", {}, "Calls"), el("th", {}, "Tokens in/out"), el("th", {}, "Cost"))),
              el("tbody", {}, ...d.rows.map(r => el("tr", {}, el("td", {}, r.label), el("td", {}, r.model.replace("claude-", "")), el("td", {}, String(r.calls)), el("td", {}, `${r.input || 0}/${r.output || 0}`), el("td", {}, /^claude-/.test(r.model) ? usd(r.cost) : "–"))))))
          : null,
        d.rows.length ? el("p", { class: "status" }, "Claude costs are estimated from token counts at list prices. Other providers show tokens only.") : null].filter(Boolean));
    }).catch(e => { box.replaceChildren(el("p", { class: "status err" }, e.message)); });
    return box;
  }

  // ---------- AI apps tab: personal access tokens for the MCP endpoint ----------
  function appsTab() {
    const url = location.origin + "/mcp";
    const SCOPES = [["read", "Read only"], ["write", "Read and add"]];
    const scopeSelect = (value, label) => el("select", { class: "btn", "aria-label": label }, ...SCOPES.map(([v, l]) => el("option", { value: v, selected: v === value }, l)));
    const list = el("div", { class: "ai-list" });
    const noTokens = el("small", { class: "status" }, "No connected apps yet. Create a token above to connect one.");
    const changes = el("div", { class: "ai-list" });
    const moreChanges = el("button", { class: "btn outline sm", type: "button", hidden: true }, "Show more");
    const noChanges = el("small", { class: "status" }, "Nothing yet. Changes appear here with an Undo button.");
    const msg = el("p", { class: "status", role: "status" });
    const shown = el("div", { class: "ai-note", hidden: true });
    const name = el("input", { class: "field", type: "text", maxlength: "60", "aria-label": "Token name", placeholder: "Name, e.g. Claude Code on my laptop" });
    const scope = scopeSelect("read", "Access for the new token");
    const create = el("button", { class: "btn solid", type: "button" }, "Create token");
    const when = t => t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "never";
    const at = t => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const say = (text, err) => { msg.className = "status" + (err ? " err" : ""); msg.textContent = text; };
    const copyField = (text, label) => {
      const f = el("input", { class: "field mono", type: "text", readonly: true, value: text, "aria-label": label, onfocus: e => e.target.select() });
      const b = el("button", { class: "btn outline sm", type: "button" }, "Copy");
      b.onclick = async () => { f.select(); try { await navigator.clipboard.writeText(text); } catch { document.execCommand("copy"); } b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1500); };
      return el("div", { class: "ks-row" }, f, b);
    };
    let paintSeq = 0, changeLimit = 20, lastLog = [];
    function renderChanges() {
      const slice = lastLog.slice(0, changeLimit);
      changes.replaceChildren(...slice.map(c => {
        let undone = !!c.undone;
        const undo = el("button", { class: "btn outline sm", type: "button", disabled: undone }, undone ? "Undone" : "Undo");
        undo.onclick = async () => {
          if (undo.disabled) return;
          undo.disabled = true;
          try {
            await A.api("POST", "/api/settings/ai-changes/" + c.id + "/undo");
            undone = true;
            say("Undone: " + c.summary);
            paint();
          } catch (e) {
            say(e.message, true);
          } finally {
            if (!undone) undo.disabled = false;
          }
        };
        return el("div", { class: "ai-row" + (c.undone ? " undone" : "") }, el("div", {}, el("b", {}, c.summary), el("small", {}, c.app + " · " + at(c.ts))), el("div", { class: "ai-btns" }, undo));
      }));
      changes.hidden = !lastLog.length;
      noChanges.hidden = !!lastLog.length;
      const left = lastLog.length - slice.length;
      moreChanges.hidden = left <= 0;
      if (left > 0) moreChanges.textContent = `Show ${Math.min(20, left)} more (${left} remaining)`;
    }
    moreChanges.onclick = () => { changeLimit += 20; renderChanges(); };
    async function paint() {
      const seq = ++paintSeq;
      try {
        const [{ tokens }, { changes: log }] = await Promise.all([
          A.api("GET", "/api/settings/tokens").then(r => r.json()),
          A.api("GET", "/api/settings/ai-changes").then(r => r.json())
        ]);
        if (seq !== paintSeq) return;
        list.replaceChildren(...tokens.map(t => {
          let curScope = t.scope;
          const rm = el("button", { class: "btn outline sm danger", type: "button" }, "Revoke");
          rm.onclick = async () => {
            if (rm.dataset.sure !== "1") { rm.dataset.sure = "1"; rm.textContent = "Click again to revoke"; return; }
            rm.disabled = true;
            try { await A.api("DELETE", "/api/settings/tokens/" + encodeURIComponent(t.id)); say("“" + t.name + "” can't connect any more."); paint(); }
            catch (e) { say(e.message, true); rm.disabled = false; }
          };
          // the app keeps its token: a new access level applies from its next request
          const acc = scopeSelect(curScope, "Access for " + t.name);
          acc.onchange = async () => {
            const nextScope = acc.value;
            acc.disabled = true;
            try {
              await A.api("PATCH", "/api/settings/tokens/" + encodeURIComponent(t.id), { scope: nextScope });
              curScope = nextScope;
              say(nextScope === "write" ? "“" + t.name + "” can now add reviews, notes, flashcards, courses and files." : "“" + t.name + "” can only read now.");
            } catch (e) {
              acc.value = curScope;
              say(e.message, true);
            } finally {
              acc.disabled = false;
            }
          };
          return el("div", { class: "ai-row" }, el("div", {}, el("b", {}, t.name), el("small", {}, "Created " + when(t.created) + " · last used " + when(t.lastUsed))), el("div", { class: "ai-btns" }, acc, rm));
        }));
        list.hidden = !tokens.length;
        noTokens.hidden = !!tokens.length;
        lastLog = Array.isArray(log) ? log : [];
        renderChanges();
      } catch (e) {
        if (seq === paintSeq) say(e.message, true);
      }
    }
    create.onclick = async () => {
      if (create.disabled) return;
      create.disabled = true;
      say("");
      try {
        const t = await (await A.api("POST", "/api/settings/tokens", { name: name.value, scope: scope.value })).json();
        name.value = "";
        shown.replaceChildren(
          el("b", {}, "Copy your token now. It won't be shown again."),
          copyField(t.token, "Access token"),
          el("p", {}, "Claude Code: run this in a terminal"),
          copyField(`claude mcp add --transport http study-manager ${url} --header "Authorization: Bearer ${t.token}"`, "Claude Code command"),
          el("p", {}, "Claude Desktop: add this under \"mcpServers\" in claude_desktop_config.json, then reopen it (a connector added in Settings can't reach this computer). Or run npm run connect:claude in the app's folder to set up both apps."),
          copyField(JSON.stringify({ "study-manager": { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:${STUDY_MANAGER_AUTH}"], env: { STUDY_MANAGER_AUTH: "Bearer " + t.token } } }), "Claude Desktop config"),
          el("p", {}, "Other apps (Cursor, …): server address and header"),
          copyField(JSON.stringify({ url, headers: { Authorization: "Bearer " + t.token } }), "Connection settings"));
        shown.hidden = false;
        paint();
      } catch (e) {
        say(e.message, true);
      } finally {
        create.disabled = false;
      }
    };
    const onCol = e => {
      const col = e && e.detail && e.detail.col;
      if (col === "marks" || col === "*") paint();
    };
    window.addEventListener("ls-col-change", onCol);
    paint();
    const pane = el("div", { class: "acct-pane" },
      el("p", { class: "sub" }, "Let an AI app such as Claude Code, Claude Desktop or Cursor use your courses, slide text, timetable, marks and flashcards (MCP). Each app gets its own token, which you can revoke here; changing your password revokes them all."),
      el("ul", { class: "ai-scopes" },
        el("li", {}, el("b", {}, "Read only: "), "it can read, including pulling your course PDFs into the chat, and can't change anything."),
        el("li", {}, el("b", {}, "Read and add: "), "it can also record flashcard reviews, add to the notes on your marks, create flashcards and courses, and upload PDFs or Markdown notes into your courses, including files on this computer by their path. It can't delete or overwrite anything, and you can undo each change below.")),
      el("div", { class: "fl" }, el("span", {}, "Server address"), copyField(url, "Server address"),
        location.hostname === "localhost" || location.hostname === "127.0.0.1" ? el("small", { class: "status" }, "This address only works on this computer.") : null),
      el("div", { class: "fl" }, el("span", {}, "New token"), el("div", { class: "ks-row" }, name, scope, create), shown, msg),
      el("div", { class: "fl" }, el("span", {}, "Connected apps"), noTokens, list),
      el("div", { class: "fl" }, el("span", {}, "Recent changes by AI apps"), noChanges, changes, el("div", { class: "dlg-actions" }, moreChanges)));
    pane._cleanup = () => window.removeEventListener("ls-col-change", onCol);
    return pane;
  }

  // the main interface opens this window with /app.html?action=account
  let openAccountCtl = null;
  A.openDialog = tab => openDialog(tab);
  function openDialog(tab) {
    const VALID = ["account", "models", "usage", "apps"];
    const want = VALID.includes(tab) ? tab : "account";
    if (openAccountCtl) { openAccountCtl.show(want); return; }
    const prevFocus = document.activeElement;
    let opening = true;
    openAccountCtl = { show: () => {} };
    A.me().then(me => {
      if (!opening) return;
      const panes = { account: () => accountTab(me), models: modelsTab, usage: usageTab, apps: appsTab };
      const holder = el("div");
      const tabs = el("div", { class: "seg acct-tabs", role: "tablist", "aria-label": "Account sections" });
      let currentPane = null;
      const cleanupPane = () => { if (currentPane && typeof currentPane._cleanup === "function") { try { currentPane._cleanup(); } catch (e) {} } currentPane = null; };
      const show = name => {
        const key = VALID.includes(name) ? name : "account";
        cleanupPane();
        tabs.querySelectorAll("button").forEach(b => {
          const on = b.dataset.t === key;
          b.setAttribute("aria-selected", String(on));
          b.tabIndex = on ? 0 : -1;
        });
        currentPane = panes[key]();
        holder.replaceChildren(currentPane);
      };
      const tabBtns = [];
      for (const [t, label] of [["account", "Account"], ["models", "Models"], ["usage", "Usage"], ["apps", "AI apps"]]) {
        const b = el("button", { type: "button", role: "tab", "data-t": t, "aria-selected": "false", tabindex: "-1" }, label);
        b.onclick = () => show(t);
        tabs.append(b);
        tabBtns.push(b);
      }
      tabs.addEventListener("keydown", e => {
        const i = tabBtns.indexOf(document.activeElement);
        if (i < 0) return;
        let next = i;
        if (e.key === "ArrowRight") next = (i + 1) % tabBtns.length;
        else if (e.key === "ArrowLeft") next = (i - 1 + tabBtns.length) % tabBtns.length;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = tabBtns.length - 1;
        else return;
        e.preventDefault();
        show(tabBtns[next].dataset.t);
        tabBtns[next].focus();
      });
      const close = el("button", { class: "btn solid", type: "button" }, "Done");
      const form = el("form", { onsubmit: e => e.preventDefault() }, el("h2", {}, "Account"), tabs, holder, el("div", { class: "dlg-actions" }, el("div", { class: "right" }, close)));
      const dlg = el("div", { class: "dialog acct-dialog" }, form);
      const ov = el("div", { class: "overlay", role: "dialog", "aria-modal": "true", "aria-label": "Account" }, dlg);
      const done = () => {
        opening = false; openAccountCtl = null;
        cleanupPane();
        ov.remove(); document.removeEventListener("keydown", onKey);
        if (prevFocus && prevFocus.focus && prevFocus.isConnected) try { prevFocus.focus(); } catch (e) {}
      };
      // Escape closes the top window only: the Connect window handles its own; Tab stays trapped inside
      const onKey = e => {
        if (document.querySelector(".ks-overlay")) return;
        if (e.key === "Escape") { done(); return; }
        if (e.key === "Tab") {
          const focusables = [...dlg.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')].filter(n => !n.hidden && n.offsetParent !== null);
          if (!focusables.length) return;
          const first = focusables[0], last = focusables[focusables.length - 1];
          if (e.shiftKey && (document.activeElement === first || !dlg.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && (document.activeElement === last || !dlg.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
        }
      };
      close.onclick = done; ov.onclick = e => { if (e.target === ov) done(); };
      document.addEventListener("keydown", onKey);
      document.body.append(ov);
      openAccountCtl = { show: t => { show(t); const active = tabs.querySelector('[aria-selected="true"]'); if (active) active.focus(); } };
      openAccountCtl.show(want);
    }).catch(() => { opening = false; openAccountCtl = null; });
  }

  const css = document.createElement("style");
  css.textContent = `
    .acct-dialog { width: min(680px, 100%); }
    .acct-tabs { justify-self: start; }
    .acct-pane { display: grid; gap: 14px; }
    .acct-table { max-height: 46vh; overflow: auto; border: 1px solid var(--line); border-radius: 10px; padding: 0 8px; }
    .acct-table .vtable { table-layout: auto; }
    .acct-table td { vertical-align: middle; padding: 6px; }
    .acct-table select.btn { height: 30px; font-size: 13px; max-width: 200px; }
    .acct-table tr.changed td:first-child { color: var(--accent-text); font-weight: 600; }
    .ls-stop { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 90; display: inline-flex; align-items: center; gap: 8px;
      height: 36px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--ink);
      box-shadow: var(--shadow); font: 500 13.5px var(--font-ui); cursor: pointer; }
    .ls-stop::before { content: ""; width: 10px; height: 10px; border-radius: 2px; background: var(--danger, #b3261e); }
    .ls-stop:hover { border-color: var(--danger, #b3261e); }
    .ls-stop[hidden] { display: none; }
    .ks-overlay { z-index: 200; }
    .ks-dialog { width: min(540px, 100%); }
    .ks-form { display: grid; gap: 14px; }
    .ks-steps { margin: 0; padding-left: 20px; display: grid; gap: 12px; }
    .ks-steps li[hidden], .ai-tiers[hidden] { display: none; }
    .ks-steps a { color: var(--accent-text); }
    .ks-row { display: flex; gap: 8px; margin-top: 8px; }
    .ks-row .field { flex: 1; min-width: 0; }
    .ai-prov { justify-self: start; min-width: 240px; }
    .ai-note { border-left: 3px solid var(--accent, #7a6cf0); background: var(--surface-2, rgba(127,127,127,.08)); border-radius: 8px; padding: 10px 14px; font-size: var(--fs-sm, 13px); line-height: 1.5; }
    .ai-note[hidden] { display: none; }
    .ai-note ul { margin: 6px 0 0; padding-left: 18px; display: grid; gap: 4px; }
    .ai-note code { font-size: .95em; overflow-wrap: anywhere; }
    .ai-tiers { display: grid; gap: 10px; }
    .ai-tiers select { width: 100%; }
    .ai-list { display: grid; gap: 8px; }
    .ai-list[hidden] { display: none; }
    .ai-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; }
    .ai-row > div:first-child { min-width: 0; overflow-wrap: anywhere; }
    .ai-row small { display: block; color: var(--muted); }
    .ai-btns { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; flex: none; }
    .ai-default[hidden] { display: none; }
    .acct-table select.btn { max-width: 240px; }
    .ks-form .status.ok { color: var(--ok, #2e7d32); }
    .field.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; }
    .ai-note p { margin: 10px 0 0; }
    .ai-scopes { margin: 0; padding-left: 18px; display: grid; gap: 4px; font-size: var(--fs-sm, 13px); line-height: 1.5; color: var(--text-2, inherit); }
    .ai-row.undone b { color: var(--muted); text-decoration: line-through; font-weight: 500; }
    .ai-btns select.btn { height: 30px; font-size: 13px; }
    @media (max-width: 600px) { .ai-row { flex-direction: column; align-items: stretch; } .ai-btns { justify-content: flex-start; } .ks-row { flex-wrap: wrap; } .ks-row .field { flex: 1 1 180px; } }`;
  document.head.append(css);

  // ---------- Stop button: shown while the AI is answering ----------
  const stop = el("button", { class: "ls-stop", type: "button", hidden: true, title: "Stop the answer the AI is writing" }, "Stop");
  stop.onclick = () => A.stopAll();
  let showTimer = null;
  window.addEventListener("ls-claude-active", e => {
    clearTimeout(showTimer);
    if (e.detail.count > 0) showTimer = setTimeout(() => { stop.hidden = A.activeCount() === 0; }, 700); // not for quick requests
    else stop.hidden = true;
  });

  // Labels that show your university's name
  function fillUni() {
    const name = window.lsUniName ? lsUniName() : "University";
    document.querySelectorAll("[data-uni]").forEach(n => { n.textContent = name; });
    // the course list heading is set by the app (via lsUniName) whenever it redraws
    const t = document.getElementById("shelfTitle");
    if (t && t.dataset.uniShown && t.textContent === t.dataset.uniShown) t.textContent = name;
    if (t) t.dataset.uniShown = name;
  }
  function addButtons() {
    A.me().then(fillUni).catch(() => {});
    document.body.append(stop);
    document.querySelectorAll("header.bar [data-skin-btn]").forEach(skin => {
      if (skin.parentElement.querySelector(".acct-btn")) return;
      const b = el("button", { class: "btn icon acct-btn", type: "button", "aria-label": "Account, AI provider, models and usage", title: "Account, AI provider, models and usage", onclick: () => openDialog() });
      b.innerHTML = '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>';
      skin.after(b);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addButtons); else addButtons();
  // No window on sign-in: the app works without AI, and AI tools ask for a key when you use them.
})();
