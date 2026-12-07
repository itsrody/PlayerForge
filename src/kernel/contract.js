/**
 * The framework/shell contract: every cross-cutting constant and interface the
 * kernel (the framework) and the shell (the app that plugs into it) agree on.
 *
 * The kernel DEFINES these; the shell IMPORTS them (a legal downward edge), so
 * neither side reaches into the other's internals. Keeping them in one module
 * also means the two layers can never drift on the strings/values they share.
 *
 * Owned here:
 *   - SHELL_MARKER       - the DOM attribute both layers use to recognize
 *                          video/container/host the shell manages.
 *   - GESTURES           - the gesture-family vocabulary: the single source
 *                          every layer derives from. Each family id maps to its
 *                          semantic event, its configs-doc setting gate, and its
 *                          settings-panel label - so input bindings, the
 *                          settings schema, the haptic gate, and the pointer-intent
 *                          list all reference one key instead of
 *                          re-spelling the strings.
 *   - GESTURE_ACTIONS    - the one-shot action handles the framework may emit
 *                          onto a shell host (the GM reset commands included).
 *   - GESTURE_EVENTS     - the semantic event contract: the shell dispatches
 *                          these onto its host; the framework may emit the
 *                          panel one to toggle a shell's panel from outside
 *                          the input stack (GM menu).
 *   - DEBUG_LOGS_KEY     - the configs-doc field behind the debug-log toggle
 *                          (kernel init + GM menu).
 *   - FRAMEWORK_TUNING   - calibration constants that belong to the framework
 *                          (not shell UI), e.g. the removal grace window.
 */
export const SHELL_MARKER = "data-pf-shell";

export const DEBUG_LOGS_KEY = "debug.logs";

/** The hash tag that flips debug mode for one page load (never persisted).
 *  An explicit menu "Off" wins over it. */
export const DEBUG_HASH_TAG = "pf-debug";

/**
 * The gesture families: ONE hand-written entry per family - the id (the key)
 * and its settings-panel label (the value). Everything machine-facing is
 * formula-derived below, so a new family is a one-line addition: its semantic
 * event becomes `pf:gesture-<id>` and its configs gate becomes `gestures.<id>`.
 */
const GESTURE_LABELS = Object.freeze({
  hold: "Speed Up Hold",
  scrub: "Scrub Seeking",
  swipe: "Swiping",
  dbltap: "Double-tap Skip",
  pinch: "Pinch to Fill"
});

/** Gesture-family ids in registry-declaration order (the canonical vocabulary). */
export const GESTURE_IDS = Object.freeze(Object.keys(GESTURE_LABELS));

export const GESTURES = Object.freeze(Object.fromEntries(
  GESTURE_IDS.map((id) => [id, {
    event: `pf:gesture-${id}`,
    setting: `gestures.${id}`,
    label: GESTURE_LABELS[id]
  }])
));

/** One-shot action event handles: no settings gate of their own, each derived
 *  `pf:gesture-<kebab(handle)>` like the family events (scrubEnd -> -scrub-end). */
const GESTURE_ACTION_IDS = Object.freeze([
  "release", "scrubEnd", "swipeStart", "skip", "volume", "mute", "pip", "panel",
  "subSync", "syncReset", "filterReset"
]);

/** The handles themselves, derived from the one id list: a framework caller
 *  names a handle instead of re-spelling a string the event table owns. */
export const GESTURE_ACTIONS = Object.freeze(Object.fromEntries(
  GESTURE_ACTION_IDS.map((id) => [id, id])
));

const kebab = (id) => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * Semantic CustomEvents the shell honors on its host (inputs + panel). The
 * family events derive from GESTURES; the one-shot actions derive from the
 * formula. The framework may emit the panel one to toggle a shell's panel from
 * outside the input stack (GM menu).
 */
export const GESTURE_EVENTS = Object.freeze(Object.fromEntries([
  ...GESTURE_ACTION_IDS.map((handle) => [handle, `pf:gesture-${kebab(handle)}`]),
  ...GESTURE_IDS.map((id) => [id, GESTURES[id].event])
]));

/** Framework-owned calibration (the removal-watch grace delay). */
export const FRAMEWORK_TUNING = {
  removalGraceMs: 500
};

/**
 * The adoption identity, the kernel→shell watcher protocol: ONE record per
 * adoption, resolved once at discovery and handed unchanged through every
 * seam that speaks the boot identity - the provider (Shell), the removal
 * watch (its anchored roots derive from video and the SDK descriptor's
 * container/hops), and the destroy-readopt compare (the container fact: a
 * re-wrap resolves a NEW record and the old one stays the boot identity it
 * was - identity is a shell-lifetime fact, read-only for every holder). Each
 * of these seams previously re-invented the identity as hand-spelled objects;
 * the record is the one spelling.
 *
 * The record carries the subject video plus the ONE SDK descriptor the
 * resolution produced - name against logs and error prose, the resolved
 * shell-host container the destroy-readopt compare read, the anchor hop
 * count the removal watch's depth input consumed. Read-only by derivation:
 * the two fields are the whole state, every identity mutation answer throws
 * in strict mode, and the descriptor's facts are read through their own
 * holders (one fact, one holder - no alias getter spelling the same fact
 * a second time). The single-vocabulary direction: consumers speak
 * `video` + `sdk.<fact>` - one naming line for every identity read.
 */
export class AdoptionHome {
  #video;
  #sdk;

  constructor({ video, sdk }) {
    this.#video = video;
    this.#sdk = sdk;
  }

  /** The adoption's subject <video>; the removal watch's anchor walk and
   *  the shell's media facet derive from it. */
  get video() {
    return this.#video;
  }

  /** The SDK descriptor (name/container/hops): every SDK fact - the name in
   *  logs and error prose, the resolved shell-host container (the identity
   *  fact the destroy-readopt compare reads), the anchor hop count (the
   *  removal watch's depth input) - reads through here as the one holder. */
  get sdk() {
    return this.#sdk;
  }
}
