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
 *   - feature detection (`navigator.vibrate`) — missing API or a host that
 *     refuses the call degrades to a no-op. Never throws.
 */
import { getSetting } from "./config.js";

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

/** Reduced-motion is static per session; gate vibration the same way as CSS. */
const reducedMotion =
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const canVibrate =
  typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

/** Fire the haptic pulse for `type` when armed (setting, motion, activation). */
export function gestureHaptic(type) {
  if (!canVibrate || reducedMotion || !getSetting("gestures.haptics")) {
    return;
  }
  const pattern = PATTERNS[type];
  if (pattern == null) {
    return;
  }
  try {
    navigator.vibrate(pattern);
  } catch {}

}
