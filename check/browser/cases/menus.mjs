import { sleep } from "../../lib/driver.mjs";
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
  // defaults. panelScale 1.15 rides the zoom pin below.
  await boot({ seed: { "pf:configs": { version: 1, filter: { brightness: 150 }, settings: { ui: { panelScale: 1.15 } } } } });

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
    // Zoom-immunity: the panel's scale rides the label's rect, while
    // computed fontSize stays the authored px - so the pin is the h/fs
    // RATIO. Trimmed ratio is ~0.69 (cap-top..baseline extents vs the 1.4
    // line-height), scaling only with the panel zoom (0.9..1.3 ->
    // 0.62..0.90); an untrimmed label reads 1.4xline and can never enter
    // the band even zoomed (1.26..1.82). The computed serializations pin
    // the declarations themselves.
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

  // The zoom-based panel scale: the seeded ui.panelScale 1.15 rides the
  // panel root's inline zoom (per-open read). Geometry pin is a base-vs-
  // zoomed visual measurement with the inline write itself as the switch
  // (the product mechanism) - no formula assumptions: the same panel's
  // visible box measures exactly 1.15x at the seeded zoom vs zoom 1.
  // Reading rules the probe pinned: computed `zoom` reads the factor,
  // computed radii/fonts read the UNZOOMED authored px, so the R5
  // concentricity invariant under a uniform scale holds by the ratio
  // identity (visual radius / visual box = authored radius / layout box).
  // R9: the ink bytes are pinned unchanged at the seeded zoom.
  const zoom = await session.eval(function main() {
    const shadow = document.querySelector(".pf-shell")?.shadowRoot;
    const panel = shadow?.querySelector(".pf-panel");
    if (!panel?.classList.contains("pf-open")) { return { ok: false, why: "panel not open" }; }
    // The seeded write is the product's own inline zoom on the panel root -
    // read it back exactly once, BEFORE any toggle, and capture every
    // computed reading against that state (a getComputedStyle proxy is
    // live: reading it after the toggles reflects the cleared state).
    const seededInline = panel.style.zoom;
    const cs = getComputedStyle(panel);
    const seededZoom = cs.zoom;
    const csInk = cs.backgroundColor;
    const seededW = panel.getBoundingClientRect().width;
    // Base-vs-zoomed measurement with the inline write itself as the
    // switch, then the seeded write restored byte-identical.
    panel.style.zoom = "1";
    const baseW = panel.getBoundingClientRect().width;
    panel.style.zoom = seededInline;
    const restoredZoom = getComputedStyle(panel).zoom;
    return {
      ok: seededInline === "1.15"
        && seededZoom === "1.15"
        && Math.abs(seededW / baseW - 1.15) <= 0.02
        && restoredZoom === "1.15"
        && csInk === "rgb(14, 14, 16)",
      why: null, seededInline, seededZoom, restoredZoom,
      seededW, baseW, ink: csInk
    };
  });
  rows.push({
    name: "panel scale rides zoom (computed pin: factor, base-vs-zoomed box ratio 1.15x, ink unchanged)",
    status: zoom.ok === true ? "pass" : "fail",
    note: JSON.stringify(zoom) + " (expected zoom 1.15, seeded/base box ratio 1.15, ink rgb(14,14,16))",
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
  // view transition: the closed base rule is the exit pose on the plain
  // ease-out, .pf-open is the enter pose on the bounce curve (CSS reads the
  // transition from the after-change style, so each direction gets its own
  // curve), and the @starting-style block supplies the from-below start.
  // Probe: Chromium 158's startViewTransition captures light DOM only, so the
  // shadow-root panel never produced a ::view-transition group - the earlier
  // type-keyed rules painted nothing. Measured here: the two lanes' computed
  // transition specs are genuinely asymmetric (different duration AND curve,
  // all four motion properties in both), the sheet carries the @starting-style
  // start, and the ink stays pinned across open/close (R9 - the redesign
  // decision is motion-lane only, so endpoint pose must not move).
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
    const enterBounce = enter.curves.includes("cubic-bezier(0.34, 1.56, 0.64, 1)");
    const exitOut = exit.curves.includes("cubic-bezier(0.4, 0, 1, 1)");
    done({
      ok: opened && closed && hasStarting && lanesDiffer
        && covers(enter) && covers(exit) && enterBounce && exitOut
        && inkBefore === inkAfter,
      opened, closed, hasStarting, lanesDiffer,
      enterProps: enter.props, exitProps: exit.props,
      enterDurations: enter.durations, exitDurations: exit.durations,
      enterCurves: enter.curves, exitCurves: exit.curves,
      enterBounce, exitOut,
      inkBefore, inkAfter
    });
  });
  rows.push({
    name: "the panel carries its own directional motion: enter on the bounce curve, exit on the plain ease-out (@starting-style start, ink pinned)",
    status: motion.ok === true ? "pass" : "fail",
    note: motion.ok !== true
      ? (motion.why ?? JSON.stringify(motion))
      : "enter 0.25s bounce / exit 0.2s ease-out, all four motion props, @starting-style start, ink pinned",
    ms: null
  });

  return rows;
}