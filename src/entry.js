import { Kernel, installMenuCommands, installFrameDiagnostics } from "./kernel/kernel.js";
import { DEBUG_HASH_TAG } from "./kernel/contract.js";
import { Shell } from "./shell/shell.js";
import { installContextBridge, requestFullscreenProvision } from "./shared/page.js";
import { installVideoProbe, MIN_VIDEO_WIDTH, MIN_VIDEO_HEIGHT } from "./kernel/discovery.js";
import { logger } from "./shared/runtime.js";
import { getConfigValue, setConfigValue, deleteConfigField } from "./shared/store.js";
import { initFullscreenGate } from "./shared/dom.js";

// The version lives in the banner and is read from the installed script at
// runtime via GM_info, so what the UI reports is always what the manager
// actually runs - never a stale build-time constant.

/**
 * Any match skips the document entirely (ad/track/captcha frames host no
 * players). Hostname-anchored on purpose: an ad domain may appear only in a
 * path or query on a legitimate video page (`/doubleclick-interview/`,
 * `?ref=taboola.com`), and substring-matching the whole href would silently
 * skip a real player. Suffix match covers subdomains; captcha widget frames
 * live on their own domains (hcaptcha.com, recaptcha.net), so dropping the
 * path-style `recaptcha` probe costs only a harmless script eval in the
 * occasional captcha iframe that hosts no video.
 */
const AD_HOST_SUFFIXES = [
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "adnxs.com",
  "taboola.com",
  "outbrain.com",
  "hcaptcha.com",
  "googletagmanager.com",
  "recaptcha.net",
  "facebook.net"
];
/** Prefix families: adservice.google and its subdomains. */
const AD_HOST_PREFIXES = ["adservice.google."];

/**
 * The compiled alternation twin: the suffix family as one end-anchored
 * alternation, the prefix family as one lead alternation — both derived
 * from the two source tables below and built once at module init, so the
 * scan rides the C++ RegExp engine instead of a 10-iteration JS walk
 * (24.5ns/host vs the loop's 90.5 on the delegation probe; at boot rate
 * the absolute saving is noise, the shape gain is the one-op site). The
 * end anchor is the loop's own equality/endsWith semantics: a
 * trailing-suffix trap like `doubleclick.net.evil.com` must not match,
 * and the probe draft's un-anchored form would have accepted it. Each
 * table entry rides `RegExp.escape` instead of a hand dot-escape: on
 * today's tables the two builds share every verdict (floor-probed
 * parity, 0 misses across both families and the legal/illegal
 * host-shape column), while the hand-escape is measure-untotal on
 * future table writes — a metachar entry silently drops under its
 * grammar reinterpretation and a `{2}`-shaped one throws a SyntaxError
 * at this construction, killing the realm's boot. `location.hostname` is
 * the URL record's serialized host - already lowercased and punycoded -
 * so no flag.
 */
const AD_HOST_RE = new RegExp(
  "(?:^|\\.)(" +
    AD_HOST_SUFFIXES.map((suffix) => RegExp.escape(suffix)).join("|") +
  ")$|^(?:" +
    AD_HOST_PREFIXES.map((prefix) => RegExp.escape(prefix)).join("|") +
  ")"
);

function isAdHost(hostname) {
  return AD_HOST_RE.test(hostname);
}

/**
 * Extract the hostname from a serialized origin string returned by
 * `location.ancestorOrigins`. Origins serialize as `scheme://host:port`
 * (or `"null"` for opaque origins). The ad-host vocabulary is all ASCII
 * and `ancestorOrigins` returns ASCII (IDN is punycode), so string
 * extraction is safe and avoids a `URL` object allocation on the bootstrap
 * path. `"null"` and empty entries abstain with `""` — no ad host spells it.
 */
