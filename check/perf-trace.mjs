#!/usr/bin/env node
/**
 * Optional performance trace: the real bundle in a real Google Chrome (Chromium) page realm,
 * measured over the flows the hotpath budgets only sample in isolation.
 *
 * This is a measurement surface, not a gate: it records wall-clock shapes
 * (shell attach, gesture dispatch, panel render with a seeded history, remote
 * echo storm, ingest, Media Session IPC) so a performance batch starts from
 * numbers instead of intuition. The battery remains the one pass/fail tool.
 */
import { readFile } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BrowserSession, ensureChromiumDriver } from "./lib/driver.mjs";
import { FIXTURE_PAGE, SUBS_PAGE, DPLAYER_STUB_PAGE, embedHostPage, ensureVideoAsset } from "./lib/fixture.mjs";
import { parseUserScriptHeader } from "./lib/gm-realm.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const SRC = join(ROOT, "src");
const OUT = join(HERE, ".tmp", "perf-report.json");

async function seedHistory(now) {
  const entries = [];
  for (let i = 0; i < 300; i++) {
    entries.push({
      id: `perf-${i}`,
      domain: `site-${i}.example`,
      path: `/watch/${i}`,
      title: `History entry ${i}`,
      duration: 120,
      resume: 0,
      subOffset: 0,
      subsUrl: "",
      createdAt: now - i * 1000,
      updatedAt: now - i * 1000
    });
  }
  return { version: 1, entries, updatedAt: now };
}

