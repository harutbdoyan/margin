  // ---------- Courses ----------
  function itemSort(a, b) {
    const na = a.number == null || a.number === "" ? 1e9 : +a.number, nb = b.number == null || b.number === "" ? 1e9 : +b.number;
    const ko = { slides: 0, exslides: 1, lecture: 2, exercise: 3, doc: 4 };
    return na - nb || ((ko[a.kind] ?? 2) - (ko[b.kind] ?? 2)) || (a.added || 0) - (b.added || 0);
  }
  // ---------- Schedule (your timetable from your account, linked to the courses) ----------
  // Your timetable lives in your account (Schedule → Add your timetable); personal.js loads it before the app starts
  const SCHED = lsPersonal.schedule();
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const isoDay = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  function schedCourse(key) {
    const k = SCHED.courses[key]; if (!k) return null;
    return books.find(b => isCourse(b) && b.elearningId === k.el) || books.find(b => isCourse(b) && k.re.test(b.title || "")) || null;
  }
  const schedKeyOf = c => c ? Object.keys(SCHED.courses).find(k => schedCourse(k) && schedCourse(k).id === c.id) : null;

  const schedTone = key => (SCHED.courses[key] && SCHED.courses[key].color) || "#6b4f2a";
  // ---------- Changes from announcements (cancelled, moved, new room, extra sessions, exams) ----------
  let annItems = [], annStore = null;
  const annReady = makeStore("schedule", "tbr.schedann", items => {
    annItems = items.filter(a => a && Array.isArray(a.changes));
    if (!$("libView").hidden && (libSection === "schedule" || libSection === "courses" || libSection === "mycourses")) renderLibrary();
  }).then(s => (annStore = s));
  const allChanges = () => annItems.flatMap(a => a.changes.map(c => Object.assign({ ann: a.id }, c)));
  const inRange = (iso, c) => (!c.from || iso >= c.from) && (!c.to || iso <= c.to);
  const hh = h => (h % 1 ? Math.floor(h) + ":" + String(Math.round((h % 1) * 60)).padStart(2, "0") : String(h));
  const tspan = sl => hh(sl.s) + "–" + hh(sl.e);
  const dateOf = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
  // Every session on one day, with the announcements applied
  function occurrencesOn(d) {
    const iso = isoDay(d), ch = allChanges(), out = [];
    for (const sl0 of SCHED.slots) {
      const sl = Object.assign({}, sl0); let status = "", note = "";
      for (const c of ch.filter(c => c.type === "slot" && c.course === sl0.c && (c.day == null || +c.day === sl0.day) && (c.start == null || +c.start === sl0.s) && inRange(iso, c))) {
        if (c.newDay != null) sl.day = +c.newDay; if (c.newStart != null) sl.s = +c.newStart; if (c.newEnd != null) sl.e = +c.newEnd; if (c.room) sl.room = c.room; status = "changed"; note = c.note || "";
      }
      if (d.getDay() !== sl.day || (sl0.dates && !sl0.dates.includes(iso))) continue;
      const hit = c => c.course === sl0.c && (c.start == null || +c.start === sl0.s);
      const room = ch.filter(c => c.type === "room" && hit(c) && (c.date ? c.date === iso : inRange(iso, c))).pop();
      if (room) { sl.room = room.room; status = status || "room"; note = room.note || note; }
      const cancel = ch.find(c => c.type === "cancel" && hit(c) && c.date === iso);
      const moved = ch.find(c => c.type === "move" && hit(c) && c.date === iso);
      out.push({ sl, d, status: cancel ? "cancelled" : moved ? "moved" : status, note: (cancel || moved || {}).note || note, to: moved || null });
    }
    for (const c of ch.filter(c => (c.type === "extra" || c.type === "exam") && c.date === iso && SCHED.courses[c.course])) {
      out.push({ sl: { c: c.course, day: d.getDay(), s: +c.start || 8, e: +c.end || (+c.start || 8) + 2, what: c.what || (c.type === "exam" ? "Exam" : "Extra session"), room: c.room || "" }, d, status: c.type, note: c.note || "" });
    }
    for (const c of ch.filter(c => c.type === "move" && (c.newDate || c.date) === iso && SCHED.courses[c.course])) {
      const base = SCHED.slots.find(x => x.c === c.course && (c.start == null || x.s === +c.start)) || {};
      out.push({ sl: { c: c.course, day: d.getDay(), s: c.newStart != null ? +c.newStart : base.s, e: c.newEnd != null ? +c.newEnd : base.e, what: base.what || "Session", room: c.room || base.room || "" }, d, status: "movedin", note: c.note || "" });
    }
    return out.sort((a, b) => a.sl.s - b.sl.s);
  }
  const takesPlace = o => o.status !== "cancelled" && o.status !== "moved";
  // The next few classes from now (optionally for one course)
  function upcoming(n, key) {
    const out = [], now = new Date();
    for (let i = 0; i < 28 && out.length < n; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      for (const o of occurrencesOn(d)) {
        if (!takesPlace(o) || (key && o.sl.c !== key)) continue;
        const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(o.sl.e), (o.sl.e % 1) * 60), start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(o.sl.s), (o.sl.s % 1) * 60);
        if (end > now) out.push(Object.assign({}, o, { live: start <= now && now < end }));
        if (out.length >= n) break;
      }
    }
    return out;
  }
  function whenLabel(d) {
    const now = new Date(), t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()), diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - t0) / 864e5);
    if (diff === 0) return "Today"; if (diff === 1) return "Tomorrow";
    return DAYS[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + d.toLocaleString("en-GB", { month: "short" });
  }
  const nextLine = key => { if (!key) return ""; const u = upcoming(1, key)[0]; return u ? (u.live ? "Now · " : "Next: " + whenLabel(u.d) + " · ") + tspan(u.sl) + (u.sl.room ? " · " + u.sl.room : "") + (u.status && u.status !== "changed" ? " · " + ({ room: "new room", extra: "extra session", exam: "exam", movedin: "moved" }[u.status] || "") : "") : ""; };
  function openSchedCourse(key) {
    const c = schedCourse(key);
    if (!c) { toast("“" + SCHED.courses[key].name + "” isn't in your courses yet."); return; }
    openCourse = c.id; LS.set("tbr.openCourse", c.id); showLibSection("courses");
  }
  const STATUS_TAG = { cancelled: "Cancelled", room: "Room changed", changed: "Changed", extra: "Extra session", exam: "Exam", movedin: "Moved here" };
  function schedChip(o, off) {
    const sl = o.sl, k = SCHED.courses[sl.c], c = schedCourse(sl.c);
    const b = document.createElement("button"); b.type = "button"; b.className = "schip" + (o.status ? " st-" + o.status : "") + (off ? " off" : ""); b.style.setProperty("--tone", schedTone(sl.c));
    const t = document.createElement("b"); t.textContent = c ? c.title : k.name;
    const m = document.createElement("small"); m.textContent = sl.what + (sl.room ? " · " + sl.room : "");
    b.append(t, m);
    let tag = off ? "Not this week" : o.status === "moved" && o.to ? "Moved to " + whenLabel(dateOf(o.to.newDate || o.to.date)) + (o.to.newStart != null ? " " + hh(+o.to.newStart) + "–" + hh(+(o.to.newEnd != null ? o.to.newEnd : +o.to.newStart + (sl.e - sl.s))) : "") : STATUS_TAG[o.status] || (sl.only && !o.status ? sl.only : "");
    if (tag) { const tg = document.createElement("span"); tg.className = "stag"; tg.textContent = tag; b.appendChild(tg); }
    if (o.note) { const n = document.createElement("small"); n.className = "snote2"; n.textContent = o.note; b.appendChild(n); }
    b.title = (c ? "Open the course" : "Not in your courses yet") + " · " + (c ? c.title : k.name);
    b.onclick = () => openSchedCourse(sl.c);
    return b;
  }
  // ---------- Reading an announcement with Claude ----------
  let annDraft = null, annBusy = false;
  function describeChange(c) {
    const k = SCHED.courses[c.course], name = (schedCourse(c.course) || {}).title || (k ? k.name : c.course);
    const when = iso => { if (!iso) return ""; const d = dateOf(iso); return DAYS[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + d.toLocaleString("en-GB", { month: "short" }) + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""); };
    const tm = (s, e) => s != null ? " " + hh(+s) + (e != null ? "–" + hh(+e) : "") : "";
    switch (c.type) {
      case "cancel": return "Cancelled: " + name + " · " + when(c.date) + tm(c.start, c.end);
      case "move": return "Moved: " + name + " · " + when(c.date) + tm(c.start) + " → " + when(c.newDate || c.date) + tm(c.newStart, c.newEnd) + (c.room ? " · " + c.room : "");
      case "room": return "New room: " + name + (c.start != null ? tm(c.start) : "") + " → " + c.room + (c.date ? " · " + when(c.date) : c.from || c.to ? " · " + (c.from ? "from " + when(c.from) : "") + (c.to ? " until " + when(c.to) : "") : "");
      case "extra": return "Extra session: " + name + " · " + when(c.date) + tm(c.start, c.end) + (c.room ? " · " + c.room : "");
      case "exam": return "Exam: " + name + " · " + when(c.date) + tm(c.start, c.end) + (c.room ? " · " + c.room : "");
      case "slot": return "New weekly time: " + name + " · " + (c.day != null ? DAYS[+c.day] + "s" : "") + tm(c.start) + " → " + (c.newDay != null ? DAYS[+c.newDay] + "s" : "") + tm(c.newStart, c.newEnd) + (c.room ? " · " + c.room : "") + (c.from ? " · from " + when(c.from) : "");
      default: return name;
    }
  }
  function cleanChange(c) {
    if (!c || !SCHED.courses[c.course] || !["cancel", "move", "room", "extra", "exam", "slot"].includes(c.type)) return null;
    const iso = v => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null), num = v => (v === "" || v == null || isNaN(+v) ? null : +v);
    const o = { type: c.type, course: c.course };
    for (const k of ["date", "newDate", "from", "to"]) { const v = iso(c[k]); if (v) o[k] = v; }
    for (const k of ["start", "end", "newStart", "newEnd", "day", "newDay"]) { const v = num(c[k]); if (v != null) o[k] = v; }
    for (const k of ["room", "what", "note"]) if (c[k]) o[k] = String(c[k]).slice(0, 160);
    if ((o.type === "cancel" || o.type === "move" || o.type === "extra" || o.type === "exam") && !o.date) return null;
    if (o.type === "room" && !o.room) return null;
    return o;
  }
  async function readAnnouncement(input) {
    const sample = await getSample(); if (!sample) throw { code: "no_claude" };
    const now = new Date();
    const table = {
      courses: Object.fromEntries(Object.entries(SCHED.courses).map(([k, v]) => [k, (schedCourse(k) || {}).title || v.name])),
      weekly: SCHED.slots.map(sl => ({ course: sl.c, day: DAYS[sl.day], dayNumber: sl.day, start: sl.s, end: sl.e, what: sl.what, room: sl.room, onlyOn: sl.dates || undefined })),
      alreadyApplied: allChanges().map(describeChange)
    };
    const prompt = "You keep a university student's weekly timetable for the term " + (SCHED.term || "in progress") + ". Today is " + DAYS[now.getDay()] + ", " + isoDay(now) + ".\n" +
      "THE TIMETABLE (JSON; course keys map to course names):\n" + JSON.stringify(table) + "\n\n" +
      "An announcement from a lecturer or the university follows" + (input.images && input.images.length ? " (attached as " + input.images.length + " image" + (input.images.length === 1 ? "" : "s") + (input.text ? ", plus its text below" : "") + ")" : "") + ". Work out exactly what it changes in this timetable. Only include changes the announcement clearly states; never guess. Match it to the right course key and, for a single session, to the right session (its date and its start hour as in the timetable). Dates are YYYY-MM-DD; a date without a year is the next such date in the current term, counting from today. Hours are numbers (14 = 14:00, 14.5 = 14:30).\n" +
      "Change types:\n- cancel: one session does not take place (course, date, start).\n- move: one session moves (course, date, start → newDate, newStart, newEnd, room if given).\n- room: a different room (course, start if only one of its sessions, room; date for one day, or from/to for a period).\n- extra: an additional session (course, date, start, end, what, room).\n- exam: an exam or test (course, date, start, end, room, what).\n- slot: a permanent change of a weekly session (course, day and start of the old session as dayNumber 1=Mon … 5=Fri → newDay, newStart, newEnd, room, from = the first date it applies).\n" +
      "Add a short note when the announcement gives a reason or extra detail worth seeing in the timetable.\n" +
      "Return ONLY JSON: {\"title\": short title of the announcement, \"summary\": one or two sentences in English, \"changes\": [{\"type\", \"course\", \"date\", \"start\", \"end\", \"newDate\", \"newStart\", \"newEnd\", \"day\", \"newDay\", \"room\", \"from\", \"to\", \"what\", \"note\"} (leave out fields that don't apply)], \"unclear\": \"\" or what could not be matched to the timetable (for example a course that isn't in it)}." +
      (input.text ? "\n\nTHE ANNOUNCEMENT:\n\"\"\"\n" + input.text.slice(0, 60000) + "\n\"\"\"" : "");
    const r = await sample.json(prompt, Object.assign({ task: "timetable", cache: false }, STUDY_MODEL, input.images && input.images.length ? { images: input.images } : {}));
    const changes = ((r && r.changes) || []).map(cleanChange).filter(Boolean);
    return { title: String((r && r.title) || input.name || "Announcement").slice(0, 120), summary: String((r && r.summary) || "").slice(0, 600), unclear: String((r && r.unclear) || "").slice(0, 400), changes, name: input.name || "" };
  }
  async function announcementInput(file, text) {
    if (text) return { text, name: "Pasted text" };
    const name = file.name || "Announcement", type = file.type || "";
    const sample = await getSample(), N = sample ? Math.min(6, await imageSlots(sample)) : 0;
    if (/pdf/i.test(type) || /\.pdf$/i.test(name)) {
      const d = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      try {
        let t = ""; const images = [];
        for (let n = 1; n <= d.numPages; n++) { t += "\n[page " + n + "]\n" + await textOf(d, n); if (images.length < N) images.push(await pageJpeg(d, n)); }
        return { text: t.trim(), images, name };
      } finally { try { d.destroy(); } catch (e) {} }
    }
    if (/^image\//.test(type)) return { images: N ? [file] : [], name, text: "" };
    return { text: await file.text(), name };
  }
  async function runAnnouncement(file, text) {
    if (annBusy) return; annBusy = true; annDraft = { busy: true, status: "Claude is reading the announcement…" }; renderSchedule();
    try {
      const input = await announcementInput(file, text);
      if (!input.text && !(input.images && input.images.length)) throw { code: "empty" };
      const r = await readAnnouncement(input);
      annDraft = Object.assign(r, { pick: r.changes.map(() => true) });
    } catch (e) {
      annDraft = { error: e && e.code === "not_granted" ? "Claude wasn't given permission. Try again and allow it when prompted." : e && e.code === "rate_limited" ? "Too many requests just now. Wait a minute, then try again." : e && e.code === "no_claude" ? "Claude isn't available in this view." : e && e.code === "empty" ? "Nothing readable in that file." : "Couldn't read the announcement this time. Try again." };
    }
    annBusy = false; if (libSection === "schedule") renderSchedule();
  }
  async function applyDraft() {
    if (!annDraft || !annDraft.changes) return;
    const chosen = annDraft.changes.filter((c, i) => annDraft.pick[i]);
    const rec = { id: rid("an-"), title: annDraft.title, summary: annDraft.summary, name: annDraft.name, unclear: annDraft.unclear, added: Date.now(), changes: chosen };
    annDraft = null;
    await annReady;
    try { await annStore.save(rec); toast(chosen.length ? "Schedule updated: " + chosen.length + (chosen.length === 1 ? " change." : " changes.") : "Announcement saved.", 3500); } catch (e) { toast("Couldn't save the changes. Try again.", 4000); }
    renderSchedule();
  }
  function annSection() {
    const sec = document.createElement("section"); sec.className = "sann";
    const h = document.createElement("h2"); h.textContent = "Announcements"; sec.appendChild(h);
    const card = document.createElement("div"); card.className = "sanncard";
    const row = document.createElement("div"); row.className = "sannrow";
    const p0 = document.createElement("p"); p0.textContent = "Got an email or a notice about a cancelled lecture, a new room or an extra session? Give it to Claude: it reads it, finds what changes and updates your timetable after you check it.";
    const fileIn = document.createElement("input"); fileIn.type = "file"; fileIn.accept = "application/pdf,.pdf,image/*,.txt,.eml,.md,text/plain"; fileIn.hidden = true;
    fileIn.onchange = () => { const f = fileIn.files[0]; fileIn.value = ""; if (f) runAnnouncement(f, null); };
    const up = document.createElement("button"); up.type = "button"; up.className = "btn solid sm"; up.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Upload announcement'; up.onclick = () => fileIn.click(); up.disabled = annBusy;
    const pasteB = document.createElement("button"); pasteB.type = "button"; pasteB.className = "btn outline sm"; pasteB.textContent = "Paste text";
    const pasteBox = document.createElement("div"); pasteBox.className = "sannpaste"; pasteBox.hidden = true;
    const ta = document.createElement("textarea"); ta.className = "field"; ta.rows = 5; ta.placeholder = "Paste the announcement here, for example the email text.";
    const go = document.createElement("button"); go.type = "button"; go.className = "btn solid sm"; go.textContent = "Read with Claude"; go.onclick = () => { const t = ta.value.trim(); if (t) runAnnouncement(null, t); };
    pasteBox.append(ta, go); pasteB.onclick = () => { pasteBox.hidden = !pasteBox.hidden; if (!pasteBox.hidden) ta.focus(); };
    row.append(up, pasteB, fileIn);
    card.append(p0, row, pasteBox);
    if (annDraft) {
      const dv = document.createElement("div"); dv.className = "sanndraft";
      if (annDraft.busy) dv.innerHTML = '<p class="hint">' + esc(annDraft.status) + "</p>";
      else if (annDraft.error) { const e = document.createElement("p"); e.className = "status err"; e.textContent = annDraft.error; dv.appendChild(e); }
      else {
        const t = document.createElement("b"); t.textContent = annDraft.title; const s2 = document.createElement("p"); s2.textContent = annDraft.summary; dv.append(t, s2);
        if (!annDraft.changes.length) { const n = document.createElement("p"); n.className = "hint"; n.textContent = "Claude found nothing in it that changes your timetable."; dv.appendChild(n); }
        annDraft.changes.forEach((c, i) => {
          const lab = document.createElement("label"); lab.className = "sannchg"; const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = annDraft.pick[i]; cb.onchange = () => (annDraft.pick[i] = cb.checked);
          const sp = document.createElement("span"); sp.textContent = describeChange(c) + (c.note ? " — " + c.note : ""); lab.append(cb, sp); dv.appendChild(lab);
        });
        if (annDraft.unclear) { const u = document.createElement("p"); u.className = "snote"; u.textContent = "Not applied: " + annDraft.unclear; dv.appendChild(u); }
        const acts = document.createElement("div"); acts.className = "sannrow";
        const ap = document.createElement("button"); ap.type = "button"; ap.className = "btn solid sm"; ap.textContent = annDraft.changes.length ? "Apply to my schedule" : "Keep it in the list"; ap.onclick = applyDraft;
        const ds = document.createElement("button"); ds.type = "button"; ds.className = "btn outline sm"; ds.textContent = "Discard"; ds.onclick = () => { annDraft = null; renderSchedule(); };
        acts.append(ap, ds); dv.appendChild(acts);
      }
      card.appendChild(dv);
    }
    sec.appendChild(card);
    const list = annItems.slice().sort((a, b) => (b.added || 0) - (a.added || 0));
    if (list.length) {
      const ul = document.createElement("div"); ul.className = "sannlist";
      list.forEach(a => {
        const it = document.createElement("details"); it.className = "sannitem";
        const sm = document.createElement("summary");
        const t = document.createElement("b"); t.textContent = a.title;
        const meta = document.createElement("small"); meta.textContent = (a.changes.length ? a.changes.length + (a.changes.length === 1 ? " change" : " changes") : "no changes") + " · added " + (a.added ? new Date(a.added).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
        sm.append(t, meta); it.appendChild(sm);
        if (a.summary) { const p = document.createElement("p"); p.textContent = a.summary; it.appendChild(p); }
        if (a.changes.length) { const l2 = document.createElement("ul"); a.changes.forEach(c => { const li = document.createElement("li"); li.textContent = describeChange(c) + (c.note ? " — " + c.note : ""); l2.appendChild(li); }); it.appendChild(l2); }
        const rm = document.createElement("button"); rm.type = "button"; rm.className = "linkbtn"; rm.textContent = "Remove and undo its changes";
        let armed = false; rm.onclick = async () => { if (!armed) { armed = true; rm.textContent = "Tap again to remove"; setTimeout(() => { armed = false; rm.textContent = "Remove and undo its changes"; }, 4000); return; } await annReady; try { await annStore.remove(a.id); } catch (e) {} };
        it.appendChild(rm); ul.appendChild(it);
      });
      sec.appendChild(ul);
    }
    return sec;
  }
