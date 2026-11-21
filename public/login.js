(() => {
  const $ = id => document.getElementById(id);
  let mode = "login", minPw = 12;
  fetch("/api/auth/config").then(r => r.json()).then(c => { minPw = c.minPassword || 12; $("toggle").hidden = !c.signup; }).catch(() => {});
  $("toggle").onclick = () => {
    mode = mode === "login" ? "signup" : "login";
    const s = mode === "signup";
    $("sub").textContent = s ? "Create the account for your email." : "Sign in to open your courses.";
    $("go").textContent = s ? "Create account" : "Sign in";
    $("toggle").textContent = s ? "I already have an account" : "Create your account";
    $("password").autocomplete = s ? "new-password" : "current-password";
    $("password").placeholder = s ? "At least " + minPw + " characters" : "";
    $("err").textContent = "";
  };
  $("form").onsubmit = async e => {
    e.preventDefault();
    const email = $("email").value.trim(), password = $("password").value;
    if (!email || !password) { $("err").textContent = "Enter your email and password."; return; }
    $("go").disabled = true; $("err").textContent = "";
    try {
      const r = await fetch("/api/auth/" + mode, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }), credentials: "same-origin" });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { location.replace("/"); return; }
      $("err").textContent = d.message || "That didn't work. Try again.";
    } catch (x) { $("err").textContent = "Can't reach the server. Is it running?"; }
    $("go").disabled = false;
  };
})();
