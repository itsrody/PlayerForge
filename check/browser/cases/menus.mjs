import { sleep } from "../../lib/driver.mjs";

/**
 * Responsive player page for the coarse-portrait containment row: the viewport
 * meta is what makes CDP's mobile emulation report a real 390x844 layout
 * viewport (without it the engine picks its own fallback width), and the
 * full-bleed Plyr box is the 16:9 player box the panel slot lives in.
 */
const RESPONSIVE_PAGE = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 100%; height: 100%; background: #000; overflow: hidden; }
  .plyr { position: relative; width: 100%; height: 100%; }
  #check-video { width: 100%; height: 100%; object-fit: contain; display: block; }
</style>
</head>
<body>
  <div class="plyr" data-plyr>
    <div class="plyr__video-wrapper">
      <video id="check-video" src="/check-video.mp4" preload="metadata" autoplay muted playsinline></video>
    </div>
  </div>
</body>
</html>`;

/**
 * The GM menu is the userscript's only always-available surface (it exists
 * even on unbootable pages, which boot.mjs covers). Here the menu commands
 * must drive real page behavior: invoking each registered command has to
 * surface a shell effect - the panel opens, or the kernel persists something,
 * or it re-registers the menu in response.
 */
export async function run({ session, boot }) {
  const rows = [];
  // Brightness 150 seeded before the first boot: the reset command below is
  // proven against a non-default stored state, not a no-op write over
  // defaults.
  await boot({ seed: { "pf:configs": { version: 1, filter: { brightness: 150 } } } });

  const effects = await session.evalAsync(function main(done) {
    const menu = window.__pfMenu ?? {};
    const keys = Object.keys(menu).filter((k) => k.startsWith("menu:"));
    // Effects can be value-level (a settings toggle rewrites pf:configs with
    // the same key set), so compare the whole backing, not just key presence.
    const backing0 = JSON.stringify(window.__pfBacking ?? {});
    let panelEver = false;
    let index = 0;
    const tick = () => {
      if (index >= keys.length) {
        const backingNow = JSON.stringify(window.__pfBacking ?? {});
        done({ invoked: keys.length, panelEver, backingDelta: backingNow !== backing0 });
        return;
      }
      const key = keys[index++];
      try { menu[key](); }
      catch (err) {
        // Caught on purpose: a throwing command is a menu-row signal, not an
        // uncaught page error - keep __pfErrors clean for the stage probe.
        (window.__pfMenuErrors ??= []).push(key + ": " + String(err.message ?? err).slice(0, 120));
      }
      setTimeout(() => {
        const host = document.querySelector(".pf-shell");
        panelEver = panelEver || !!host?.shadowRoot?.querySelector?.(".pf-panel.pf-open");
        setTimeout(tick, 120);
      }, 150);
    };
    tick();
  });

  const drove = effects.invoked > 0 && (effects.panelEver || effects.backingDelta);
  rows.push({
    name: `menu commands drive real page effects (${effects.invoked} invoked)`,
    status: drove ? "pass" : "fail",
    note: drove
      ? (effects.panelEver ? "panel opened by a command" : "kernel persisted in response")
      : "no observable effect from any command",
    ms: null
  });

  // The targeted reset: a seeded brightness 150 must come back to the Default
  // value through the menu command alone (no panel, no steppers), and the
  // filter must leave the video's inline style. The generic row above already
  // invoked every command once, so this row re-seeds the leaf (the forensics
  // write path a foreign tab would use) before driving the reset.
  const reset = await session.evalAsync(function main(done) {
    const menu = window.__pfMenu ?? {};
    const colorKey = Object.keys(menu)
      .filter((k) => k.startsWith("menu:"))
      .find((k) => k.includes("Color"));
    if (!colorKey) { done({ ok: false, why: "no Color menu key", keys: Object.keys(menu).join("|") }); return; }
    if (!window.__gmTest) { done({ ok: false, why: "no __gmTest write path" }); return; }
    const doc = window.__pfBacking["pf:configs"] ?? { version: 1 };
    doc.filter = { ...(doc.filter ?? {}), brightness: 150 };
    window.__gmTest.remoteWrite("pf:configs", doc);
    setTimeout(() => {
      const before = window.__pfBacking["pf:configs"]?.filter?.brightness ?? null;
      menu[colorKey]();
      setTimeout(() => {
        const afterLeaf = window.__pfBacking["pf:configs"]?.filter?.brightness ?? null;
        const inline = document.querySelector("video")?.style?.filter ?? "";
        done({
          ok: before === 150 && afterLeaf === 100 && !inline.includes("1.5"),
          why: `brightness ${before}->${afterLeaf}, inline="${inline.slice(0, 60)}"`
        });
      }, 500);
    }, 400);
  });
  rows.push({
    name: "menu reset restores the seeded color filter",
    status: reset.ok === true ? "pass" : "fail",
    note: reset.why ?? null,
    ms: null
  });

  // The trim adoption: section headers ride text-box-trim (the optical
  // alignment decision). Computed pin on a live label - the trimmed line
  // box hugs the cap/baseline extents, so its height drops below the 1.4em
  // line-height the sheet carried before (12px font -> ~7.93px, ratio
  // 0.661 - the ± band is wide enough to absorb font-face metric drift but
  // tight enough to catch a dropped declaration). Opens the panel first:
  // the directional-motion row runs with the panel closed, and the labels
  // exist only inside a rendered tab - the open's lazy section build lands
  // asynchronously, so the read waits for the pf-open class.
  await session.eval(function main() {
    document.querySelector(".pf-shell")?.dispatchEvent(
      new CustomEvent("pf:gesture-panel", { detail: { method: "keyboard" } }));
  });
  await session.waitFor("return !!document.querySelector('.pf-shell')?.shadowRoot?.querySelector('.pf-panel.pf-open');", 3000).catch(() => null);
  const trim = await session.eval(function main() {
    const shadow = document.querySelector(".pf-shell")?.shadowRoot;
    const panel = shadow?.querySelector(".pf-panel");
    if (!panel?.classList.contains("pf-open")) { return { ok: false, why: "panel not open" }; }
    const label = [...panel.querySelectorAll(".pf-panel-label")][0];
    if (!label) { return { ok: false, why: "no section label rendered" }; }
    const cs = getComputedStyle(label);
    const h = label.getBoundingClientRect().height;
    const fs = parseFloat(cs.fontSize);
    // Zoom-immunity: the panel's automatic scale rides the label's rect,
    // while computed fontSize stays the authored px - so the pin is the
    // h/fs RATIO. Trimmed ratio is ~0.69 (cap-top..baseline extents vs the
    // 1.4 line-height), scaling only with the stage-driven panel zoom
    // (1..1.3 -> 0.69..0.90); an untrimmed label reads 1.4xline and can
    // never enter the band even zoomed (1.26..1.82). The computed
    // serializations pin the declarations themselves.
    return {
      ok: cs.getPropertyValue("text-box-trim") === "trim-both"
        && cs.getPropertyValue("text-box-edge") === "cap alphabetic"
        && h / fs > 0.55 && h / fs < 0.95,
      why: null, trim: cs.getPropertyValue("text-box-trim"),
      edge: cs.getPropertyValue("text-box-edge"), h, fs
    };
  });
  rows.push({
    name: "section labels carry text-box-trim (computed pin, trimmed height pinned)",
    status: trim.ok === true ? "pass" : "fail",
    note: JSON.stringify(trim),
    ms: null
  });

  // Automatic panel scale: the stage band (pf-stage on the hud, whose inline
  // size IS the player region) drives the sheet's `zoom` inside the style
  // pipeline - 1x under 1400px, 1.15x at 1400px, 1.3x at 2400px (same
  // specificity, later rule wins). There is no setting and no JS write in
  // the path, so the row pins `panel.style.zoom === ""` alongside the
  // computed factors. The 1280px fixture stage is the unresolved 1x form
  // every other geometry row reads; widening the SDK box inline steps the
  // ladder and the restore returns the row's own state. Reading rules the
  // probe pinned: computed `zoom` reads the factor while computed radii and
  // fonts stay the UNZOOMED authored px, so the R5 concentricity invariant
  // under a uniform scale holds by the ratio identity (visual radius /
  // visual box = authored radius / layout box). R9: the ink bytes are
  // pinned identical across the ladder - `zoom` is a geometry lane, not ink.
  const zoom = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const panel = host?.shadowRoot?.querySelector(".pf-panel");
    const stage = host?.parentElement;
    if (!panel?.classList.contains("pf-open") || !stage) {
      return { ok: false, why: "panel not open or no stage" };
    }
    const read = () => getComputedStyle(panel).zoom;
    const base = read();
    const baseInk = getComputedStyle(panel).backgroundColor;
    const held = stage.style.getPropertyValue("width");
    stage.style.setProperty("width", "1500px");
    const wide = read();
    const wideBox = panel.getBoundingClientRect().width;
    stage.style.setProperty("width", "2500px");
    const wider = read();
    const widerBox = panel.getBoundingClientRect().width;
    if (held === "") {
      stage.style.removeProperty("width");
    } else {
      stage.style.setProperty("width", held);
    }
    const restored = read();
    const layoutBox = panel.getBoundingClientRect().width;
    return {
      ok: base === "1"
        && wide === "1.15"
        && wider === "1.3"
        && restored === "1"
        && panel.style.zoom === ""
        && wideBox > layoutBox
        && widerBox > wideBox
        && baseInk === "rgb(14, 14, 16)",
      why: null, base, wide, wider, restored, inline: panel.style.zoom,
      layoutBox, wideBox, widerBox, ink: baseInk
    };
  });
  rows.push({
    name: "panel scale is stage-automatic (zoom 1 / 1.15 / 1.3 by stage width, no JS write, ink unchanged)",
    status: zoom.ok === true ? "pass" : "fail",
    note: JSON.stringify(zoom) + " (expected zoom 1 at the 1280px stage, 1.15 at 1500px, 1.3 at 2500px, inline write empty, ink rgb(14,14,16))",
    ms: null
  });

  // Automatic toast scale: the pill mirrors the panel's ladder inside the same
  // two stage bands (1x under 1400px, 1.15x at 1400, 1.3x at 2400 - one rule
  // pair, source order the only tie-break), so its type and padding keep the
  // authored proportions on a big player instead of reading like a stamp on a
  // 2400px stage. The pill is a singleton product surface, so the row drives
  // it through the real command plane: a synchronous `pf:gesture-skip`
  // CustomEvent on the shell host is exactly the event the engine's own
  // dispatch produces, show() flips `.pf-visible` before returning, and the
  // widened SDK box steps the ladder before the restore in the same task.
  // There is no setting and no JS write in this path, so `toast.style.zoom`
  // stays empty while the computed factor steps; the geometry lane grows the
  // rendered box (getBoundingClientRect carries the zoom), and R9 ink is
  // pinned identical across the ladder.
  const toastScale = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const stage = host?.parentElement;
    const toast = host?.shadowRoot?.querySelector("pf-toast");
    if (!toast || !stage) {
      return { ok: false, why: "no toast or stage" };
    }
    host.dispatchEvent(new CustomEvent("pf:gesture-skip", { detail: { direction: "right" } }));
    if (!toast.classList.contains("pf-visible")) {
      return { ok: false, why: "toast not visible (skip refused before media ready)" };
    }
    const read = () => getComputedStyle(toast).zoom;
    const box = () => toast.getBoundingClientRect().width;
    const ink = getComputedStyle(toast).backgroundColor;
    const base = read();
    const baseBox = box();
    const held = stage.style.getPropertyValue("width");
    stage.style.setProperty("width", "1500px");
    const wide = read();
    const wideBox = box();
    stage.style.setProperty("width", "2500px");
    const wider = read();
    const widerBox = box();
    if (held === "") {
      stage.style.removeProperty("width");
    } else {
      stage.style.setProperty("width", held);
    }
    const restored = read();
    return {
      ok: base === "1"
        && wide === "1.15"
        && wider === "1.3"
        && restored === "1"
        && toast.style.zoom === ""
        && wideBox > baseBox
        && widerBox > wideBox
        && ink === "rgb(14, 14, 16)",
      why: null, base, wide, wider, restored, inline: toast.style.zoom,
      baseBox, wideBox, widerBox, ink,
      text: toast.querySelector(".pf-toast-text")?.textContent ?? null
    };
  });
  rows.push({
    name: "toast scale is stage-automatic (zoom 1 / 1.15 / 1.3 by stage width, no JS write, ink unchanged)",
    status: toastScale.ok === true ? "pass" : "fail",
    note: JSON.stringify(toastScale) + " (expected zoom 1 at the 1280px stage, 1.15 at 1500px, 1.3 at 2500px, inline write empty, ink rgb(14,14,16))",
    ms: null
  });

  // Small-stage containment: the pill's cap is a border-box 92% of the SAFE
  // box, so on a narrow player the rendered box - not just its content - fits
  // the stage and the ellipsis absorbs the overflow. The shipped content-box
  // pill rendered "92% + 34px" (padding plus border on both sides) and
  // overflowed a 320px stage by 8px; the tight leg pins the border-box cap,
  // both pill edges inside the stage, the pill's own ellipsis state, and the
  // 480px density band (13px / 4px 12px - a pure density step: the pill is
  // never a touch target, so unlike the panel's compact reader it shrinks).
  // The long message is the pill's real longest producer class - a subtitle
  // filename arrives from an arbitrary URL or file name and carries no length
  // bound - so the text node is written directly at a filename's width; the
  // roomy leg at 700px (above the density band, below the 1400px ladder)
  // replays a real short skip toast and proves the density tier is a band, not
  // a permanent state: the authored 14px / 6px 16px come back and the pill
  // stops clipping.
  const toastSmall = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const stage = host?.parentElement;
    const toast = host?.shadowRoot?.querySelector("pf-toast");
    const text = toast?.querySelector(".pf-toast-text");
    if (!toast || !stage || !text) {
      return { ok: false, why: "no toast or stage" };
    }
    host.dispatchEvent(new CustomEvent("pf:gesture-skip", { detail: { direction: "right" } }));
    if (!toast.classList.contains("pf-visible")) {
      return { ok: false, why: "toast not visible" };
    }
    const held = stage.style.getPropertyValue("width");
    const long = "Interstellar.2014.2160p.UHD.BluRay.x265-TERMiNAL.en.srt";
    const read = () => {
      const cs = getComputedStyle(toast);
      const tcs = getComputedStyle(text);
      const rect = toast.getBoundingClientRect();
      const srect = stage.getBoundingClientRect();
      return {
        stageW: srect.width,
        boxW: rect.width,
        left: rect.left,
        right: rect.right,
        stageLeft: srect.left,
        stageRight: srect.right,
        zoom: cs.zoom,
        boxSizing: cs.boxSizing,
        fontSize: cs.fontSize,
        padding: cs.padding,
        maxWidth: cs.maxWidth,
        whiteSpace: tcs.whiteSpace,
        overflow: tcs.overflow,
        textOverflow: tcs.textOverflow,
        textClient: text.clientWidth,
        textScroll: text.scrollWidth,
        ellipsized: text.scrollWidth > text.clientWidth + 1
      };
    };
    stage.style.setProperty("width", "320px");
    text.textContent = long;
    text.hidden = false;
    const tight = read();
    stage.style.setProperty("width", "700px");
    host.dispatchEvent(new CustomEvent("pf:gesture-skip", { detail: { direction: "left" } }));
    const roomy = read();
    if (held === "") {
      stage.style.removeProperty("width");
    } else {
      stage.style.setProperty("width", held);
    }
    return {
      ok: tight.zoom === "1"
        && tight.stageW === 320
        && tight.boxSizing === "border-box"
        && tight.boxW <= 0.92 * 320 + 1
        && tight.boxW > 0.5 * 320
        && tight.left >= tight.stageLeft - 0.5
        && tight.right <= tight.stageRight + 0.5
        && tight.fontSize === "13px"
        && tight.padding === "4px 12px"
        && tight.maxWidth.includes("92%")
        && tight.maxWidth.includes("440px")
        && tight.whiteSpace === "nowrap"
        && tight.overflow === "hidden"
        && tight.textOverflow === "ellipsis"
        && tight.ellipsized === true
        && roomy.zoom === "1"
        && roomy.stageW === 700
        && roomy.fontSize === "14px"
        && roomy.padding === "6px 16px"
        && roomy.ellipsized === false,
      why: null, tight, roomy, long
    };
  });
  rows.push({
    name: "toast pill stays inside a small stage (border-box 92% cap, ellipsized text, 480px density band)",
    status: toastSmall.ok === true ? "pass" : "fail",
    note: JSON.stringify(toastSmall) + " (expected boxSizing border-box, box <= 92% of the 320px stage, clipped text, 13px/4px 12px tight and 14px/6px 16px roomy)",
    ms: null
  });

  // The prototype-name intake: the panel lives in an OPEN shadow root, so a
  // page can append its own <option value="__proto__"> to the Color select.
  // A plain-object preset lookup answers the prototype chain too (PRESETS
  // ["__proto__"] is Object.prototype), and a truthiness guard would write
  // nine `undefined`s into the state: an invalid filter string plus a NaN
  // stepper commit whose onChange re-entry never settles - measured as an
  // unbounded recursion that kills the renderer (13 masked "Script error."
  // rows under a bounded setAttribute instrument before the fix). The row
  // pins the refusal shape (state, steppers, inline filter and the page
  // error count all unchanged) AND that the legit table keys still drive the
  // machine: Cinematic applies, Default restores byte-clean.
  const hostile = await session.eval(function main() {
    const shadow = document.querySelector(".pf-shell")?.shadowRoot;
    const panel = shadow?.querySelector(".pf-panel");
    if (!panel?.classList.contains("pf-open")) {
      return { ok: false, why: "panel not open" };
    }
    const select = [...panel.querySelectorAll("select.pf-select")]
      .find((s) => [...s.options].some((o) => o.value === "Cinematic"));
    if (!select) {
      return { ok: false, why: "no Color preset select" };
    }
    const section = select.closest(".pf-panel-section");
    const video = document.querySelector("video");
    const snap = () => ({
      values: [...section.querySelectorAll(".pf-stepper-input")]
        .map((i) => `${i.getAttribute("aria-label")}=${i.getAttribute("aria-valuenow")}`)
        .join("|"),
      filter: video?.style.filter ?? null
    });
    const nineNumeric = (state) => {
      const rows = state.values.split("|");
      return rows.length === 9 && rows.every((row) => {
        const value = row.slice(row.indexOf("=") + 1);
        return value !== "" && Number.isFinite(Number(value));
      });
    };
    const errors0 = (window.__pfErrors ?? []).length;
    const before = snap();
    const option = document.createElement("option");
    option.value = "__proto__";
    option.textContent = "__proto__";
    select.appendChild(option);
    select.value = "__proto__";
    select.dispatchEvent(new Event("change"));
    const after = snap();
    const errors1 = (window.__pfErrors ?? []).length;
    // The legit control after the hostile tap: Cinematic must still apply.
    select.value = "Cinematic";
    select.dispatchEvent(new Event("change"));
    const cinematic = snap();
    // Default restores so a later reopen reads a clean state.
    select.value = "Default";
    select.dispatchEvent(new Event("change"));
    const restored = snap();
    option.remove();
    return {
      ok: errors1 === errors0
        && nineNumeric(before)
        && nineNumeric(after)
        && after.values === before.values
        && after.filter === before.filter
        && cinematic.values !== before.values
        && (cinematic.filter ?? "").includes("brightness(105%)")
        && restored.filter === "none"
        && select.value === "Default",
      why: null,
      errors: errors1 - errors0,
      before, after, cinematic, restored
    };
  });
  rows.push({
    name: "a hostile preset name is refused (prototype intake: steppers/filter/errors unchanged, real presets still apply)",
    status: hostile.ok === true ? "pass" : "fail",
    note: hostile.ok === true
      ? "`__proto__` option refused; nine steppers numeric and unchanged; Cinematic applied; Default restored"
      : (hostile.why ?? JSON.stringify(hostile)),
    ms: null
  });

  // Restore the closed precondition: the typed directional-motion row below
  // opens the panel itself and asserts the flip types, so it must start with
  // the panel closed (the trim/zoom rows left it open — a stray `open` flip
  // would race its spy).
  await session.eval(function main() {
    document.querySelector(".pf-shell")?.dispatchEvent(
      new CustomEvent("pf:gesture-panel", { detail: { method: "keyboard" } }));
  });
  await sleep(220);

  // The directional panel motion is the sheet's own CSS on .pf-panel, not a
  // view transition: the closed base rule is the exit pose on Material's
  // emphasized-accelerate, .pf-open is the enter pose on the sampled spring
  // (CSS reads the transition from the after-change style, so each direction
  // gets its own curve), and the @starting-style block supplies the from-below
  // start. Probe: Chromium 158's startViewTransition captures light DOM only,
  // so the shadow-root panel never produced a ::view-transition group - the
  // earlier type-keyed rules painted nothing. Measured here: the two lanes'
  // computed transition specs are genuinely asymmetric (different duration AND
  // curve, all four motion properties in both), the sheet carries the
  // @starting-style start, and the ink stays pinned across open/close (R9 -
  // the redesign decision is motion-lane only, so endpoint pose must not move).
  const motion = await session.evalAsync(async function main(done) {
    const host = document.querySelector(".pf-shell");
    const panelEl = () => host?.shadowRoot?.querySelector(".pf-panel");
    const specOf = (el) => {
      const cs = getComputedStyle(el);
      return {
        props: cs.transitionProperty,
        durations: cs.transitionDuration,
        curves: cs.transitionTimingFunction
      };
    };
    const inkOf = () => {
      const p = panelEl();
      if (!p) return null;
      const cs = getComputedStyle(p);
      return `${cs.backgroundColor}|${cs.borderTopColor}`;
    };
    const until = async (cond, budgetMs) => {
      const start = performance.now();
      while (!(await cond()) && performance.now() - start < budgetMs) {
        await new Promise((r) => setTimeout(r, 60));
      }
      return cond();
    };
    const isOpen = () => !!panelEl()?.classList.contains("pf-open");
    host.dispatchEvent(new CustomEvent("pf:gesture-panel", { detail: { method: "keyboard" } }));
    let opened = await until(isOpen, 2000);
    if (!opened) {
      // One retry: if the gesture event races boot, a second tap re-opens.
      host.dispatchEvent(new CustomEvent("pf:gesture-panel", { detail: { method: "keyboard" } }));
      opened = await until(isOpen, 2000);
    }
    if (!opened) {
      done({ ok: false, why: "panel never opened via the gesture event" });
      return;
    }
    // Enter lane: while .pf-open holds, its rule wins the cascade.
    const enter = specOf(panelEl());
    const inkBefore = inkOf();
    const closeBtn = panelEl()?.querySelector(".pf-panel-close");
    if (!closeBtn) { done({ ok: false, why: "no close button" }); return; }
    closeBtn.click();
    const closed = await until(() => !panelEl()?.classList.contains("pf-open"), 2000);
    const inkAfter = inkOf();
    // Exit lane: the closed base rule is the after-change style of a close.
    const exit = specOf(panelEl());
    // The sheet reader: the @starting-style start block must ride the sheet
    // (adopted sheets + page style elements).
    const sheetText = [...document.styleSheets, ...(document.adoptedStyleSheets || [])]
      .map((sheet) => { try { return [...sheet.cssRules].map((r) => r.cssText).join("\n"); } catch { return ""; } })
      .join("\n");
    const hasStarting = sheetText.includes("@starting-style") && sheetText.includes(".pf-panel.pf-open");
    const covers = (spec) => ["opacity", "translate", "scale", "display"]
      .every((prop) => spec.props.includes(prop));
    const lanesDiffer = enter.durations !== exit.durations && enter.curves !== exit.curves;
    // The enter lane is the sampled spring (a multi-stop linear()): computed
    // serialization keeps the `linear(` head, which distinguishes it from any
    // cubic-bezier and pins the spring lane without matching its 26 stops.
    const enterSpring = enter.curves.includes("linear(");
    // The exit lane is Material's emphasized-accelerate.
    const exitAccelerate = exit.curves.includes("cubic-bezier(0.3, 0, 0.8, 0.15)");
    done({
      ok: opened && closed && hasStarting && lanesDiffer
        && covers(enter) && covers(exit) && enterSpring && exitAccelerate
        && inkBefore === inkAfter,
      opened, closed, hasStarting, lanesDiffer,
      enterProps: enter.props, exitProps: exit.props,
      enterDurations: enter.durations, exitDurations: exit.durations,
      enterCurves: enter.curves, exitCurves: exit.curves,
      enterSpring, exitAccelerate,
      inkBefore, inkAfter
    });
  });
  rows.push({
    name: "the panel carries its own directional motion: enter on the sampled spring, exit on emphasized-accelerate (@starting-style start, ink pinned)",
    status: motion.ok === true ? "pass" : "fail",
    note: motion.ok !== true
      ? (motion.why ?? JSON.stringify(motion))
      : "enter 0.22s linear() spring / exit 0.14s emphasized-accelerate, all four motion props, @starting-style start, ink pinned",
    ms: null
  });

  // The active tab must not reshape the strip. Tabs are content-sized inside
  // a `justify-content: space-evenly` flex row, so an active-state font-weight
  // bump widens the active label, re-sizes its tab, and re-distributes every
  // sibling: measured 2.4-4.3px per-tab width jitter across the four
  // activations (check/.tmp/panel-fix-probe.json baseline; phone-320 2.6-3.7).
  // The shipped cue is the capsule seat + accent color at weight 400; the row
  // pins both halves - per-tab width drift under 0.6px across all four
  // activations, and every active label reading weight 400. The motion row
  // left the panel closed, so this row reopens it.
  const jitter = await session.evalAsync(async function main(done) {
    const host = document.querySelector(".pf-shell");
    const shadow = host?.shadowRoot;
    const panel = shadow?.querySelector(".pf-panel");
    if (!panel) return done({ ok: false, why: "no panel" });
    const isOpen = () => panel.classList.contains("pf-open");
    if (!isOpen()) {
      host.dispatchEvent(new CustomEvent("pf:gesture-panel", { detail: { method: "keyboard" } }));
      const t0 = performance.now();
      while (!isOpen() && performance.now() - t0 < 2000) {
        await new Promise((r) => setTimeout(r, 60));
      }
    }
    if (!isOpen()) return done({ ok: false, why: "panel never opened" });
    const tabs = [...shadow.querySelectorAll(".pf-panel-tab")];
    const capsule = shadow.querySelector(".pf-tab-capsule");
    if (!tabs.length) return done({ ok: false, why: "no tabs" });
    // The capsule animates translate + width; settle on that transitionend
    // pair (a same-tab click produces no transition, hence the cap).
    const settle = () => new Promise((resolve) => {
      let pending = 2;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        capsule?.removeEventListener("transitionend", onEnd);
        resolve();
      };
      const onEnd = (e) => {
        if (e.target === capsule && (e.propertyName === "translate" || e.propertyName === "width")) {
          pending -= 1;
          if (pending <= 0) finish();
        }
      };
      capsule?.addEventListener("transitionend", onEnd);
      setTimeout(finish, 620);
    });
    const widths = {};
    const activations = [];
    for (const tab of tabs) {
      tab.click();
      await settle();
      for (const t of tabs) {
        const w = +t.getBoundingClientRect().width.toFixed(2);
        (widths[t.dataset.title] ??= []).push(w);
      }
      const label = tab.querySelector(".pf-tab-label");
      activations.push({
        title: tab.dataset.title,
        active: tab.classList.contains("pf-panel-tab-active"),
        weight: label ? getComputedStyle(label).fontWeight : null
      });
    }
    const drifts = {};
    for (const [title, ws] of Object.entries(widths)) {
      drifts[title] = +(Math.max(...ws) - Math.min(...ws)).toFixed(2);
    }
    done({ ok: true, drifts, activations });
  });
  const jitterOk = jitter.ok === true
    && Object.values(jitter.drifts ?? {}).every((d) => d <= 0.6)
    && (jitter.activations ?? []).length === 4
    && jitter.activations.every((a) => a.active === true && a.weight === "400");
  rows.push({
    name: "the active tab does not reshape the strip (per-tab width drift <= 0.6px across all four activations, active label weight 400)",
    status: jitterOk ? "pass" : "fail",
    note: jitter.ok !== true
      ? (jitter.why ?? JSON.stringify(jitter))
      : `drift ${JSON.stringify(jitter.drifts)} (bug shape 2.4-4.3px), weights ${JSON.stringify((jitter.activations ?? []).map((a) => a.weight))}`,
    ms: null
  });

  // Coarse portrait containment: on a real 390x844 touch viewport the
  // portrait bottom-sheet rule must engage, and the sheet must stay inside the
  // player box (the slot, 16:9 of the viewport width) - not merely inside the
  // viewport. Before the box clamp the sheet grew to 384.8px inside a 219.4px
  // slot. The computed max-height must be the engaged `min(...)` form (its
  // 100% term is what resolves against the slot; asserting a px equality
  // would be instrument-fragile - the panel rect reads 1-2px above the
  // serialized value because the shadow tree is content-box), and containment
  // is asserted against BOTH the slot and the hud layer.
  session.registerFixture("/check/panel", RESPONSIVE_PAGE);
  const cdp = (cmd, params) => session.raw.sendDevToolsCommand(cmd, params);
  let coarse;
  try {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844
    });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await boot({ pagePath: "/check/panel", seed: {} });
    await session.eval(function main() {
      document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS", bubbles: true }));
    });
    let opened = await session.waitFor("const s=document.querySelector('.pf-shell')?.shadowRoot; return !!s?.querySelector('.pf-panel.pf-open');", 4000).then(() => true, () => false);
    if (!opened) {
      await session.eval(function main() {
        document.querySelector(".pf-shell")?.dispatchEvent(
          new CustomEvent("pf:gesture-panel", { detail: { method: "keyboard" } }));
      });
      opened = await session.waitFor("const s=document.querySelector('.pf-shell')?.shadowRoot; return !!s?.querySelector('.pf-panel.pf-open');", 4000).then(() => true, () => false);
    }
    await sleep(420);
    coarse = await session.eval(function main() {
      const shadow = document.querySelector(".pf-shell")?.shadowRoot;
      const panel = shadow?.querySelector(".pf-panel");
      const slot = shadow?.querySelector(".pf-panel-slot");
      const hud = shadow?.querySelector(".pf-hud-layer");
      if (!panel || !slot || !hud) return { ok: false, why: "missing panel/slot/hud" };
      const R = (el) => {
        const b = el.getBoundingClientRect();
        return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2), r: +b.right.toFixed(2), b: +b.bottom.toFixed(2) };
      };
      const outside = (a, b) => a.x < b.x - 1 || a.r > b.r + 1 || a.y < b.y - 1 || a.b > b.b + 1;
      const pr = R(panel);
      const sr = R(slot);
      const hr = R(hud);
      const maxHeight = getComputedStyle(panel).maxHeight;
      return {
        ok: true,
        coarse: matchMedia("(pointer: coarse)").matches,
        viewport: { w: innerWidth, h: innerHeight },
        maxHeight,
        panel: pr, slot: sr, hud: hr,
        insideSlot: !outside(pr, sr),
        insideHud: !outside(pr, hr),
        insideViewport: !outside(pr, { x: 0, y: 0, r: innerWidth, b: innerHeight }),
        scrollable: panel.scrollHeight > panel.clientHeight + 1
      };
    });
    if (coarse.ok === true && !coarse.scrollable) {
      // Content shorter than the box would be informational only; the sheet
      // still scrolls here because the Subtitles section is taller than the
      // clamped box. Keep the reading in the note either way.
    }
  } finally {
    try { await cdp("Emulation.clearDeviceMetricsOverride", {}); } catch {}
    try { await cdp("Emulation.setTouchEmulationEnabled", { enabled: false }); } catch {}
  }
  const coarseOk = coarse.ok === true
    && coarse.coarse === true
    && typeof coarse.maxHeight === "string"
    && coarse.maxHeight.startsWith("min(")
    && coarse.maxHeight.includes("100%")
    && coarse.insideSlot === true
    && coarse.insideHud === true
    && coarse.insideViewport === true;
  rows.push({
    name: "coarse portrait 390x844: the bottom-sheet clamp engages (max-height min(...)) and the panel stays inside the player box and the hud",
    status: coarseOk ? "pass" : "fail",
    note: coarse.ok !== true
      ? (coarse.why ?? JSON.stringify(coarse))
      : `coarse=${coarse.coarse} maxHeight=${coarse.maxHeight} panel=${coarse.panel.h} slot=${coarse.slot.h} hud=${coarse.hud.h} inside slot/hud/viewport=${coarse.insideSlot}/${coarse.insideHud}/${coarse.insideViewport} scrollable=${coarse.scrollable}`,
    ms: null
  });

  return rows;
}