import { sleep } from "../../lib/driver.mjs";
/**
 * Real playback through the real bundle: the fixture video is served over
 * http, reaches a real duration, and panel + resume paths that depend on
 * media state hold up end to end.
 */
export async function run({ session, boot }) {
  const rows = [];
  await boot();

  const duration = await session.waitFor(
    `return (() => { const v = document.querySelector("#check-video"); return v && v.duration > 3 ? v.duration : false; })()`,
    5000
  ).catch(async (err) => {
    const probe = await session.eval(function main() {
      const v = document.querySelector("#check-video");
      return v ? { duration: v.duration, readyState: v.readyState, networkState: v.networkState, error: String(v.error?.message ?? null), srcSet: !!v.src, paused: v.paused } : "video-missing";
    }).catch((e) => ({ probeError: e.message }));
    throw new Error(`duration never arrived - ${err.message.slice(0, 40)} - ${JSON.stringify(probe)}`);
  });
  rows.push({
    name: `fixture video streams (duration ${Number(duration).toFixed(2)}s)`,
    status: Number(duration) > 3 ? "pass" : "fail",
    ms: null
  });

  // Panel opens from its key binding; panel content mounts in the shell's
  // shadow root. This engine drives it through the pf:gesture-panel semantic
  // event; the recorder is attached BEFORE the key dispatch.
  await session.eval(function main() {
    window.__pfPanelEvents = 0;
    const host = document.querySelector(".pf-shell");
    host?.addEventListener("pf:gesture-panel", () => window.__pfPanelEvents++);
    document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS", key: "s", bubbles: true }));
  });
  await sleep(300);
  const panelCount = await session.eval(function main() {
    return window.__pfPanelEvents;
  });
  rows.push({
    name: "KeyS emits pf:gesture-panel",
    status: panelCount >= 1 ? "pass" : "fail",
    ms: null
  });

  const panelDom = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    if (!host || !host.shadowRoot) return 0;
    return host.shadowRoot.querySelectorAll("[class*=panel], [data-pf-panel], pf-panel, [aria-modal]").length;
  });
  rows.push({
    name: "panel mounts dom when opened",
    status: panelDom > 0 ? "pass" : "fail",
    note: panelDom === 0 ? "no panel nodes found in shadow root" : null,
    ms: null
  });

  // R4 scroll-edge law, measured on computed styles rather than screenshotted:
  // at the top of the scroll the edge BAND paints nothing (its `::before`
  // opacity is 0 - the band is the only edge treatment and it costs no pixel
  // at rest), while the header's own backing is the sheet ink unconditionally
  // - that backing is the same value the sheet paints, so rest is byte-
  // identical and the bar stays opaque the instant content passes under it.
  // Once content actually scrolls beneath the bar the scroll-driven ramp must
  // have engaged (--pf-scroll-edge off zero, band alpha above zero). The panel
  // also hides its scrollbar (the band is its whole scroll affordance), and
  // the JS-seated tab capsule must hold its seat across the scroll.
  const edge = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const panel = host?.shadowRoot?.querySelector(".pf-panel");
    const header = panel?.querySelector(".pf-panel-header");
    if (!panel || !header) return null;
    const readEdge = (element) => {
      const raw = getComputedStyle(element, "::before").getPropertyValue("--pf-scroll-edge");
      const n = Number.parseFloat(raw);
      return Number.isFinite(n) ? n : 0;
    };
    const gradientOf = (element) => {
      const cs = getComputedStyle(element, "::before");
      return {
        grad: String(cs.backgroundImage).includes("gradient"),
        raw: String(cs.backgroundImage),
        blur: String(cs.backdropFilter) !== "none"
          ? /blur\(/.test(String(cs.backdropFilter))
          : false,
        mask: String(cs.maskImage).includes("gradient")
      };
    };
    const opacityOf = (element) => {
      const raw = getComputedStyle(element, "::before").opacity;
      const n = Number.parseFloat(raw);
      return Number.isFinite(n) ? n : 0;
    };
    const headerBg = (element) => getComputedStyle(element).backgroundColor;
    const capsuleSnap = () => {
      const capsule = panel.querySelector(".pf-tab-capsule");
      if (!capsule) return null;
      const cs = getComputedStyle(capsule);
      const cr = capsule.getBoundingClientRect();
      const hr = header.getBoundingClientRect();
      return {
        translate: String(cs.translate),
        width: String(cs.width),
        // Relative to the sticky header, not the viewport: the harness forces
        // the panel's height (which re-centers the margin:auto box), so an
        // absolute rect would move with the harness, not the scroll.
        rect: {
          x: Number((cr.x - hr.x).toFixed(2)),
          y: Number((cr.y - hr.y).toFixed(2)),
          w: Number(cr.width.toFixed(2)),
          h: Number(cr.height.toFixed(2))
        }
      };
    };
    const frames = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));
    let band = null;
    return new Promise((resolve) => {
      frames(() => {
        const atRest = {
          edge: readEdge(header),
          grad: gradientOf(header),
          alpha: opacityOf(header),
          top: panel.scrollTop,
          headerBg: headerBg(header),
          scrollbarWidth: getComputedStyle(panel).scrollbarWidth,
          capsule: capsuleSnap()
        };
        // The sheet sizes to its content and the fixture panel fits the
        // viewport (measured: its content tops out well under 300px), so it
        // would never overflow on its own - a 140px window guarantees the
        // scroll range the edge treatment responds to (inline only, restored
        // before the row resolves).
        const priorHeight = panel.style.height;
        panel.style.height = "140px";
        frames(() => {
          panel.scrollTop = 120;
          frames(() => {
            const scrolled = {
              edge: readEdge(header),
              alpha: opacityOf(header),
              top: panel.scrollTop,
              headerBg: headerBg(header),
              capsule: capsuleSnap()
            };
            band = gradientOf(header);
            panel.scrollTop = 0;
            panel.style.height = priorHeight;
            resolve({ atRest, scrolled, band });
          });
        });
      });
    });
  });
  rows.push({
    name: "R4: pinned header edge band is unmarked at rest",
    status: !!edge && edge.atRest.top === 0 && edge.atRest.edge === 0 && edge.atRest.alpha === 0 ? "pass" : "fail",
    note: !edge ? "panel/header missing" : JSON.stringify(edge.atRest),
    ms: null
  });
  rows.push({
    name: "R4: scroll-driven solid-to-faded edge band engages over passing content",
    status: !!edge && edge.scrolled.top > 0 && edge.scrolled.edge > 0 && edge.scrolled.alpha > 0
      // Ink edition: the gradient alone carries the fade (solid -pf-sheet ink
      // at the rail) - blur and mask are required absent (R1's zero
      // backdrop-filter budget survives content engagement).
      && edge.band.grad && !edge.band.blur && !edge.band.mask
      && edge.band.raw.includes("rgb(14, 14, 16)") ? "pass" : "fail",
    note: !edge ? "panel/header missing" : JSON.stringify({ atRest: edge.atRest, scrolled: edge.scrolled, band: edge.band }),
    ms: null
  });
  // The panel hides its scrollbar (the R4 band is the affordance) and backs
  // the pinned bar with the sheet's own ink unconditionally, so body content
  // dissolves under opaque chrome instead of reading through the tab labels
  // during the band's 0-24px ramp (the measured defect: band alpha 0.25 at
  // 6px, 0.51 at 12px). The backing IS the sheet value, so rest is unchanged.
  rows.push({
    name: "panel hides its scrollbar and backs the pinned bar with sheet ink",
    status: !!edge
      && edge.atRest.scrollbarWidth === "none"
      && edge.atRest.headerBg === "rgb(14, 14, 16)"
      && edge.scrolled.headerBg === "rgb(14, 14, 16)" ? "pass" : "fail",
    note: !edge ? "panel/header missing" : JSON.stringify({
      scrollbarWidth: edge.atRest.scrollbarWidth,
      restBg: edge.atRest.headerBg,
      scrolledBg: edge.scrolled.headerBg
    }),
    ms: null
  });
  // The JS-seated capsule sits inside the sticky header, so it is stable by
  // construction across the body's scroll - any drift is the regression.
  const capsuleStable = !!edge?.atRest?.capsule && !!edge?.scrolled?.capsule
    && JSON.stringify(edge.atRest.capsule) === JSON.stringify(edge.scrolled.capsule);
  rows.push({
    name: "tab capsule holds its seat while body content scrolls",
    status: capsuleStable ? "pass" : "fail",
    note: !edge ? "panel/header missing" : JSON.stringify({
      rest: edge.atRest?.capsule,
      scrolled: edge.scrolled?.capsule
    }),
    ms: null
  });

  // The ink scale ships as decided, asserted off the real sheet: the
  // concentric chain R5 (16 outermost, descendants derived) and R1's zero
  // backdrop-filter over the one opaque resting ink - measured computed
  // values, per the measured-not-screenshotted law. The shadow is the flat
  // shape: none - the rim era AND the soft drop shadow retired by direction,
  // the hairline is the whole separation - so any box-shadow returning in
  // the computed style is an era coming back through a token rename.
  const inkScale = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const panel = host?.shadowRoot?.querySelector(".pf-panel");
    if (!panel) return null;
    const cs = getComputedStyle(panel);
    return {
      panelRadius: cs.borderRadius,
      blur: cs.backdropFilter,
      ink: cs.backgroundColor,
      shadow: cs.boxShadow
    };
  });
  rows.push({
    name: "ink scale: concentric radius + zero blur + flat shadow on the opaque sheet",
    status: !!inkScale && inkScale.panelRadius === "16px"
      && inkScale.blur === "none"
      && inkScale.ink === "rgb(14, 14, 16)"
      && inkScale.shadow === "none" ? "pass" : "fail",
    note: inkScale ? JSON.stringify(inkScale) : "panel missing",
    ms: null
  });

  // The options-row grammar, measured on the real staged slider (the only
  // options row left after ui.glassTint retired with the glass era): label
  // left, bare snapped range, active value hint right - all three on one
  // line, no tick tips on the slider itself.
  const optionsGrammar = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const panel = host?.shadowRoot?.querySelector(".pf-panel");
    if (!panel) return null;
    const slider = panel.querySelector('input[aria-label="Skip Step"]');
    if (!slider) return null;
    const step = (index) => {
      slider.value = index;
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      return panel.querySelector('input[aria-label="Skip Step"]')?.closest(".pf-options-cell")?.querySelector(".pf-options-hint")?.textContent ?? null;
    };
    const to = step(2);
    const back = step(0);
    const cell = slider.closest(".pf-options-cell");
    const grammar = !cell ? null : {
      line: getComputedStyle(cell).flexDirection,
      label: cell.querySelector(":scope > .pf-panel-label")?.textContent,
      hint: cell.querySelector(".pf-options-hint")?.textContent,
      tips: cell.querySelectorAll(".pf-stage-ticks, .pf-stage-labels").length
    };
    return { to, back, grammar };
  });
  rows.push({
    name: "options rows read label left, hint right, no tick tips",
    status: !!optionsGrammar?.grammar
      && optionsGrammar.grammar.line === "row"
      && optionsGrammar.grammar.label === "Skip Step"
      && optionsGrammar.grammar.hint === "5s"
      && optionsGrammar.grammar.tips === 0 ? "pass" : "fail",
    note: optionsGrammar ? JSON.stringify(optionsGrammar) : "panel missing",
    ms: null
  });

  // Bool toggle = the shared monochrome switch pill (one owner, the panel
  // checkbox rule): 40x24 pill, 18px knob, a real click lights the ink and
  // slides the dark knob on, clicking again restores; reads wait out the
  // ease transitions so the snap-adjacent values are honest.
  const pill = await session.eval(async function main() {
    const host = document.querySelector(".pf-shell");
    const panel = host?.shadowRoot?.querySelector(".pf-panel");
    if (!panel) return null;
    const input = panel.querySelector(".pf-settings-toggle input");
    if (!input) return null;
    const snapshot = () => {
      const cs = getComputedStyle(input);
      const knob = getComputedStyle(input, "::before");
      return {
        checked: input.checked,
        bg: cs.backgroundColor,
        knobBg: knob.backgroundColor,
        knobTranslate: String(knob.translate),
        width: cs.width,
        knobWidth: knob.width
      };
    };
    input.click();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const first = snapshot();
    input.click();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const second = snapshot();
    return { first, second };
  });
  const onState = [pill?.first, pill?.second].filter((s) => s?.checked)[0];
  const offState = [pill?.first, pill?.second].filter((s) => s && !s.checked)[0];
  rows.push({
    name: "goldengate: bool toggles read as monochrome switch pills",
    status: !!pill
      && pill.first.checked !== pill.second.checked
      && onState?.width === "40px"
      && onState?.knobWidth === "18px"
      && String(onState?.bg).includes("rgb(255, 255, 255)")
      && String(onState?.knobBg).includes("rgb(0, 0, 0)")
      && /^18px/.test(onState?.knobTranslate ?? "")
      && offState?.knobBg !== onState?.knobBg ? "pass" : "fail",
    note: pill ? JSON.stringify(pill) : "panel missing",
    ms: null
  });

  // The segmented capsule re-seats under the active tab - slides between
  // tabs on a real switch and restores the starting selection.
  const tabCapsule = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const strip = host?.shadowRoot?.querySelector(".pf-panel-tabs");
    if (!strip) return null;
    const capsule = strip.querySelector(".pf-tab-capsule");
    if (!capsule) return null;
    const tabs = [...strip.querySelectorAll(".pf-panel-tab")];
    if (tabs.length < 2) return null;
    const first = tabs.findIndex((t) => t.classList.contains("pf-panel-tab-active"));
    const start = { translate: capsule.style.translate, width: capsule.style.width };
    tabs[(first + 1) % tabs.length].click();
    const after = { translate: capsule.style.translate };
    tabs[first].click();
    return { start, after, duration: getComputedStyle(capsule).transitionDuration };
  });
  rows.push({
    name: "goldengate: segmented capsule slides between tabs",
    status: !!tabCapsule
      && tabCapsule.start.width !== "" && tabCapsule.after.translate !== tabCapsule.start.translate
      ? "pass" : "fail",
    note: tabCapsule ? JSON.stringify(tabCapsule) : "tabs/capsule missing",
    ms: null
  });

  // The retired focus assertions, measured rather than trusted: the panel
  // keeps ONE tint state (the resting 58%) even with focus inside it, and
  // the numeric stepper's border stays the neutral hairline when its input
  // is focused - no darkened sheet, no accent border.
  const focusRest = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const panel = host?.shadowRoot?.querySelector(".pf-panel");
    if (!panel) return null;
    const stepper = panel.querySelector(".pf-stepper") || host.shadowRoot.querySelector(".pf-stepper");
    if (!stepper) return null;
    const before = {
      tint: getComputedStyle(panel).backgroundColor,
      border: getComputedStyle(stepper).borderColor
    };
    stepper.querySelector(".pf-stepper-input")?.focus();
    const after = {
      tint: getComputedStyle(panel).backgroundColor,
      border: getComputedStyle(stepper).borderColor
    };
    return { before, after };
  });
  rows.push({
    name: "focus rest: panel tint stays the resting state, stepper border stays neutral",
    status: !!focusRest && focusRest.before.tint === focusRest.after.tint && focusRest.after.border === focusRest.before.border ? "pass" : "fail",
    note: focusRest ? JSON.stringify(focusRest) : "panel/stepper missing",
    ms: null
  });

  // The compact engine is purely automatic now (the explicit setting
  // retired): the style pipeline resolves it from the stage container query
  // plus the device pointer form, and the panel carries no attribute at all.
  // Rows read the hud bus (--pf-compact) plus the used panel width, so both
  // the plumbing and the cascade through the style() reader are credited.
  // The fixture stage is a fixed 1280px, which keeps every width
  // deterministic. The browser-gate pointer is a mouse on a wide stage:
  // automatic detection resolves OFF.
  const compactDashboard = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const hud = host?.shadowRoot?.querySelector(".pf-panel-slot");
    const panel = host?.shadowRoot?.querySelector(".pf-panel");
    if (!hud || !panel) return null;
    const cs = getComputedStyle(panel);
    return {
      bus: getComputedStyle(hud).getPropertyValue("--pf-compact").trim(),
      width: cs.width,
      attr: panel.dataset.compact ?? null
    };
  });
  rows.push({
    name: "compact engine: wide stage + pointer fine stays uncompressed",
    status: !!compactDashboard && compactDashboard.bus === "0" && compactDashboard.width === "380px" ? "pass" : "fail",
    note: compactDashboard ? JSON.stringify(compactDashboard) : "hud/panel missing",
    ms: null
  });

  // Real stage geometry the native way: no emulation channel exists on the
  // Chromium floor, so the 400x700 portrait window is the window's own rect -
  // the same viewport width the band math reads - while the localized band
  // forcing stays inline (the fixture's stage container width). The window
  // is restored to its launch rect in the finally.
  //
  // The auto band, per engine half (see :scope comments in styles.css for
  // why the halves are separate): shrink the STAGE inline and the pf-stage
  // container query must re-evaluate LIVE (the band var flips, no JS re-arm),
  // while the device pointer form stays fine, so the merged bus correctly
  // stays closed. Then assume the coarse device (inline var - pointer media
  // is not forceable in this headless session) and the full auto semantics
  // must light up: bus 1 + the compact bottom-sheet corner. Compact is
  // auto-only, so the band re-close is the pointer half dropping, not a
  // setting veto.
  let auto;
  let coarseAssumed;
  let densGate;
  const windowState = await session.raw.manage().window().getRect().catch(() => null);
  await session.raw.manage().window().setRect({ width: 400, height: 700 }).catch(() => {});
  try {
    await session.eval(function narrow() {
      document.querySelector(".pf-shell")?.parentElement?.style.setProperty("width", "400px");
    });
    auto = await session.eval(function main() {
      const host = document.querySelector(".pf-shell");
      const slot = host?.shadowRoot?.querySelector(".pf-panel-slot");
      const panel = host?.shadowRoot?.querySelector(".pf-panel");
      if (!slot || !panel) return null;
      return {
        stage: host.getBoundingClientRect().width,
        band: getComputedStyle(slot).getPropertyValue("--pf-compact-auto").trim(),
        bus: getComputedStyle(slot).getPropertyValue("--pf-compact").trim(),
        attr: panel.dataset.compact ?? null,
        // Restoration ledger: the shell-true density engine - the 330px
        // container rule fires (one-column collapse + tighter history tokens
        // written on the list element) at a 280px stage. Compact outranks
        // it by source order in the stage-true tail; the densGate row below
        // proves it.
        ada: (() => {
          const shadow = host.shadowRoot;
          const mel = document.createElement("style");
          mel.textContent = `
            @container pf-panel (max-width: 330px) {
              .pf-panel-header { --pf-dens-probe: 1; }
            }`;
          shadow.appendChild(mel);
          const plyr = host.parentElement;
          const heldWidth = plyr.style.getPropertyValue("width");
          plyr.style.setProperty("width", "280px");
          const panel2 = shadow.querySelector(".pf-panel");
          const panelProbe = getComputedStyle(panel2.querySelector(".pf-panel-header")).getPropertyValue("--pf-dens-probe").trim();
          mel.remove();
          // The moved density rules write the token on .pf-history-list, a
          // descendant: read there (the panel-level var stays 168px; vars do
          // not inherit upward).
          const density = panel2 ? getComputedStyle(panel2.querySelector(".pf-history-list")).getPropertyValue("--pf-history-list-height").trim() : "nil";
          if (heldWidth === "") {
            plyr.style.removeProperty("width");
          } else {
            plyr.style.setProperty("width", heldWidth);
          }
          return `probe=${panelProbe}|density@280px=${density}`;
        })()
      };
    });
    await session.eval(function coarse() {
      document.querySelector(".pf-shell")?.shadowRoot?.querySelector(".pf-panel-slot")
        ?.style.setProperty("--pf-is-coarse", "1");
    });
    coarseAssumed = await session.eval(function main() {
      const host = document.querySelector(".pf-shell");
      const hud = host?.shadowRoot?.querySelector(".pf-panel-slot");
      const panel = host?.shadowRoot?.querySelector(".pf-panel");
      if (!hud || !panel) return null;
      return {
        bus: getComputedStyle(hud).getPropertyValue("--pf-compact").trim(),
        width: getComputedStyle(panel).width
      };
    });
    // Compact-vs-density: at a stage both engines could paint (280px), the
    // compact reader must win the panel shape. Width discriminates: density
    // never sizes the panel, so 264px = min(300px, 100% - 16px) is reachable
    // only through compact; shared tokens (density fired but outranked) can
    // not move it. The coarse half is already lit from the row above, so
    // narrowing alone completes the automatic bus.
    await session.eval(function dens() {
      const host = document.querySelector(".pf-shell");
      host?.parentElement?.style.setProperty("width", "280px");
    });
    densGate = await session.eval(function main() {
      const host = document.querySelector(".pf-shell");
      const slot = host?.shadowRoot?.querySelector(".pf-panel-slot");
      const panel = host?.shadowRoot?.querySelector(".pf-panel");
      if (!slot || !panel) return null;
      return {
        busy: getComputedStyle(slot).getPropertyValue("--pf-compact").trim(),
        width: getComputedStyle(panel).width
      };
    });
  } finally {
    if (windowState) {
      await session.raw.manage().window().setRect(windowState).catch(() => {});
    }
    await session.eval(function restore() {
      const host = document.querySelector(".pf-shell");
      host?.parentElement?.style.removeProperty("width");
      host?.shadowRoot?.querySelector(".pf-panel-slot")?.style.removeProperty("--pf-is-coarse");
    });
  }
  rows.push({
    name: "compact engine: stage band re-evaluates live, closed by pointer form",
    status: !!auto && auto.stage === 400 && auto.band === "1" && auto.bus === "0" && auto.attr === null && auto.ada === "probe=1|density@280px=152px" ? "pass" : "fail",
    note: auto ? JSON.stringify(auto) : "hud/panel missing",
    ms: null
  });
  rows.push({
    name: "compact engine: assumed-coarse stage lights the full auto bus",
    status: !!coarseAssumed && coarseAssumed.bus === "1" && coarseAssumed.width === "300px" ? "pass" : "fail",
    note: coarseAssumed ? JSON.stringify(coarseAssumed) : "hud/panel missing",
    ms: null
  });
  rows.push({
    name: "density + compact: source order keeps compact ahead",
    status: !!densGate && densGate.busy === "1" && densGate.width === "264px" ? "pass" : "fail",
    note: densGate ? JSON.stringify(densGate) : "slot/panel missing",
    ms: null
  });

  // The stage-true tail rides the ONE adopted sheet now. That rests on two
  // Chromium 158 engine facts this row pins together: @container SIZE rules
  // and @container style() queries both evaluate from an adoptedStyleSheets
  // sheet (the Firefox-era carrier existed because they did not). The probe
  // seeds one always-true size rule and one always-true style() rule into
  // BOTH carriers, each writing a distinct custom property, and both arms
  // must light. An engine regression that drops either arm flips this row and
  // re-opens the carrier decision (the pocket <style> retired with the port;
  // see check/.tmp/chromium-scope-container-probe2.mjs).
  const carrier = await session.evalAsync(async function main(done) {
    const wrap = document.createElement("div");
    wrap.className = "pf-defect-wrap";
    wrap.style.cssText = "container: pf-defect / inline-size; width: 400px;";
    const bus = document.createElement("div");
    bus.className = "pf-defect-bus";
    bus.style.cssText = "container: pf-defect-bus / inline-size; --pf-defect-x: 1;";
    const target = document.createElement("div");
    target.className = "pf-defect-target";
    bus.appendChild(target);
    wrap.appendChild(bus);
    document.body.appendChild(wrap);
    const shape = (tag) => `
      @container pf-defect (max-width: 500px) { .pf-defect-target { --pf-defect-size-${tag}: 1; } }
      @container pf-defect-bus style(--pf-defect-x: 1) { .pf-defect-target { --pf-defect-style-${tag}: 1; } }
    `;
    const twin = document.createElement("style");
    twin.textContent = shape("inline");
    document.head.appendChild(twin);
    const adopted = new CSSStyleSheet();
    adopted.replaceSync(shape("adopted"));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, adopted];
    // One frame: a size-container evaluation must have landed before reads.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const cs = getComputedStyle(target);
    const result = {
      inlineSize: cs.getPropertyValue("--pf-defect-size-inline").trim(),
      inlineStyle: cs.getPropertyValue("--pf-defect-style-inline").trim(),
      adoptedSize: cs.getPropertyValue("--pf-defect-size-adopted").trim(),
      adoptedStyle: cs.getPropertyValue("--pf-defect-style-adopted").trim()
    };
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== adopted);
    twin.remove();
    wrap.remove();
    done(result);
  });
  rows.push({
    name: "container carrier: adopted sheets evaluate size AND style() queries",
    status: !!carrier
      && carrier.inlineSize === "1" && carrier.inlineStyle === "1"
      && carrier.adoptedSize === "1" && carrier.adoptedStyle === "1" ? "pass" : "fail",
    note: carrier ? JSON.stringify(carrier) : "probe failed to run",
    ms: null
  });

  // The shell contract must survive a full teardown: drop the current anchor,
  // append a fresh video, and require the kernel to re-anchor onto it - the
  // new video node must carry the shell marker (the old markers on container
  // garbage are not credit).
  const reAnchor = await session.evalAsync(function main(done) {
    document.querySelector("#check-video")?.remove();
    const wrapper = document.querySelector(".plyr__video-wrapper");
    if (!wrapper) { done(null); return; }
    const v2 = document.createElement("video");
    v2.id = "check-video-2";
    v2.preload = "metadata";
    v2.muted = true;
    v2.autoplay = true;
    v2.src = "/check-video.mp4";
    wrapper.appendChild(v2);
    v2.addEventListener("loadeddata", () => {
      const deadline = Date.now() + 8000;
      const tick = () => {
        const stamped = v2.matches("[data-pf-shell]");
        const shells = document.querySelectorAll(".pf-shell").length;
        if (stamped || shells > 1) done({ stamped, shells });
        else if (Date.now() < deadline) setTimeout(tick, 150);
        else done(null);
      };
      tick();
    }, { once: true });
    setTimeout(() => done(null), 11000);
  });
  rows.push({
    name: "kernel re-anchors a shell onto the replacement video",
    status: reAnchor ? "pass" : "fail",
    note: reAnchor ? `stamped=${reAnchor.stamped} shells=${reAnchor.shells}` : "no re-anchor within 10s",
    ms: null
  });

  // A containment re-wrap: the SDK container identity is a shell-lifetime
  // fact. The host re-nests the running video into a SECOND Plyr-styled
  // wrapper (the descriptor cache's parent-stamp exists for exactly this
  // shape), so the re-parent seam re-resolves detection and the
  // boot-identity shell is destroyed and re-adopted at the new home -
  // exactly one shell ends attached to the NEW container's wrapper
  // (positioned absolutely so the on-screen adoption gate sees it).
  // The row also witnesses the mid-fill destroy release: before the move,
  // pinch-fill engages through the shell host's semantic pinch event (the
  // exact route the engine dispatches), against a mismatched container box
  // (the 16:9 fixture under a 900px stage gives a ~1.42 cover scale) and a
  // staged embed-owned inline object-fit, so the destroy's fill release has
  // real values to hand back - transform cleared and object-fit restored,
  // not carried into the re-adoption.
  const rewrap = await session.evalAsync(function main(done) {
    const v = document.querySelector("#check-video-2");
    if (!v || !v.matches("[data-pf-shell]")) { done(null); return; }
    const result = { fill: null, release: null, host: false, shells: 0 };
    const stage2 = () => {
      const second = document.createElement("div");
      second.className = "plyr";
      second.setAttribute("data-plyr", "");
      second.style.cssText = "position:absolute;left:0;top:0;width:1280px;height:720px;";
      second.innerHTML = "<div class=\"plyr__video-wrapper\" style=\"width:100%;height:100%\"></div>";
      document.body.append(second);
      second.querySelector(".plyr__video-wrapper").moveBefore(v, null);
      const deadline = Date.now() + 9000;
      const tick = () => {
        const shellHost = second.querySelector(".pf-shell");
        const host = !!(shellHost && shellHost.parentElement === second.querySelector(".plyr__video-wrapper"));
        const shells = document.querySelectorAll(".pf-shell").length;
        if (host && shells === 1) {
          // The destroy ran before this: the readopt's fresh transform
          // must have found no hostage - transform cleared, staged fit back.
          result.host = true;
          result.shells = shells;
          result.release = { transform: v.style.transform, objectFit: v.style.objectFit };
          done(result);
          return;
        }
        if (Date.now() < deadline) setTimeout(tick, 150);
        else { result.shells = shells; done(result); }
      };
      tick();
    };
    // Stage an embed-owned inline fit (the stub stylesheet only sets a
    // computed one), mismatch the container box against the 16:9 fixture,
    // give the container RO one beat to tick the reference box, then the
    // semantic pinch the engine itself dispatches.
    v.style.objectFit = "cover";
    v.closest(".plyr").style.width = "900px";
    setTimeout(() => {
      document.querySelector(".pf-shell").dispatchEvent(
        new CustomEvent("pf:gesture-pinch", { detail: { direction: "out" } }));
      const deadline = Date.now() + 3000;
      const pollFill = () => {
        if (v.style.transform.indexOf("scale(") === 0 && v.style.objectFit === "contain") {
          result.fill = { transform: v.style.transform, objectFit: v.style.objectFit };
          stage2();
          return;
        }
        if (Date.now() < deadline) setTimeout(pollFill, 100);
        else { result.fill = { transform: v.style.transform, objectFit: v.style.objectFit }; stage2(); }
      };
      pollFill();
    }, 350);
  });
  rows.push({
    name: "re-wrap into a second SDK container: boot-identity shell dies, video re-adopts in the new home",
    status: rewrap && rewrap.host && rewrap.shells === 1 ? "pass" : "fail",
    note: rewrap ? JSON.stringify(rewrap) : "no stamped video to move",
    ms: null
  });
  rows.push({
    name: "mid-fill destroy releases the transform hostage (fill active at destroy; cleared + object-fit restored on re-adoption)",
    status: rewrap && rewrap.fill && rewrap.fill.transform.startsWith("scale(")
      && rewrap.host && rewrap.release
      && rewrap.release.transform === "" && rewrap.release.objectFit === "cover"
      ? "pass" : "fail",
    note: rewrap && rewrap.fill
      ? (!rewrap.fill.transform.startsWith("scale(")
        ? "fill never engaged (transform stayed empty)"
        : JSON.stringify({ fill: rewrap.fill, release: rewrap.release, host: rewrap.host }))
      : "no stamped video to move",
    ms: null
  });

  // One main video per page: once a shell is live, a later qualifying
  // candidate is refused. A second Plyr-styled wrapper with a second video
  // (appended while the main is live) fires loadeddata into the downgraded
  // media-event tap - adoption must refuse it: still exactly one shell, and
  // the second video stays unstamped. A refusal is an absence, so the row
  // samples until the absence is stable (early exit only when a second shell
  // wrongly appears or the stamp lands - both are failures).
  const refusal = await session.evalAsync(function main(done) {
    const third = document.createElement("div");
    third.className = "plyr";
    third.setAttribute("data-plyr", "");
    third.style.cssText = "position:absolute;left:0;top:740px;width:1280px;height:720px;";
    third.innerHTML = "<div class=\"plyr__video-wrapper\" style=\"width:100%;height:100%\"><video id=\"check-video-3\" muted autoplay playsinline></video></div>";
    document.body.append(third);
    const v3 = third.querySelector("video");
    v3.src = "/check-video.mp4";
    let observed = null;
    v3.addEventListener("loadeddata", () => {
      observed = Date.now();
      const tick = () => {
        const stamped = v3.matches("[data-pf-shell]");
        const shells = document.querySelectorAll(".pf-shell").length;
        if (stamped || shells !== 1) {
          done({ stamped, shells, waited: Date.now() - observed });
          return;
        }
        if (Date.now() - observed > 7000) {
          done({ stamped, shells, waited: 7000 });
          return;
        }
        setTimeout(tick, 250);
      };
      tick();
    }, { once: true });
    setTimeout(() => done({ stamped: false, shells: document.querySelectorAll(".pf-shell").length, note: "loadeddata never fired" }), 11000);
  });
  rows.push({
    name: "one main video per page: a second qualifying candidate while the main is live is refused",
    status: refusal && !refusal.stamped && refusal.shells === 1 ? "pass" : "fail",
    note: refusal ? JSON.stringify(refusal) : "no assessment within 11s",
    ms: null
  });

  // The state-preserving move: a host that reorders its player with
  // Element.moveBefore (live on the Chromium 158 floor) must not strand the
  // running shell - the queued removal record reads a video that is still
  // connected, so the grace cancels before it can fire.
  const reorder = await session.evalAsync(function main(done) {
    const v = document.querySelector("#check-video-2");
    if (!v || !v.matches("[data-pf-shell]")) { done(null); return; }
    const sib = document.createElement("span");
    v.parentElement.append(sib);            // v is no longer the last child
    v.parentElement.moveBefore(v, null);    // real reorder: [sib, v]
    setTimeout(() => done({
      parent: v.parentElement === sib.parentElement,
      stamped: v.matches("[data-pf-shell]"),
      shells: document.querySelectorAll(".pf-shell").length
    }), 600);
  });
  rows.push({
    name: "a state-preserving moveBefore reorder never strands the shell",
    status: reorder && reorder.parent && reorder.stamped && reorder.shells === 1 ? "pass" : "fail",
    note: reorder ? JSON.stringify(reorder) : "no stamped video to move",
    ms: null
  });

  // Cross-parent rehome: the same primitive moving the video to a fresh
  // container outside the old anchor chain - the observation re-derives from
  // live state (removed record arrives with isConnected already true) and
  // the parent-equality check re-anchors; exactly one shell survives.
  const rehome = await session.evalAsync(function main(done) {
    const v = document.querySelector("#check-video-2");
    if (!v || !v.matches("[data-pf-shell]")) { done(null); return; }
    const stage = document.createElement("div");
    stage.id = "move-stage";
    document.body.append(stage);
    stage.moveBefore(v, null);
    const deadline = Date.now() + 8000;
    const tick = () => {
      const stamped = v.matches("[data-pf-shell]");
      const shells = document.querySelectorAll(".pf-shell").length;
      if (stamped && shells === 1) done({ stamped, shells });
      else if (Date.now() < deadline) setTimeout(tick, 150);
      else done({ stamped, shells });
    };
    tick();
  });
  rows.push({
    name: "a moveBefore cross-parent move re-anchors the running shell",
    status: rehome && rehome.stamped && rehome.shells === 1 ? "pass" : "fail",
    note: rehome ? JSON.stringify(rehome) : "no stamped video to move",
    ms: null
  });

  // The shell host is a custom element whose own attachment lifecycle is the
  // eviction defense (the mount adoption). Row A: a plain SDK eviction of
  // the host while the container is live - disconnectedCallback (parentless,
  // container connected) re-attaches immediately, no observer, no watchdog.
  const evict = await session.evalAsync(function main(done) {
    const host = document.querySelector(".pf-shell");
    if (!host || !host.parentElement) { done(null); return; }
    const container = host.parentElement;
    host.remove();
    const deadline = Date.now() + 2000;
    const tick = () => {
      const back = host.parentElement === container && host.isConnected;
      if (back || Date.now() > deadline) {
        done({ back, tag: host.tagName.toLowerCase(), containerTag: container.tagName.toLowerCase() });
        return;
      }
      setTimeout(tick, 50);
    };
    tick();
  });
  rows.push({
    name: "SDK evicts the shell host - the mount re-attaches by lifecycle",
    status: evict && evict.back && evict.tag.startsWith("pf-shell-host") ? "pass" : "fail",
    note: evict ? JSON.stringify(evict) : "no shell host found",
    ms: null
  });

  // Row B: the one lifecycle-invisible shape - eviction while the container
  // itself is detached. Container detach arms the container childList watch;
  // the eviction fires nothing on the host, the armed watch re-appends into
  // the DETACHED container, and the container's own re-insertion announces
  // recovery through connectedCallback (floor-probe axis M7). The whole
  // detour must stay inside the kernel's 500ms removal grace - it does
  // (~20ms, three awaited ticks), so the running shell is never destroyed.
  const evictDetached = await session.evalAsync(function main(done) {
    const host = document.querySelector(".pf-shell");
    if (!host || !host.parentElement) { done(null); return; }
    const container = host.parentElement;
    const anchor = container.parentElement ?? document.body;
    const tick = (fn) => { setTimeout(fn, 30); };
    container.remove();                 // container subtree leaves the doc
    tick(() => {
      const armed = !host.isConnected && host.parentElement === container;
      if (!armed) { done({ armed }); return; }
      host.remove();                    // evict INSIDE the detached window
      tick(() => {
        const recovered = host.parentElement === container && !container.isConnected;
        anchor.append(container);       // container re-insertion = recovery
        tick(() => {
          done({
            armed,
            recovered,
            back: host.isConnected && host.parentElement === container
          });
        });
      });
    });
  });
  rows.push({
    name: "eviction while the container is detached recovers through the armed watch",
    status: evictDetached && evictDetached.armed && evictDetached.recovered && evictDetached.back ? "pass" : "fail",
    note: evictDetached ? JSON.stringify(evictDetached) : "no shell host found",
    ms: null
  });

  // The panel's open/close is a synchronous class flip: opening adds pf-open
  // and closing removes it in the same task as the gesture/escape that drove
  // it - no UA-scheduled view-transition callback (the probe measured Chromium
  // 158 capturing light DOM only, so the shadow-root panel never got a
  // ::view-transition group; the class flip is the whole motion surface - see
  // styles.css). Row: the close flip lands synchronously (pf-open is gone the
  // instant the Escape dispatch returns), and a shell destroy immediately after
  // leaves no stray state - the old host disconnects and the video re-adopts at
  // the new home through the re-parent seam. The row quarantines the refusal
  // row's competing candidate so the destroy-readopt subject is the page's only
  // qualifying video (the seed-walk recovery race is the refusal-recovery row's
  // job, not this one's).
  const flipRace = await session.evalAsync(function main(done) {
    // Witness whichever video carries the stamp (v0 is the running shell's
    // video; the fixture's original #check-video left in the re-anchor row).
    const v0 = document.querySelector("video[data-pf-shell]");
    if (!v0) { done(null); return; }
    // Isolate the destroy-readopt subject from the refusal row's second
    // qualifying candidate (#check-video-3, appended earlier in document
    // order). A shell destroy re-arms the full discovery tap, and its seed
    // walk adopts the DOC-ORDER-FIRST qualifying video - that rival - before
    // #onRewrap's explicit re-adopt can re-stamp v0, so v0 would never
    // re-adopt (the registry-empty recovery race this row is NOT about; the
    // refusal-recovery row covers it on purpose). A detached video is
    // invisible to both the seed walk and the media-event tap, so quarantine
    // the rival stage for this row's window and restore it before the next
    // row needs it back.
    const rival = v0.id === "check-video-3" ? null : document.querySelector("#check-video-3");
    const rivalStage = rival && rival.closest(".plyr");
    const rivalParent = rivalStage && rivalStage.parentNode;
    const rivalNext = rivalStage && rivalStage.nextSibling;
    rivalStage?.remove();
    let restored = false;
    const restoreRival = () => {
      if (!restored && rivalStage && rivalParent) {
        restored = true;
        rivalParent.insertBefore(rivalStage, rivalNext);
      }
    };
    // The engine disowns hotkeys on an ended video (#isActive: readyState>0
    // && !ended), and this row lands near the fixture's 12s end, wherever
    // earlier rows left playback - loop keeps the arbitration row-shape as
    // "one live engine" instead of a race with the fixture's clock.
    v0.loop = true;
    const out = { closedSync: "", destroyed: "", adopted: "", reason: "" };
    let dead = false;
    const finish = (patch) => {
      if (!dead) {
        dead = true;
        restoreRival();
        Object.assign(out, patch);
        done(out);
      }
    };
    const panelOf = () => {
      const host = document.querySelector(".pf-shell");
      return host && host.shadowRoot && host.shadowRoot.querySelector(".pf-panel");
    };
    // Open: KeyS rides the input table's panel row (the engine dispatches the
    // semantic panel event); the synchronous flip adds pf-open.
    document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS", bubbles: true }));
    const openDeadline = Date.now() + 6000;
    const openTick = () => {
      const panel = panelOf();
      if (!panel || !panel.classList.contains("pf-open")) {
        if (Date.now() < openDeadline) setTimeout(openTick, 120);
        else finish({ reason: "panel never opened" });
        return;
      }
      // Close: the per-open dismissal keydown drives close() synchronously
      // inside the dispatch (CloseWatcher close delivers inside the keydown),
      // so the flip is already done when dispatchEvent returns.
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      const after = panelOf();
      out.closedSync = after && !after.classList.contains("pf-open") ? "sync" : "still-open";
      // Immediately tear the shell down through the re-parent seam.
      const stage = document.createElement("div");
      stage.className = "plyr";
      stage.setAttribute("data-plyr", "");
      stage.style.cssText = "position:absolute;left:0;top:740px;width:1280px;height:720px;";
      stage.innerHTML = "<div class=\"plyr__video-wrapper\" style=\"width:100%;height:100%\"></div>";
      document.body.append(stage);
      const oldHost = document.querySelector(".pf-shell");
      stage.querySelector(".plyr__video-wrapper").moveBefore(v0, null);
      const adoptDeadline = Date.now() + 6000;
      const adoptTick = () => {
        out.destroyed = oldHost && !oldHost.isConnected ? "gone" : "host still attached";
        if (v0.matches("[data-pf-shell]")) {
          out.adopted = "re-adopted";
          finish({});
          return;
        }
        if (Date.now() < adoptDeadline) {
          setTimeout(adoptTick, 120);
          return;
        }
        out.adopted = "not yet";
        finish({});
      };
      setTimeout(adoptTick, 80);
    };
    openTick();
  });
  rows.push({
    name: "panel close is a synchronous flip; a shell destroy immediately after leaves the old host gone and the video re-adopts",
    status: flipRace && flipRace.closedSync === "sync" && flipRace.destroyed === "gone" && flipRace.adopted === "re-adopted" ? "pass" : "fail",
    note: flipRace ? JSON.stringify(flipRace) : "no stamped video to move",
    ms: null
  });

  // Refusal recovery, the one-main scope law's exit: the refusal row left
  // video3 refused and unpinned (a refusal is an absence - no seen-pin, no
  // gate). Once the registry's shell is REALLY removed - its owner video
  // leaves and the RemovalWatch grace ends the shell - the registry-empty
  // edge re-arms the full tap, and its seed walk re-runs adoption on the
  // surviving candidate. Which video owns the shell when this row starts
  // is the seed walk's doc-order pick (the refusal-row's third appended
  // FIRST, before the flip-race stage moved the stamped video into its own
  // plyr wrapper), so the row removes whoever owns it and expects the OTHER
  // video - each of which sat in a
  // refusal at some point in this case - to adopt in its place. The strand
  // shape (a refusal that survives its refusal with no recovery path) is
  // this row's fail.
  const refusalRecovery = await session.evalAsync(function main(done) {
    const first = document.querySelector("#check-video-2");
    const second = document.querySelector("#check-video-3");
    if (!first || !second) {
      done(null);
      return;
    }
    const deadline = Date.now() + 9000;
    const ownerOf = () => document.querySelector(".pf-shell")?.parentNode?.querySelector("video")?.id ?? null;
    // Phase 1: a stable one-shell state with a KNOWN owner (the flip-race
    // teardown re-arms the seed; either video may hold the slot when this row
    // starts).
    const removed = { id: null };
    const waitStable = () => {
      const owner = ownerOf();
      if (owner === first.id || owner === second.id) {
        removed.id = owner;
        const ownerEl = owner === first.id ? first : second;
        ownerEl.remove();
        // Grace (500ms) plus settle + boot - poll from past the grace.
        setTimeout(tick, 650);
        return;
      }
      if (Date.now() < deadline) {
        setTimeout(waitStable, 200);
        return;
      }
      done({ state: "no owned shell stabilized", shells: document.querySelectorAll(".pf-shell").length, owner: ownerOf() });
    };
    const tick = () => {
      const shells = document.querySelectorAll(".pf-shell").length;
      const owner = ownerOf();
      // Success: the one live shell belongs to the OTHER video - the
      // removed owner left, the surviving candidate (refused earlier in
      // this case) adopted through the re-armed tap.
      if (shells === 1 && owner && removed.id && owner !== removed.id) {
        done({ stamped: true, shells, owner, removed: removed.id });
        return;
      }
      if (Date.now() < deadline) {
        setTimeout(tick, 250);
        return;
      }
      // The strand-shape diagnosis: name the surviving shell's owner.
      done({ stamped: false, shells, owner, removed: removed.id, first: first.matches("[data-pf-shell]"), second: second.matches("[data-pf-shell]") });
    };
    waitStable();
  });
  rows.push({
    name: "refusal recovery: the refused candidate adopts when the main leaves (registry-empty edge re-arms the tap)",
    status: refusalRecovery && refusalRecovery.stamped && refusalRecovery.shells === 1 ? "pass" : "fail",
    note: refusalRecovery ? JSON.stringify(refusalRecovery) : "no live main and refused candidate to work",
    ms: null
  });

  // Media Session IPC wake audit: the perf trace's two calls over three
  // seconds was a measurement, not a gate. This row arms a page-realm spy
  // BEFORE the bundle runs, so it sees the real claim's setPositionState and
  // playbackState writes. The steady stream must stay near one IPC/s instead
  // of following the 4Hz timeupdate clock, while a seek and a pause must
  // still cross the boundary immediately.
  const ipcBoot = await boot({
    pre: function main() {
      const ms = navigator.mediaSession;
      const audit = { positions: [], playback: [] };
      window.__pfMsAudit = audit;
      if (!ms) return;
      const originalSet = typeof ms.setPositionState === "function" ? ms.setPositionState.bind(ms) : null;
      if (originalSet) {
        Object.defineProperty(ms, "setPositionState", {
          configurable: true,
          writable: true,
          value: function tracedSetPositionState(state) {
            try {
              audit.positions.push({
                position: Number(state && state.position),
                duration: Number(state && state.duration),
                playbackRate: Number(state && state.playbackRate)
              });
            } catch {}
            return originalSet(state);
          }
        });
      }
      let owner = ms;
      let descriptor = null;
      while (owner && !descriptor) {
        descriptor = Object.getOwnPropertyDescriptor(owner, "playbackState");
        owner = Object.getPrototypeOf(owner);
      }
      if (descriptor && (descriptor.get || descriptor.set)) {
        const nativeGet = descriptor.get;
        const nativeSet = descriptor.set;
        let shadow = undefined;
        if (nativeGet) {
          try { shadow = nativeGet.call(ms); } catch {}
        }
        Object.defineProperty(ms, "playbackState", {
          configurable: true,
          get() {
            if (nativeGet) {
              try { return nativeGet.call(ms); } catch {}
            }
            return shadow;
          },
          set(value) {
            try { audit.playback.push(value); } catch {}
            shadow = value;
            if (nativeSet) {
              try { nativeSet.call(ms, value); } catch {}
            }
          }
        });
      }
    }
  });
  const ipcReady = await session.waitFor(
    `return (() => { const v = document.querySelector("#check-video"); return v && v.duration > 3 ? v.duration : false; })()`,
    5000
  ).then(() => true, () => false);
  await session.eval(function main() {
    const v = document.querySelector("#check-video");
    if (!v) return;
    v.pause();
    if (Number.isFinite(v.duration) && v.duration > 3) v.currentTime = 0;
  });
  await sleep(250);
  await session.eval(function main() {
    const audit = window.__pfMsAudit;
    if (!audit) return;
    audit.positions.length = 0;
    audit.playback.length = 0;
  });
  await session.eval(function main() {
    const v = document.querySelector("#check-video");
    if (v) v.play().catch(() => {});
  });
  await sleep(3000);
  const ipcSteady = await session.eval(function main() {
    const v = document.querySelector("#check-video");
    const audit = window.__pfMsAudit;
    return {
      positions: audit ? audit.positions.length : -1,
      playback: audit ? audit.playback.slice() : [],
      time: v ? v.currentTime : -1
    };
  });
  await session.eval(function main() {
    const v = document.querySelector("#check-video");
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.min(v.duration - 1, v.currentTime + 2);
  });
  await sleep(250);
  const ipcSeeked = await session.eval(function main() {
    const audit = window.__pfMsAudit;
    return audit ? audit.positions.length : -1;
  });
  await session.eval(function main() {
    const v = document.querySelector("#check-video");
    if (v) v.pause();
  });
  await sleep(150);
  const ipcFinal = await session.eval(function main() {
    const audit = window.__pfMsAudit;
    return audit
      ? { positions: audit.positions.slice(), playback: audit.playback.slice() }
      : { positions: [], playback: [] };
  });
  rows.push({
    name: "Media Session IPC wake: steady writes stay near 1/s while seek and pause cross immediately",
    status: ipcBoot.shellHost && ipcReady && ipcSteady.positions >= 1 && ipcSteady.positions <= 6
      && ipcSteady.time > 0.5 && ipcSeeked > ipcSteady.positions
      && ipcFinal.playback.includes("playing") && ipcFinal.playback.includes("paused") ? "pass" : "fail",
    note: JSON.stringify({ steady: ipcSteady, afterSeekCalls: ipcSeeked, final: ipcFinal }),
    ms: null
  });

  // The zero-rate freeze. The element accepts playbackRate = 0, yet
  // setPositionState rejects playbackRate 0 with a TypeError on Chromium 158
  // (a negative rate is accepted - measured), and ratechange is in the sync
  // event set, so an unguarded read turned every rate-0 event into an
  // uncaught DOM error on the page surface. The guard skips the position
  // write; a positive rate flip must still write, proving the skip is the
  // rate gate rather than a dead handler, and the error count must not move.
  const errorsBeforeRate = await session.eval(function main() {
    return (window.__pfErrors ?? []).length;
  });
  await session.eval(function main() {
    const audit = window.__pfMsAudit;
    if (audit) audit.positions.length = 0;
    const v = document.querySelector("#check-video");
    if (v) v.playbackRate = 0;
  });
  await sleep(300);
  const frozen = await session.eval(function main() {
    const v = document.querySelector("#check-video");
    const audit = window.__pfMsAudit;
    const calls = audit ? audit.positions.slice() : [];
    return {
      rate: v ? v.playbackRate : null,
      calls: calls.length,
      zeroRateCalls: calls.filter((c) => c.playbackRate === 0).length
    };
  });
  await session.eval(function main() {
    const v = document.querySelector("#check-video");
    if (v) v.playbackRate = 2;
  });
  await sleep(300);
  const fastRate = await session.eval(function main() {
    const v = document.querySelector("#check-video");
    const audit = window.__pfMsAudit;
    const calls = audit ? audit.positions.slice() : [];
    return {
      rate: v ? v.playbackRate : null,
      rateTwoCalls: calls.filter((c) => c.playbackRate === 2).length,
      zeroRateCalls: calls.filter((c) => c.playbackRate === 0).length
    };
  });
  await session.eval(function main() {
    const v = document.querySelector("#check-video");
    if (v) v.playbackRate = 1;
  });
  await sleep(300);
  const rateRestored = await session.eval(function main() {
    const v = document.querySelector("#check-video");
    const audit = window.__pfMsAudit;
    const calls = audit ? audit.positions.slice() : [];
    return {
      rate: v ? v.playbackRate : null,
      rateOneCalls: calls.filter((c) => c.playbackRate === 1).length,
      errors: (window.__pfErrors ?? []).length
    };
  });
  rows.push({
    name: "Media Session zero-rate freeze: rate 0 skips the position IPC and throws no uncaught error",
    status: errorsBeforeRate === rateRestored.errors
      && frozen.rate === 0 && frozen.calls === 0 && frozen.zeroRateCalls === 0
      && fastRate.rate === 2 && fastRate.rateTwoCalls >= 1 && fastRate.zeroRateCalls === 0
      && rateRestored.rate === 1 && rateRestored.rateOneCalls >= 1 ? "pass" : "fail",
    note: JSON.stringify({ frozen, fastRate, rateRestored, errorsBeforeRate }),
    ms: null
  });

  // Android display-cutout edge-to-edge, end to end. The frame-level cover
  // assertion is only half the story: the fullscreen BOX must reach the
  // display too, and Chromium resolves the cutout mode at ENTRY, not at mount.
  // This row emulates a cutout through CDP (the probe's shape:
  // Emulation.setSafeAreaInsetsOverride), lets a hostile host stylesheet
  // pad/cap the fullscreen box and publish the insets as custom properties,
  // and rewrites the viewport meta to viewport-fit=contain (an SDK/host
  // re-render between mount and the press). A trusted WebDriver click then
  // enters REAL fullscreen on the shell's SDK container: the entry re-assert
  // must restore viewport-fit=cover, and the sheet's fullscreen block must
  // win the box back from the hostile !important declarations - pinning the
  // custom-property insets to zero while env() still reports the emulated
  // cutout (the non-vacuous leg). Exits, clears the emulation, restores the
  // meta, and re-normalizes the window rect.
  const cutoutInsets = { top: 96, topMax: 120, left: 88, leftMax: 112, bottom: 48, bottomMax: 64, right: 24, rightMax: 40 };
  const zeroInsets = { top: 0, topMax: 0, left: 0, leftMax: 0, bottom: 0, bottomMax: 0, right: 0, rightMax: 0 };
  const applySafeArea = async (insets) => {
    // chromedriver serializes the CDP params flat; the probe found the nested
    // Selenium form first, so try the spec shape, then the driver's.
    await session.raw.sendDevToolsCommand("Emulation.setSafeAreaInsetsOverride", { insets })
      .catch(() => session.raw.sendDevToolsCommand("Emulation.setSafeAreaInsetsOverride", insets));
  };
  await session.eval(function arm() {
    const mountMeta = document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? null;
    // Hostile host: publishes the insets as the common custom-property
    // convention and caps/pads the fullscreen box with !important. Only the
    // sheet's own !important block can win both back at equal specificity.
    const hostile = document.createElement("style");
    hostile.id = "pf-hostile-cutout";
    hostile.textContent = `html {
      --safe-area-inset-top: 77px !important;
      --safe-area-inset-right: 55px !important;
      --safe-area-inset-bottom: 33px !important;
      --safe-area-inset-left: 11px !important;
      --safe-area-max-inset-top: 99px !important;
    }
    [data-pf-shell]:fullscreen {
      margin: 18px !important;
      padding: 12px !important;
      max-width: 320px !important;
      max-height: 180px !important;
    }`;
    document.head.appendChild(hostile);
    const env = document.createElement("div");
    env.id = "pf-env-probe";
    env.style.cssText = "position:absolute;left:-10px;top:-10px;width:1px;height:1px;padding-top:env(safe-area-inset-top)";
    document.body.appendChild(env);
    const meta = document.querySelector('meta[name="viewport"]');
    if (meta) {
      meta.setAttribute("content", meta.getAttribute("content").replace(/viewport-fit\s*=\s*[^;,\s]+/i, "viewport-fit=contain"));
    }
    const trigger = document.createElement("button");
    trigger.id = "pf-fs-trigger";
    trigger.textContent = "fs";
    trigger.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;width:48px;height:24px";
    trigger.addEventListener("click", () => {
      const container = document.querySelector(".plyr[data-pf-shell]") ?? document.querySelector("[data-pf-shell]:not(video):not(.pf-shell)");
      if (!container) {
        window.__pfSafeArea.error = "no fullscreen container";
        return;
      }
      container.requestFullscreen().catch((err) => {
        window.__pfSafeArea.error = String(err && err.message || err);
      });
    }, { once: true });
    document.body.appendChild(trigger);
    window.__pfSafeArea = { mountMeta, armMeta: meta ? meta.getAttribute("content") : null, error: null };
  });
  await applySafeArea(cutoutInsets);
  // Windowed gating leg: CDP is already publishing the cutout to env(), but
  // the HUD chrome must NOT inset itself here - env() in a windowed/embedded
  // document reports the WINDOW's insets, not the player region's. The token
  // bridge stays at its 0px base until the shell is the fullscreen element.
  const hudWindowed = await session.eval(function hudWindowedProbe() {
    const host = document.querySelector(".pf-shell");
    const root = host?.shadowRoot;
    if (!root) return { missing: true };
    const toast = root.querySelector("pf-toast");
    const panel = root.querySelector(".pf-panel");
    const cs = getComputedStyle(host);
    const tcs = toast ? getComputedStyle(toast) : null;
    const pcs = panel ? getComputedStyle(panel) : null;
    const envEl = document.getElementById("pf-env-probe");
    return {
      top: cs.getPropertyValue("--pf-safe-top").trim(),
      right: cs.getPropertyValue("--pf-safe-right").trim(),
      bottom: cs.getPropertyValue("--pf-safe-bottom").trim(),
      left: cs.getPropertyValue("--pf-safe-left").trim(),
      toastTop: tcs ? tcs.top : null,
      panelTop: pcs ? pcs.top : null,
      panelRight: pcs ? pcs.right : null,
      panelBottom: pcs ? pcs.bottom : null,
      panelLeft: pcs ? pcs.left : null,
      envTop: envEl ? Number.parseFloat(getComputedStyle(envEl).paddingTop) || 0 : -1
    };
  });
  rows.push({
    name: "hud safe area: windowed HUD chrome keeps its base offsets (safe tokens stay 0)",
    status: hudWindowed && !hudWindowed.missing
      && hudWindowed.top === "0px" && hudWindowed.right === "0px"
      && hudWindowed.bottom === "0px" && hudWindowed.left === "0px"
      && hudWindowed.toastTop === "12px"
      && hudWindowed.panelTop === "0px" && hudWindowed.panelRight === "0px"
      && hudWindowed.panelBottom === "0px" && hudWindowed.panelLeft === "0px"
      ? "pass" : "fail",
    note: JSON.stringify(hudWindowed),
    ms: null
  });
  const fsTrigger = await session.raw.findElement({ id: "pf-fs-trigger" });
  await session.raw.actions().click(fsTrigger).perform();
  await session.waitFor(function ready() {
    return !!document.fullscreenElement;
  }, 6000).catch(() => {});
  // The entry re-assert rides fullscreenchange; give the event a beat beyond
  // the element flip before reading the document fact.
  await sleep(250);
  const cutoutState = await session.eval(function probe() {
    const fe = document.fullscreenElement;
    const audit = window.__pfSafeArea ?? {};
    if (!fe) return { missing: true, error: audit.error ?? null };
    const rect = fe.getBoundingClientRect();
    const cs = getComputedStyle(fe);
    const meta = document.querySelector('meta[name="viewport"]');
    const envEl = document.getElementById("pf-env-probe");
    // The HUD half of the same story: the SDK container is the fullscreen
    // element here, and the `:fullscreen .pf-shell` re-seed matches the host
    // directly (a base declaration on the host shadows anything it would
    // inherit from the container). From there the tokens inherit into the
    // open shadow root where the toast and panel read them; read them and the
    // two floating surfaces' computed placement.
    const hudHost = document.querySelector(".pf-shell");
    const hudRoot = hudHost?.shadowRoot;
    const hudCs = hudHost ? getComputedStyle(hudHost) : null;
    const toast = hudRoot?.querySelector("pf-toast");
    const panel = hudRoot?.querySelector(".pf-panel");
    const tcs = toast ? getComputedStyle(toast) : null;
    const pcs = panel ? getComputedStyle(panel) : null;
    return {
      tag: fe.tagName.toLowerCase(),
      marked: fe.matches("[data-pf-shell]"),
      armMeta: audit.armMeta ?? null,
      meta: meta ? meta.getAttribute("content") : null,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
      marginTop: cs.marginTop,
      marginLeft: cs.marginLeft,
      paddingTop: cs.paddingTop,
      paddingLeft: cs.paddingLeft,
      maxWidth: cs.maxWidth,
      maxHeight: cs.maxHeight,
      insetVar: String(cs.getPropertyValue("--safe-area-inset-top")).trim(),
      envTop: envEl ? Number.parseFloat(getComputedStyle(envEl).paddingTop) || 0 : -1,
      hudTop: hudCs ? hudCs.getPropertyValue("--pf-safe-top").trim() : null,
      hudRight: hudCs ? hudCs.getPropertyValue("--pf-safe-right").trim() : null,
      hudBottom: hudCs ? hudCs.getPropertyValue("--pf-safe-bottom").trim() : null,
      hudLeft: hudCs ? hudCs.getPropertyValue("--pf-safe-left").trim() : null,
      toastTop: tcs ? tcs.top : null,
      toastLeft: tcs ? tcs.left : null,
      panelTop: pcs ? pcs.top : null,
      panelRight: pcs ? pcs.right : null,
      panelBottom: pcs ? pcs.bottom : null,
      panelLeft: pcs ? pcs.left : null,
      error: audit.error ?? null
    };
  });
  rows.push({
    name: "cutout edge-to-edge: fullscreen box reaches the display and entry re-asserts viewport-fit=cover",
    status: cutoutState && !cutoutState.missing && !cutoutState.error
      && cutoutState.marked
      && /viewport-fit\s*=\s*contain/i.test(cutoutState.armMeta ?? "")
      && /viewport-fit\s*=\s*cover/i.test(cutoutState.meta ?? "")
      && Math.abs(cutoutState.rect.x) < 1 && Math.abs(cutoutState.rect.y) < 1
      && Math.abs(cutoutState.rect.w - cutoutState.viewport.w) < 1.5
      && Math.abs(cutoutState.rect.h - cutoutState.viewport.h) < 1.5
      && cutoutState.marginTop === "0px" && cutoutState.marginLeft === "0px"
      && cutoutState.paddingTop === "0px" && cutoutState.paddingLeft === "0px"
      && cutoutState.maxWidth === "none" && cutoutState.maxHeight === "none"
      && cutoutState.insetVar === "0px" && cutoutState.envTop > 50 ? "pass" : "fail",
    note: JSON.stringify(cutoutState),
    ms: null
  });
  rows.push({
    name: "hud safe area: fullscreen HUD chrome insets by the display cutout (toast + panel)",
    status: cutoutState && !cutoutState.missing && !cutoutState.error
      && cutoutState.envTop > 50
      && cutoutState.hudTop === "96px" && cutoutState.hudRight === "24px"
      && cutoutState.hudBottom === "48px" && cutoutState.hudLeft === "88px"
      && cutoutState.toastTop === "108px"
      && Math.abs(Number.parseFloat(cutoutState.toastLeft) - (cutoutState.viewport.w / 2 + 32)) < 1.5
      && cutoutState.panelTop === "96px" && cutoutState.panelRight === "24px"
      && cutoutState.panelBottom === "48px" && cutoutState.panelLeft === "88px"
      ? "pass" : "fail",
    note: JSON.stringify(cutoutState),
    ms: null
  });
  await session.eval("return document.exitFullscreen ? document.exitFullscreen().then(() => true).catch(() => false) : false");
  await session.waitFor(function left() {
    return !document.fullscreenElement;
  }, 4000).catch(() => {});

  // Host-self leg: the re-seed's second selector arm (`.pf-shell:fullscreen`)
  // covers the shape where our own host is the fullscreen element instead of
  // an SDK ancestor. No shipped path requests that today, but the arm is in
  // the sheet, so it gets a witness instead of living as an assumption:
  // enter fullscreen on the host through the same trusted-click ceremony and
  // read the tokens the arm matched.
  await session.eval(function armSelf() {
    const trigger = document.createElement("button");
    trigger.id = "pf-fs-self-trigger";
    trigger.textContent = "fs-self";
    trigger.style.cssText = "position:fixed;left:0;top:30px;z-index:2147483647;width:48px;height:24px";
    trigger.addEventListener("click", () => {
      const host = document.querySelector(".pf-shell");
      if (!host) {
        window.__pfSafeArea.error = "no shell host";
        return;
      }
      host.requestFullscreen().catch((err) => {
        window.__pfSafeArea.error = String(err && err.message || err);
      });
    }, { once: true });
    document.body.appendChild(trigger);
  });
  const selfTrigger = await session.raw.findElement({ id: "pf-fs-self-trigger" });
  await session.raw.actions().click(selfTrigger).perform();
  await session.waitFor(function hostFullscreen() {
    const host = document.querySelector(".pf-shell");
    return !!host && document.fullscreenElement === host;
  }, 6000).catch(() => {});
  await sleep(250);
  const hudSelfArm = await session.eval(function selfProbe() {
    const fe = document.fullscreenElement;
    const host = document.querySelector(".pf-shell");
    if (!fe || !host || fe !== host) {
      return { missing: true, error: window.__pfSafeArea?.error ?? null };
    }
    const hudRoot = host.shadowRoot;
    const cs = getComputedStyle(host);
    const toast = hudRoot?.querySelector("pf-toast");
    const panel = hudRoot?.querySelector(".pf-panel");
    const tcs = toast ? getComputedStyle(toast) : null;
    const pcs = panel ? getComputedStyle(panel) : null;
    return {
      matched: fe.matches(".pf-shell"),
      top: cs.getPropertyValue("--pf-safe-top").trim(),
      right: cs.getPropertyValue("--pf-safe-right").trim(),
      bottom: cs.getPropertyValue("--pf-safe-bottom").trim(),
      left: cs.getPropertyValue("--pf-safe-left").trim(),
      toastTop: tcs ? tcs.top : null,
      toastLeft: tcs ? tcs.left : null,
      envTop: Number.parseFloat(getComputedStyle(document.getElementById("pf-env-probe")).paddingTop) || -1,
      error: window.__pfSafeArea?.error ?? null
    };
  });
  rows.push({
    name: "hud safe area: the host-self fullscreen arm re-seeds the tokens too",
    status: hudSelfArm && !hudSelfArm.missing && !hudSelfArm.error
      && hudSelfArm.matched && hudSelfArm.envTop > 50
      && hudSelfArm.top === "96px" && hudSelfArm.right === "24px"
      && hudSelfArm.bottom === "48px" && hudSelfArm.left === "88px"
      && hudSelfArm.toastTop === "108px"
      ? "pass" : "fail",
    note: JSON.stringify(hudSelfArm),
    ms: null
  });
  await session.eval("return document.exitFullscreen ? document.exitFullscreen().then(() => true).catch(() => false) : false");
  await session.waitFor(function leftSelf() {
    return !document.fullscreenElement;
  }, 4000).catch(() => {});
  await applySafeArea(zeroInsets);
  await session.eval(function restore() {
    document.getElementById("pf-hostile-cutout")?.remove();
    document.getElementById("pf-env-probe")?.remove();
    document.getElementById("pf-fs-trigger")?.remove();
    document.getElementById("pf-fs-self-trigger")?.remove();
    const meta = document.querySelector('meta[name="viewport"]');
    const mountMeta = window.__pfSafeArea?.mountMeta;
    if (meta && typeof mountMeta === "string") meta.setAttribute("content", mountMeta);
    delete window.__pfSafeArea;
  });
  // Restore leg: leaving fullscreen returns the HUD chrome to its base
  // offsets (the token bridge is the fullscreen block's, not a persisted
  // write), so a cutout never keeps padding the chrome once the shell is an
  // embedded region again.
  const hudRestored = await session.eval(function hudRestoredProbe() {
    const host = document.querySelector(".pf-shell");
    const root = host?.shadowRoot;
    if (!root) return { missing: true };
    const toast = root.querySelector("pf-toast");
    const panel = root.querySelector(".pf-panel");
    const cs = getComputedStyle(host);
    const tcs = toast ? getComputedStyle(toast) : null;
    const pcs = panel ? getComputedStyle(panel) : null;
    return {
      stillFullscreen: !!document.fullscreenElement,
      top: cs.getPropertyValue("--pf-safe-top").trim(),
      left: cs.getPropertyValue("--pf-safe-left").trim(),
      toastTop: tcs ? tcs.top : null,
      panelTop: pcs ? pcs.top : null,
      panelLeft: pcs ? pcs.left : null
    };
  });
  rows.push({
    name: "hud safe area: leaving fullscreen returns HUD chrome to its base offsets",
    status: hudRestored && !hudRestored.missing && !hudRestored.stillFullscreen
      && hudRestored.top === "0px" && hudRestored.left === "0px"
      && hudRestored.toastTop === "12px"
      && hudRestored.panelTop === "0px" && hudRestored.panelLeft === "0px"
      ? "pass" : "fail",
    note: JSON.stringify(hudRestored),
    ms: null
  });
  await session.normalizeWindowRect();

  // Hostile pre-define: a page that defines our shell-host tag before the
  // bundle evaluates (reachable only for managers/harness ceremonies - the
  // shipped document-start eval precedes every page script). The tag ladder
  // must walk to a free counter name (pf-shell-host-1) and boot must not
  // reach the NotSupportedError a taken name throws; the page's own element
  // must stay alien (no upgrade, no shadow, no pf-shell class).
  const hostile = await boot({
    pre: function main() {
      customElements.define("pf-shell-host", class extends HTMLElement {});
      const alien = document.createElement("pf-shell-host");
      document.body.appendChild(alien);
    }
  });
  const alienState = await session.eval(function main() {
    const host = document.querySelector(".pf-shell");
    const alien = document.querySelector("body > pf-shell-host");
    return {
      tag: host ? host.tagName.toLowerCase() : null,
      alien: alien
        ? { shadow: !!alien.shadowRoot, shellClass: alien.classList.contains("pf-shell") }
        : null
    };
  });
  rows.push({
    name: "hostile page pre-defines pf-shell-host - the tag ladder boots on a free name",
    status: hostile.shellHost && alienState.tag && alienState.tag !== "pf-shell-host" && alienState.tag.startsWith("pf-shell-host-") && alienState.alien && !alienState.alien.shadow && !alienState.alien.shellClass ? "pass" : "fail",
    note: JSON.stringify(alienState),
    ms: null
  });

  return rows;
}
