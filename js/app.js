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
    hands: "words",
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
        <p class="kicker">Hand patterns</p>
        <ul style="list-style:none;margin-top:6px">${window.RHYMES.map((entry) => `<li class="clip"><b>${escapeHtml(entry.short)}</b><span class="tag" data-pattern-clip="${entry.id}-pattern"></span></li>`).join("")}</ul>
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

  function oneHand(flip) {
    const turn = flip ? ` transform="translate(228 0) scale(-1 1)"` : "";
    return `<g fill="currentColor"${turn}>
      <rect x="18" y="18" width="22" height="62" rx="11"/>
      <rect x="44" y="8" width="22" height="72" rx="11"/>
      <rect x="70" y="16" width="22" height="64" rx="11"/>
      <rect x="12" y="62" width="86" height="58" rx="28"/>
      <rect x="86" y="78" width="30" height="22" rx="11" transform="rotate(-28 86 78)"/>
    </g>`;
  }

  function handSvg(kind) {
    if (kind === "clap") {
      return `<svg viewBox="0 0 240 150" aria-hidden="true">${oneHand(false)}${oneHand(true)}<g class="hand-spark"><circle cx="112" cy="46" r="5"/><circle cx="120" cy="34" r="4"/><circle cx="128" cy="46" r="5"/></g></svg>`;
    }
    if (kind === "pat") {
      return `<svg viewBox="0 0 200 150" aria-hidden="true"><g fill="currentColor"><rect x="46" y="8" width="22" height="52" rx="11"/><rect x="72" y="4" width="22" height="56" rx="11"/><rect x="98" y="10" width="22" height="50" rx="11"/><rect x="124" y="16" width="20" height="44" rx="10"/><rect x="38" y="48" width="116" height="58" rx="28"/><rect x="22" y="62" width="26" height="34" rx="13"/></g><rect class="hand-spark" x="28" y="122" width="144" height="16" rx="8"/></svg>`;
    }
    return `<svg viewBox="0 0 200 150" aria-hidden="true"><g fill="currentColor"><rect x="28" y="18" width="22" height="36" rx="11"/><rect x="54" y="12" width="22" height="42" rx="11"/><rect x="80" y="18" width="22" height="36" rx="11"/><rect x="24" y="42" width="90" height="48" rx="24"/><rect x="12" y="52" width="24" height="30" rx="12"/><rect x="96" y="58" width="26" height="58" rx="13"/></g><circle class="hand-spark" cx="128" cy="128" r="10"/></svg>`;
  }

  function renderHands(item, enter) {
    const steps = patternOf(item);
    const hands = steps.map((kind, index) => {
      const label = kind === "clap" ? "Clap" : kind === "pat" ? "Pat" : "Tap";
      return `<button class="hand-step" type="button" data-hand="${index}"><span class="hand-art">${handSvg(kind)}</span><span class="hand-label">${label}</span></button>`;
    }).join("");
    return `<section class="view${enter}"><div class="scroll-page hands-page">
      ${backButton("Back")}
      <button class="hands-title" type="button" data-replay>Clap & tap</button>
      <div class="hands" id="hands">${hands}</div>
    </div></section>`;
  }

  let audioCtx = null;

  function cachedClip(id) {
    return Object.prototype.hasOwnProperty.call(audioCache, id) ? audioCache[id] : undefined;
  }

  function ensureSound() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }

  function playHandSound(kind) {
    const ctx = ensureSound();
    window.__handSounds = (window.__handSounds || 0) + 1;
    if (!ctx) return;
    const now = ctx.currentTime;
    const seconds = kind === "tap" ? 0.07 : 0.14;
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const tone = ctx.createOscillator();
    const toneGain = ctx.createGain();
    tone.type = "sine";
    if (kind === "clap") {
      filter.type = "bandpass";
      filter.frequency.value = 1200;
      filter.Q.value = 0.8;
      tone.frequency.value = 240;
    } else if (kind === "pat") {
      filter.type = "lowpass";
      filter.frequency.value = 380;
      tone.frequency.value = 150;
    } else {
      filter.type = "bandpass";
      filter.frequency.value = 1800;
      filter.Q.value = 1.2;
      tone.frequency.value = 720;
    }
    const peak = kind === "pat" ? 0.28 : kind === "tap" ? 0.2 : 0.34;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    toneGain.gain.setValueAtTime(0.0001, now);
    toneGain.gain.exponentialRampToValueAtTime(kind === "pat" ? 0.18 : 0.1, now + 0.008);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    tone.connect(toneGain);
    toneGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + seconds);
    tone.start(now);
    tone.stop(now + seconds);
    if (kind === "clap") {
      const again = ctx.createBufferSource();
      again.buffer = buffer;
      const againFilter = ctx.createBiquadFilter();
      againFilter.type = "bandpass";
      againFilter.frequency.value = 1600;
      const againGain = ctx.createGain();
      const hit = now + 0.07;
      againGain.gain.setValueAtTime(0.0001, hit);
      againGain.gain.exponentialRampToValueAtTime(0.2, hit + 0.004);
      againGain.gain.exponentialRampToValueAtTime(0.0001, hit + 0.06);
      again.connect(againFilter);
      againFilter.connect(againGain);
      againGain.connect(ctx.destination);
      again.start(hit);
      again.stop(hit + 0.06);
    }
  }

  function clearPatternHighlight() {
    document.querySelectorAll(".hand-step").forEach((el) => {
      el.classList.remove("is-on");
      el.removeAttribute("aria-current");
    });
  }

  function popHand(index) {
    const art = document.querySelector(`.hand-step[data-hand="${index}"] .hand-art`);
    if (!art) return;
    art.classList.remove("is-bounce");
    void art.offsetWidth;
    art.classList.add("is-bounce");
  }

  function highlightPattern(index, kind) {
    document.querySelectorAll(".hand-step").forEach((el) => {
      const on = Number(el.dataset.hand) === index;
      el.classList.toggle("is-on", on);
      if (on) el.setAttribute("aria-current", "step");
      else el.removeAttribute("aria-current");
    });
    popHand(index);
    playHandSound(kind);
  }

  function paintPatternClips() {
    document.querySelectorAll("[data-pattern-clip]").forEach((el) => {
      const id = el.dataset.patternClip;
      const known = cachedClip(id);
      if (known === undefined) {
        findAudio(id).then(() => {
          if (state.screen === "parent") paintPatternClips();
        });
        return;
      }
      const yes = !!known;
      el.textContent = yes ? "Recorded" : "Not yet";
      el.classList.toggle("yes", yes);
      el.classList.toggle("no", !yes);
    });
  }

  function haltPattern() {
    patternToken += 1;
    window.clearTimeout(patternTimer);
    patternAudio.pause();
    state.patternOn = false;
    clearPatternHighlight();
  }

  function runPattern(token, steps) {
    let index = 0;
    const beat = 760;
    const tick = () => {
      if (token !== patternToken || state.screen !== "hands") return;
      if (index >= steps.length) {
        state.patternOn = false;
        clearPatternHighlight();
        return;
      }
      highlightPattern(index, steps[index]);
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

  async function startPattern() {
    ensureSound();
    haltPattern();
    const token = patternToken;
    const steps = patternOf(rhyme());
    if (!steps.length || state.screen !== "hands") return;
    state.patternOn = true;
    const clipId = `${rhyme().id}-pattern`;
    let url = cachedClip(clipId);
    if (url === undefined) url = await findAudio(clipId);
    if (token !== patternToken || state.screen !== "hands") return;
    if (url) {
      primePattern(url);
      patternAudio.play().catch(() => {});
    }
    runPattern(token, steps);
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
      ${patternOf(item).length ? `<button class="clap-tap" type="button" data-go="hands">Clap & tap</button>` : ""}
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
    hands: renderHands,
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
    if (state.screen === "parent") paintPatternClips();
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
    patternAudio.pause();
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
      else if (dest === "hands") {
        ensureSound();
        go("hands");
        startPattern();
      }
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
    } else if (target.dataset.hand != null) {
      ensureSound();
      const index = Number(target.dataset.hand);
      const kind = patternOf(rhyme())[index];
      popHand(index);
      if (kind) playHandSound(kind);
    } else if (target.dataset.replay != null) {
      ensureSound();
      startPattern();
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
