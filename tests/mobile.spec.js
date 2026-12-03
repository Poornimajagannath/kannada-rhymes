import { test, expect, chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MISSING = "Amma hasn’t recorded this one yet";

const LYRICS = {
  "aane-banthondu-aane": [
    "Aane banthondu aane",
    "Yaavooraane?",
    "Bijaapuradaane",
    "Illige yaake bantu?",
    "Daari tappi bantu",
    "Kobri bella tantu",
    "Makkaligellaa hanchtu",
    "Aane oodi hoytu",
  ],
  "nayi-mari-nayi-mari": [
    "Nayimari nayimari tindi beke?",
    "Tindi beku teertha beku ella beku",
    "Nayimari ninage tindi eke beku?",
    "Tindu gattiyaagi maneya kaayabeku",
    "Nayimari kaLLa bandarenu maaduve?",
    "LoL loL bau endu koogi aaduve",
    "Jaanamari taaLu hogi tindi taruvenu",
    "Taa ninna maneya naanu kaayutiruvenu",
  ],
  "ondu-eradu-baalele-haradu": [
    "Ondu eradu baaleLe haradu",
    "Mooru naalku anna haaku",
    "Aidu aaru beLe saaru",
    "EeLu entu paLyake dantu",
    "Ombattu hattu ele mudurettu",
    "Ondarinda hattu heegittu",
    "Ootada aatavu mugidittu",
  ],
  "karadi-bettakke-hoyithu": [
    "Karadi bettakke hoyitu",
    "Karadi bettakke hoyitu",
    "Karadi bettakke hoyitu",
    "Nota nodalu",
    "Noditenaadu?",
    "Noditenaadu?",
    "Bettada innondu bhaaga",
    "Bettada innondu bhaaga",
    "Karadi noditu",
    "Halasu tanditu",
    "Jenu kalasitu",
    "MarigaLige tinnisi",
    "Taanu tindu teegitu",
  ],
  "chandamama-odi-baa": [
    "Chandamama oodi baa",
    "Chandadinda aadu baa",
    "Bandu odanaadu baa",
    "Munde munde oodi baa",
    "Sakkare kaddi tartini",
    "Mikkare ninguu kodtini",
    "Nakkare naanu nagtini",
    "Attare naanu aLtini",
    "Ellige hodaru bartiiyaa",
    "Allee dooradali irtiiyaa",
    "Mellage sannage aagtiiyaa",
    "Hinde munde hogtiiyaa",
    "Chandamama oodi baa",
    "Chandadinda aadu baa",
  ],
  "tarakka-bindige": [
    "Tarakka bindige naa neerige hoguve",
    "Taare bindigeya",
    "Bindige odedare onde kaasu",
    "Taare bindigeya",
    "Govinda embo gunavuLLa neerige",
    "Taare bindigeya",
    "Aavaava pariyali amrutada paanake",
    "Taare bindigeya",
    "Bindu Maadhavana ghattakke hoguve",
    "Taare bindigeya",
    "Purandara ViTThalage abhisheka maaduve",
    "Taare bindigeya",
  ],
  "achchachchu-belladachchu": [
    "Achchachchu belladachchu",
    "Alli nodu illi nodu",
    "Sampangi maradali gumpu nodu",
    "Yaava gumpu? Kaage gumpu",
    "Yaava kaage? Kappu kaage",
    "Yaava kappu? Madike kappu",
    "Yaava madike? Annada madike",
    "Yaava anna? Bhattada anna",
    "Yaava bhatta? Holada bhatta",
    "Yaava hola? Raitana hola",
    "Yaava raita? Namma annadaata",
  ],
};

function trackErrors(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/Failed to load resource|404|net::ERR/i.test(text)) return;
    errors.push(text);
  });
  return errors;
}

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(async () => {
    const pending = document.getAnimations().filter((anim) => {
      const timing = anim.effect && anim.effect.getTiming();
      return timing && timing.iterations !== Infinity;
    });
    await Promise.all(pending.map((anim) => anim.finished.catch(() => {})));
  });
  await page.waitForFunction(() => {
    const visible = [...document.images].filter((img) => img.getBoundingClientRect().width > 0);
    return visible.every((img) => img.complete && img.naturalWidth > 0);
  });
}

