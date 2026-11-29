  // ---------- Study program (semester plan + documents; from your account via lsPersonal) ----------
  // Your study program lives in your account (Program → Add your study program); personal.js loads it
  const PROG = lsPersonal.program();
  const progItems = () => books.filter(b => b && b.program);
  function renderProgram() {
    const v = $("progView"); v.textContent = "";
    if (!PROG.sems.length) { lsPersonal.renderSetup("program", v, renderProgram, () => showLibSection("courses")); return; }
    setTimeout(() => lsPersonal.addReplace("program", v, renderProgram), 0);
    const bk = document.createElement("button"); bk.type = "button"; bk.className = "btn outline backbtn"; bk.innerHTML = '<svg class="i"><use href="#i-prev"/></svg>All courses'; bk.onclick = () => showLibSection("courses");
    v.appendChild(bk);
    const head = document.createElement("div"); head.className = "lib-title";
    head.innerHTML = '<div><h1>Study program</h1><p></p></div>';
    head.querySelector("p").textContent = PROG.title + " · tap a module to open its course";
    const links = document.createElement("div"); links.className = "plinks";
    const ed = document.createElement("a"); ed.className = "btn outline sm"; ed.href = PROG.plan || "#"; ed.target = "_blank"; ed.rel = "noopener noreferrer"; ed.textContent = "Edit plan on canvas";
    if (/^https:\/\//.test(PROG.plan || "")) links.appendChild(ed); head.appendChild(links); v.appendChild(head);
    // credit tally
    const ts = document.createElement("section");
    const th = document.createElement("h2"); th.textContent = "Credits"; ts.appendChild(th);
    const tl = document.createElement("div"); tl.className = "ptally";
    PROG.tally.concat([PROG.total]).forEach(([n, l], i, a) => { const sp = document.createElement("span"); if (i === a.length - 1) sp.className = "tot"; const b = document.createElement("b"); b.textContent = n; sp.append(b, document.createTextNode(l)); tl.appendChild(sp); });
    ts.appendChild(tl); v.appendChild(ts);
    // the semester plan
    const ps = document.createElement("section");
    const ph = document.createElement("h2"); ph.textContent = "Semester plan"; ps.appendChild(ph);
    const sc = document.createElement("div"); sc.className = "sscroll";
    const grid = document.createElement("div"); grid.className = "pgrid";
    PROG.sems.forEach(se => {
      const col = document.createElement("div"); col.className = "pcol";
      const hd = document.createElement("div"); hd.className = "phead" + (se.st === "now" ? " now" : "");
      const hb = document.createElement("b"); hb.textContent = se.t;
      const hs = document.createElement("small"); const l1 = document.createElement("span"); l1.textContent = se.st === "done" ? "Done ✓" : se.st === "now" ? "Now" : ""; const l2 = document.createElement("span"); l2.textContent = se.cr + " Cr"; hs.append(l1, l2);
      hd.append(hb, hs); col.appendChild(hd);
      se.m.forEach(([code, name, cr, w, area, re, note]) => {
        const course = re ? books.find(b => isCourse(b) && re.test(b.title || "")) : null;
        const ch = document.createElement(course ? "button" : "div"); ch.className = "schip" + (se.st === "done" ? " done" : "") + (area === "X" ? " extra" : "");
        if (course) { ch.type = "button"; ch.onclick = () => openCourseView(course); ch.title = "Open " + course.title; }
        ch.style.setProperty("--tone", PROG.areas[area][1]);
        const nb = document.createElement("b"); nb.textContent = name;
        const sm = document.createElement("small"); sm.textContent = code + " · " + (cr == null ? "part 1/2" : cr + " Cr") + " · ×" + w;
        ch.append(nb, sm);
        if (note) { const tg = document.createElement("span"); tg.className = "stag"; tg.textContent = note; ch.appendChild(tg); }
        col.appendChild(ch);
      });
      grid.appendChild(col);
    });
    sc.appendChild(grid); ps.appendChild(sc);
    const lg = document.createElement("p"); lg.className = "hint"; lg.textContent = "×1 ×2 ×3 = weight in the final grade (credits × weight). Colours: " + Object.values(PROG.areas).map(a => a[0]).join(" · ") + ".";
    ps.appendChild(lg); v.appendChild(ps);
    // milestones
    const ms = document.createElement("section");
    const mh = document.createElement("h2"); mh.textContent = "Milestones"; ms.appendChild(mh);
    const ol = document.createElement("ul"); ol.className = "pms"; PROG.milestones.forEach(t => { const li = document.createElement("li"); li.textContent = t; ol.appendChild(li); });
    ms.appendChild(ol); v.appendChild(ms);
    // documents
    const ds = document.createElement("section");
    const dh = document.createElement("h2"); dh.textContent = "Documents"; ds.appendChild(dh);
    const docs = progItems().sort((a, b) => (+a.number || 0) - (+b.number || 0));
    if (!docs.length) { const p0 = document.createElement("p"); p0.className = "hint"; p0.textContent = "No program documents yet."; ds.appendChild(p0); }
    const parts = Array.from(new Set(docs.map(d => d.part || "Documents")));
    parts.forEach(pt => {
      const g = document.createElement("div"); g.className = "pgrp";
      const h3 = document.createElement("h3"); h3.textContent = pt; g.appendChild(h3);
      const wrap = document.createElement("div"); wrap.className = "pdocs";
      docs.filter(d => (d.part || "Documents") === pt).forEach(d => {
        const bt = document.createElement("button"); bt.type = "button"; bt.className = "pdoc"; bt.onclick = () => openBook(d.id);
        const tb = document.createElement("b"); tb.textContent = d.title;
        const sm = document.createElement("small"); sm.textContent = [d.author, d.pages ? d.pages + (d.pages === 1 ? " page" : " pages") : "", d.year].filter(Boolean).join(" · ");
        bt.append(tb, sm);
        const f = mainFile(d), pg = f && (d.progress || {})[f.key];
        if (pg && d.pages) { const bar = document.createElement("span"); bar.className = "pbar"; const i = document.createElement("i"); i.style.width = Math.min(100, Math.round(pg / d.pages * 100)) + "%"; bar.appendChild(i); bt.appendChild(bar); }
        wrap.appendChild(bt);
      });
      g.appendChild(wrap); ds.appendChild(g);
    });
    v.appendChild(ds);
  }
  function renderSchedule() {
    const v = $("schedView"); v.textContent = "";
    if (!SCHED.slots.length) { lsPersonal.renderSetup("schedule", v, renderSchedule, () => showLibSection("courses")); return; }
    setTimeout(() => lsPersonal.addReplace("schedule", v, renderSchedule), 0);
    const now = new Date(), wd = now.getDay();
    const bk = document.createElement("button"); bk.type = "button"; bk.className = "btn outline backbtn"; bk.innerHTML = '<svg class="i"><use href="#i-prev"/></svg>All courses'; bk.onclick = () => showLibSection("courses");
    v.appendChild(bk);
    const head = document.createElement("div"); head.className = "lib-title";
    head.innerHTML = '<div><h1>Schedule</h1><p>' + esc(SCHED.term || 'Your timetable') + ' · tap a class to open its course</p></div>';
    v.appendChild(head);
    // Up next
    const up = upcoming(4);
    const nx = document.createElement("section"); nx.className = "snext";
    const h = document.createElement("h2"); h.textContent = "Up next"; nx.appendChild(h);
    const row = document.createElement("div"); row.className = "snrow";
    up.forEach(u => {
      const b = schedChip(u, false); b.classList.add("big"); if (u.live) b.classList.add("live");
      const w = document.createElement("span"); w.className = "swhen"; w.textContent = (u.live ? "Now" : whenLabel(u.d)) + " · " + tspan(u.sl);
      b.prepend(w); row.appendChild(b);
    });
    if (!up.length) { const p0 = document.createElement("p"); p0.className = "hint"; p0.textContent = "No classes in the next four weeks."; row.appendChild(p0); }
    nx.appendChild(row); v.appendChild(nx);
    v.appendChild(annSection());
    // Week grid: this week, or next week once Friday's classes are over
    const after = wd === 0 || wd === 6 || (wd === 5 && now.getHours() >= 18);
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((wd + 6) % 7) + (after ? 7 : 0));
    const wk = document.createElement("section"); wk.className = "sweek";
    const h2 = document.createElement("h2"); h2.textContent = "Week of " + monday.getDate() + " " + monday.toLocaleString("en-GB", { month: "long" }); wk.appendChild(h2);
    const sc = document.createElement("div"); sc.className = "sscroll";
    const tb = document.createElement("table"); tb.className = "sgrid";
    const days = [1, 2, 3, 4, 5].map(i => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i - 1));
    const todayIso = isoDay(now);
    const occ = days.map(d => occurrencesOn(d));
    const rows = Array.from(new Set([10, 12, 14, 16].concat(occ.flat().map(o => Math.max(6, Math.floor(o.sl.s / 2) * 2))))).sort((a, b) => a - b);
    tb.innerHTML = "<thead><tr><th class='st'></th>" + days.map(d => "<th class='" + (isoDay(d) === todayIso ? "today" : "") + "'>" + DAYS[d.getDay()] + " <small>" + d.getDate() + "." + (d.getMonth() + 1) + ".</small></th>").join("") + "</tr></thead><tbody></tbody>";
    const body = tb.querySelector("tbody");
    for (const hr of rows) {
      const tr = document.createElement("tr");
      const th = document.createElement("th"); th.className = "st"; th.textContent = hr + "–" + (hr + 2); tr.appendChild(th);
      days.forEach((d, di) => {
        const td = document.createElement("td"); if (isoDay(d) === todayIso) td.className = "today";
        occ[di].filter(o => Math.max(6, Math.floor(o.sl.s / 2) * 2) === hr).forEach(o => td.appendChild(schedChip(o, false)));
        // sessions that only run on some dates: show them faded when they're not on this week
        SCHED.slots.filter(sl => sl.dates && !sl.tba && sl.day === d.getDay() && sl.s === hr && !sl.dates.includes(isoDay(d))).forEach(sl => td.appendChild(schedChip({ sl, d, status: "" }, true)));
        tr.appendChild(td);
      });
      body.appendChild(tr);
    }
    sc.appendChild(tb); wk.appendChild(sc); v.appendChild(wk);
    // Dated sessions + buildings
    const cols = document.createElement("div"); cols.className = "scols";
    const ch = allChanges();
    SCHED.slots.filter(sl => sl.dates).forEach(sl => {
      const p = document.createElement("section"); p.className = "spanel"; p.style.setProperty("--tone", schedTone(sl.c));
      const c = schedCourse(sl.c);
      const t = document.createElement("h3"); t.textContent = (c ? c.title : SCHED.courses[sl.c].name); p.appendChild(t);
      const sub = document.createElement("p"); sub.textContent = DAYS[sl.day] + "s " + sl.s + "–" + sl.e + " · " + sl.what + " · " + sl.room + (sl.only ? " · " + sl.only.toLowerCase() : ""); p.appendChild(sub);
      const ul = document.createElement("ul");
      sl.dates.forEach(ds => { const d = dateOf(ds); const li = document.createElement("li"); const cx = ch.find(x => (x.type === "cancel" || x.type === "move") && x.course === sl.c && x.date === ds && (x.start == null || +x.start === sl.s)); if (new Date(d.getFullYear(), d.getMonth(), d.getDate(), sl.e) < now || (cx && cx.type === "cancel")) li.className = "past"; li.textContent = DAYS[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + d.toLocaleString("en-GB", { month: "short" }) + " " + d.getFullYear() + (cx ? (cx.type === "cancel" ? " · cancelled" : " · moved") : ""); ul.appendChild(li); });
      p.appendChild(ul);
      if (SCHED.notes[sl.c]) { const n = document.createElement("p"); n.className = "snote"; n.textContent = SCHED.notes[sl.c]; p.appendChild(n); }
      cols.appendChild(p);
    });
    const bp = document.createElement("section"); bp.className = "spanel";
    bp.innerHTML = "<h3>Buildings</h3>";
    const ul = document.createElement("ul"); ul.className = "sbuild";
    SCHED.buildings.forEach(([a, b2]) => { const li = document.createElement("li"); const x = document.createElement("span"); x.textContent = a; const y = document.createElement("small"); y.textContent = b2; li.append(x, y); ul.appendChild(li); });
    bp.appendChild(ul); cols.appendChild(bp);
    v.appendChild(cols);
  }
  let openCourse = LS.get("tbr.openCourse", null);
  function setOpenCourse(id) { openCourse = id; LS.set("tbr.openCourse", id); libSearch.value = ""; renderLibrary(); document.querySelector(".lib").scrollTop = 0; }
  const SKIPW = /^(und|and|of|to|the|for|in|der|die|das|zur|zum|i|ii|iii|iv|\d+)$/i;
  const monogram = t => { const w = String(t || "").split(/[\s:\-–]+/).filter(x => x && !SKIPW.test(x)); const f = w[0] || String(t || "?"); return (f[0] + (w[1] ? w[1][0] : (f[1] || ""))).toUpperCase(); };
  function renderCourses() {
    const q = libSearch.value.trim().toLowerCase(), tabOrigin = libSection === "mycourses" ? "own" : "uni";
    const courses = books.filter(b => isCourse(b) && courseOrigin(b) === tabOrigin).sort((a, b) => (b.lastOpened || b.added || 0) - (a.lastOpened || a.added || 0));
    const ids = new Set(courses.map(c => c.id));
    const items = books.filter(b => isCourseItem(b) && !b.program && (ids.has(b.courseId) || (tabOrigin === "uni" && !courseOf(b))));
    // a course of the other tab can't be open here
    if (openCourse && openCourse !== "orphan" && !ids.has(openCourse)) { const oc = books.find(x => x.id === openCourse); if (oc) { showLibSection(courseOrigin(oc) === "own" ? "mycourses" : "courses"); return; } }
    if (openCourse === "orphan" && tabOrigin === "own") openCourse = null;
    const nS = items.filter(b => b.kind === "slides").length, nE = items.filter(b => b.kind === "exercise").length, nX = items.filter(b => b.kind === "exslides").length, nL = items.length - nS - nE - nX;
    $("libSummary").textContent = courses.length || items.length
      ? courses.length + (courses.length === 1 ? " course" : " courses") + " · " + countLine(items)
      : tabOrigin === "own" ? "Design a course of your own to begin." : "Add a course to begin.";
    shelves.textContent = "";
    if (!courses.length && !items.length && tabOrigin === "own") {
      const w = document.createElement("div"); w.className = "welcome";
      const h2 = document.createElement("h2"); h2.textContent = "Design your own course";
      const pp = document.createElement("p"); pp.className = "hint"; pp.textContent = "Pick a topic and add the PDFs, articles and notes you want to study. Every study tool works here too: Claude beside you, quizzes, notes, visuals, marks and definitions sheets.";
      const b = document.createElement("button"); b.className = "btn solid"; b.style.justifySelf = "start"; b.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Create my own course'; b.onclick = () => openCourseDialog(null, "own");
      w.append(h2, pp, b); shelves.appendChild(w); return;
    }
    if (!courses.length && !items.length) {
      const w = document.createElement("div"); w.className = "welcome";
      const h2 = document.createElement("h2"); h2.textContent = "Create your first course";
      const pp = document.createElement("p"); pp.className = "hint"; pp.textContent = "A course keeps its slides and lecture notes together, in lecture order. Read them with Claude beside you and mark what matters.";
      const b = document.createElement("button"); b.className = "btn solid"; b.style.justifySelf = "start"; b.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Create course'; b.onclick = () => openCourseDialog(null);
      w.append(h2, pp, b); shelves.appendChild(w); return;
    }
    const wrap = document.createElement("div"); wrap.className = "courses";
    const match = (b, c) => !q || [b.title, b.author, b.year, (b.themes || []).join(" "), c ? c.title + " " + (c.author || "") + " " + (c.year || "") : ""].join(" ").toLowerCase().includes(q);
    const block = (c) => {
      const mine = items.filter(b => c ? b.courseId === c.id : !courseOf(b)).sort(itemSort);
      const shown = mine.filter(b => match(b, c));
      if (q && !shown.length && !(c && (c.title + " " + (c.author || "")).toLowerCase().includes(q))) return null;
      let sec = document.createElement("section"); sec.className = "course" + (c ? "" : " orphan");
      const tone = c ? hashColor(c.title) : null;
      if (tone) sec.style.setProperty("--tone", tone);
      const head = document.createElement("div"); head.className = "course-head";
      const chip = document.createElement("span"); chip.className = "chip"; chip.setAttribute("aria-hidden", "true"); chip.textContent = c ? monogram(c.title) : "";
      const ttl = document.createElement("div"); ttl.className = "ttl";
      const h = document.createElement("h2"); h.textContent = c ? c.title : "Not in a course yet";
      const sub = document.createElement("div"); sub.className = "sub2";
      const nS2 = mine.filter(b => b.kind === "slides").length, nE2 = mine.filter(b => b.kind === "exercise").length, nX2 = mine.filter(b => b.kind === "exslides").length, nL2 = mine.length - nS2 - nE2 - nX2;
      sub.textContent = c ? [c.author, c.year, c.place, countLine(mine, ", ")].filter(Boolean).join(" · ") : "Open Details & materials on any of these to put it in a course.";
      ttl.append(h, sub);
      { const sk = c && schedKeyOf(c); const nl = sk && nextLine(sk); if (nl) { const nn = document.createElement("button"); nn.type = "button"; nn.className = "linkbtn cnext2"; nn.textContent = nl + " · see schedule"; nn.onclick = () => showLibSection("schedule"); ttl.appendChild(nn); } }
      const acts = document.createElement("div"); acts.className = "acts";
      if (c) {
        const a1 = document.createElement("button"); a1.className = "btn outline sm"; a1.type = "button"; a1.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add slides'; a1.onclick = () => openDialog(null, { kind: "slides", courseId: c.id });
        const a6 = document.createElement("button"); a6.className = "btn outline sm"; a6.type = "button"; a6.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add exercise slides'; a6.onclick = () => openDialog(null, { kind: "exslides", courseId: c.id });
        const a2 = document.createElement("button"); a2.className = "btn outline sm"; a2.type = "button"; a2.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add lecture notes'; a2.onclick = () => openDialog(null, { kind: "lecture", courseId: c.id });
        const a5 = document.createElement("button"); a5.className = "btn outline sm"; a5.type = "button"; a5.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add exercise sheet'; a5.onclick = () => openDialog(null, { kind: "exercise", courseId: c.id });
        const a3 = document.createElement("button"); a3.className = "linkbtn"; a3.type = "button"; a3.textContent = "Edit course"; a3.onclick = () => openCourseDialog(c);
        const a7 = document.createElement("button"); a7.className = "btn outline sm"; a7.type = "button"; a7.innerHTML = '<svg class="i"><use href="#i-add"/></svg>Add documents'; a7.onclick = () => pickCourseDocs(c);
        acts.append(addMenu(courseOrigin(c) === "own" ? [a7, a1, a2, a5, a6] : [a1, a6, a2, a5, a7]), a3);
        if (c.link && /^https:\/\//.test(c.link)) { const a4 = document.createElement("a"); a4.className = "linkbtn"; a4.href = c.link; a4.target = "_blank"; a4.rel = "noopener"; a4.textContent = "Open in eLearning"; acts.appendChild(a4); }
      }
      head.append(chip, ttl, acts);
      sec.appendChild(head);
      if (shown.length) {
        for (const [kd, label] of [["slides", "Slides"], ["exslides", "Exercise slides"], ["lecture", "Lecture notes"], ["exercise", "Exercise sheets"], ["doc", "Documents"]]) {
          let part = shown.filter(b => kd === "lecture" ? !["slides", "exslides", "exercise", "doc"].includes(b.kind) : b.kind === kd); if (!part.length) continue;
          const h3 = document.createElement("h3"); h3.className = "csub"; h3.textContent = label;
          const nn = document.createElement("small"); nn.textContent = part.length; h3.appendChild(nn);
          sec.append(h3);
          let into = sec, list = part;
          if (kd === "slides" && c) {
            const md = part.find(isMerged) || null;
            const singles = part.filter(b => !isMerged(b));
            if (md) {
              const inIds = new Set(md.merged.sources.map(x => x.id));
              const pending = singles.filter(b => !inIds.has(b.id)), inside = singles.filter(b => inIds.has(b.id));
              nn.textContent = md.merged.sources.length + pending.length;
              sec.append(mergedRow(md, tone, c.id, pending));
              if (pending.length) { const sh = document.createElement("div"); sh.className = "shelf"; pending.forEach(b => sh.appendChild(bookCard(b, tone))); sec.append(sh); }
              list = inside;
              if (inside.length) {
                const det = document.createElement("details"); det.className = "singles";
                const sm = document.createElement("summary"); sm.textContent = "Single lectures (" + inside.length + ") · each opens the merged deck at its first slide";
                det.appendChild(sm); sec.append(det); into = det;
                det.open = !!LS.get("tbr.singlesOpen:" + c.id, false); det.ontoggle = () => LS.set("tbr.singlesOpen:" + c.id, det.open);
              }
            } else if (singles.length >= 2) {
              const mb = document.createElement("button"); mb.type = "button"; mb.className = "btn outline sm"; mb.textContent = "Merge into one deck"; mb.title = "Put all slide decks of this course into one deck, with the topics on the page slider";
              mb.disabled = !!mergeState; mb.onclick = () => { mb.disabled = true; mergeCourse(c.id); };
              const st = document.createElement("span"); st.className = "mergestat"; st.id = "mergeStat-" + c.id; st.textContent = mergeState && mergeState.courseId === c.id ? mergeState.text : "";
              h3.append(mb, st);
            }
          }
          const sec0 = sec; sec = into; part = list;
          const parts = [...new Set(part.map(b => b.part || ""))];
          if (!part.length) {} else if (parts.length > 1 || parts[0]) {
            parts.sort((x, y) => (x === "" ? 1 : y === "" ? -1 : x.localeCompare(y, undefined, { numeric: true })));
            for (const pv of parts) {
              const its = part.filter(b => (b.part || "") === pv), pt = partTone(pv, tone);
              const h4 = document.createElement("h4"); h4.className = "csub-part"; h4.style.setProperty("--ptone", pt || "var(--muted)");
              h4.textContent = pv ? "Part " + pv : "No section yet";
              if (!pv) h4.title = "Edit a file and set “Part of the course” to put it in a section, or ask the AI to sort them.";
              const nn2 = document.createElement("small"); nn2.textContent = its.length + " " + (its.length === 1 ? label.replace(/s$/, "").toLowerCase() : label.toLowerCase()); h4.appendChild(nn2);
              const sh = document.createElement("div"); sh.className = "shelf";
              its.forEach(b => sh.appendChild(bookCard(b, pt)));
              sec.append(h4, sh);
            }
          } else {
            const sh = document.createElement("div"); sh.className = "shelf";
            part.forEach(b => sh.appendChild(bookCard(b, tone)));
            sec.append(sh);
          }
          sec = sec0;
        }
      } else {
        const e = document.createElement("p"); e.className = "empty-course"; e.textContent = "No slides or lecture notes yet. Use Add slides or Add lecture notes to start this course."; sec.appendChild(e);
      }
      return sec;
    };
    const hasOrphans = items.some(b => !courseOf(b));
    if (openCourse === "orphan" && !hasOrphans) openCourse = null;
    if (openCourse && openCourse !== "orphan" && !courses.some(c => c.id === openCourse)) openCourse = null;

    // An open course: its slides and lecture notes
    if (openCourse) {
      const c = openCourse === "orphan" ? null : courses.find(x => x.id === openCourse);
      const back = document.createElement("button"); back.type = "button"; back.className = "btn outline backbtn"; back.innerHTML = '<svg class="i"><use href="#i-prev"/></svg>All courses';
      back.onclick = () => setOpenCourse(null);
      const el = block(c) || (() => { const p = document.createElement("p"); p.className = "hint"; p.textContent = "Nothing in this course matches your search."; return p; })();
      wrap.append(back, el);
      shelves.appendChild(wrap); shelves.style.display = "grid"; shelves.style.gap = "34px";
      return;
    }

    // All courses, closed: click one to open it
    const grid = document.createElement("div"); grid.className = "ccards";
    const card = (c) => {
      const mine = items.filter(b => c ? b.courseId === c.id : !courseOf(b));
      if (q && !(c ? [c.title, c.author, c.year, c.place, (c.themes || []).join(" ")].join(" ") : "").toLowerCase().includes(q) && !mine.some(b => match(b, c))) return null;
      const counts = [["slides", "slide deck", "slide decks"], ["exslides", "exercise deck", "exercise decks"], ["lecture", "notes", "notes"], ["exercise", "sheet", "sheets"], ["doc", "doc", "docs"]]
        .map(([k, one, many]) => { const n = mine.filter(b => k === "lecture" ? !["slides", "exslides", "exercise", "doc"].includes(b.kind) : b.kind === k).length; return [n, n === 1 ? one : many]; })
        .filter(x => x[0]);
      const started = mine.filter(x => { const mf = mainFile(x); return mf && x.progress && x.progress[mf.key] > 1; }).length;
      const nl = c ? nextLine(schedKeyOf(c)) : "";
      const b = document.createElement("button"); b.type = "button"; b.className = "ccard2" + (c ? "" : " orphan");
      if (c) b.style.setProperty("--tone", hashColor(c.title));
      b.setAttribute("aria-label", "Open " + (c ? c.title : "items not in a course"));
      const label = c ? (courseOrigin(c) === "own" ? "My course" : lsUniName()) : "Not in a course yet";
      const pct = mine.length ? Math.round(started / mine.length * 100) : 0;
      b.innerHTML =
        '<span class="cc-band"><span class="cc-mono" aria-hidden="true">' + esc(monogram(c ? c.title : "Loose items")) + '</span>' +
        '<span class="cc-lbl">' + esc(label) + '</span>' + (c && c.year ? '<span class="cc-term">' + esc(c.year) + '</span>' : '') + '</span>' +
        '<span class="cc-body"><span class="cc-t">' + esc(c ? c.title : "Loose slides and notes") + '</span>' +
        '<span class="cc-who">' + esc(c ? (c.author || "No lecturer set") : "Put them in a course from Details & materials") + '</span>' +
        '<span class="cc-next' + (nl ? (/^Now/.test(nl) ? " live" : "") : " none") + '"><svg class="i" aria-hidden="true"><use href="#i-cal"/></svg><span>' + esc(nl || (c && courseOrigin(c) === "own" ? "Self-paced" : "No upcoming session")) + '</span></span></span>' +
        '<span class="cc-foot"><span class="cc-chips">' + (counts.length ? counts.map(([n, l]) => '<span><b>' + n + '</b> ' + esc(l) + '</span>').join("") : '<span class="nomat">No material yet</span>') + '</span>' +
        '<span class="cc-prog"><span class="prog"><i style="width:' + pct + '%"></i></span><span>' + (mine.length ? started + ' of ' + mine.length + ' started' : 'Not started') + '</span></span></span>';
      b.onclick = () => setOpenCourse(c ? c.id : "orphan");
      return b;
    };
    courses.forEach(c => { const el = card(c); if (el) grid.appendChild(el); });
    if (tabOrigin === "uni" && hasOrphans) { const el = card(null); if (el) grid.appendChild(el); }
    if (tabOrigin === "own" && !q) {
      const e = document.createElement("button"); e.type = "button"; e.className = "ccard-new"; e.onclick = () => openCourseDialog(null, "own");
      e.innerHTML = '<b>+ Create my own course</b><span>A topic of your choice, with the PDFs, articles and notes you add.</span>';
      grid.appendChild(e);
    }
    if (!grid.children.length) { const p = document.createElement("p"); p.className = "hint"; p.textContent = "Nothing matches your search."; shelves.appendChild(p); return; }
    shelves.appendChild(grid);
    shelves.style.display = "grid"; shelves.style.gap = "40px";
  }

  // Several documents at once: each file becomes its own item of the course
  const docPicker = document.createElement("input"); docPicker.id = "docPicker"; docPicker.type = "file"; docPicker.multiple = true; docPicker.hidden = true;
  docPicker.accept = "application/pdf,.pdf,image/png,image/jpeg,image/webp,.md,text/markdown"; document.body.appendChild(docPicker);
  let docTarget = null;
  function pickCourseDocs(c) { docTarget = c; docPicker.value = ""; docPicker.click(); }
  docPicker.onchange = async () => {
    const fs = Array.from(docPicker.files || []).filter(f => fileType(f)); const c = docTarget; docPicker.value = "";
    if (!fs.length || !c) return;
    await libReady; let n = 0;
    for (const f of fs) {
      n++; const say = t => toast("Document " + n + " of " + fs.length + ": " + t, 6000);
      say("saving “" + f.name + "”…");
      try {
        const fr = await storeFile(f, "main", say);
        const pages = isPdf(fr) ? ((await firstPagesText(f, 0)).pages || 0) : 0;
        await libStore.save({ id: rid("b-"), kind: "doc", courseId: c.id, title: f.name.replace(/\.(pdf|png|jpe?g|webp|md)$/i, "").replace(/[_-]+/g, " ").trim(), author: "", year: "", number: null, themes: [], period: "", edition: "", files: [fr], pages, progress: {}, added: Date.now() + n });
      } catch (e) { toast("“" + f.name + "” couldn't be saved. Try again.", 5000); }
    }
    toast("Added " + fs.length + (fs.length === 1 ? " document" : " documents") + " to “" + c.title + "”.", 3500);
  };
  // Course dialog
  const cdlg = $("cdlg"); let cEditing = null, cRemoveArmed = false;
  let cFiles = []; // [{file, kind, number, title, date, topics}]
  function renderCFiles() {
    const el = $("cFileList"); el.textContent = "";
    cFiles.forEach((x, i) => {
      const r = document.createElement("div"); r.className = "cfile";
      const nm = document.createElement("div"); nm.className = "nm";
      const b = document.createElement("b"); b.textContent = x.title || x.file.name.replace(/\.pdf$/i, "");
      const sm = document.createElement("small"); sm.textContent = [x.file.name, fmtSize(x.file.size), x.date].filter(Boolean).join(" · ");
      nm.append(b, sm);
      const sel = document.createElement("select"); sel.setAttribute("aria-label", "Type of " + x.file.name);
      [["slides", "Slides"], ["exslides", "Exercise slides"], ["lecture", "Lecture notes"], ["exercise", "Exercise sheet"], ["doc", "Document"]].forEach(([v, l]) => { const o = document.createElement("option"); o.value = v; o.textContent = l; sel.appendChild(o); });
      sel.value = x.kind; sel.onchange = () => (x.kind = sel.value);
      const num = document.createElement("input"); num.type = "number"; num.min = "0"; num.max = "999"; num.setAttribute("aria-label", "Lecture number for " + x.file.name); num.title = "Lecture no.";
      num.value = x.number != null ? x.number : ""; num.oninput = () => (x.number = num.value === "" ? null : +num.value);
      const del = document.createElement("button"); del.type = "button"; del.className = "del"; del.textContent = "×"; del.setAttribute("aria-label", "Remove " + x.file.name);
      del.onclick = () => { cFiles.splice(i, 1); renderCFiles(); };
      r.append(nm, sel, num, del); el.appendChild(r);
    });
    $("cSuggest").hidden = !cFiles.length;
    $("cPickName").textContent = cFiles.length ? cFiles.length + (cFiles.length === 1 ? " file chosen. Add more or fill in with Claude." : " files chosen. Add more or fill in with Claude.") : "Claude reads them and fills in the course for you. They're added to the course too.";
  }
  $("cPick").onclick = () => $("cFiles").click();
  $("cFiles").onchange = () => {
    const fs = Array.from($("cFiles").files).filter(f => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name)); $("cFiles").value = "";
    fs.forEach(f => {
      const m = f.name.match(/(?:lecture|vorlesung|lec|week|woche|chapter|kapitel|ch|vl|v)[\s_-]*0*(\d{1,3})/i) || f.name.match(/(?:^|\D)0*(\d{1,2})(?:\D|$)/);
      cFiles.push({ file: f, kind: cOrigin === "own" && !/slide|folie|vorlesung|lecture|skript|script|übung|uebung|exercise|blatt|sheet/i.test(f.name) ? "doc" : /(übung|uebung|exercise|tutorial|tutorium|tut)[\s_-]*\w*[\s_-]*(folien|slides)|(folien|slides)[\s_-]*\w*[\s_-]*(übung|uebung|exercise|tutorial|tutorium)/i.test(f.name) ? "exslides" : /bla?tt|übung|uebung|exercise|sheet|homework|hausaufgabe|aufgabe|assignment|problem.?set|tutorial/i.test(f.name) ? "exercise" : /note|skript|script|mitschrift/i.test(f.name) ? "lecture" : "slides", number: m ? +m[1] : null, title: "", date: "", topics: [] });
    });
    renderCFiles();
    if (fs.length && !$("cTitle").value.trim() && !cEditing) suggestCourse();
  };
  async function suggestCourse() {
    if (!cFiles.length) return;
    const sample = await getSample();
    if (!sample) { $("cSuggestText").textContent = "Claude isn't available in this view. Fill in the details yourself."; return; }
    $("cSuggestBtn").disabled = true; $("cSuggestText").textContent = "Reading " + (cFiles.length === 1 ? "the file" : "the files") + "…";
    const use = cFiles.slice(0, 6);
    let blocks = "";
    const slots = await imageSlots(sample), imgs = [];
    for (let i = 0; i < use.length; i++) {
      const { text } = await firstPagesText(use[i].file, 6);
      blocks += "\n[FILE " + (i + 1) + "] name: " + use[i].file.name + "\n\"\"\"\n" + (text || "(no text could be extracted)").slice(0, 3500) + "\n\"\"\"\n";
    }
    const prompt =
      "A student is creating a course in their study library from lecture files. From the file names and the text of their first pages, read off the details. Use only what the files show or clearly imply; leave a field empty rather than guessing.\n" + blocks + "\n" +
      "Return ONLY a JSON object with keys:\n" +
      "\"title\" (the course name as written, in its original language), \"lecturer\" (name with titles as shown, or \"\"), \"semester\" (e.g. \"WS 2026/27\" if shown, or \"\"), \"place\" (university and/or department if shown, or \"\"), " +
      "\"topics\" (array of 3 to 6 short topics the course covers), " +
      "\"files\" (array with one object per file, in order: {\"kind\": \"slides\" (lecture slides), \"exslides\" (slides of an exercise class or tutorial, Übungsfolien), \"lecture\" (lecture notes / script), \"exercise\" (exercise sheet / Übungsblatt / homework) or \"doc\" (any other document: a reading, article, book chapter, handout), \"title\": the topic of that file, \"number\": lecture or chapter number as an integer or null, \"date\": date if shown or \"\", \"topics\": 2 to 4 short topics" + (imgs.length ? ", " + STYLE_ASK.replace("\"style\" (", "\"style\" (for this file, ") : "") + "})." + (imgs.length ? " Images of the first page of files 1 to " + imgs.length + " are attached, in order." : "");
    try {
      let d;
      const so = Object.assign({ task: "courseDetails", cache: false }, imgs.length ? { images: imgs } : {});
      if (typeof sample.json === "function") d = await sample.json(prompt, so);
      else { const r = await sample(prompt, so); const t = r.text || ""; d = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
      if (d.title) $("cTitle").value = String(d.title).slice(0, 160);
      if (d.lecturer) $("cLecturer").value = String(d.lecturer).slice(0, 120);
      if (d.semester) $("cTerm").value = String(d.semester).slice(0, 60);
      if (d.place) $("cPlace").value = String(d.place).slice(0, 120);
      if (Array.isArray(d.topics)) $("cTopics").value = d.topics.slice(0, 8).map(String).join(", ");
      if (Array.isArray(d.files)) d.files.forEach((m, i) => {
        const x = use[i]; if (!x || !m) return;
        if (["slides", "exslides", "lecture", "exercise", "doc"].includes(m.kind)) x.kind = m.kind;
        if (m.title) x.title = String(m.title).slice(0, 160);
        if (m.number != null && m.number !== "" && !isNaN(+m.number)) x.number = +m.number;
        if (m.date) x.date = String(m.date).slice(0, 60);
        if (Array.isArray(m.topics)) x.topics = m.topics.slice(0, 6).map(String);
        { const st = cleanStyle(m.style); if (st) x.style = st; }
      });
      renderCFiles();
      $("cSuggestText").textContent = "Filled in. Check the details and change anything you like.";
    } catch (e) {
      $("cSuggestText").textContent = e && e.code === "not_granted" ? "Claude wasn't given permission. Allow it when prompted, or fill in the details yourself." : "Couldn't fill in the details this time. Fill them in yourself or try again.";
    }
    $("cSuggestBtn").disabled = false;
  }
  $("cSuggestBtn").onclick = suggestCourse;
  let cOrigin = "uni";
  function setCOrigin(o) {
    cOrigin = o === "own" ? "own" : "uni";
    document.querySelectorAll("#cOrigin button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.o === cOrigin)));
    const own = cOrigin === "own";
    $("cLecturerLbl").textContent = own ? "Teacher, book or source (optional)" : "Lecturer";
    $("cTermLbl").textContent = own ? "When (optional)" : "Semester";
    $("cPlaceL").hidden = own;
    $("cFilesLbl").textContent = cEditing ? "Add files (optional)" : own ? "Start from your documents (optional)" : "Start from your slides or lecture notes (optional)";
  }
  document.querySelectorAll("#cOrigin button").forEach(b => (b.onclick = () => setCOrigin(b.dataset.o)));
  function openCourseDialog(c, origin) {
    cEditing = c; cRemoveArmed = false; cFiles = []; renderCFiles();
    $("cFilesLbl").textContent = c ? "Add slides or lecture notes (optional)" : "Start from your slides or lecture notes (optional)";
    $("cdlgTitle").textContent = c ? "Edit course" : "Create course";
    $("cSuggestText").textContent = "Claude can read these files and fill in the course.";
    $("cSave").textContent = c ? "Save" : "Create course";
    $("cRemove").hidden = !c; $("cRemove").textContent = "Delete course";
    $("cTitle").value = c ? c.title || "" : ""; $("cLecturer").value = c ? c.author || "" : "";
    $("cTerm").value = c ? c.year || "" : ""; $("cPlace").value = c ? c.place || "" : "";
    $("cTopics").value = c ? (c.themes || []).join(", ") : "";
    $("cStatus").textContent = "";
    setCOrigin(c ? courseOrigin(c) : origin || "uni");
    cdlg.hidden = false; setTimeout(() => $("cTitle").focus(), 30);
  }
  $("cCancel").onclick = () => (cdlg.hidden = true);
  cdlg.addEventListener("click", e => { if (e.target === cdlg) cdlg.hidden = true; });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !cdlg.hidden) cdlg.hidden = true; });
  $("courseForm").addEventListener("submit", async e => {
    e.preventDefault();
    const title = $("cTitle").value.trim(); if (!title) { $("cTitle").focus(); return; }
    await libReady;
    const rec = Object.assign({}, cEditing || { id: rid("c-"), added: Date.now(), files: [] }, {
      kind: "course", origin: cOrigin, title, author: $("cLecturer").value.trim(), year: $("cTerm").value.trim(), place: cOrigin === "own" ? "" : $("cPlace").value.trim(),
      themes: $("cTopics").value.split(",").map(x => x.trim()).filter(Boolean).slice(0, 12)
    });
    $("cSave").disabled = true;
    try {
      await libStore.save(rec);
      let n = 0;
      for (const x of cFiles) {
        $("cStatus").textContent = "Saving " + (++n) + " of " + cFiles.length + (x.file.size > 19 * 1048576 ? " (large file, saved in parts)…" : "…");
        const fr = await storeFile(x.file, "main", t => ($("cStatus").textContent = "File " + n + " of " + cFiles.length + ": " + t));
        const pages = (await firstPagesText(x.file, 0)).pages || 0;
        await libStore.save(Object.assign({
          id: rid("b-"), kind: x.kind, courseId: rec.id, title: x.title || x.file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim(),
          author: rec.author || "", year: x.date || "", number: x.number != null ? x.number : null, themes: x.topics || [],
          period: "", edition: "", files: [fr], pages, progress: {}, added: Date.now() + n
        }, x.style ? { coverStyle: x.style } : {}));
      }
      cdlg.hidden = true; cFiles = [];
      openCourse = rec.id; LS.set("tbr.openCourse", rec.id);
      { const want = rec.origin === "own" ? "mycourses" : "courses"; if (libSection !== want) showLibSection(want); else renderLibrary(); }
    }
    catch (er) { $("cStatus").textContent = "The course couldn't be saved completely. Try again."; }
    $("cSave").disabled = false;
  });
  $("cRemove").onclick = async () => {
    if (!cEditing) return;
    const n = books.filter(b => b.courseId === cEditing.id).length;
    if (!cRemoveArmed) { cRemoveArmed = true; $("cRemove").textContent = n ? "Click again: its " + n + " items stay, outside any course" : "Click again to delete"; return; }
    try { if (openCourse === cEditing.id) { openCourse = null; LS.set("tbr.openCourse", null); } await libStore.remove(cEditing.id); cdlg.hidden = true; renderLibrary(); } catch (e) { $("cStatus").textContent = "Couldn't delete the course. Try again."; }
  };

