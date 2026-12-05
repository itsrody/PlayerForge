import SHELL_CSS from "./styles.css";
import { logger } from "../../shared/runtime.js";
import { SHELL_MARKER } from "../../kernel/contract.js";
import { el } from "./ui.js";
import { gmGetResourceText } from "../../shared/store.js";

// Re-export the single contract-sourced marker so shell/forge keep importing
// it from here - one source of truth, no mirrored literal to drift.
export { SHELL_MARKER };

/**
 * One owner of the shell stylesheet lifecycle: the embedded sheet applied
 * synchronously at document-start, the @resource upgrade in the background
 * (replaceSync in place, propagating to every adopted reference), and its
 * adoption into the document. The loose variables it replaced are private
 * fields so "adopted once, upgraded monotonically" is one object's story;
 * warmStyles()/mountShell() stay plain-call façades.
 */
class ShellStyle {
  #sheet = null;
  #adopted = false;

  /** The live sheet - attached to every shadow root mountShell() creates. */
  get sheet() {
    return this.#sheet;
  }

  /** Apply now (synchronously available CSS), arm the @resource upgrade. */
  warm() {
    if (this.#sheet) {
      return this.#sheet;
    }
    this.#sheet = new CSSStyleSheet();
    this.#sheet.replaceSync(SHELL_CSS);
    if (!this.#adopted) {
      this.#adopted = true;
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.#sheet];
    }
    // Fire-and-forget: the upgrade body carries its own catches (the
    // resource-fetch belt and the malformed-CSS keep), so its promise can
    // never reject unhandled - there is no awaiting consumer (styles are
    // never awaited at boot; the shell resolves on DOM).
    this.#warmFromResource();
    return this.#sheet;
  }

  async #warmFromResource() {
    let css = null;
    try {
      css = await gmGetResourceText("pfStyle");
    } catch (err) {
      logger.error("mount", "Failed to load @resource stylesheet:", err);
    }
    // Parity guard: only ever swap in STRICTLY better CSS. An empty or
    // malformed resource must not clobber the working embedded sheet - the
    // upgrade is strictly-monotonic, so the shell can never go blank from a
    // pathological fetch. replaceSync throws on invalid CSS; catch it and
    // keep the last-good sheet rather than risk a blank UI. In production the
    // @resource text is byte-identical to the embedded sheet (same esbuild
    // minifier, same source), so skip the redundant replaceSync: re-parsing
    // 19 KB and restyling the document + every adopted shadow root right at
    // first-video dimming buys nothing. The blank test rides `/\S/`, not
    // `trim().length`: esbuild's CSS output ends in a newline, so trim()
    // copies all 19 KB just to answer a boolean, while `\s` and trim cover
    // the identical code-point set and the test short-circuits on character 0.
    if (css && css !== SHELL_CSS && /\S/.test(css)) {
      try {
        // Replace in place: adopted sheets everywhere see the upgrade.
        this.#sheet.replaceSync(css);
      } catch (err) {
        logger.error("mount", "Rejected malformed @resource stylesheet:", err);
      }
    }
  }
}

const style = new ShellStyle();

/**
 * Apply the shell stylesheet as early as possible - ideally from
 * document-start, the real timing Violentmonkey's MV3 registration gives
 * (chrome.userScripts.register with runAt: 'document_start') - so
 * first-video dimming never waits on a network round trip. The embedded
 * string is applied synchronously first (it is always available), then the
 * @resource text is fetched in the background and the SAME sheet is upgraded
 * in place via replaceSync, which propagates to every already-adopted
 * reference (document + shadow roots).
 * Synchronous; returns the live sheet immediately. Idempotent; safe to call
 * from bootstrap() and again from shells.
 */
export function warmStyles() {
  return style.warm();
}

