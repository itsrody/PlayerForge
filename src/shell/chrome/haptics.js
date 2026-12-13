/**
 * Haptic feedback for gesture latches, via Chromium's Vibration API
 * (`navigator.vibrate`). Chromium Android implements the Vibration API; desktop
 * Chromium and hosts without a vibrator no-op it. A short pulse is a confirm
 * tick, not a notification, so each gesture family gets a distinct small shape.
 *
 * Gates (all native/cheap reads):
 *   - the `gestures.haptics` user setting (off = silent everywhere);
 *   - `prefers-reduced-motion: reduce` (the same a11y posture as the CSS:
 *     users who silence motion also silence vibration);
 *   - feature detection (`navigator.vibrate`) — a missing API degrades to a
 *     no-op. A host that refuses the call returns false per the API contract
 *     instead of throwing, so the call carries no catch belt.
 *
 * The realm reads are lazy on purpose: the flaws gate imports every module in
 * a bare Node realm (no `matchMedia`), so a module-scope query would answer a
 * question about the harness rather than about the page. The MQL itself is
 * built once; its `.matches` is read per gesture because the OS setting can
 * flip live.
 */
import { getSetting, SETTING_KEYS } from "./config.js";

/** Distinct pulse shapes per gesture, in milliseconds (vibrate / pause / ...). */
const PATTERNS = Object.freeze({
  /** Speed-up hold engaged. */
  hold: 12,
  /** Scrub session latched. */
  scrub: [10, 24, 10],
  /** Pinch-fill engaged or released. */
  pinch: [8, 14, 8, 14, 8],
  /** Fullscreen double-tap committed (skip/toggle). */
  dbltap: [14, 40, 14],
  /** Swipe-down fullscreen exit committed. */
  swipe: [10, 30, 10]
});

let reducedMotionQuery;

function prefersReducedMotion() {
  reducedMotionQuery ??= matchMedia("(prefers-reduced-motion: reduce)");
  return reducedMotionQuery.matches;
}

/** Fire the haptic pulse for `type` when armed (setting, motion, activation). */
export function gestureHaptic(type) {
  if (typeof navigator?.vibrate !== "function") {
    return;
  }
  if (prefersReducedMotion() || !getSetting(SETTING_KEYS.haptics)) {
    return;
  }
  const pattern = PATTERNS[type];
  if (pattern == null) {
    return;
  }
  navigator.vibrate(pattern);
}
