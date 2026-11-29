  // ---------- Receiving slides sent from eLearning (another tab of this browser) ----------
  // The eLearning page sends PDFs with postMessage. Nothing is added until "Add them" is clicked here.
  const IMPORT_ORIGINS = window.lsImportOrigins || []; // ELEARNING_ORIGINS in .env
  let importBox = null;
  window.addEventListener("message", e => {
    if (!IMPORT_ORIGINS.includes(e.origin)) return;
    const d = e.data; if (!d || typeof d !== "object") return;
    if (d.type === "tbr-import-ping") { try { e.source.postMessage({ type: "tbr-import-ready" }, e.origin); } catch (er) {} return; }
    if (d.type === "tbr-import" && Array.isArray(d.items)) offerImport(d, e.source, e.origin);
  });
  function offerImport(d, src, origin) {
    const reply = m => { try { src.postMessage(m, origin); } catch (er) {} };
    const items = d.items.filter(x => x && typeof x.name === "string" && /\.pdf$/i.test(x.name) && x.buf instanceof ArrayBuffer && x.buf.byteLength > 0 && x.buf.byteLength < 60 * 1048576).slice(0, 60);
    reply({ type: "tbr-import-received", n: items.length });
    if (!items.length) return;
    const course = books.find(b => isCourse(b) && d.course && ((d.course.elearningId && +b.elearningId === +d.course.elearningId) || (d.course.id && b.id === d.course.id)));
    if (!course) { reply({ type: "tbr-import-done", error: "no-course" }); toast("eLearning sent slides, but their course isn't in your library."); return; }
    if (importBox) importBox.remove();
    const box = importBox = document.createElement("div");
    box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Slides from eLearning");
    box.style.cssText = "position:fixed;z-index:9999;right:18px;bottom:18px;width:min(460px,calc(100vw - 36px));max-height:70vh;overflow:auto;background:var(--surface,#fff);color:var(--ink,#222);border:1px solid var(--line,#ddd);border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.25);padding:16px 18px;font-family:var(--font-ui,system-ui);font-size:14px;display:grid;gap:10px";
    const h = document.createElement("div"); h.style.cssText = "font-family:var(--font-display,serif);font-size:18px;font-weight:600";
    h.textContent = items.length + " slide deck" + (items.length === 1 ? "" : "s") + " from eLearning";
    const p = document.createElement("div"); p.style.color = "var(--muted,#666)";
    p.textContent = "Add them to “" + course.title + "”? Claude fills in each title and its topics.";
    const ul = document.createElement("div"); ul.style.cssText = "display:grid;gap:3px;font-size:13px";
    const have = new Set(books.filter(b => b.courseId === course.id).map(b => (mainFile(b) || {}).name));
    items.forEach(x => { const r = document.createElement("div"); r.textContent = (x.part ? "Part " + x.part + " · " : "") + x.name + (have.has(x.name) ? " (already there, skipped)" : ""); if (have.has(x.name)) r.style.opacity = ".55"; ul.appendChild(r); });
    const st = document.createElement("div"); st.style.cssText = "font-size:13px;color:var(--muted,#666)";
    const row = document.createElement("div"); row.style.cssText = "display:flex;gap:8px;justify-content:flex-end";
    const no = document.createElement("button"); no.type = "button"; no.className = "btn outline"; no.textContent = "Ignore";
    const yes = document.createElement("button"); yes.type = "button"; yes.className = "btn"; yes.id = "importYes"; yes.textContent = "Add them";
    no.onclick = () => { box.remove(); importBox = null; reply({ type: "tbr-import-done", added: 0, ignored: true }); };
    yes.onclick = async () => {
      yes.disabled = no.disabled = true;
      let added = 0, skipped = 0, failed = 0;
      const sample = await getSample();
      const saved = []; // decks added in this import, for the sections of the ones after them
      for (let i = 0; i < items.length; i++) {
        const x = items[i];
        if (have.has(x.name)) { skipped++; continue; }
        try {
          st.textContent = "Saving " + (i + 1) + " of " + items.length + ": " + x.name + "…";
          const file = new File([x.buf], x.name, { type: "application/pdf" });
          let title = x.title || x.name.replace(/\.pdf$/i, "").replace(/^\d+/, "").replace(/-web$/, "").replace(/[-_]+/g, " ").trim(), themes = [], suggested = "";
          const ft = await firstPagesText(file, 10);
          if (sample) {
            try {
              const pr = "A student is adding lecture slides for the course \"" + course.title + "\" to their study library. From the file name and the text of its first pages, give the deck's details.\nFile name: " + x.name + "\n\nFirst pages:\n\"\"\"\n" + String(ft.text || "").slice(0, 9000) + "\n\"\"\"\n\nReturn ONLY a JSON object with keys: \"title\" (the topic of this lecture or deck as its title page states it, short, in the language of the slides; not the course name or part name), \"themes\" (array of 3 to 5 short topics covered)." + (x.part ? "" : sectionsPrompt(course.id, "slides", saved));
              let m;
              if (typeof sample.json === "function") m = await sample.json(pr, { task: "importDetails", cache: false });
              else { const r = await sample(pr, { task: "importDetails", cache: false }); const t = (r && r.text) || ""; m = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
              if (m && m.title) title = String(m.title).slice(0, 160);
              if (m && Array.isArray(m.themes)) themes = m.themes.slice(0, 6).map(String);
              if (m && typeof m.section === "string") suggested = m.section;
            } catch (er) {}
          }
          const fr = await storeFile(file, "main", t => (st.textContent = x.name + ": " + t));
          const rec = { id: rid("b-"), kind: "slides", courseId: course.id, title, author: course.author || "", year: x.year || "", number: Number.isFinite(+x.number) ? +x.number : null, themes, period: "", edition: "", files: [fr], pages: ft.pages || 0, progress: {}, added: Date.now() + i };
          // the eLearning part if it has one, else the AI's section (a new one only after asking), else the neighbour's
          const pt = normPart(x.part || "") || partForNewDeck(course.id, "slides", rec.number, suggested, title, saved); if (pt) rec.part = pt;
          await libStore.save(rec); saved.push(rec); added++; have.add(x.name);
        } catch (er) { failed++; }
      }
      st.textContent = "Added " + added + (skipped ? ", skipped " + skipped + " already there" : "") + (failed ? ", " + failed + " couldn't be saved" : "") + ".";
      reply({ type: "tbr-import-done", added, skipped, failed });
      no.textContent = "Close"; no.disabled = false; no.onclick = () => { box.remove(); importBox = null; }; yes.hidden = true;
      openCourse = course.id; LS.set("tbr.openCourse", course.id); renderLibrary();
    };
    row.append(no, yes); box.append(h, p, ul, st, row); document.body.appendChild(box);
  }