/**
 * The shell host's attachment defense, owned by the platform's own custom
 * element lifecycle. Every connectivity transition of the host delivers a
 * callback - the floor probes proved the full matrix on both engines
 * (check/.tmp/shell-mount-probe.mjs on Firefox 160, and the Chromium 158
 * re-probe): eviction, container detach, container re-attach, connected
 * re-homing and same/cross-parent moveBefore moves all deliver d/c around
 * the move (a move's disconnect callback already reports the NEW parent),
 * so the steady state carries ZERO observers and zero churn wakes. The one
 * lifecycle-invisible shape - an eviction while the container itself is
 * detached (no connectivity transition, and the container's re-insertion
 * cannot recover a host that is no longer its child) - is covered by a
 * childList observer on the container armed ONLY inside that window, whose
 * immediate re-append into the detached container lets the container's own
 * re-insertion announce recovery through connectedCallback. No timers, no
 * surrender - the same indefinite-fight posture the hand-rolled watchdog
 * carried, one native machine instead of observation machinery around one.
 *
 * Built lazily: the isolated import smoke evaluates this module in Node,
 * where HTMLElement does not exist, and the class is only ever constructed
 * inside a page realm (the first shellHostTag() call).
 */
let ShellHostClass = null;

function shellHostClass() {
  if (ShellHostClass) {
    return ShellHostClass;
  }
  ShellHostClass = class PfShellHost extends HTMLElement {
    #container = null;
    #dead = false;
    #armed = null;

    /** mountShell hands the container over before the host is appended:
        connectedCallback reads it, so adoption must precede insertion. */
    adopt(container) {
      this.#container = container;
    }

    /** Shell destroy: latch dead BEFORE the removal so the lifecycle never
        fights the teardown, drop the armed watch, then remove. */
    dispose() {
      this.#dead = true;
      this.#armed?.disconnect();
      this.#armed = null;
      this.remove();
    }

    #reattach() {
      this.#container.appendChild(this);
      logger.log("mount", "Shell host re-attached by lifecycle");
    }

    connectedCallback() {
      // An alien-upgraded element (a page-authored node of our tag upgraded
      // by our define) carries no container: every callback is a no-op.
      if (this.#dead || !this.#container) {
        return;
      }
      if (this.parentElement === this.#container) {
        // Back in place (re-attach, or the recovery append landing). The
        // detached window is over: drop the armed watch.
        this.#armed?.disconnect();
        this.#armed = null;
      } else if (this.#container.isConnected) {
        // Delivered in an alien parent - the connected re-home shape fires
        // d,c around the move (floor-probed): go back now.
        this.#reattach();
      }
    }

    disconnectedCallback() {
      if (this.#dead || !this.#container) {
        return;
      }
      if (this.parentElement === this.#container && !this.isConnected) {
        // Still parented and disconnected: the CONTAINER subtree left the
        // document (the only shape with this signature - an evict+re-add in
        // one task lands here connected and needs nothing). Eviction inside
        // this detached window fires nothing on the host, so a container
        // childList observer is armed for exactly this window.
        if (!this.#armed) {
          const armed = new MutationObserver(() => {
            if (this.parentElement !== this.#container) {
              // Re-append into the (detached) container immediately: the
              // container's own re-insertion then announces recovery through
              // our connectedCallback, and the armed watch is dropped there.
              this.#container.appendChild(this);
            }
          });
          armed.observe(this.#container, { childList: true });
          this.#armed = armed;
        }
      } else if (this.parentElement !== this.#container && this.#container.isConnected) {
        // Parentless eviction (or a re-home whose d delivered after the
        // move): the container is live - go back now.
        this.#reattach();
      }
      // Parentless while the container is itself detached: the armed watch
      // (armed at the container's own detach) catches the container-side
      // removal and re-appends; nothing to do here.
    }
  };
  return ShellHostClass;
}

const SHELL_HOST_TAG = "pf-shell-host";
let shellHostResolved = null;

/**
 * The host tag. The primary name is defined once per realm (each frame's
 * script realm evaluates this module separately, one registry entry each).
 * A page that pre-defines the primary name must not reach a define throw at
 * boot (NotSupportedError - the hostile-define probe) and createElement must
 * never yield an unregistered element, so a taken name walks counter names
 * until a free one is defined and cached for the realm. At document-start
 * the page has run no script yet, so the primary name is the shipped path;
 * the walk exists for managers and harness ceremonies that inject later.
 */
