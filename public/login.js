// Shown inside the main interface's study workspace frame (the session ended): open sign-in in the whole window
try { if (window.top !== window && window.top.location.origin === location.origin) window.top.location.replace("/login"); } catch (e) {}
(() => { let t = null; try { t = localStorage.getItem("ls.theme"); } catch (e) {} if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; })();
(() => {
  const $ = id => document.getElementById(id);
  let mode = "login", minPw = 12, firstRun = false;
  function setMode(m) {
    mode = m;
    const s = mode === "signup";
    $("tabIn").setAttribute("aria-selected", String(!s)); $("tabUp").setAttribute("aria-selected", String(s));
    $("sub").textContent = firstRun ? "Welcome. Create your account to get started." : s ? "Create an account with your email." : "Sign in to open your courses.";
    $("go").textContent = s ? "Create account" : "Sign in";
    $("password").autocomplete = s ? "new-password" : "current-password";
    $("password").placeholder = s ? "At least " + minPw + " characters" : "";
    $("repeatL").hidden = !s; $("repeat").value = "";
    $("uniL").hidden = !s;
    $("err").textContent = "";
  }
  $("tabIn").onclick = () => setMode("login");
  $("tabUp").onclick = () => setMode("signup");
  fetch("/api/auth/config", { cache: "no-store" }).then(r => r.json()).then(c => {
    minPw = c.minPassword || 12; firstRun = !!c.firstRun;
    $("tabs").hidden = !c.signup; // sign-up turned off on this server: only Sign in
    setMode(firstRun ? "signup" : "login");
  }).catch(() => {});
  $("form").onsubmit = async e => {
    e.preventDefault();
    const email = $("email").value.trim(), password = $("password").value;
    if (!email || !password) { $("err").textContent = "Enter your email and password."; return; }
    if (mode === "signup" && password !== $("repeat").value) { $("err").textContent = "The two passwords don't match."; $("repeat").focus(); return; }
    $("go").disabled = true; $("err").textContent = "";
    try {
      const r = await fetch("/api/auth/" + mode, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mode === "signup" ? { email, password, university: $("uni").value.trim() } : { email, password }), credentials: "same-origin" });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { location.replace("/"); return; }
      $("err").textContent = d.message || "That didn't work. Try again.";
    } catch (x) { $("err").textContent = "Can't reach the server. Is it running?"; }
    $("go").disabled = false;
  };
})();
