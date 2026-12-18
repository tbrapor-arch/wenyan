  /* home.js: the track home (next lesson card, count done, tile grid) for every track, sealHTML */
  const sealHTML = (t, cls = "") => { const cs = [...t].filter(c => /\p{Script=Han}/u.test(c)).slice(0, 4); return `<div class="seal ${cs.length < 2 ? "one" : ""} ${cls}" aria-hidden="true">${cs.map(c => `<span>${esc(c)}</span>`).join("")}</div>`; };
  // a tile: {id, l (the lesson, if written), rev, z, te}; a tile without a lesson is greyed (planned, not written yet)
  const tileHTML = x => { const tag = x.l ? `a href="#${T.key}/${x.id}"` : "div", st = x.l ? (isDone(T, x.l) ? "done" : "") : "planned";
    return `<${tag} class="tile ${st} ${x.rev ? "rev" : ""}"><div class="n">${x.id}${x.rev ? " · " + t_("review").toUpperCase() : x.l ? "" : " · " + t_("planned")}</div>
      <div class="z">${esc(x.z)}</div>${x.te ? `<div class="te">${esc(x.te)}</div>` : ""}</${x.l ? "a" : "div"}>`; };
  // what a track's home shows; 入門 overrides it (rumenHome in rumen.js)
  const HOME0 = () => ({kicker: T.en, title: T.zh, about: T.about, extra: "",
    tiles: T.lessons.map(l => ({id: l.id, l, rev: l.kind === "review", z: Z(l, "title"), te: l.title_en})),
    footer: "Course content CC BY-SA 4.0 · code MIT · classical and pre-1950s texts are in the public domain."});
  function showHome(){
    const c = CFG[T.key], h = {...HOME0(), ...(c.home ? c.home() : {})}, ls = T.lessons;
    const nDone = ls.filter(l => isDone(T, l)).length, next = ls.find(l => !isDone(T, l));
    let body;
    if (!ls.length) body = `<div class="empty"><b>No ${esc(T.zh)} lessons in this build yet.</b><br>
      The tab is ready: put the lesson files in <code>${T.key === "wenyan" ? "lessons" : T.key}/</code> and run <code>make app</code>.</div>`;
    else body = `
      ${next ? `<div class="next"><div class="t"><div class="kicker">${nDone ? t_("nextLesson") : t_("startHere")} · ${next.id}</div>
          <div class="zh1">${esc(Z(next, "title"))}</div><div class="te">${esc(tx(next, "title_"))}</div></div>
          <a class="btn red" href="#${T.key}/${next.id}">${nDone ? t_("cont") : t_("start")}</a></div>`
        : `<div class="next"><div class="t"><div class="kicker">${t_("allDone")}</div><div class="te">${t_("allDoneText")}</div></div></div>`}
      <div class="prog"><progress value="${nDone}" max="${ls.length}"></progress>${t_("count")(nDone, ls.length)}</div>${h.extra ? `<details class="coverage"><summary>${esc(t_("nhsk"))}</summary>${h.extra}</details>` : ""}
      <div class="views" role="group" aria-label="${lang()==="fr" ? "Affichage" : "Layout"}">
        <button data-layout="list">${lang()==="fr" ? "Liste" : "List"}</button>
        <button data-layout="cards">${lang()==="fr" ? "Cartes" : "Cards"}</button>
      </div>
      <div class="catalog"><h2>${esc(h.gridTitle || t_("lessons"))}</h2>
      <input type="text" inputmode="search" id="findLesson" placeholder="${lang()==="fr" ? "Rechercher une leçon" : "Find a lesson"}" aria-label="${esc(t_("lessons"))}"></div>
      <p hidden id="noLesson" role="status">${lang()==="fr" ? "Aucune leçon trouvée" : "No matching lessons"}</p>
      <div class="grid">${h.tiles.map(tileHTML).join("")}</div>`;
    app.innerHTML = `<section class="thead"><div><div class="kicker">${esc(h.kicker)}</div><h1>${esc(h.title)}</h1><details class="about"><summary>${lang()==="fr" ? "À propos du cours" : "About the course"}</summary><p>${esc(h.about)}</p></details></div></section>${body}
      <footer>${h.footer}</footer>`;
    const field = $("#findLesson");
    if (!field) return;
    function setLayout(mode){
      app.dataset.layout = mode;
      for (const b of $$(".views button")) b.setAttribute("aria-pressed", String(mode === b.dataset.layout));
    }
    setLayout(store.get("layout","list") === "cards" ? "cards" : "list");
    for (const b of $$(".views button")) b.onclick = () => {
      setLayout(b.dataset.layout);
      store.set("layout", b.dataset.layout);
    };
    const fold = s => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
    const rows = $$(".grid .tile").map((el,i) => {
      const l = h.tiles[i].l || {};
      return [el, fold([el.textContent,l.title,l.title_s,l.title_py,l.title_en,l.title_fr].join(" "))];
    });
    field.oninput = () => {
      const q = fold(field.value);
      for (const [el,key] of rows) el.hidden = !key.includes(q);
      $("#noLesson").hidden = rows.some(([el]) => !el.hidden);
    };
  }

  async function mountVocabulary(root){
    const panel = document.createElement("section");
    root.append(panel);
    panel.innerHTML = `<a class="back-library" href="#library">← 書架</a><h1>Le Mot et l’Idée</h1><p role="status">Chargement du lexique…</p>`;
    let data;
    try{ data = await (await Mod.file("thematic.tsv")).text(); }
    catch{
      panel.querySelector('[role="status"]').textContent = "Lexique indisponible. Actualisez le module privé dans les réglages.";
      return;
    }
    if (!panel.isConnected || !Mod.on) return;
    const lines = data.split(/\r?\n/).filter(l => l && !l.startsWith("#"));
    const fields = (lines.shift() || "").split("\t");
    const columns = Object.fromEntries(fields.map((name,i) => [name,i]));
    if (!lines.length || !["topic","word","pinyin","gloss","page"].every(k => Object.hasOwn(columns,k))){
      panel.querySelector('[role="status"]').textContent = "Format du lexique non reconnu.";
      return;
    }
    const vocabulary = [];
    const normalize = s => s.toLowerCase().normalize("NFD").replace(/[\p{M}\s’']/gu,"");
    for (const line of lines){
      const cells = line.split("\t"), get = k => cells[columns[k]] || "";
      const chapter = get("topic");
      const word = get("word"), pinyin = get("pinyin"), gloss = get("gloss");
      if (word) vocabulary.push({chapter,word,pinyin,gloss,page:get("page"),key:normalize([word,pinyin,gloss].join("|"))});
    }
    panel.querySelector('[role="status"]').remove();
    panel.insertAdjacentHTML("beforeend", `
      <p class="meta">Agnès Auger · Ophrys · Certaines traductions issues de l’OCR sont incomplètes.</p>
      <div class="vocab-tools"><select aria-label="Chapitre"></select>
      <select class="vocab-mode" aria-label="Contenu"><option value="words">Vocabulaire</option><option value="examples">Exemples</option></select>
      <input class="book-search" aria-label="Rechercher dans le manuel" placeholder="Chinois, pinyin, français"></div>
      <details class="contents" open><summary>Sommaire</summary><div></div></details>
      <p role="status"></p><div class="vocab-list"></div><button class="btn ghost" hidden>Afficher la suite</button>`);
    const select = panel.querySelector("select"), query = panel.querySelector(".book-search");
    const count = panel.querySelector('[role="status"]'), list = panel.querySelector(".vocab-list");
    const more = panel.querySelector("button");
    const mode = panel.querySelector(".vocab-mode");
    const chapters = [...new Set(vocabulary.map(r=>r.chapter).filter(Boolean))];
    let examples;
    const pageSize = 50;
    let hits = [], shown = 0;
    function appendPage(){
      const batch = hits.slice(shown, shown + pageSize);
      list.insertAdjacentHTML("beforeend", batch.map(r =>
        `<div><b>${esc(r.word)}</b><span>${esc(r.pinyin)}</span><span>${esc(r.gloss)}</span><small>${esc(r.chapter)}${r.page ? " · PDF " + esc(r.page) : ""}</small></div>`).join(""));
      shown += batch.length;
      more.hidden = shown >= hits.length;
    }
    function search(){
      const q = normalize(query.value), topic = select.value;
      const passages = mode.value === "examples";
      list.classList.toggle("passages", passages);
      if (passages && !examples) return;
      hits = (passages ? examples : vocabulary).filter(r => (!topic || topic === r.chapter) && r.key.includes(q));
      count.textContent = hits.length ? hits.length.toLocaleString("fr-FR") + (passages ? (hits.length === 1 ? " exemple" : " exemples") + " · Pinyin automatique à vérifier" : hits.length === 1 ? " entrée" : " entrées") : "Aucun résultat";
      shown = 0;
      list.replaceChildren();
      appendPage();
    }
    function setup(){
      select.parentElement.hidden = !vocabulary.length;

      select.replaceChildren(new Option("Tous les chapitres",""), ...chapters.map((c,i)=>new Option((i+1)+" · "+c,c)));
      const contents = panel.querySelector(".contents");
      contents.querySelector("summary").textContent = "Sommaire · " + chapters.length + " chapitres";
      contents.querySelector("div").innerHTML = chapters.map((c,i) =>
        `<button data-index="${i+1}"><span>${String(i+1).padStart(2,"0")}</span>${esc(c)}</button>`).join("");
      contents.onclick = e => {
        const button = e.target.closest("button[data-index]");
        if (!button) return;
        select.selectedIndex = Number(button.dataset.index);
        query.value = "";
        contents.open = false;
        search();
        select.focus({preventScroll:true});
        select.parentElement.scrollIntoView();
      };
      query.value = "";
      search();
    }
    query.oninput = select.onchange = () => {
      panel.querySelector(".contents").open = false;
      search();
    };
    mode.onchange = async () => {
      if (mode.value === "examples" && !examples){
        mode.disabled = true;
        hits = [];
        list.replaceChildren();
        more.hidden = true;
        count.textContent = "Chargement des exemples…";
        try {
          const raw = await (await Mod.file("examples.tsv")).text();
          if (!panel.isConnected || !Mod.on) return;
          const rows = raw.trimEnd().split(/\r?\n/).slice(1).map(line => {
            const [number,page,section,word,pinyin,fr=""] = line.split("\t");
            const chapter = chapters[Number(number)-1];
            if (!chapter || !word || !pinyin) throw new Error("Invalid example");
            return {chapter,page,word,pinyin,gloss:fr,key:normalize([word,pinyin,fr].join("|"))};
          });
          examples = rows;
        } catch {
          mode.value = "words";
          search();
          count.textContent = "Exemples indisponibles. Actualisez le module privé dans les réglages.";
          return;
        } finally { mode.disabled = false; }
      }
      search();
    };
    more.onclick = appendPage;
    setup();
  }