function shellHostTag() {
  if (shellHostResolved) {
    return shellHostResolved;
  }
  if (!customElements.get(SHELL_HOST_TAG)) {
    customElements.define(SHELL_HOST_TAG, shellHostClass());
    shellHostResolved = SHELL_HOST_TAG;
    return shellHostResolved;
  }
  for (let i = 1; ; i++) {
    const name = `${SHELL_HOST_TAG}-${i}`;
    if (!customElements.get(name)) {
      customElements.define(name, shellHostClass());
      shellHostResolved = name;
      return name;
    }
  }
}

/**
 * Mount the shell DOM inside the player container as a parasite:
 * host > #shadow-root > hud layer > cue layer, appended LAST so no SDK
 * child ever changes index. Rendering dominance comes from the host's
 * z-index, not tree order. The open shadow root encapsulates all PF UI
 * for style isolation from host-page CSS. The host is a custom element
 * (see PfShellHost): its own attachment lifecycle is the defense, so the
 * caller no longer installs any watchdog machinery.
 */
export function mountShell(container) {
  if (!container) {
    logger.error("mount", "mountShell: no container");
    return null;
  }
  const host = el(shellHostTag(), { class: "pf-shell", tabindex: "-1" });
  host.adopt(container);
  container.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });
  if (style.sheet) {
    shadow.adoptedStyleSheets = [style.sheet];
  }

  const hudLayer = el("div", { class: "pf-hud-layer" }, shadow);
  const cueLayer = el("div", { class: "pf-cue-layer", "aria-hidden": "true" }, hudLayer);

  logger.log("mount", `Shell DOM built inside ${container.tagName}#${container.id || container.className}`);

  return {
    host,
    hudLayer,
    cueLayer
  };
}

/**
 * Edge-to-edge fullscreen bypass for the SDK's iframe document.
 *
 * Chromium's Android DisplayCutoutController sets the window's
 * `layoutInDisplayCutoutMode` from the viewport-fit value of the ACTIVE
 * (fullscreen) frame - and when PlayerForge fullscreens a div, the active
 * frame is THIS iframe's document, not the top page. So the top page's
 * `viewport-fit=cover` meta alone is NOT enough: the iframe's own document
 * must also report `viewport-fit=cover`, otherwise Chromium applies the
 * default cutout mode and letterboxes the fullscreen iframe around the
 * notch - the exact "bars" PlayerForge is asked to remove.
 *
 * This injects / merges `viewport-fit=cover` into the SDK document's existing
 * viewport meta (or adds one) in the <head>, so the fullscreen frame reports
 * cover and Chromium draws it behind the display cutout. Idempotent; never
 * clobbers the other viewport keys (e.g. user-scalable, maximum-scale).
 *
 * The shell calls it at mount and again on every fullscreen entry: Chromium
 * resolves the cutout mode when the frame goes fullscreen, and the meta can
 * change underneath a long-lived page (an SDK or host re-render rewriting
 * the head). Both calls write the same document fact, so the assertion is
 * safe to repeat.
 */

/** Ensure the document's viewport meta includes viewport-fit=cover. */
export function ensureViewportFitCover(doc = document) {
  const head = doc.head || doc.getElementsByTagName("head")[0] || doc.documentElement;
  const meta = head.querySelector('meta[name="viewport"]');
  if (meta) {
    const content = meta.getAttribute("content") || "";
    if (/viewport-fit\s*=/i.test(content)) {
      // Override whatever fit the SDK/embed set: only "cover" opts IN to edge-
      // to-edge drawing under the cutout, so forcing it is precisely the point
      // (the user can disable the whole feature, not the fit keyword).
      const merged = content.replace(/viewport-fit\s*=\s*[^;,\s]+/i, "viewport-fit=cover");
      if (merged !== content) {
        meta.setAttribute("content", merged);
      }
    } else {
      meta.setAttribute("content", `${content.replace(/\s*,\s*$/, "")},viewport-fit=cover`);
    }
  } else {
    const created = doc.createElement("meta");
    created.setAttribute("name", "viewport");
    created.setAttribute("content", "width=device-width, initial-scale=1, viewport-fit=cover");
    head.appendChild(created);
  }
}
