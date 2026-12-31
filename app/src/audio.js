  /* audio.js: the 入門 clips (tools/tts.py): ▶ on a line, "Listen to the dialogue" (the lines in turn), ▶ on an answer.
     One player for the page; a clip exists only on the published site, so the single file opened from disk shows no ▶. */
  const canPlay = location.protocol !== "file:";
  let player = null, queue = [];
  const sayHTML = (x, sel) => canPlay && x.audio ? `<button class="say" data-act="say" data-src="${esc(x.audio)}" data-sel="${sel || ""}" aria-label="${t_("listen")}" title="${t_("listen")}">▶</button>` : "";
  const playAllHTML = () => canPlay && L.lines.some(l => l.audio) ? `<div class="listen"><button class="btn ghost" id="playall" data-act="playall" data-on="0">▶ ${t_("listenAll")}</button><span>${t_("synth")}</span></div>` : "";
  function stopAudio(){
    queue = [];
    if (player){ player.onended = null; player.pause(); }
    $$(".playing").forEach(x => x.classList.remove("playing"));
    const b = $("#playall"); if (b){ b.dataset.on = "0"; b.textContent = "▶ " + t_("listenAll"); }
  }
  function playClip(src, el, next){
    player ||= new Audio();
    $$(".playing").forEach(x => x.classList.remove("playing"));
    if (el) el.classList.add("playing");
    player.onended = next || stopAudio;
    player.src = src;
    player.play().catch(e => { if (e.name !== "AbortError") stopAudio(); });
  }
  function sayOne(b){
    const el = b.closest(".sent,.q,li") || b, was = el.classList.contains("playing");
    stopAudio(); if (!was) playClip(b.dataset.src, el);
  }
  function playAll(b){
    if (b.dataset.on === "1") return stopAudio();
    stopAudio(); b.dataset.on = "1"; b.textContent = "■ " + t_("stop");
    queue = L.lines.filter(l => l.audio);
    const next = () => {
      const l = queue.shift(); if (!l) return stopAudio();
      const el = $("#line-" + l.n);
      playClip(l.audio, el, () => setTimeout(() => { if (b.dataset.on === "1") next(); }, 350));
      if (el) el.scrollIntoView({block: "nearest", behavior: smooth()});
    };
    next();
  }