async function main() {
  ensureChromiumDriver();
  const bundle = await readFile(join(ROOT, "dist", "playerforge.user.js"), "utf8");
  const version = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")).version;
  const header = parseUserScriptHeader(bundle);
  let pfStyle = "";
  try {
    pfStyle = await readFile(join(ROOT, "dist", "playerforge.css"), "utf8");
  } catch {}
  const resources = { pfStyle: pfStyle + "\n.pf-shell{--pf-perf-probe:ok}\n" };
  const body = bundle.slice(bundle.indexOf("==/UserScript==") + 16);
  const session = await BrowserSession.launch();
  const report = { version, measuredAt: new Date().toISOString(), flows: {} };
  try {
    const baseUrl = await session.startFixtureServer();
    const videoRoute = ensureVideoAsset();
    session.registerFixture("/check", FIXTURE_PAGE);
    session.registerFixture("/check/subs", SUBS_PAGE);
    session.registerFixture("/check/dplayer-perf", DPLAYER_STUB_PAGE);
    session.registerFixture("/check/embed-perf", embedHostPage(`${session.crossBaseUrl}/check/dplayer-perf`, "pf perf embed host"));
    session.registerAsset(videoRoute, await readFile(join(ROOT, "check", ".tmp", "check-video.mp4")), "video/mp4");
    session.registerAsset("/check/perf/shared/runtime.js", Buffer.from(await readFile(join(SRC, "shared", "runtime.js"), "utf8")), "text/javascript");
    session.registerAsset("/check/perf/shared/core.js", Buffer.from(await readFile(join(SRC, "shared", "core.js"), "utf8")), "text/javascript");
    session.registerAsset("/check/perf/shell/subtitles/forgevtt.js", Buffer.from(await readFile(join(SRC, "shell", "subtitles", "forgevtt.js"), "utf8")), "text/javascript");

    const boot = async (pagePath, storage = {}) => {
      await session.normalizeWindowRect();
      await session.navigate(`${baseUrl}${pagePath}?perf=${Date.now()}`);
      await session.injectGMRealm({ version, storage, grants: header.grants, resources, header });
      const injectMs = await session.eval(function main(source) {
        const t0 = performance.now();
        (0, eval)(source);
        return performance.now() - t0;
      }, body);
      await session.wakeVideos();
      const attachedAt = Date.now();
      await session.waitFor("return !!document.querySelector('.pf-shell');", 9000);
      return { injectMs, attachWaitMs: Date.now() - attachedAt };
    };

    report.flows.boot = await boot("/check", { "pf:resume": await seedHistory(Date.now()) });

    report.flows.scrub = await session.evalAsync(function main(done) {
      const host = document.querySelector(".pf-shell");
      const video = document.querySelector("video");
      if (!host || !video) {
        done({ ok: false, why: "shell or video missing" });
        return;
      }
      const before = video.currentTime;
      const t0 = performance.now();
      for (let i = 0; i < 40; i++) {
        host.dispatchEvent(new CustomEvent("pf:gesture-scrub", {
          detail: { dx: i % 2 === 0 ? 24 : -18, dy: 0, method: "perf" }
        }));
      }
      const dispatchMs = performance.now() - t0;
      setTimeout(() => done({
        ok: true,
        dispatchMs,
        before,
        after: video.currentTime,
        moved: Math.abs(video.currentTime - before) > 0.001
      }), 400);
    });

    report.flows.panelOpen = await session.evalAsync(function main(done) {
      const shadow = document.querySelector(".pf-shell")?.shadowRoot;
      if (!shadow) {
        done({ ok: false, why: "shell shadow missing" });
        return;
      }
      const t0 = performance.now();
      document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS", bubbles: true }));
      const deadline = Date.now() + 4000;
      let opened = false;
      const poll = () => {
        const root = document.querySelector(".pf-shell")?.shadowRoot;
        const historyTab = root?.querySelector('.pf-panel-tab[data-title="History"]');
        if (!opened && historyTab) {
          opened = true;
          historyTab.click();
        }
        const cards = root?.querySelectorAll(".pf-history-card").length ?? 0;
        if (opened && cards > 0) {
          done({ ok: true, cards, dispatchRenderMs: performance.now() - t0 });
          return;
        }
        if (Date.now() > deadline) {
          done({ ok: false, cards, why: opened ? "History cards never rendered" : "History tab never appeared" });
          return;
        }
        setTimeout(poll, 10);
      };
      poll();
    });
    await session.eval(function main() {
      const host = document.querySelector(".pf-shell");
      if (host && host.shadowRoot?.querySelector(".pf-panel")) {
        host.dispatchEvent(new CustomEvent("pf:gesture-panel", { detail: { method: "perf" } }));
      }
    });

    report.flows.echoStorm = await session.eval(function main() {
      const t0 = performance.now();
      for (let i = 0; i < 1000; i++) {
        window.__gmTest.remoteWrite("pf:configs", { version: 1, settings: {}, gestures: {}, filter: {} });
      }
      return { writes: 1000, totalMs: performance.now() - t0 };
    });

    report.flows.ingest = await session.eval(function main(bust) {
      return import(`/check/perf/shell/subtitles/forgevtt.js?ts=${bust}`).then(async (mod) => {
        let text = "";
        let n = 1;
        while (text.length < 1100000) {
          const start = n * 1.25;
          const h = String(Math.floor(start / 3600)).padStart(2, "0");
          const m = String(Math.floor(start / 60) % 60).padStart(2, "0");
          const s = String(Math.floor(start) % 60).padStart(2, "0");
          text += `${n}\n${h}:${m}:${s},000 --> ${h}:${m}:${s},900\nPerf cue ${n}\n\n`;
          n++;
        }
        // The live chain (subtitles.js#ingest): convert, then cooperative parse.
        const t0 = performance.now();
        const vtt = mod.srtToVtt(text);
        const convertMs = performance.now() - t0;
        const t1 = performance.now();
        const cues = await mod.parseSubtitlesAsync(vtt, 0);
        const parseMs = performance.now() - t1;
        return { bytes: text.length, cues: cues.length, convertMs, parseMs, chainMs: convertMs + parseMs };
      });
    }, Date.now());

    await boot("/check");
    report.flows.mediaSession = await session.evalAsync(function main(done) {
      const media = navigator.mediaSession;
      const video = document.querySelector("video");
      if (!media || !video || typeof media.setPositionState !== "function") {
        done({ ok: false, why: "Media Session surface unavailable" });
        return;
      }
      let calls = 0;
      const original = media.setPositionState.bind(media);
      media.setPositionState = function traced(state) {
        calls++;
        return original(state);
      };
      video.play().catch(() => {});
      setTimeout(() => {
        video.pause();
        done({ ok: true, calls, windowMs: 3000 });
      }, 3000);
    });

    // Cross-origin embed: the top realm arms the bridge chain first, then the
    // iframe gets its own full GM realm and bundle (manager all_frames truth).
    // Measure boot through the frame bridge and the destroy-readopt hand-off
    // when the running video moves into a second SDK container.
    await session.normalizeWindowRect();
    await session.navigate(`${baseUrl}/check/embed-perf?perf=${Date.now()}`);
    await session.injectGMRealm({ version, grants: header.grants, resources, header });
    await session.injectBundle(bundle);
    await session.injectGMRealmFrame([0], { version, grants: header.grants, resources, header });
    await session.evalInFrame([0], body);
    await session.evalInFrame([0], function main() {
      for (const video of document.querySelectorAll("video")) {
        video.dispatchEvent(new Event("loadeddata", { bubbles: true }));
      }
    });
    const frameBootStart = Date.now();
    await session.waitForFrame([0], `return !!document.querySelector(".pf-shell");`, 9000);
    const crossBootMs = Date.now() - frameBootStart;
    await session.evalInFrame([0], function main() {
      const video = document.querySelector(".dplayer video");
      if (!video) { window.__pfPerfReadoptMs = null; return; }
      const second = document.createElement("div");
      second.className = "dplayer";
      second.setAttribute("data-perf-home", "");
      second.style.cssText = "position:absolute;left:0;top:0;width:1280px;height:720px;";
      document.body.append(second);
      window.__pfPerfReadoptStart = performance.now();
      second.moveBefore(video, null);
    });
    await session.waitForFrame([0], `return !!document.querySelector('[data-perf-home] .pf-shell');`, 9000);
    const readoptMs = await session.evalInFrame([0], function main() {
      return performance.now() - window.__pfPerfReadoptStart;
    });
    report.flows.crossOrigin = { bootMs: crossBootMs, readoptMs, shells: await session.evalInFrame([0], function main() {
      return document.querySelectorAll(".pf-shell").length;
    }) };

    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify(report, null, 2));
    console.log(`\ntrace written to ${OUT}`);
  } finally {
    await session.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
