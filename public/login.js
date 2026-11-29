// Shown inside the main interface's study workspace frame (the session ended): open sign-in in the whole window
try { if (window.top !== window && window.top.location.origin === location.origin) window.top.location.replace("/login"); } catch (e) {}
// Apply saved theme immediately in <head> before paint to prevent theme FOUC
(() => {
  let t = null;
  try { t = localStorage.getItem("ls.theme"); } catch (e) {}
  if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
})();
(() => {
  function init() {
    const $ = id => document.getElementById(id);
    let mode = "login", minPw = 12, firstRun = false;
    function setMode(m) {
      mode = m;
      const s = mode === "signup";
      $("tabIn").setAttribute("aria-selected", String(!s));
      $("tabIn").tabIndex = s ? -1 : 0;
      $("tabUp").setAttribute("aria-selected", String(s));
      $("tabUp").tabIndex = s ? 0 : -1;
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
    const tabBtns = [$("tabIn"), $("tabUp")];
    $("tabs").addEventListener("keydown", e => {
      const i = tabBtns.indexOf(document.activeElement);
      if (i < 0) return;
      let next = i;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") next = 1 - i;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = 1;
      else return;
      e.preventDefault();
      setMode(next === 0 ? "login" : "signup");
      tabBtns[next].focus();
    });
    fetch("/api/auth/config", { cache: "no-store" }).then(r => r.json()).then(c => {
      minPw = c.minPassword || 12; firstRun = !!c.firstRun;
      // Hide Sign-in tab on firstRun (no users exist yet) or when sign-up is disabled
      $("tabs").hidden = !c.signup || firstRun;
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
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