async function expectLayout(page) {
  await settle(page);
  const problems = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const problems = [];
    const allowed = new Set([16, 20, 32]);
    if (document.documentElement.scrollWidth > width + 1) {
      problems.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${width})`);
    }
    function clippedByScroller(el) {
      let node = el.parentElement;
      while (node && node !== document.body) {
        const ox = getComputedStyle(node).overflowX;
        if (ox === "auto" || ox === "scroll") {
          const frame = node.getBoundingClientRect();
          return frame.left >= -1.5 && frame.right <= width + 1.5;
        }
        node = node.parentElement;
      }
      return false;
    }
    for (const el of document.body.querySelectorAll("*")) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const box = el.getBoundingClientRect();
      if (box.width < 1 && box.height < 1) continue;
      const text = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
      if (text) {
        const size = Math.round(parseFloat(style.fontSize));
        if (!allowed.has(size)) problems.push(`type is ${size}px on ${el.textContent.trim().slice(0, 24)}`);
      }
      if ((box.right > width + 1.5 || box.left < -1.5) && !clippedByScroller(el)) {
        const name = `${el.tagName}.${String(el.className).slice(0, 40)}`;
        problems.push(`${name} sticks out (${box.left.toFixed(1)}–${box.right.toFixed(1)})`);
      }
    }
    for (const img of document.querySelectorAll("img")) {
      const box = img.getBoundingClientRect();
      if (box.width < 1) continue;
      if (!img.complete || !img.naturalWidth) problems.push(`image not loaded: ${img.currentSrc}`);
      const src = img.getAttribute("src") || "";
      if (src.includes("friends/")) continue;
      const ratio = img.naturalWidth / img.naturalHeight;
      if (Math.abs(ratio - 4 / 3) > 0.02) problems.push(`image is not 4:3 (${ratio})`);
      const fit = getComputedStyle(img).objectFit;
      if (fit !== "cover" && fit !== "contain") problems.push(`object-fit is ${fit}`);
    }
    if (/[\u0C80-\u0CFF]/.test(document.body.innerText)) problems.push("Kannada script is on the page");
    if (/[\u0900-\u097F]/.test(document.body.innerText)) problems.push("Devanagari script is on the page");
    for (const badge of document.querySelectorAll(".badge")) {
      if (badge.hidden) continue;
      const frame = badge.closest(".thumb, .rhyme-art");
      if (!frame) {
        problems.push("recording mark is not on a picture");
        continue;
      }
      const box = frame.getBoundingClientRect();
      const mark = badge.getBoundingClientRect();
      const cx = mark.left + mark.width / 2;
      const cy = mark.top + mark.height / 2;
      if (cx < box.left - 4 || cx > box.right + 4 || cy < box.top - 4 || cy > box.bottom + 4) {
        problems.push("recording mark sits off its picture");
      }
    }
    return problems.slice(0, 12);
  });
  expect(problems, problems.join("\n")).toEqual([]);
}

async function openRhymes(page) {
  await page.getByRole("button", { name: "Rhymes" }).click();
}

test("every rhyme, every screen, stays on the phone", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto("/?on=2026-11-16");
  await expect(page.getByRole("heading", { name: "Samaya" })).toBeVisible();
  await expect(page.locator("iframe, a[href*='youtube']")).toHaveCount(0);
  await openRhymes(page);
  await expect(page.locator("#missingNote")).toBeHidden();

  const sung = await page.evaluate(() => window.RHYMES.map((rhyme) => ({
    id: rhyme.id,
    lines: rhyme.chunks.flat().map((row) => row.parts
      .map((part) => (part.br ? " " : part.blank || part.text || ""))
      .join("")
      .replace(/\s+/g, " ")
      .trim()),
  })));
  for (const rhyme of sung) {
    expect(rhyme.lines, rhyme.id).toEqual(LYRICS[rhyme.id]);
  }

  for (const id of Object.keys(LYRICS)) {
    await page.evaluate((rhymeId) => {
      localStorage.setItem("samaya-kannada-rhymes", JSON.stringify({ rhymeId }));
    }, id);
    await page.reload();
    await openRhymes(page);
    const recorded = id === "aane-banthondu-aane" || id === "ondu-eradu-baalele-haradu" || id === "chandamama-odi-baa";
    if (recorded) await expect(page.locator("#missingNote")).toBeHidden();
    else await expect(page.getByText(MISSING).first()).toBeVisible();
    const englishTitle = await page.evaluate((rhymeId) => window.RHYMES.find((item) => item.id === rhymeId).english, id);
    if (englishTitle) await expect(page.getByText(englishTitle, { exact: true })).toHaveCount(0);
    await expectLayout(page);
    await page.getByRole("button", { name: "Let’s sing", exact: true }).click();
    await expectLayout(page);
    await page.getByRole("button", { name: "This week’s rhyme" }).click();
    await page.getByRole("button", { name: "Play with the words" }).click();
    await expectLayout(page);
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Tell the story" }).click();
    await expectLayout(page);
  }

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openRhymes(page);
  await page.getByRole("button", { name: "Play with the words" }).click();
  await page.locator(".clap").first().click();
  await page.locator(".twin").first().click();
  await expect(page.locator(".twin.is-pop").first()).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Let’s sing", exact: true }).click();
  await expect(page.getByText("Aane banthondu aane", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next lines" }).click();
  await expect(page.getByText("Part 2 of 4")).toBeVisible();
  await page.getByRole("button", { name: "This week’s rhyme" }).click();
  await page.getByRole("button", { name: "Tell the story" }).click();
  await page.locator(".answer-chip").click();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Nayimari", exact: true }).click();
  await page.reload();
  await openRhymes(page);
  await expect(page.getByRole("heading", { name: "Nayimari Nayimari Tindi Beke" })).toBeVisible();
  await page.getByRole("button", { name: "See all" }).click();
  await expect(page.locator(".rhyme-card")).toHaveCount(7);
  await expectLayout(page);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("motion stays still when reduced motion is on", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await openRhymes(page);
  await page.getByRole("button", { name: "Play with the words" }).click();
  const clap = page.locator(".clap").first();
  await clap.click();
  const sprang = await clap.evaluate((el) => el.getAnimations().some((anim) => {
    const timing = anim.effect && anim.effect.getTiming();
    return timing && timing.duration >= 300;
  }));
  expect(sprang).toBe(false);
});

function topLevelAtoms(buf) {
  const atoms = [];
  let i = 0;
  while (i + 8 <= buf.length) {
    let size = buf.readUInt32BE(i);
    const type = buf.toString("latin1", i + 4, i + 8);
    if (size === 1) size = Number(buf.readBigUInt64BE(i + 8));
    if (!Number.isFinite(size) || size < 8) break;
    atoms.push(type);
    i += size;
  }
  return atoms;
}

test("Aane Banthondu Aane recording loads and plays", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-14", "one phone is enough for audio");
  test.setTimeout(45_000);
  const file = fs.readFileSync(new URL("../audio/aane-banthondu-aane.m4a", import.meta.url));
  const atoms = topLevelAtoms(file);
  expect(atoms[0]).toBe("ftyp");
  expect(atoms.indexOf("moov")).toBeGreaterThan(-1);
  expect(atoms.indexOf("moov")).toBeLessThan(atoms.indexOf("mdat"));

  // The bundled test browser has no AAC decoder. Chrome does, and so does iOS Safari.
  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    baseURL: "http://127.0.0.1:4173",
  });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => {
      const play = HTMLAudioElement.prototype.play;
      HTMLAudioElement.prototype.play = function () {
        window.__rhymesAudio = this;
        return play.call(this);
      };
    });

    await page.goto("/?on=2026-11-16");
    await openRhymes(page);
    await expect(page.getByRole("heading", { name: "Aane Banthondu Aane" })).toBeVisible();
    await expect(page.locator("#missingNote")).toBeHidden();

    const mediaResponse = page.waitForResponse((res) => (
      res.request().resourceType() === "media" && res.url().includes("aane-banthondu-aane.m4a")
    ));
    await page.getByRole("button", { name: "Play Amma’s voice" }).click();
    const media = await mediaResponse;
    expect(media.ok(), `${media.status()} ${media.headers()["content-type"]}`).toBe(true);
    expect(media.headers()["content-type"] || "").toMatch(/audio\/mp4/i);
    await expect(page.getByRole("button", { name: "Pause Amma’s voice" })).toBeVisible();
    await expect(page.locator("#voiceBtn")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#voiceBtn")).toHaveClass(/is-playing/);
    await expect.poll(() => page.evaluate(() => {
      const audio = window.__rhymesAudio;
      if (!audio || audio.paused) return null;
      const source = audio.querySelector("source");
      return {
        src: audio.currentSrc,
        type: source ? source.type : "",
        time: audio.currentTime,
        duration: audio.duration,
      };
    })).toMatchObject({
      src: expect.stringContaining("aane-banthondu-aane.m4a"),
      type: "audio/mp4",
    });
    await expect.poll(() => page.evaluate(() => window.__rhymesAudio.currentTime)).toBeGreaterThan(0);
    const playing = await page.evaluate(() => ({
      time: window.__rhymesAudio.currentTime,
      duration: window.__rhymesAudio.duration,
    }));
    expect(playing.time).toBeGreaterThan(0);
    expect(playing.duration).toBeGreaterThan(34);
    expect(playing.duration).toBeLessThan(36);
    await page.screenshot({ path: "/opt/cursor/artifacts/aane-play-button-on.png" });

    await page.getByRole("button", { name: "See whole rhyme" }).click();
    await expect(page.getByText("Aane banthondu aane", { exact: true })).toBeVisible();
    const before = await page.evaluate(() => window.__rhymesAudio.currentTime);
    await page.waitForTimeout(400);
    const duringSheet = await page.evaluate(() => ({
      time: window.__rhymesAudio.currentTime,
      paused: window.__rhymesAudio.paused,
      src: window.__rhymesAudio.currentSrc,
    }));
    expect(duringSheet.paused).toBe(false);
    expect(duringSheet.time).toBeGreaterThan(before);
    expect(duringSheet.src).toContain("aane-banthondu-aane.m4a");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("button", { name: "Pause Amma’s voice" })).toBeVisible();
    await expect(page.locator("#chunkStatus")).toHaveText("Playing the whole song");

    await page.getByRole("button", { name: "This week’s rhyme" }).click();
    await page.getByRole("button", { name: "Play with the words" }).click();
    await expect(page.locator("[data-audio]")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__rhymesAudio.paused)).toBe(true);
  } finally {
    await browser.close();
  }
});

test("Ondu Eradu BaaleLe Haradu recording loads and plays", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-14", "one phone is enough for audio");
  test.setTimeout(45_000);
  const file = fs.readFileSync(new URL("../audio/ondu-eradu-baalele-haradu.m4a", import.meta.url));
  const atoms = topLevelAtoms(file);
  expect(atoms[0]).toBe("ftyp");
  expect(atoms.indexOf("moov")).toBeGreaterThan(-1);
  expect(atoms.indexOf("moov")).toBeLessThan(atoms.indexOf("mdat"));

  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    baseURL: "http://127.0.0.1:4173",
  });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => {
      const play = HTMLAudioElement.prototype.play;
      HTMLAudioElement.prototype.play = function () {
        window.__rhymesAudio = this;
        return play.call(this);
      };
    });

    await page.goto("/?on=2026-11-16");
    await openRhymes(page);
    await page.getByRole("button", { name: "BaaleLe", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Ondu Eradu BaaleLe Haradu" })).toBeVisible();
    await expect(page.locator("#missingNote")).toBeHidden();

    const mediaResponse = page.waitForResponse((res) => (
      res.request().resourceType() === "media" && res.url().includes("ondu-eradu-baalele-haradu.m4a")
    ));
    await page.getByRole("button", { name: "Play Amma’s voice" }).click();
    const media = await mediaResponse;
    expect(media.ok(), `${media.status()} ${media.headers()["content-type"]}`).toBe(true);
    expect(media.headers()["content-type"] || "").toMatch(/audio\/mp4/i);
    await expect(page.getByRole("button", { name: "Pause Amma’s voice" })).toBeVisible();
    await expect(page.locator("#voiceBtn")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#voiceBtn")).toHaveClass(/is-playing/);
    await expect.poll(() => page.evaluate(() => {
      const audio = window.__rhymesAudio;
      if (!audio || audio.paused) return null;
      const source = audio.querySelector("source");
      return {
        src: audio.currentSrc,
        type: source ? source.type : "",
        time: audio.currentTime,
        duration: audio.duration,
      };
    })).toMatchObject({
      src: expect.stringContaining("ondu-eradu-baalele-haradu.m4a"),
      type: "audio/mp4",
    });
    await expect.poll(() => page.evaluate(() => window.__rhymesAudio.currentTime)).toBeGreaterThan(0);
    const playing = await page.evaluate(() => ({
      time: window.__rhymesAudio.currentTime,
      duration: window.__rhymesAudio.duration,
    }));
    expect(playing.time).toBeGreaterThan(0);
    expect(playing.duration).toBeGreaterThan(36);
    expect(playing.duration).toBeLessThan(38);
    await page.screenshot({ path: "/opt/cursor/artifacts/ondu-play-button-on.png" });

    await page.getByRole("button", { name: "See whole rhyme" }).click();
    await expect(page.getByText("Ondu eradu baaleLe haradu", { exact: true })).toBeVisible();
    const before = await page.evaluate(() => window.__rhymesAudio.currentTime);
    await page.waitForTimeout(400);
    const duringSheet = await page.evaluate(() => ({
      time: window.__rhymesAudio.currentTime,
      paused: window.__rhymesAudio.paused,
      src: window.__rhymesAudio.currentSrc,
    }));
    expect(duringSheet.paused).toBe(false);
    expect(duringSheet.time).toBeGreaterThan(before);
    expect(duringSheet.src).toContain("ondu-eradu-baalele-haradu.m4a");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("button", { name: "Pause Amma’s voice" })).toBeVisible();
    await expect(page.locator("#chunkStatus")).toHaveText("Playing the whole song");

    await page.getByRole("button", { name: "This week’s rhyme" }).click();
    await page.getByRole("button", { name: "Play with the words" }).click();
    await expect(page.locator("[data-audio]")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__rhymesAudio.paused)).toBe(true);
  } finally {
    await browser.close();
  }
});

test("Chandamama Odi Baa recording loads and plays", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-14", "one phone is enough for audio");
  test.setTimeout(45_000);
  const file = fs.readFileSync(new URL("../audio/chandamama-odi-baa.m4a", import.meta.url));
  const atoms = topLevelAtoms(file);
  expect(atoms[0]).toBe("ftyp");
  expect(atoms.indexOf("moov")).toBeGreaterThan(-1);
  expect(atoms.indexOf("moov")).toBeLessThan(atoms.indexOf("mdat"));

  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    baseURL: "http://127.0.0.1:4173",
  });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => {
      const play = HTMLAudioElement.prototype.play;
      HTMLAudioElement.prototype.play = function () {
        window.__rhymesAudio = this;
        return play.call(this);
      };
    });

    await page.goto("/?on=2026-11-16");
    await openRhymes(page);
    await page.getByRole("button", { name: "Chandamama", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Chandamama Odi Baa" })).toBeVisible();
    await expect(page.locator("#missingNote")).toBeHidden();

    const mediaResponse = page.waitForResponse((res) => (
      res.request().resourceType() === "media" && res.url().includes("chandamama-odi-baa.m4a")
    ));
    await page.getByRole("button", { name: "Play Amma’s voice" }).click();
    const media = await mediaResponse;
    expect(media.ok(), `${media.status()} ${media.headers()["content-type"]}`).toBe(true);
    expect(media.headers()["content-type"] || "").toMatch(/audio\/mp4/i);
    await expect(page.getByRole("button", { name: "Pause Amma’s voice" })).toBeVisible();
    await expect(page.locator("#voiceBtn")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#voiceBtn")).toHaveClass(/is-playing/);
    await expect.poll(() => page.evaluate(() => {
      const audio = window.__rhymesAudio;
      if (!audio || audio.paused) return null;
      const source = audio.querySelector("source");
      return {
        src: audio.currentSrc,
        type: source ? source.type : "",
        time: audio.currentTime,
        duration: audio.duration,
      };
    })).toMatchObject({
      src: expect.stringContaining("chandamama-odi-baa.m4a"),
      type: "audio/mp4",
    });
    await expect.poll(() => page.evaluate(() => window.__rhymesAudio.currentTime)).toBeGreaterThan(0);
    const playing = await page.evaluate(() => ({
      time: window.__rhymesAudio.currentTime,
      duration: window.__rhymesAudio.duration,
    }));
    expect(playing.time).toBeGreaterThan(0);
    expect(playing.duration).toBeGreaterThan(48);
    expect(playing.duration).toBeLessThan(50);
    await page.screenshot({ path: "/opt/cursor/artifacts/chandamama-play-button-on.png" });

    await page.getByRole("button", { name: "See whole rhyme" }).click();
    await expect(page.getByText("Chandamama oodi baa", { exact: true })).toHaveCount(2);
    const before = await page.evaluate(() => window.__rhymesAudio.currentTime);
    await page.waitForTimeout(400);
    const duringSheet = await page.evaluate(() => ({
      time: window.__rhymesAudio.currentTime,
      paused: window.__rhymesAudio.paused,
      src: window.__rhymesAudio.currentSrc,
    }));
    expect(duringSheet.paused).toBe(false);
    expect(duringSheet.time).toBeGreaterThan(before);
    expect(duringSheet.src).toContain("chandamama-odi-baa.m4a");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("button", { name: "Pause Amma’s voice" })).toBeVisible();
    await expect(page.locator("#chunkStatus")).toHaveText("Playing the whole song");

    await page.getByRole("button", { name: "This week’s rhyme" }).click();
    await page.getByRole("button", { name: "Play with the words" }).click();
    await expect(page.locator("[data-audio]")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__rhymesAudio.paused)).toBe(true);
  } finally {
    await browser.close();
  }
});

test("a dropped recording can play, and a chunk can pause", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-14", "one phone is enough for audio");
  const silence = "/tmp/samaya-silence.mp3";
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "3", "-q:a", "9", silence], { stdio: "ignore" });
  await page.route("**/audio/**", async (route) => {
    const url = route.request().url();
    if (url.includes("aane-banthondu-aane.mp3")) {
      await route.fulfill({ status: 200, contentType: "audio/mpeg", body: fs.readFileSync(silence) });
      return;
    }
    await route.fulfill({ status: 404, body: "missing" });
  });
  await page.goto("/?on=2026-11-16");
  await openRhymes(page);
  await expect(page.locator("#missingNote")).toBeHidden();
  await page.getByRole("button", { name: "Play Amma’s voice" }).click();
  await expect(page.getByRole("button", { name: "Pause Amma’s voice" })).toBeVisible();
  await page.getByRole("button", { name: "Pause Amma’s voice" }).click();
  await page.evaluate(() => {
    window.RHYMES[0].audioChunks = [{ start: 0, end: 2.5, pauseAt: 0.6 }];
  });
  await page.locator("#voiceBtn").click();
  await expect(page.locator("#chunkStatus")).toHaveText("Playing — will pause at the blank");
  await expect(page.locator("#chunkStatus")).toHaveText("Paused at the blank for Samaya", { timeout: 8000 });
});

test("whole rhyme lists every verified line", async ({ page }) => {
  test.setTimeout(90_000);
  const whole = JSON.parse(fs.readFileSync(new URL("../data/whole-rhymes.json", import.meta.url), "utf8"));
  const errors = trackErrors(page);
  await page.goto("/");
  for (const pack of whole) {
    await page.evaluate((rhymeId) => {
      localStorage.setItem("samaya-kannada-rhymes", JSON.stringify({ rhymeId }));
    }, pack.id);
    await page.reload();
    await openRhymes(page);
    await page.getByRole("button", { name: "Let’s sing", exact: true }).click();
    await page.getByRole("button", { name: "See whole rhyme" }).click();
    const sheet = page.locator(".view");
    const rows = sheet.locator("[data-whole-line]");
    await expect(rows, pack.id).toHaveCount(pack.lines.length);
    const texts = (await rows.locator(".whole-text").allTextContents()).map((text) => text.trim());
    expect(texts, pack.id).toEqual(pack.lines.map((line) => line.text));
    const sizes = await sheet.locator(".whole-text").evaluateAll((nodes) => (
      nodes.map((node) => Number.parseFloat(getComputedStyle(node).fontSize))
    ));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(18);
    const body = await sheet.innerText();
    expect(body).not.toMatch(/[\u0C80-\u0CFF]/);
    expect(body).not.toMatch(/[\u0900-\u097F]/);
    for (const line of pack.lines) {
      if (line.mean && line.mean !== line.text) expect(body, pack.id).not.toContain(line.mean);
    }
    const gloss = pack.lines[0].mean;
    if (gloss && gloss !== pack.lines[0].text) {
      await expect(page.getByText(gloss, { exact: true })).toHaveCount(0);
    }
    await expectLayout(page);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByText("Sing with me", { exact: true })).toBeVisible();
  }
  expect(errors, errors.join("\n")).toEqual([]);
});

test("iphone 14 screenshots", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-14");
  const dir = "/opt/cursor/artifacts/after";
  await page.goto("/?on=2026-11-30");
  await settle(page);
  await page.screenshot({ path: `${dir}/home.png`, fullPage: false });
  await openRhymes(page);
  await settle(page);
  await page.screenshot({ path: `${dir}/week.png`, fullPage: false });
  await page.getByRole("button", { name: "Let’s sing", exact: true }).click();
  await settle(page);
  await page.screenshot({ path: `${dir}/sing.png`, fullPage: false });
  await page.getByRole("button", { name: "This week’s rhyme" }).click();
  await page.getByRole("button", { name: "See all" }).click();
  await settle(page);
  await page.screenshot({ path: `${dir}/all.png`, fullPage: false });
  await page.goto("/");
  await page.locator("[data-hold='gate']").dispatchEvent("pointerdown");
  await expect(page.getByRole("heading", { name: "Hold to open" })).toBeVisible();
  await page.screenshot({ path: `${dir}/gate.png`, fullPage: false });
  await page.locator("[data-hold='parent']").dispatchEvent("pointerdown");
  await expect(page.getByRole("heading", { name: "Parent corner" })).toBeVisible();
  await settle(page);
  await page.screenshot({ path: `${dir}/parent.png`, fullPage: false });
});

function glossesStayTransliterated(value, lyrics, path) {
  if (!value || typeof value !== "object") return;
  const blob = lyrics.join("\n").toLowerCase();
  for (const [key, child] of Object.entries(value)) {
    if (typeof child === "string" && /mean/i.test(key) && child) {
      expect(blob, `${path}.${key} = ${child}`).toContain(child.toLowerCase());
    } else if (child && typeof child === "object") {
      glossesStayTransliterated(child, lyrics, `${path}.${key}`);
    }
  }
}

test("Achchachchu Belladachchu is transliteration only and has no recording", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const id = "achchachchu-belladachchu";
  const lyrics = LYRICS[id];
  expect(fs.existsSync(new URL("../audio/achchachchu-belladachchu.m4a", import.meta.url))).toBe(false);
  expect(fs.existsSync(new URL("../audio/achchachchu-belladachchu.mp3", import.meta.url))).toBe(false);
  for (const source of ["js/rhymes.js", "js/whole.js", "js/app.js", "data/whole-rhymes.json", "index.html"]) {
    const text = fs.readFileSync(new URL(`../${source}`, import.meta.url), "utf8");
    expect(text, source).not.toMatch(/[\u0C80-\u0CFF]/);
    expect(text, source).not.toMatch(/[\u0900-\u097F]/);
  }

  const pack = JSON.parse(fs.readFileSync(new URL("../data/whole-rhymes.json", import.meta.url), "utf8"))
    .find((item) => item.id === id);
  expect(pack.lines.map((line) => line.text)).toEqual(lyrics);
  for (const line of pack.lines) expect(line.mean).toBe(line.text);

  const errors = trackErrors(page);
  await page.goto("/");
  await page.evaluate((rhymeId) => {
    localStorage.setItem("samaya-kannada-rhymes", JSON.stringify({ rhymeId }));
  }, id);
  await page.reload();
  await openRhymes(page);

  await expect(page.getByRole("heading", { name: "Achchachchu Belladachchu" })).toBeVisible();
  await expect(page.getByText(MISSING)).toBeVisible();
  await expect(page.locator("#voiceBtn")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#voiceBtn")).not.toHaveClass(/is-playing/);
  await expect(page.locator("iframe, a[href*='youtube']")).toHaveCount(0);
  const rhyme = await page.evaluate((rhymeId) => window.RHYMES.find((item) => item.id === rhymeId), id);
  expect(rhyme.english || "").toBe("");
  glossesStayTransliterated(rhyme, lyrics, id);
  await page.getByRole("button", { name: "Play Amma’s voice" }).click();
  await expect(page.getByRole("button", { name: "Play Amma’s voice" })).toBeVisible();
  await expect(page.locator("#voiceBtn")).not.toHaveClass(/is-playing/);
  await expect(page.getByText(MISSING)).toBeVisible();
  const achPaint = await page.locator("#voiceBtn").evaluate((el) => {
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, opacity: style.opacity };
  });
  await expectLayout(page);
  if (testInfo.project.name === "iphone-14") {
    await page.screenshot({ path: "/opt/cursor/artifacts/iphone14-achchachchu-card.png", fullPage: false });
  }

  await page.getByRole("button", { name: "Let’s sing", exact: true }).click();
  await expect(page.locator("#chunkStatus")).toHaveText(MISSING);
  await page.getByRole("button", { name: "Next lines" }).click();
  await page.getByRole("button", { name: "Next lines" }).click();
  await expect(page.getByText("Part 3 of 6")).toBeVisible();
  await expect(page.getByText("Yaava kaage? Kappu kaage")).toBeVisible();
  const singText = await page.locator(".view").innerText();
  expect(singText).not.toMatch(/[\u0C80-\u0CFF\u0900-\u097F]/);
  expect(singText).not.toMatch(/\b(crow|crows|farmer|paddy|which)\b/i);

  await page.getByRole("button", { name: "This week’s rhyme" }).click();
  await page.getByRole("button", { name: "Play with the words" }).click();
  await expect(page.getByRole("button", { name: "Yaava kaage?", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Kappu kaage", exact: true })).toBeVisible();
  const wordsText = await page.locator(".view").innerText();
  expect(wordsText).not.toMatch(/[\u0C80-\u0CFF\u0900-\u097F]/);
  expect(wordsText).not.toMatch(/\b(crow|crows|farmer|paddy|which|black|rice)\b/i);
  await expectLayout(page);

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Tell the story" }).click();
  await expect(page.locator(".speak-q")).toHaveText("Yaava kaage?");
  await expect(page.locator(".answer-chip")).toHaveText("Kappu kaage");
  const storyText = await page.locator(".view").innerText();
  expect(storyText).not.toMatch(/[\u0C80-\u0CFF\u0900-\u097F]/);
  expect(storyText).not.toMatch(/\b(crow|crows|farmer|paddy|which|black|rice)\b/i);

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Let’s sing", exact: true }).click();
  await page.getByRole("button", { name: "See whole rhyme" }).click();
  const sheet = page.locator(".view");
  const rows = sheet.locator("[data-whole-line]");
  await expect(rows).toHaveCount(lyrics.length);
  const texts = (await rows.locator(".whole-text").allTextContents()).map((text) => text.trim());
  expect(texts).toEqual(lyrics);
  const sheetText = await sheet.innerText();
  expect(sheetText).not.toMatch(/[\u0C80-\u0CFF\u0900-\u097F]/);
  expect(sheetText).not.toMatch(/\b(crow|crows|farmer|paddy|which|black|rice)\b/i);
  expect(sheetText).not.toContain("clap the word");
  await expectLayout(page);
  if (testInfo.project.name === "iphone-14") {
    await page.screenshot({ path: "/opt/cursor/artifacts/after/achchachchu-lines.png", fullPage: false });
  }
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "This week’s rhyme" }).click();

  await page.getByRole("button", { name: "Karadi", exact: true }).click();
  await expect(page.locator("#missingNote")).toBeVisible();
  const karadiPaint = await page.locator("#voiceBtn").evaluate((el) => {
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, opacity: style.opacity };
  });
  expect(achPaint).toEqual(karadiPaint);

  await page.getByRole("button", { name: "This week’s rhyme" }).click();
  await page.getByRole("button", { name: "Aane", exact: true }).click();
  await expect(page.locator("#missingNote")).toBeHidden();
  await page.getByRole("button", { name: "This week’s rhyme" }).click();
  const mark = page.locator(".thumb-btn", { hasText: "Achchachchu" });
  await expect(mark.locator(".badge")).toBeHidden();
  expect(errors, errors.join("\n")).toEqual([]);
});

test("mangoes, blocks, and the parent gate", async ({ page }) => {
  test.setTimeout(30_000);
  await page.goto("/");
  const mangoes = page.getByRole("link", { name: "Mangoes" });
  const blocks = page.getByRole("link", { name: "Blocks" });
  await expect(mangoes).toHaveAttribute("href", "https://poornimajagannath.github.io/anes-mangoes/");
  await expect(blocks).toHaveAttribute("href", "https://poornimajagannath.github.io/blocks-for-samaya/");
  await page.route("https://poornimajagannath.github.io/**", (route) => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: "<!doctype html><title>opened</title><h1>Opened</h1>",
  }));
  await mangoes.click();
  await expect(page).toHaveURL("https://poornimajagannath.github.io/anes-mangoes/");
  await expect(page.getByRole("heading", { name: "Opened" })).toBeVisible();
  await page.goto("/");
  await page.getByRole("link", { name: "Blocks" }).click();
  await expect(page).toHaveURL("https://poornimajagannath.github.io/blocks-for-samaya/");
  await expect(page.getByRole("heading", { name: "Opened" })).toBeVisible();

  await page.goto("/");
  await page.locator("[data-hold='gate']").dispatchEvent("pointerdown");
  await expect(page.getByRole("heading", { name: "Hold to open" })).toBeVisible();
  await page.locator("[data-hold='parent']").dispatchEvent("pointerdown");
  await expect(page.getByRole("heading", { name: "Parent corner" })).toBeVisible();
  await expect(page.getByText("Recorded").first()).toBeVisible();
  await expect(page.getByText("Not yet").first()).toBeVisible();
  await expectLayout(page);
});

function productionSources() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const skip = new Set(["node_modules", ".git", "tests"]);
  const files = [];
  function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      if (skip.has(name)) continue;
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (/\.(html|js|css|json|md)$/.test(name)) files.push(full);
    }
  }
  walk(root);
  return files;
}

function patternOrder(seen) {
  const seq = [];
  for (const list of seen) {
    if (list.length > 1) return { ok: false, seq };
    if (list.length === 1 && seq[seq.length - 1] !== list[0]) seq.push(list[0]);
  }
  return { ok: seq.join("") === "012", seq };
}

test("copy the pattern on a small phone", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-14", "one run covers 320 and 390");
  test.setTimeout(90_000);
  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });

  for (const file of productionSources()) {
    const text = fs.readFileSync(file, "utf8");
    expect(text, file).not.toContain("speechSynthesis");
    expect(text, file).not.toContain("getUserMedia");
  }

  const clip = "/tmp/samaya-pattern.mp3";
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "3.6", "-q:a", "9", clip], { stdio: "ignore" });

  const widths = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ];

  function arm(context) {
    return context.addInitScript(() => {
      window.__speechCalls = 0;
      window.__gumCalls = 0;
      window.__handSounds = 0;
      if (window.speechSynthesis) {
        window.speechSynthesis.speak = () => { window.__speechCalls += 1; };
        window.speechSynthesis.cancel = () => { window.__speechCalls += 1; };
      }
      if (navigator.mediaDevices) {
        navigator.mediaDevices.getUserMedia = () => {
          window.__gumCalls += 1;
          return Promise.reject(new Error("no microphone"));
        };
      }
      const play = HTMLAudioElement.prototype.play;
      HTMLAudioElement.prototype.play = function () {
        const source = this.querySelector("source");
        const src = source ? source.src : this.src;
        if (src.includes("-pattern")) window.__patternAudio = this;
        return play.call(this);
      };
    });
  }

  for (const phone of widths) {
    const browser = await chromium.launch();
    const context = await browser.newContext({
      viewport: phone,
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      baseURL: "http://127.0.0.1:4173",
    });
    await arm(context);
    const page = await context.newPage();
    const errors = trackErrors(page);
    try {
      await page.goto("/?on=2026-11-16");
      await openRhymes(page);
      await page.getByRole("button", { name: "Play with the words" }).click();
      const pill = page.getByRole("button", { name: "Clap & tap" });
      await expect(pill).toBeVisible();
      await expect(page.locator(".pad")).toHaveCount(0);
      await expect(page.getByText(MISSING)).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Copy the pattern" })).toHaveCount(0);
      const words = await page.locator(".view").innerText();
      expect(words).not.toMatch(/\bscore\b/i);
      expect(words).not.toMatch(/\bpoints?\b/i);
      expect(words).not.toMatch(/\btap count\b/i);
      expect(words).not.toMatch(/\b\d+\s+taps?\b/i);
      expect(words).not.toMatch(/\d+\s*\/\s*\d+/);
      expect(words).not.toMatch(/[\u0C80-\u0CFF\u0900-\u097F]/);
      await expect(page.locator(".score")).toHaveCount(0);
      await expectLayout(page);

      const packs = await page.evaluate(() => window.RHYMES.map((item) => ({
        id: item.id,
        pattern: item.pattern,
      })));
      expect(packs).toHaveLength(7);
      for (const pack of packs) {
        expect(pack.pattern, pack.id).toHaveLength(3);
        for (const step of pack.pattern) expect(["clap", "pat", "tap"], pack.id).toContain(step);
        expect(fs.existsSync(new URL(`../audio/${pack.id}-pattern.m4a`, import.meta.url)), pack.id).toBe(false);
        expect(fs.existsSync(new URL(`../audio/${pack.id}-pattern.mp3`, import.meta.url)), pack.id).toBe(false);
      }

      await page.evaluate(() => {
        window.__patternSeen = [];
        const note = () => {
          const row = document.querySelector(".hands");
          if (!row) return;
          const on = [...row.querySelectorAll(".pad.is-on")].map((el) => el.dataset.hand);
          const last = window.__patternSeen[window.__patternSeen.length - 1];
          if (last && last.join(",") === on.join(",")) return;
          window.__patternSeen.push(on);
        };
        new MutationObserver(note).observe(document.body, {
          attributes: true,
          subtree: true,
          attributeFilter: ["class"],
          childList: true,
        });
      });
      await pill.click();
      const steps = page.locator(".pad");
      await expect(steps).toHaveCount(3);
      await expect(page.locator(".pad svg")).toHaveCount(0);
      const aane = packs.find((pack) => pack.id === "aane-banthondu-aane");
      const labels = await steps.evaluateAll((nodes) => nodes.map((node) => (node.getAttribute("aria-label") || "").toLowerCase()));
      expect(labels).toEqual(aane.pattern);
      const visible = await steps.evaluateAll((nodes) => nodes.map((node) => node.innerText.trim()));
      expect(visible).toEqual(["", "", ""]);
      await expect(page.getByText(MISSING)).toHaveCount(0);
      const art = await steps.evaluateAll((nodes) => nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return { w: box.width, h: box.height };
      }));
      for (const box of art) {
        expect(box.w).toBeGreaterThanOrEqual(94);
        expect(box.w).toBeLessThanOrEqual(112);
        expect(Math.abs(box.w - box.h)).toBeLessThan(2);
      }
      const handsText = await page.locator(".view").innerText();
      expect(handsText).not.toMatch(/\bscore\b|\bpoints?\b|\btap count\b|\d+\s*\/\s*\d+/i);
      expect(handsText).not.toMatch(/[\u0C80-\u0CFF\u0900-\u097F]/);
      await expect(steps.nth(0)).toHaveClass(/is-on/);
      await expect(steps.nth(0)).toHaveClass(/pad-clap/);
      const paint = await steps.evaluateAll((nodes) => nodes.map((node) => ({
        on: node.classList.contains("is-on"),
        kind: [...node.classList].find((name) => name.startsWith("pad-")),
      })));
      expect(paint.filter((item) => item.on)).toEqual([{ on: true, kind: "pad-clap" }]);
      await expect(steps.nth(0).locator(".pad-ring")).toHaveClass(/is-ripple/);
      await expect.poll(async () => patternOrder(await page.evaluate(() => window.__patternSeen)).ok).toBe(true);
      await expect.poll(() => page.evaluate(() => window.__handSounds)).toBeGreaterThanOrEqual(3);
      await expect.poll(() => page.locator(".pad.is-on").count()).toBe(0);
      await expectLayout(page);

      const beforeTap = await page.evaluate(() => window.__handSounds);
      await steps.nth(1).click({ timeout: 8000 });
      await expect(steps.nth(1).locator(".pad-ring")).toHaveClass(/is-ripple/);
      await expect.poll(() => page.evaluate(() => window.__handSounds)).toBeGreaterThan(beforeTap);
      expect(await page.evaluate(() => window.__speechCalls)).toBe(0);
      expect(await page.evaluate(() => window.__gumCalls)).toBe(0);
      await expect(page.getByText(MISSING)).toHaveCount(0);

      if (phone.width === 390) {
        await page.getByRole("button", { name: "Back" }).click({ timeout: 5000 });
        await page.getByRole("button", { name: "Back" }).click({ timeout: 5000 });
        await page.getByRole("button", { name: "Tarakka", exact: true }).click();
        await page.getByRole("button", { name: "This week’s rhyme" }).click();
        await page.getByRole("button", { name: "Play with the words" }).click();
        await page.getByRole("button", { name: "Clap & tap" }).click();
        const shown = page.locator(".pad");
        await expect(shown).toHaveCount(3);
        await expect(shown.nth(0)).toHaveClass(/is-on/);
        await page.screenshot({ path: "/opt/cursor/artifacts/pattern-active-390.png" });
        await expect.poll(() => page.locator(".pad.is-on").count()).toBe(0);
        await page.screenshot({ path: "/opt/cursor/artifacts/pattern-clean-390.png" });
      }

      await page.getByRole("button", { name: "Back" }).click({ timeout: 5000 });
      await page.getByRole("button", { name: "Back" }).click({ timeout: 5000 });
      await page.getByRole("button", { name: "Karadi", exact: true }).click();
      await page.getByRole("button", { name: "This week’s rhyme" }).click();
      await page.getByRole("button", { name: "Play with the words" }).click();
      await page.getByRole("button", { name: "Clap & tap" }).click();
      const karadi = packs.find((pack) => pack.id === "karadi-bettakke-hoyithu");
      const karadiLabels = await page.locator(".pad").evaluateAll((nodes) => nodes.map((node) => (node.getAttribute("aria-label") || "").toLowerCase()));
      expect(karadiLabels).toEqual(karadi.pattern);
      await expect(page.getByText(MISSING)).toHaveCount(0);

      await page.goto("/?on=2026-11-16");
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await page.locator("[data-hold='gate']").dispatchEvent("pointerdown");
      await expect(page.getByRole("heading", { name: "Hold to open" })).toBeVisible();
      await page.locator("[data-hold='parent']").dispatchEvent("pointerdown");
      await expect(page.getByRole("heading", { name: "Parent corner" })).toBeVisible();
      await expect(page.locator("[data-pattern-clip='aane-banthondu-aane-pattern']")).toHaveText("Not yet");
      await expect(page.getByText(MISSING)).toHaveCount(0);
      expect(errors, errors.join("\n")).toEqual([]);
    } finally {
      await browser.close();
    }

    const heard = await chromium.launch();
    const heardContext = await heard.newContext({
      viewport: phone,
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      baseURL: "http://127.0.0.1:4173",
    });
    await arm(heardContext);
    await heardContext.route("**/audio/*-pattern.*", async (route) => {
      const url = route.request().url();
      if (url.includes("-pattern.mp3")) {
        await route.fulfill({ status: 200, contentType: "audio/mpeg", body: fs.readFileSync(clip) });
        return;
      }
      await route.fulfill({ status: 404, body: "missing" });
    });
    const heardPage = await heardContext.newPage();
    try {
      await heardPage.goto("/?on=2026-11-16");
      await openRhymes(heardPage);
      await heardPage.getByRole("button", { name: "Play with the words" }).click();
      const probed = heardPage.waitForResponse((res) => res.url().includes("aane-banthondu-aane-pattern.mp3") && res.ok());
      await heardPage.getByRole("button", { name: "Clap & tap" }).click();
      await probed;
      await expect(heardPage.getByText(MISSING)).toHaveCount(0);
      await expect.poll(() => heardPage.evaluate(() => {
        const audio = window.__patternAudio;
        return audio ? audio.currentTime : 0;
      })).toBeGreaterThan(0);
      await expect.poll(() => heardPage.evaluate(() => window.__handSounds)).toBeGreaterThanOrEqual(3);
      expect(await heardPage.evaluate(() => window.__speechCalls)).toBe(0);
      expect(await heardPage.evaluate(() => window.__gumCalls)).toBe(0);
    } finally {
      await heard.close();
    }
  }
});

test("a short tap does not open the parent corner", async ({ page }) => {
  await page.goto("/");
  await expectLayout(page);
  const ring = page.locator("[data-hold='gate']");
  await ring.dispatchEvent("pointerdown");
  await page.waitForTimeout(200);
  await ring.dispatchEvent("pointerup");
  await page.waitForTimeout(1100);
  await expect(page.getByRole("heading", { name: "Samaya" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hold to open" })).toHaveCount(0);

  await ring.dispatchEvent("pointerdown");
  await expect(page.getByRole("heading", { name: "Hold to open" })).toBeVisible();
  const parent = page.locator("[data-hold='parent']");
  await parent.dispatchEvent("pointerdown");
  await page.waitForTimeout(200);
  await parent.dispatchEvent("pointerup");
  await page.waitForTimeout(1100);
  await expect(page.getByRole("heading", { name: "Hold to open" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Parent corner" })).toHaveCount(0);

  await parent.dispatchEvent("pointerdown");
  await expect(page.getByRole("heading", { name: "Parent corner" })).toBeVisible();
});

test("home does not request songs before Play", async ({ page }) => {
  const urls = [];
  page.on("request", (req) => urls.push(req.url()));
  await page.goto("/?on=2026-11-30");
  await expect(page.getByRole("heading", { name: "Samaya" })).toBeVisible();
  await page.getByRole("button", { name: "Rhymes" }).click();
  await expect(page.getByRole("heading", { name: "Ondu Eradu BaaleLe Haradu", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "See all" }).click();
  await expect(page.locator(".rhyme-card")).toHaveCount(7);
  await page.waitForTimeout(300);
  const audioHits = urls.filter((url) => url.includes("/audio/"));
  expect(audioHits, audioHits.join("\n")).toEqual([]);
});

test("two songs never play at once", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "iphone-14", "one phone is enough for audio");
  test.setTimeout(45_000);
  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    baseURL: "http://127.0.0.1:4173",
  });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => {
      const play = HTMLAudioElement.prototype.play;
      HTMLAudioElement.prototype.play = function () {
        window.__rhymesPlays = window.__rhymesPlays || [];
        window.__rhymesPlays.push(this);
        return play.call(this);
      };
    });
    await page.goto("/?on=2026-11-16");
    await page.getByRole("button", { name: "Rhymes" }).click();
    await page.getByRole("button", { name: "Play Amma’s voice" }).click();
    await expect(page.getByRole("button", { name: "Pause Amma’s voice" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const live = (window.__rhymesPlays || []).filter((node) => !node.paused && node.volume > 0 && !node.muted);
      return live.length === 1 && live[0].currentSrc.includes("aane-banthondu-aane.m4a");
    })).toBe(true);

    await page.getByRole("button", { name: "This week’s rhyme" }).click();
    await page.getByRole("button", { name: "BaaleLe", exact: true }).click();
    await page.getByRole("button", { name: "Play Amma’s voice" }).click();
    await expect.poll(() => page.evaluate(() => {
      const nodes = [...new Set(window.__rhymesPlays || [])];
      const live = nodes.filter((node) => !node.paused && node.volume > 0 && !node.muted);
      return {
        audible: live.length,
        elements: nodes.length,
        src: live[0] ? live[0].currentSrc : "",
      };
    })).toEqual({
      audible: 1,
      elements: 1,
      src: expect.stringContaining("ondu-eradu-baalele-haradu.m4a"),
    });
  } finally {
    await browser.close();
  }
});

test("the Los Angeles week picks the rhyme", async ({ page }) => {
  const cases = [
    ["2026-11-15", "Aane Banthondu Aane"],
    ["2026-11-21", "Aane Banthondu Aane"],
    ["2026-11-22", "Nayimari Nayimari Tindi Beke"],
    ["2026-11-28", "Nayimari Nayimari Tindi Beke"],
    ["2026-11-29", "Ondu Eradu BaaleLe Haradu"],
    ["2026-12-05", "Ondu Eradu BaaleLe Haradu"],
    ["2026-12-06", "Karadi Bettakke Hoyitu"],
    ["2027-01-03", "Aane Banthondu Aane"],
  ];
  for (const [on, title] of cases) {
    await page.goto(`/?on=${on}`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole("button", { name: "Rhymes" }).click();
    await expect(page.getByRole("heading", { name: title, exact: true }), on).toBeVisible();
  }
  await page.getByRole("button", { name: "See all" }).click();
  await expect(page.locator(".rhyme-card")).toHaveCount(7);
});

test("Los Angeles midnight keeps Saturday on the same rhyme", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-22T07:30:00Z") });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole("button", { name: "Rhymes" }).click();
  await expect(page.getByRole("heading", { name: "Aane Banthondu Aane", exact: true })).toBeVisible();

  await page.clock.setFixedTime(new Date("2026-11-22T08:30:00Z"));
  await page.reload();
  await page.getByRole("button", { name: "Rhymes" }).click();
  await expect(page.getByRole("heading", { name: "Nayimari Nayimari Tindi Beke", exact: true })).toBeVisible();
});

test("a parent pick stays for that week only", async ({ page }) => {
  await page.goto("/?on=2026-11-18");
  await page.evaluate(() => {
    localStorage.setItem("samaya-kannada-rhymes", JSON.stringify({
      rhymeId: "tarakka-bindige",
      week: "2026-11-15",
    }));
  });
  await page.reload();
  await page.getByRole("button", { name: "Rhymes" }).click();
  await expect(page.getByRole("heading", { name: "Tarakka Bindige", exact: true })).toBeVisible();

  await page.goto("/?on=2026-11-22");
  await page.getByRole("button", { name: "Rhymes" }).click();
  await expect(page.getByRole("heading", { name: "Nayimari Nayimari Tindi Beke", exact: true })).toBeVisible();

  await page.goto("/?on=2026-11-18");
  await page.getByRole("button", { name: "Rhymes" }).click();
  await expect(page.getByRole("heading", { name: "Tarakka Bindige", exact: true })).toBeVisible();
});

test("fonts and type stay inside the locks", () => {
  const fontDir = new URL("../fonts/", import.meta.url);
  const fonts = fs.readdirSync(fontDir);
  expect(fonts.filter((name) => name.endsWith(".ttf"))).toEqual([]);
  expect(fonts.filter((name) => name.endsWith(".woff2")).sort()).toEqual(["NotoSans.woff2", "Nunito.woff2"]);
  for (const name of fonts) {
    expect(fs.statSync(new URL(name, fontDir)).size, name).toBeLessThan(80_000);
  }
  const css = fs.readFileSync(new URL("../css/styles.css", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  expect(css).not.toMatch(/\.ttf|beige|purple/i);
  expect(html).not.toMatch(/preload|\.ttf|\/audio\//i);
  const sizes = [...css.matchAll(/font-size:\s*([^;}{]+)/g)].map((match) => match[1].trim());
  expect(sizes.length).toBeGreaterThan(0);
  for (const size of sizes) {
    expect(["var(--text-sm)", "var(--text-md)", "var(--display)"], size).toContain(size);
  }
  expect(css).toMatch(/--text-sm:\s*16px/);
  expect(css).toMatch(/--text-md:\s*20px/);
  expect(css).toMatch(/--display:\s*32px/);
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  expect(app).not.toMatch(/renderMango|renderBlocks|renderCount|renderTogether/);
  expect(app).toMatch(/https:\/\/poornimajagannath\.github\.io\/anes-mangoes\//);
  expect(app).toMatch(/https:\/\/poornimajagannath\.github\.io\/blocks-for-samaya\//);
});
