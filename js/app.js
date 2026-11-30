(function () {
  const MISSING = "Amma hasn’t recorded this one yet";
  const KEY = "samaya-kannada-rhymes";
  const ZONE = "America/Los_Angeles";
  const EPOCH = "2026-11-15";
  const MANGOES = "https://poornimajagannath.github.io/anes-mangoes/";
  const BLOCKS = "https://poornimajagannath.github.io/blocks-for-samaya/";
  const SHIPPED = new Set([
    "aane-banthondu-aane",
    "ondu-eradu-baalele-haradu",
  ]);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const BACK = {
    week: "home",
    sing: "week",
    all: "week",
    gate: "home",
    parent: "home",
  };

  const state = {
    screen: "home",
    from: "home",
    rhymeId: "aane-banthondu-aane",
    chunk: 0,
    playing: false,
    chunkPlay: false,
    atBlank: false,
    clap: null,
    family: null,
    patternOn: false,
    nav: false,
  };

  const audioCache = Object.create(null);
  const audio = new Audio();
  audio.preload = "none";
  const patternAudio = new Audio();
  patternAudio.preload = "none";
  let tickOn = false;
  let loadedUrl = "";
  let patternLoaded = "";
  let patternToken = 0;
  let patternTimer = 0;
  let holdingEl = null;
  let holdTimer = 0;
  let playToken = 0;

  const app = document.getElementById("app");
  const views = document.getElementById("views");

  const iconBack = `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const iconPlay = `<svg class="icon-play" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M8 5.5v13l11-6.5L8 5.5z" fill="currentColor"/></svg>`;
  const iconPause = `<svg class="icon-pause" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.2" fill="currentColor"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2" fill="currentColor"/></svg>`;
  const iconNote = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 17.5a2.5 2.5 0 1 1-2-2.45V6.8l10-2v8.2a2.5 2.5 0 1 1-2-2.45V7.2l-6 1.2v9.1z" fill="currentColor"/></svg>`;

  function rhyme() {
    return window.RHYMES.find((item) => item.id === state.rhymeId) || window.RHYMES[0];
  }

  function wholeOf(id) {
    return (window.WHOLE || []).find((item) => item.id === id) || { lines: [] };
  }

  function dayUtc(raw) {
    const match = raw && /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const utc = Date.UTC(y, m - 1, d);
    const check = new Date(utc);
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
    return utc;
  }

  function laDayString() {
    const override = new URLSearchParams(location.search).get("on");
    if (dayUtc(override) != null) return override;
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const value = (type) => parts.find((part) => part.type === type).value;
    return `${value("year")}-${value("month")}-${value("day")}`;
  }

  function weekStart(dateStr) {
    const utc = dayUtc(dateStr);
    const weekday = new Date(utc).getUTCDay();
    return new Date(utc - weekday * 86400000).toISOString().slice(0, 10);
  }

  function scheduledRhyme() {
    const weeks = Math.round((dayUtc(weekStart(laDayString())) - dayUtc(EPOCH)) / (7 * 86400000));
    const count = window.RHYMES.length;
    const index = ((weeks % count) + count) % count;
    return window.RHYMES[index];
  }

  function load() {
    const week = weekStart(laDayString());
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (err) { saved = null; }
    const valid = saved && window.RHYMES.some((item) => item.id === saved.rhymeId);
    if (valid && (saved.week === week || saved.week == null)) {
      state.rhymeId = saved.rhymeId;
      if (saved.week !== week) save();
    } else {
      state.rhymeId = scheduledRhyme().id;
    }
  }

  function save() {
    localStorage.setItem(KEY, JSON.stringify({
      rhymeId: state.rhymeId,
      week: weekStart(laDayString()),
    }));
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function knownAudio(id) {
    if (Object.prototype.hasOwnProperty.call(audioCache, id)) return audioCache[id];
    return SHIPPED.has(id) ? true : null;
  }

  async function findAudio(id) {
    if (Object.prototype.hasOwnProperty.call(audioCache, id)) return audioCache[id];
    for (const ext of ["m4a", "mp3"]) {
      const url = new URL(`audio/${id}.${ext}`, document.baseURI).href;
      const probe = new URL(url);
      probe.searchParams.set("probe", "1");
      try {
        const res = await fetch(probe.href, {
          method: "GET",
          cache: "no-store",
          headers: { Range: "bytes=0-15" },
        });
        if (res.body) res.body.cancel();
        if (res.ok) {
          audioCache[id] = url;
          return url;
        }
      } catch (err) { /* try the other extension */ }
    }
    audioCache[id] = null;
    return null;
  }

  function prime(url) {
    if (loadedUrl === url) return;
    const source = document.createElement("source");
    source.src = url;
    source.type = url.endsWith(".m4a") ? "audio/mp4" : "audio/mpeg";
    audio.replaceChildren(source);
    audio.load();
    loadedUrl = url;
  }

  function stopAudio() {
    playToken += 1;
    audio.pause();
    document.querySelectorAll("audio").forEach((node) => {
      if (node !== audio) node.pause();
    });
    tickOn = false;
    state.playing = false;
    state.chunkPlay = false;
  }

  function singStatus() {
    const item = rhyme();
    if (knownAudio(item.id) === null) return MISSING;
    if (state.playing) {
      const spec = state.chunkPlay && item.audioChunks && item.audioChunks[state.chunk];
      return spec ? "Playing — will pause at the blank" : "Playing the whole song";
    }
    if (state.atBlank) return "Paused at the blank for Samaya";
    return "Amma’s voice";
  }

  function partsHtml(parts) {
    return parts.map((part) => (part.br ? "<br>" : escapeHtml(part.blank || part.text || ""))).join("");
  }

  function backButton(label) {
    return `<button class="back" type="button" data-back aria-label="${label}">${iconBack}</button>`;
  }

  function voiceButton(from) {
    const on = state.playing;
    const visual = on ? "Pause" : "Play Amma’s voice";
    const aria = on ? "Pause Amma’s voice" : "Play Amma’s voice";
    return `<button class="btn btn-kumkum${on ? " is-playing" : ""}" id="voiceBtn" type="button" data-audio="${from}" aria-pressed="${on}" aria-label="${aria}"><span class="icon-swap" aria-hidden="true">${iconPlay}${iconPause}</span><span class="voice-label">${visual}</span></button>`;
  }

  function stars(highOnly) {
    const dots = [[14, 12], [72, 8], [40, 22], [88, 18], [22, 36], [60, 44], [8, 58], [80, 62], [30, 74], [66, 82], [48, 30], [16, 88]];
    const shown = highOnly ? dots.filter(([, y]) => y < 52) : dots;
    return `<div class="stars" aria-hidden="true">${shown.map(([x, y], i) => `<span class="star star-twinkle" style="left:${x}%;top:${y}%;animation-delay:${i * 0.28}s"></span>`).join("")}</div>`;
  }

  function earth(id) {
    return `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="${id}" cx="36%" cy="32%" r="70%"><stop offset="0%" stop-color="#9ad7ff"/><stop offset="45%" stop-color="#3b8fd4"/><stop offset="100%" stop-color="#1a4d86"/></radialGradient></defs><circle cx="50" cy="50" r="47" fill="url(#${id})"/><path d="M18 48c10-8 18-6 28-2 8 4 14-2 22-8 6 8 4 16-2 22-8 8-20 10-32 4-8-4-14-8-16-16z" fill="#3fae6a"/><path d="M60 30c8 2 16 8 14 16-6 2-10-2-14-8z" fill="#2f8a52"/></svg>`;
  }

  function renderHome(_item, enter) {
    return `<section class="view${enter}"><div class="stage">
      <header class="home-title">
        <img class="home-mark" src="images/friends/ane-idle.webp" alt="">
        <p class="kicker">For</p>
        <h1 class="display-lg">Samaya</h1>
      </header>
      <div class="doors">
        <button class="door" type="button" data-go="week">
          <img class="door-photo" src="images/aane.webp" alt="">
          <span class="door-wash"></span>
          <span class="door-label">Rhymes</span>
        </button>
        <a class="door" href="${MANGOES}">
          <img class="door-yard" src="images/friends/bg-backyard.webp" alt="">
          <img class="door-pal" src="images/friends/ane-cheer.webp" alt="">
          <span class="door-wash door-wash-green"></span>
          <span class="door-label">Mangoes</span>
        </a>
        <a class="door" href="${BLOCKS}">
          <span class="door-sky">${stars(true)}<span class="planet">${earth("door-earth")}</span></span>
          <span class="door-label">Blocks</span>
        </a>
      </div>
      <button class="hold" type="button" data-hold="gate" aria-label="Hold for Amma">
        <svg width="44" height="44" viewBox="0 0 36 36" aria-hidden="true">
          <circle class="ring-track" cx="18" cy="18" r="16"/>
          <circle class="ring-fill" cx="18" cy="18" r="16" transform="rotate(-90 18 18)"/>
          <circle class="ring-dot" cx="18" cy="18" r="3.5"/>
        </svg>
      </button>
    </div></section>`;
  }

  function renderWeek(item, enter) {
    const others = window.RHYMES.filter((entry) => entry.id !== item.id);
    const row = others.map((entry) => `<button class="thumb-btn" type="button" data-rhyme="${entry.id}"><span class="thumb"><img src="${entry.image}" alt="">${badge(entry.id)}</span><span class="thumb-name">${escapeHtml(entry.short)}</span></button>`).join("");
    return `<section class="view${enter}">
      <div class="stage">
        ${backButton("Home")}
        <p class="kicker">This week</p>
        <h1>${escapeHtml(item.title)}</h1>
        <button class="hero" type="button" data-go="sing" aria-label="${escapeHtml(item.title)} picture"><img src="${item.image}" alt="${escapeHtml(item.alt)}"></button>
        <div class="stack">
          ${voiceButton("week")}
          <button class="btn btn-cream" type="button" data-go="sing">Let’s sing</button>
        </div>
        <p class="note" id="missingNote" hidden>${MISSING}</p>
        <div class="more-head"><p>More rhymes</p><button class="linkish" type="button" data-go="all">See all</button></div>
        <div class="more-row">${row}</div>
      </div>
      <div class="below">
        <button class="btn btn-cream" type="button" data-go="words">Play with the words</button>
        <button class="btn btn-cream" type="button" data-go="story">Tell the story</button>
      </div>
    </section>`;
  }

  function badge(id) {
    return `<span class="badge" data-badge="${id}" hidden>${iconNote}</span>`;
  }

  function renderSing(item, enter) {
    const chunk = item.chunks[state.chunk] || item.chunks[0];
    const first = chunk[0];
    const second = chunk[1];
    return `<section class="view${enter}"><div class="stage">
      ${backButton("This week’s rhyme")}
      <p class="kicker">Sing with me</p>
      <h1>${escapeHtml(item.title)}</h1>
      <div class="hero"><img src="${item.image}" alt="${escapeHtml(item.alt)}"></div>
      <article class="lyric-card">
        <p class="kicker" id="chunkStatus">${escapeHtml(singStatus())}</p>
        <p class="lyric" lang="kn-Latn">${partsHtml(first.parts)}</p>
        ${second ? `<p class="lyric-next" lang="kn-Latn">${partsHtml(second.parts)}</p>` : ""}
      </article>
      <div class="stack">${voiceButton("sing")}</div>
      <p class="note" id="missingNote" hidden>${MISSING}</p>
      <div class="chunk-nav">
        <button class="btn btn-cream" type="button" data-chunk="-1"${state.chunk === 0 ? " disabled" : ""}>Earlier</button>
        <button class="btn btn-cream" type="button" data-chunk="1"${state.chunk >= item.chunks.length - 1 ? " disabled" : ""}>Next lines</button>
      </div>
      <p class="part">Part ${state.chunk + 1} of ${item.chunks.length}</p>
      <button class="linkish" type="button" data-go="lines" style="width:100%">See whole rhyme</button>
    </div></section>`;
  }

  function renderAll(_item, enter) {
    const cards = window.RHYMES.map((item) => {
      const on = item.id === state.rhymeId;
      return `<button class="rhyme-card" type="button" data-rhyme="${item.id}">
        <span class="rhyme-art"><img src="${item.image}" alt="">${on ? `<span class="pill">This week</span>` : ""}${badge(item.id)}</span>
        <span class="rhyme-copy"><strong>${escapeHtml(item.short)}</strong><span data-recorded="${item.id}"></span></span>
      </button>`;
    }).join("");
    return `<section class="view${enter}"><div class="scroll-page">
      ${backButton("This week’s rhyme")}
      <h1>All rhymes</h1>
      <div class="grid" style="margin-top:14px">${cards}</div>
    </div></section>`;
  }

  function renderGate(_item, enter) {
    return `<section class="view${enter}"><div class="stage gate">
      <p class="kicker">Amma</p>
      <h1>Hold to open</h1>
      <button class="hold-lg" type="button" data-hold="parent" aria-label="Hold to open the parent corner">
        <svg width="140" height="140" viewBox="0 0 132 132" aria-hidden="true">
          <circle class="ring-track" cx="66" cy="66" r="54"/>
          <circle class="ring-fill" cx="66" cy="66" r="54" transform="rotate(-90 66 66)"/>
          <circle class="ring-dot" cx="66" cy="66" r="10"/>
        </svg>
      </button>
      <p class="keep">Keep holding. Samaya’s games stay closed.</p>
      <button class="linkish back-text" type="button" data-back>Back to Samaya</button>
    </div></section>`;
  }

  function renderParent(item, enter) {
    const rows = window.RHYMES.slice().sort((a, b) => {
      const rank = (entry) => (knownAudio(entry.id) ? 0 : 1);
      return rank(a) - rank(b) || window.RHYMES.indexOf(a) - window.RHYMES.indexOf(b);
    }).map((entry) => {
      const known = knownAudio(entry.id);
      const yes = !!known;
      const label = known === undefined ? "" : yes ? "Recorded" : "Not yet";
      return `<li class="clip"><b>${escapeHtml(entry.short)}</b><span class="tag ${yes ? "yes" : "no"}" data-clip="${entry.id}">${label}</span></li>`;
    }).join("");
    const voice = knownAudio(item.id);
    const lede = voice ? "Amma’s voice is on this one. Sing it again this week." : voice === null ? MISSING : "Checking this week’s recording.";
    return `<section class="view${enter}"><div class="scroll-page">
      ${backButton("Home")}
      <p class="kicker">For Amma</p>
      <h1>Parent corner</h1>
      <section class="card" style="margin-top:14px">
        <p class="kicker">This week</p>
        <h2>${escapeHtml(item.title)}</h2>
        <p class="lede">${lede}</p>
      </section>
      <section class="card">
        <p class="kicker">Voice clips</p>
        <ul style="list-style:none;margin-top:6px">${rows}</ul>
      </section>
      <section class="card">
        <p class="kicker">Her apps</p>
        <div class="apps">
          <p><strong>Rhymes.</strong> One song a week, words in English letters, some in Amma’s voice.</p>
          <p><strong>Mangoes.</strong> Opens Ane’s Mangoes, on its own page. Tap five things into a basket with Ane, Myna, Kapi, or Ziggy.</p>
          <p><strong>Blocks.</strong> Opens Blocks for Samaya, on its own page. A quiet space count, with Kannada numbers.</p>
          <p><strong>Shlokas.</strong> Lives on its own page. Gajaananam is waiting for a recording.</p>
        </div>
      </section>
      <section class="card">
        <p class="kicker">Practice</p>
        <div class="stack">
          <button class="btn btn-cream" type="button" data-go="lines">See whole rhyme</button>
          <button class="btn btn-cream" type="button" data-go="words">Play with the words</button>
          <button class="btn btn-cream" type="button" data-go="story">Tell the story</button>
        </div>
      </section>
    </div></section>`;
  }

  function renderLines(item, enter) {
    const pack = wholeOf(item.id);
    const lines = pack.lines.map((line, index) => `<li class="whole-line" data-whole-line><span class="whole-num">${index + 1}</span><p class="whole-text">${escapeHtml(line.text)}</p></li>`).join("");
    return `<section class="view${enter}"><div class="scroll-page">
      ${backButton("Back")}
      <p class="kicker">All the lines</p>
      <h1>${escapeHtml(item.title)}</h1>
      <ol class="whole-list">${lines}</ol>
    </div></section>`;
  }

  const PATTERN_HANDS = ["clap", "pat", "tap"];

  function patternOf(item) {
    if (!item || !Array.isArray(item.pattern)) return [];
    return item.pattern.filter((step) => PATTERN_HANDS.includes(step));
  }

  function handSvg(kind) {
    if (kind === "clap") {
      return `<svg viewBox="0 0 88 80" aria-hidden="true">
        <g class="pattern-skin">
          <g>
            <rect x="6" y="16" width="7" height="24" rx="3.5"/>
            <rect x="15" y="10" width="7" height="30" rx="3.5"/>
            <rect x="24" y="14" width="7" height="26" rx="3.5"/>
            <rect x="4" y="34" width="32" height="26" rx="12"/>
            <rect x="30" y="42" width="14" height="8" rx="4" transform="rotate(-32 30 42)"/>
          </g>
          <g transform="translate(88 0) scale(-1 1)">
            <rect x="6" y="16" width="7" height="24" rx="3.5"/>
            <rect x="15" y="10" width="7" height="30" rx="3.5"/>
            <rect x="24" y="14" width="7" height="26" rx="3.5"/>
            <rect x="4" y="34" width="32" height="26" rx="12"/>
            <rect x="30" y="42" width="14" height="8" rx="4" transform="rotate(-32 30 42)"/>
          </g>
        </g>
        <g class="pattern-mark" fill="none">
          <path d="M40 18v9"/>
          <path d="M44 14v11"/>
          <path d="M36 22v7"/>
        </g>
      </svg>`;
    }
    if (kind === "pat") {
      return `<svg viewBox="0 0 80 80" aria-hidden="true">
        <rect class="pattern-dot" x="8" y="64" width="64" height="9" rx="4.5"/>
        <g class="pattern-skin">
          <rect x="22" y="8" width="8" height="26" rx="4"/>
          <rect x="32" y="4" width="8" height="30" rx="4"/>
          <rect x="42" y="8" width="8" height="26" rx="4"/>
          <rect x="52" y="12" width="8" height="22" rx="4"/>
          <rect x="18" y="28" width="46" height="28" rx="13"/>
          <rect x="6" y="36" width="14" height="18" rx="7"/>
        </g>
      </svg>`;
    }
    return `<svg viewBox="0 0 80 80" aria-hidden="true">
      <circle class="pattern-dot" cx="49" cy="70" r="6"/>
      <g class="pattern-skin">
        <rect x="16" y="6" width="9" height="16" rx="4.5"/>
        <rect x="27" y="4" width="9" height="18" rx="4.5"/>
        <rect x="38" y="8" width="9" height="14" rx="4.5"/>
        <rect x="12" y="20" width="44" height="24" rx="12"/>
        <rect x="6" y="28" width="12" height="16" rx="6"/>
        <rect x="42" y="38" width="14" height="26" rx="7"/>
      </g>
    </svg>`;
  }

  function renderPattern(item) {
    const steps = patternOf(item);
    if (!steps.length) return "";
    const hands = steps.map((kind, index) => {
      const label = kind === "clap" ? "Clap" : kind === "pat" ? "Pat" : "Tap";
      return `<button class="pattern-step" type="button" data-pattern-step="${index}">${handSvg(kind)}<span class="pattern-label">${label}</span></button>`;
    }).join("");
    return `<section class="card pattern-card" id="patternCard">
      <h2>Copy the pattern</h2>
      <p class="lede">Do what the hands do.</p>
      <div class="pattern-row">${hands}</div>
      <p class="note" id="patternNote" hidden>${MISSING}</p>
      <button class="btn btn-kumkum" id="patternBtn" type="button" data-pattern aria-pressed="false">Play the pattern</button>
    </section>`;
  }

  function clearPatternHighlight() {
    document.querySelectorAll(".pattern-step").forEach((el) => {
      el.classList.remove("is-on");
      el.removeAttribute("aria-current");
    });
  }

  function highlightPattern(index) {
    document.querySelectorAll(".pattern-step").forEach((el) => {
      const on = Number(el.dataset.patternStep) === index;
      el.classList.toggle("is-on", on);
      if (on) el.setAttribute("aria-current", "step");
      else el.removeAttribute("aria-current");
    });
  }

  function paintPatternButton() {
    const btn = document.getElementById("patternBtn");
    if (!btn) return;
    const on = state.patternOn;
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.textContent = on ? "Pause the pattern" : "Play the pattern";
  }

  function cachedClip(id) {
    return Object.prototype.hasOwnProperty.call(audioCache, id) ? audioCache[id] : undefined;
  }

  function paintPattern() {
    const note = document.getElementById("patternNote");
    if (!note) return;
    const id = `${rhyme().id}-pattern`;
    const known = cachedClip(id);
    if (known === undefined) {
      note.hidden = true;
      findAudio(id).then(() => {
        if (state.screen === "words") paintPattern();
      });
      return;
    }
    note.hidden = known !== null;
  }

  function haltPattern() {
    patternToken += 1;
    window.clearTimeout(patternTimer);
    patternAudio.pause();
    state.patternOn = false;
    clearPatternHighlight();
    paintPatternButton();
  }

  function runCalm(token, count) {
    let index = 0;
    const beat = 700;
    const tick = () => {
      if (token !== patternToken) return;
      if (index >= count) {
        state.patternOn = false;
        clearPatternHighlight();
        paintPatternButton();
        return;
      }
      highlightPattern(index);
      index += 1;
      patternTimer = window.setTimeout(tick, beat);
    };
    tick();
  }

  function primePattern(url) {
    if (patternLoaded !== url) {
      const source = document.createElement("source");
      source.src = url;
      source.type = url.endsWith(".m4a") ? "audio/mp4" : "audio/mpeg";
      patternAudio.replaceChildren(source);
      patternAudio.load();
      patternLoaded = url;
    }
    try { patternAudio.currentTime = 0; } catch (err) { /* metadata not ready yet */ }
  }

  function watchPattern(token, count) {
    const tick = () => {
      if (token !== patternToken) return;
      if (patternAudio.paused || patternAudio.ended) return;
      const duration = patternAudio.duration;
      if (Number.isFinite(duration) && duration > 0) {
        const ratio = patternAudio.currentTime / duration;
        const index = Math.min(count - 1, Math.floor(ratio >= 1 ? count - 1 : ratio * count));
        highlightPattern(index);
      }
      patternTimer = window.setTimeout(tick, 60);
    };
    tick();
  }

  async function startPattern() {
    haltPattern();
    const token = patternToken;
    const item = rhyme();
    const steps = patternOf(item);
    if (!steps.length || state.screen !== "words") return;
    state.patternOn = true;
    paintPatternButton();
    const clipId = `${item.id}-pattern`;
    let url = cachedClip(clipId);
    if (url === undefined) url = await findAudio(clipId);
    if (token !== patternToken || state.screen !== "words") return;
    paintPattern();
    if (!url) {
      runCalm(token, steps.length);
      return;
    }
    primePattern(url);
    try {
      await patternAudio.play();
    } catch (err) {
      if (token !== patternToken) return;
      runCalm(token, steps.length);
      return;
    }
    if (token !== patternToken) {
      patternAudio.pause();
      return;
    }
    watchPattern(token, steps.length);
  }

  function renderWords(item, enter) {
    const clapIndex = state.clap == null ? item.defaultClap : state.clap;
    const clap = item.claps[clapIndex];
    const buttons = clap.pieces.map((piece) => `<button class="clap" type="button" aria-label="Clap ${escapeHtml(piece)}">${escapeHtml(piece)}</button>`).join("");
    const chips = item.claps.map((word, index) => `<button class="wchip${index === clapIndex ? " on" : ""}" type="button" data-word="${index}">${escapeHtml(word.pieces.join("-"))}</button>`).join("");
    const families = item.families.map((family, familyIndex) => {
      const twins = family.words.map((word, wordIndex) => {
        const key = family.solo ? `${familyIndex}:${wordIndex}` : `${familyIndex}`;
        const on = state.family === key ? " is-pop" : "";
        return `<button class="twin${word.wide ? " wide" : ""}${on}" type="button" data-family="${familyIndex}" data-twin="${wordIndex}">${escapeHtml(word.w)}</button>`;
      }).join("");
      return `<section class="card"><div class="twins-head"><h2>${escapeHtml(family.title || "Rhyme twins")}</h2><p>${escapeHtml(family.note || "they sound the same at the end")}</p></div><div class="twin-row">${twins}</div></section>`;
    }).join("");
    return `<section class="view${enter}"><div class="scroll-page">
      ${backButton("Back")}
      <h1>Play with the words</h1>
      <p class="aside">Noticing, not a quiz</p>
      ${renderPattern(item)}
      <section class="card" style="margin-top:12px">
        <div class="play-top"><div class="mini-art"><img src="${item.image}" alt=""></div><div><p class="hop">${escapeHtml(clap.say)}</p><p class="aside">${escapeHtml(clap.aside || "clap along")}</p></div></div>
        <div class="claps">${buttons}</div>
        <div class="word-row">${chips}</div>
      </section>
      ${families}
    </div></section>`;
  }

  function renderStory(item, enter) {
    const steps = item.steps.map((step, index) => `<article class="scard"><div class="num">${index + 1}</div><p>${escapeHtml(step.w)}</p></article>`).join("");
    return `<section class="view${enter}"><div class="scroll-page">
      ${backButton("Back")}
      <h1>Tell the story</h1>
      <p class="aside">${escapeHtml(item.storyNote)}</p>
      <p class="aside">${escapeHtml(item.gesture)}</p>
      <div class="story-art"><img src="${item.image}" alt="${escapeHtml(item.alt)}"></div>
      <div class="steps">${steps}</div>
      <section class="card speak">
        <p class="kicker">You say it</p>
        <p class="speak-q">${escapeHtml(item.speak.prompt)}</p>
        <button class="answer-chip" type="button">${escapeHtml(item.speak.answer)}</button>
      </section>
    </div></section>`;
  }

  const screens = {
    home: renderHome,
    week: renderWeek,
    sing: renderSing,
    all: renderAll,
    gate: renderGate,
    parent: renderParent,
    lines: renderLines,
    words: renderWords,
    story: renderStory,
  };


  function render() {
    const item = rhyme();
    const enter = state.nav && !reduce ? " is-enter" : "";
    app.dataset.screen = state.screen;
    const theme = document.querySelector('meta[name="theme-color"]');
    if (theme) theme.setAttribute("content", "#FFD15C");
    views.innerHTML = (screens[state.screen] || renderHome)(item, enter);
    if (state.nav) views.scrollTop = 0;
    paintRecorded();
    if (document.getElementById("patternNote")) paintPattern();
  }

  function go(screen, opts = {}) {
    haltPattern();
    if (!opts.keepAudio) stopAudio();
    if (opts.from) state.from = opts.from;
    state.screen = screen;
    state.nav = !opts.quiet;
    render();
    state.nav = false;
  }

  function back() {
    const screen = state.screen;
    let dest = BACK[screen] || "home";
    if (screen === "lines" || screen === "words" || screen === "story") dest = state.from || "week";
    const keep = (screen === "sing" && dest === "week") || (screen === "lines" && dest === "sing" && state.playing);
    go(dest, { keepAudio: keep });
  }

  function paintRecorded() {
    document.querySelectorAll("[data-recorded]").forEach((el) => {
      const known = knownAudio(el.dataset.recorded);
      if (known === undefined) return;
      el.textContent = known ? "Amma’s voice" : "Not yet";
      el.classList.toggle("is-rec", !!known);
      el.classList.toggle("is-wait", !known);
    });
    document.querySelectorAll("[data-badge]").forEach((el) => {
      el.hidden = !knownAudio(el.dataset.badge);
    });
    document.querySelectorAll("[data-clip]").forEach((el) => {
      const known = knownAudio(el.dataset.clip);
      if (known === undefined) return;
      el.textContent = known ? "Recorded" : "Not yet";
      el.classList.toggle("yes", !!known);
      el.classList.toggle("no", !known);
    });
    const note = document.getElementById("missingNote");
    const known = knownAudio(rhyme().id);
    if (note && known !== undefined) note.hidden = known !== null;
  }

  function paintPlaying() {
    const on = state.playing;
    document.querySelectorAll("[data-audio]").forEach((btn) => {
      btn.classList.toggle("is-playing", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.setAttribute("aria-label", on ? "Pause Amma’s voice" : "Play Amma’s voice");
      const text = btn.querySelector(".voice-label");
      if (text) text.textContent = on ? "Pause" : "Play Amma’s voice";
    });
    const status = document.getElementById("chunkStatus");
    if (status) status.textContent = singStatus();
  }

  function showMissing() {
    stopAudio();
    state.atBlank = false;
    const note = document.getElementById("missingNote");
    if (note) note.hidden = false;
    const status = document.getElementById("chunkStatus");
    if (status) status.textContent = MISSING;
    paintPlaying();
  }

  async function toggleAudio(from) {
    haltPattern();
    const item = rhyme();
    const token = ++playToken;
    const url = await findAudio(item.id);
    if (token !== playToken) return;
    if (!url) {
      showMissing();
      return;
    }
    if (state.playing && loadedUrl === url) {
      stopAudio();
      state.atBlank = false;
      paintPlaying();
      return;
    }
    audio.pause();
    tickOn = false;
    state.playing = false;
    state.chunkPlay = false;
    if (token !== playToken) return;
    prime(url);
    const spec = from === "sing" ? item.audioChunks && item.audioChunks[state.chunk] : null;
    state.chunkPlay = !!spec;
    state.atBlank = false;
    if (spec) {
      tickOn = true;
      const start = Number(spec.start) || 0;
      const seek = () => { try { audio.currentTime = start; } catch (err) { /* metadata not ready yet */ } };
      if (audio.readyState >= 1) seek();
      else audio.addEventListener("loadedmetadata", seek, { once: true });
    }
    const pending = audio.play();
    state.playing = true;
    paintPlaying();
    pending.then(() => {
      if (token !== playToken || !state.playing) return;
      if (from === "week" && state.screen === "week") go("sing", { keepAudio: true });
    }).catch(() => {
      if (token !== playToken) return;
      stopAudio();
      paintPlaying();
    });
  }

  function setRhyme(id) {
    if (!window.RHYMES.some((item) => item.id === id)) return;
    if (id !== state.rhymeId) {
      stopAudio();
      state.rhymeId = id;
      state.chunk = 0;
      state.clap = null;
      state.family = null;
      state.atBlank = false;
      save();
    }
    go("sing");
  }

  function startHold(btn, event) {
    if (holdingEl) return;
    if (event.button != null && event.button !== 0) return;
    holdingEl = btn;
    try { btn.setPointerCapture(event.pointerId); } catch (err) { /* synthetic clicks still count */ }
    btn.classList.add("is-holding");
    holdTimer = window.setTimeout(() => {
      const dest = btn.dataset.hold;
      cancelHold();
      if (dest) go(dest);
    }, 1000);
  }

  function cancelHold() {
    if (holdingEl) holdingEl.classList.remove("is-holding");
    holdingEl = null;
    window.clearTimeout(holdTimer);
  }

  audio.addEventListener("timeupdate", () => {
    if (!tickOn || !state.playing) return;
    const spec = rhyme().audioChunks && rhyme().audioChunks[state.chunk];
    if (!spec) return;
    const stopAt = spec.pauseAt != null ? Number(spec.pauseAt) : Number(spec.end);
    if (!Number.isFinite(stopAt)) return;
    if (audio.currentTime >= stopAt - 0.05) {
      const atBlank = spec.pauseAt != null;
      stopAudio();
      state.atBlank = atBlank;
      paintPlaying();
    }
  });

  audio.addEventListener("ended", () => {
    stopAudio();
    state.atBlank = false;
    paintPlaying();
  });

  patternAudio.addEventListener("ended", () => {
    if (!state.patternOn) return;
    haltPattern();
  });

  document.addEventListener("click", (event) => {
    const target = event.target.closest("button");
    if (!target || target.disabled) return;
    if (target.dataset.back != null) back();
    else if (target.dataset.go) {
      const dest = target.dataset.go;
      const from = state.screen;
      if (dest === "lines") go("lines", { keepAudio: true, from });
      else if (dest === "words" || dest === "story") go(dest, { from });
      else if (dest === "sing" && from === "week") go("sing", { keepAudio: true });
      else go(dest);
    } else if (target.dataset.rhyme) setRhyme(target.dataset.rhyme);
    else if (target.dataset.audio) toggleAudio(target.dataset.audio);
    else if (target.dataset.chunk) {
      const next = state.chunk + Number(target.dataset.chunk);
      const count = rhyme().chunks.length;
      if (next < 0 || next >= count) return;
      stopAudio();
      state.atBlank = false;
      state.chunk = next;
      go("sing", { keepAudio: true, quiet: true });
    } else if (target.dataset.patternStep != null) startPattern();
    else if (target.dataset.pattern != null) {
      if (state.patternOn) haltPattern();
      else startPattern();
    } else if (target.dataset.word) {
      state.clap = Number(target.dataset.word);
      go("words", { keepAudio: true, quiet: true, from: state.from });
    } else if (target.dataset.family) {
      const family = rhyme().families[Number(target.dataset.family)];
      state.family = family && family.solo ? `${target.dataset.family}:${target.dataset.twin}` : target.dataset.family;
      go("words", { keepAudio: true, quiet: true, from: state.from });
    }
  });

  document.addEventListener("pointerdown", (event) => {
    const btn = event.target.closest("[data-hold]");
    if (btn) startHold(btn, event);
  });

  document.addEventListener("pointerup", cancelHold);
  document.addEventListener("pointercancel", cancelHold);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.screen !== "home") back();
  });

  load();
  render();

  })();