function topHostFromOrigin(origin) {
  if (!origin || origin === "null") {
    return "";
  }
  const afterScheme = origin.includes("://")
    ? origin.slice(origin.indexOf("://") + 3)
    : origin;
  return afterScheme.split(/[/?#:]/)[0];
}

function shouldSkipUrl() {
  const href = location.href;
  if (href === "about:blank" || href.startsWith("data:")) {
    return true;
  }
  // `location.hostname` is the document URL's serialized host, already
  // lowercased and punycoded - the same value `new URL(href).hostname`
  // returned, read as one native property instead of a parse. The
  // about:blank/data: gate above stays because those documents have an
  // EMPTY hostname, which no ad table can claim.
  if (isAdHost(location.hostname)) {
    return true;
  }
  // The TOP document's host is the other half of the ban: an ad/captcha top
  // embeds its players cross-origin, and the frame must not boot under it.
  // `window.top.location` cannot answer that read - a cross-origin top
  // exposes the Location object but throws `SecurityError` on every member,
  // so a try/catch there failed open in exactly the shape the ban exists for
  // (floor-probed on Chromium 158: ~2.3us/read at 64k interleaved, and the
  // catch was the skip probe's only throw source). `ancestorOrigins` is the
  // engine's own precomputed ancestry - Chromium's DOMStringList on
  // Location, nearest-first with the TOP entry last - so the leg is one
  // native property read with no throw surface: ~0.45us in that same probe,
  // populated already at document-start (inline parser-start script, all
  // frame shapes byte-equal to the late read), and still naming the real
  // parent origin for an opaquely sandboxed (`sandbox="allow-scripts"`)
  // frame whose `self.origin` reads "null". Artifacts:
  // check/.tmp/entry-native-probe.mjs, entry-anchor-docstart.mjs,
  // entry-anchor-opaque.mjs (+ the sandbox-effectiveness control).
  // TOP only, not any ancestor: the skip is about whose page this is, and a
  // mid-frame's host is already answered by its own realm's own-host leg.
  // `topHostFromOrigin` extracts the hostname from the serialized origin with
  // string ops - no `URL` object allocation on the bootstrap path - and an
  // opaque "null" or empty entry extracts `""`, which no ad host spells,
  // so that leg abstains instead of refusing.
  const ancestors = location.ancestorOrigins;
  if (ancestors.length) {
    const topHost = topHostFromOrigin(ancestors[ancestors.length - 1]);
    if (isAdHost(topHost)) {
      return true;
    }
  }
  return false;
}

function bootstrap() {
  "use strict";

  if (shouldSkipUrl()) {
    return;
  }

  // Build the single fullscreen gate (src/shared/dom.js `fs`) off the
  // native fullscreenchange event. Runs before any shell exists so fs-gated
  // paths have a live boolean the moment they first query it.
  initFullscreenGate();

  // The shell stylesheet is warmed lazily at first shell construction
  // (shell.js #mountDom): the embedded sheet is adopted synchronously there,
  // and the @resource fetch is a background async upgrade - so first-video
  // dimming never waits on the network, and non-video / skipped pages never
  // pay for a pointless adopted-sheet mount or remote CSS fetch.

  // GM menu commands exist from script eval - not from first video
  // discovery. Registration used to live inside kernel.init(), so pages
  // without a supported player showed NO menu entries at all. The kernel
  // (which the reset commands resolve their shell host through) boots after
  // this call, so the commands read it through a resolver hook at click time.
  const menuKernelRef = { current: null };
  if (window.top === window) {
    installMenuCommands(() => menuKernelRef.current);
  }
  // The diagnostics responder is EVERY frame's (the command is top-frame
  // only, the echo answer is realm-wide - each script instance reports its
  // own document, which is the whole point of the surface). Same kernel
  // resolver as the menu commands: the dump reads identity through the
  // entry's reference at dump time, not at install.
  installFrameDiagnostics(() => menuKernelRef.current);
  // `home` is the adoption home the probe resolved (identity + presence
  // proven together at the candidate); the kernel boots adopted, skipping
  // its own seed walk and re-measures.
  const boot = (home) => {
    if (window.PlayerForge) {
      logger.warn("entry", "Kernel already initialized");
      return;
    }
    const kernel = new Kernel();
    menuKernelRef.current = kernel;
    // The shell layer's entry seam, inlined from its former register.js home:
    // the kernel (framework) never imports the shell - it only calls the
    // provider registered here at boot. Holding the Shell import down in the
    // entry (and out of the kernel) is what keeps the shell a separate layer
    // rather than something the framework constructs directly.
    kernel.registerShellProvider({
      create({ home, onDestroy }) {
        return new Shell({ home, onDestroy });
      }
    });
    kernel.init(home);

    // One subscription serves both duties: readiness log always, first-run
    // welcome toast only until the flag flips. The flag lives under the single
    // "meta" subtree of the configs doc. Installs from before that move carry
    // it as a flat "pf:first-run" field (the previous name) or a bare
    // "firstRun" field (the oldest) - absorb either once, then sweep it.
    // Absorb means PROMOTE before the sweep: the legacy field is the only
    // record of a pre-"meta" install having dismissed the hint, so deleting it
    // un-promoted would let the next boot re-derive the default (unseen) and
    // show the welcome a second time. Only the legacy `false` pays a write -
    // a fresh install keeps its zero-write boot and the hint path persists the
    // resolved state below.
    const storedFirstRun = getConfigValue("meta.firstRun", undefined);
    const seenBefore =
      storedFirstRun === undefined
        ? getConfigValue("pf:first-run", getConfigValue("firstRun", undefined) !== false)
        : storedFirstRun;
    if (storedFirstRun === undefined && !seenBefore) {
      setConfigValue("meta.firstRun", false);
    }
    let welcomePending = seenBefore;
    deleteConfigField("pf:first-run");
    deleteConfigField("firstRun");
    kernel.onShellCreated((shell) => {
      logger.log("entry", `Shell ready: ${shell.sdk.name}`);
      // Nested embeds can silently lose fullscreen (browsers require
      // allowfullscreen on every ancestor iframe). A shell in a
      // frame pushes a provisioning request up the chain so our SDK's own
      // fullscreen button - and PF's fs-gated gestures - can engage.
      if (window.top !== window) {
        requestFullscreenProvision();
      }
      if (!welcomePending) {
        return;
      }
      welcomePending = false;
      setConfigValue("meta.firstRun", false);
      const coarsePointer = matchMedia("(pointer: coarse)").matches;
      // One composed signal owns the hint's lifetime: the 1.2s cap and the
      // visitor's first interaction are its sources, so either one detaches
      // all three capture listeners - no clearTimeout plus manual
      // removeEventListener bookkeeping. Aborting the composed signal does
      // not cancel the cap's timer, so the cap listener still fires after a
      // dismissal and reads the dismiss signal itself for the verdict: the
      // native `aborted` flag IS the who-won record, so no second mutable one
      // is minted beside it.
      const hintCap = AbortSignal.timeout(1200);
      const hintDismiss = new AbortController();
      const hintSignal = AbortSignal.any([hintDismiss.signal, hintCap]);
      hintCap.addEventListener("abort", () => {
        if (hintDismiss.signal.aborted) {
          return;
        }
        if (shell && shell.container?.isConnected && !shell.panel?.isOpen) {
          shell.toastHint(
            "captions",
            coarsePointer
              ? "Swipe down to exit fullscreen"
              : "Press S for settings · Swipe down to exit fullscreen"
          );
        }
      }, { once: true });
      const cancelHint = () => hintDismiss.abort();
      document.addEventListener("pointerdown", cancelHint, { capture: true, once: true, signal: hintSignal });
      document.addEventListener("keydown", cancelHint, { capture: true, once: true, signal: hintSignal });
      document.addEventListener("wheel", cancelHint, { capture: true, passive: true, once: true, signal: hintSignal });
    });

    // Wrapping surface, not public surface: the sentinel lives inside the
    // manager's sandbox wrapper (Violentmonkey's makeGlobalWrapper routes
    // defineProperty onto the wrapper's private target), so a page - or
    // another script with its own wrapper - can neither read nor overlap
    // PlayerForge. The name still does the two honest jobs the wrapper
    // grants it: re-entry guard for this script's own boot path, and a
    // console-debug handle for the wrapper's context.
    const debugMode = location.hash.includes(DEBUG_HASH_TAG);
    Object.defineProperty(window, "PlayerForge", {
      value: Object.freeze(debugMode
        ? { kernel, version: GM_info.script.version }
        : { version: GM_info.script.version }),
      writable: false,
      configurable: false
    });

    logger.log(
      "entry",
      `Kernel booted (${window.top === window ? "top" : "frame"}) - ` +
        `${GM_info.scriptHandler} ${GM_info.version}, script ${GM_info.script.version}`
    );
  };

  // The frame bridge is best-effort plumbing: if it ever fails to install
  // (e.g. its iframe-registry observer cannot bind to the document yet), the
  // video probe must still run - a nested frame whose bridge died would
  // otherwise lose capture entirely, since probe install is order-gated on
  // the bridge returning.
  try {
    // The returned teardown is deliberately never consumed, the way the
    // kernel shell-ready handle is not: the bridge is page-lifetime plumbing
    // that must stay armed across kernel boots (and across bfcache restores,
    // where the kernel tears down but the frame is still alive), and a real
    // unload disposes the realm with it. Wiring it into a pagehide would
    // close the pipes on the persisted path this bridge is required to keep.
    installContextBridge();
  } catch (error) {
    logger.error("entry", "Frame bridge install failed", error);
  }
  const stopProbe = installVideoProbe({
    minWidth: MIN_VIDEO_WIDTH,
    minHeight: MIN_VIDEO_HEIGHT,
    onCandidate: boot
  });
  // The probe owns discovery until it boots the kernel (which detaches it). If
  // the document is torn down before any candidate appears, release its capture
  // listeners; a bfcache hide (persisted) keeps them so a player that appears
  // after restore is still caught - mirroring the kernel's pagehide handling.
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      stopProbe();
    }
  });
}

bootstrap();