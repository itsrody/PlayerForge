/**
 * The PlayerForge subtitles feature, main-thread side: the track renderer
 * (ForgeTrack) and the shell panel section that drives it (SubtitlesSection)
 * - the feature layers over the parse engine and the ingest facade, in
 * dependency order.
 *
 * Parsing itself is forgevtt.js. Its async variant IS the ingest arm: the
 * 50ms block budget hands the thread back through scheduler.yield, so even a
 * multi-megabyte track drains without blocking video playback or paint. The
 * once-ridden dedicated Worker offloader retired with this batch's row cache:
 * its 512KiB floor gate fired virtually never (real .srt/.vtt files are tens
 * of KB, and sync offsets + the parse memo make the rest of the repo
 * reparse-free), its own check row could not produce a spawn in the real
 * bundle, and its in-band fallback rendered byte-identical cues - the
 * cooperative yield loop is the same work, proven and natively scoped. The
 * native `<track>` parse stays ledger-rejected on ingest ownership (xhr
 * bypass + host custody), so there is no third arm.
 */
import { parseSubtitlesAsync, srtToVtt, ensureVttHeader } from "./forgevtt.js";
import { logger, Scope, debounce, Fan } from "../../shared/runtime.js";
import { DOMManager } from "../../shared/dom.js";
import { getConfigValue, setConfigValue, gmRequestText } from "../../shared/store.js";
import { TUNING, clamp, fmtPercent, fmtEm, fmtPercentOrOff, signedSeconds } from "../../shared/core.js";
import { GESTURE_EVENTS } from "../../kernel/contract.js";
import { SETTING_KEYS } from "../chrome/config.js";
import { el } from "../chrome/ui.js";

/* - Track renderer - */
/* Tuning rides the shared TUNING table (forge-style aliases); the local
 * literals it replaced lived only beside their renderer. */
const STACK_OVERLAP_EM = TUNING.subtitles.cueStackOverlapEm;
/**
 * Presentation lag the two timeline sources may report apart: the rVFC
 * crank samples the presented frame's mediaTime (picture timeline), while
 * the event riders (seeked, resize, load) sample currentTime (the playback
 * position model). At steady state the two sit within one frame duration;
 * stalls may stretch the gap. Below this floor a "backward" sample is
 * cross-source jitter, not a rewind - resetting the dead floor for it
 * would re-open a walk the next presented frame re-answers anyway.
 */
const PRESENT_LAG_EPSILON = 0.25;
const MAX_SLOTS = TUNING.subtitles.cueSlots;

/** Px writer for picture-anchored values: one decimal, no float exhaust. */
function fmtPx(value) {
  return Math.round(value * 100) / 100;
}

/* - Parse memo - */
/**
 * The content-hash parse memo as one class (the DomainKeyCache shape): the
 * Map, the cap, and the FIFO eviction walk are private members of the
 * instance, so the remember/evict steps ride one object instead of being
 * replayed inline in every memo consumer. `memoizedParse()` stays the thin
 * consumer function the load path calls.
 */
class ParseMemo {
  /** Parsed-track cap (by track count): one cue array is small (strings only),
   *  eight covers a session of thumb-loading without any eviction math. */
  #limit = 8;
  /** contentHash -> parsed cues, so a reload of the same subtitle text (panel
   *  re-open, URL subs again after boot) skips the parse entirely. */
  #cues = new Map();

  /** FNV-1a over the normalized text - collision risk is far below the
   *  wrong-cue-set threshold for subtitle-sized inputs, and the hash is one
   *  pass (no crypto latency) on the ingest path. */
  #hash(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash;
  }

  /**
   * Parse with a content-hash memo: identical normalized text resolves to the
   * cached cue array (the same plain objects the sampler schedules; the load
   * path's build pass copies entries into its own shifted list, so the
   * cached array stays immutable).
   */
  load(text) {
    const hash = this.#hash(text);
    const hit = this.#cues.get(hash);
    if (hit) {
      return Promise.resolve(hit);
    }
    return parseSubtitlesAsync(text, 0).then((cues) => {
      if (cues.length) {
        if (this.#cues.size >= this.#limit) {
          this.#cues.delete(this.#cues.keys().next().value);
        }
        this.#cues.set(hash, cues);
      }
      return cues;
    });
  }
}

const parseMemo = new ParseMemo();

/** Parse with a content-hash memo: identical normalized text resolves to the
 *  cached cue array (see ParseMemo). */
function memoizedParse(text) {
  return parseMemo.load(text);
}

/**
 * Shift a base cue time by a sync offset, clamped at t=0. Negative or
 * past-the-origin times collapse to 0, so a cue wholly before t=0 becomes a
 * zero-length cue at 0 (never active) instead of being dropped.
 */
function shiftTime(time, offset) {
  const shifted = time + offset;
  return shifted < 0 ? 0 : shifted;
}

/**
 * Subtitle track with a custom DOM surface and OUR OWN cue scheduling: no
 * native TextTrack exists anywhere along this path - the file never enters
 * the video element's track list - so a hostile host can never list, restyle,
 * or mode-flip the captions (its CC menu stays clean, `::cue` css cannot
 * reach them, and a site that disables foreign text tracks mid-play cannot
 * kill ours). The floor makes the law cheap to keep honestly: the native
 * realtime cue-observer surface (`oncuechange` — absent from
 * TextTrack.prototype on the Firefox 159 floor, probed; present on the
 * Chromium 158 floor and on Firefox 161, probed both) has nothing
 * to observe here because no TextTrack of ours ever enters the video's
 * list, and the
 * check's custody row pins the empty track list beside a visible slot. Parsing is forgevtt (below); a
 * TrackListRenderer owns scheduling after that: the presented-frame crank
 * (requestVideoFrameCallback, floor-real Chromium 83) samples the callback's
 * mediaTime - the timeline position of the frame that just painted, so the
 * active set is answered by the frame the eye can see; no callback fires
 * without a presentation, so an idle video costs zero, and a paused seek
 * carries its own event rider. The walk derives the active set from a
 * sorted-start list with an amortized dead floor (ends are not sorted, so
 * the floor only advances while head-adjacent entries are dead; a backward
 * seek resets it, one-off O(n)). The active set is the W3C relation,
 * start <= t < end; the visual output (pooled slots, custom properties,
 * per-cue stacking) is unchanged.
 *
 * Cue positions are PICTURE-anchored, not layer-relative: the Universal
 * rect is the shell's one fill-box identity (ReferenceBox, see dom.js - the
 * same box scrub gain, edge zones and the fill transform read), and the
 * displayed video picture inside it derives from the video's own box +
 * intrinsic aspect + object-fit (the audited computeCoverScale relation,
 * owned by pinch-to-fill, read the other way: a fill-mode transform makes
 * the picture BE the ReferenceBox rect, a containing video letterboxes
 * inside it). Percent cue fields then mean what W3C cue positioning means -
 * a fraction of the PAINTED picture - which the layer-relative resolution
 * got wrong on stages whose video doesn't span them (object-fit letterbox,
 * pillarbox, a container carrying a control bar), and wrong relative to the
 * fill transform on every stage. Slots stay positioned in the cue layer's
 * own coordinate space - the full display box, since the layer carries no
 * env() inset: the cutout is handled at the frame (viewport-fit=cover on the
 * SDK document plus the fullscreen box normalization), so shrinking the layer
 * would shrink the picture-mapped space - and the picture rect is expressed in
 * that space per render. Unreadable geometry (zero rects) leaves the
 * layer-relative resolution standing - the @property initial-values and prior
 * slot values answer.
 *
 * Stage-change re-anchoring rides the ReferenceBox's change ticks (its
 * owned invalidation sources: container RO, fs flip, orientation,
 * scroll); no duplicate fs/RO/orientation/scroll of ours. Video-relative marks -
 * the video's own box moving inside an unmoved stage, and its intrinsic
 * size changing - are this class's own RO + the media element's resize
 * event, both signal-scoped. The derive is cached across those ticks: an
 * invalidation marks it dirty and the next render reads once; steady
 * presented frames reuse the last answer without two GBCRs and a
 * getComputedStyle per cue render. A WAAPI transform in flight has no
 * inline-style signal while the compositor owns the rendered box, so the
 * owner's `will-change: transform` latch keeps the cache live per render and
 * the release edge forces one final static derive.
 */
export class ForgeTrack {
  #cueLayer;
  #cueLayerStyle;
  #video;
  #reference;
  #slots = [];
  /** DOM lifecycle manager: cue slot elements auto-removed on destroy. */
  #dom = new DOMManager();
  /** Fixed, shape-stable scratch per slot (pooled, never reallocated on
   *  render); #lastActive mirrors which slots currently hold a live cue so a
   *  `null` entry never needs to be stored. Same discipline as the forge's
   *  pooled scrub payload: mutate in place, read immediately. */
  #lastRender = [];
  #lastActive = [];
  /** Zero-offset cue base the render list was built from; drives setOffset. */
  #baseCues = null;
  /** Offset already applied to the render list (setOffset no-ops on a
   *  repeat). */
  #offset = 0;
  /** The SHIFTED cue list this sampler schedules, sorted by start (ties by
   *  end). Plain objects - the same shape parseSubtitlesAsync yields, with the
   *  offset baked - so no native cue type ever appears on this path. */
  #cues = null;
  /** First list index whose entries may still activate; entries before it
   *  are dead (end <= t) and re-tested only after a backward seek. */
  #floor = 0;
  /** Last sampled time; a sample at the same time reuses the walked answer. */
  #lastTime = -1;
  /** The active cue set in list order (start ascending), pooled: mutated in
   *  place per sample, read immediately by the slot diff - no per-frame
   *  allocation on the hot path. */
  #activePool = [];
  /** Pending rVFC frame handle; 0 disarmed. The crank stops with the
   *  element: a paused/static video stops presenting frames, so the sampler
   *  receives no callbacks and idles with it - re-arming per callback is
   *  free while no frame presents. */
  #rafId = 0;
  /** Global placement overrides from the panel's V/H steppers (0-100), or
   *  null to keep each cue's own line/position (default until the user moves
   *  a stepper). Applied per render, so a change re-lays active slots. */
  #lineOverride = null;
  #positionOverride = null;
  /** Last APPLIED picture in layer coordinates. A sequence bump (only when
   *  the rect actually changes, null included) is what the per-slot dirty
   *  checks test, so a still picture stays allocation-free on the steady
   *  path. `#pictureCache` holds the last DERIVE, with `#pictureCached`
   *  distinguishing a cached null from "never derived"; invalidation flips
   *  only the dirty flag, so a geometry tick re-reads once and steady frames
   *  reuse the answer. */
  #picture = null;
  #pictureSeq = 0;
  #pictureCache = null;
  #pictureCached = false;
  #pictureDirty = true;
  /** Inline shape reads are cheap and cover what the observer set cannot:
   *  a host or the shell's fill ease changing object-fit/transform. The
   *  `will-change` latch is the in-flight compositor signal, and its release
   *  edge buys one final static derive after the animation commits. */
  #liveTransform = false;
  #lastTransform = "";
  #lastObjectFit = "";
  /** Computed `objectFit` read via getComputedStyle - cached across
   *  invalidation cycles. Scroll, fullscreen flips, orientation and
   *  ResizeObserver ticks never change computed object-fit, so re-reading it
   *  on every scroll-driven derive is pure layout waste. Invalidated only
   *  when the inline object-fit style changes (#currentPicture) or on first
   *  derive. */
  #computedObjectFit = null;
  #computedObjectFitValid = false;
  /** rAF handle for deferring ReferenceBox-driven derives. Scroll events can
   *  fire at display rate during momentum scroll; coalescing them to one
   *  derive per frame avoids layout thrashing on the geometry read path.
   *  Cancelled on dispose. */
  #pictureInvalidateId = 0;
  /** The crank handle shape bound at construction so destroy cancels one
   *  pending frame deterministically. The callback receives the presented
   *  frame's metadata: mediaTime IS the timeline the cue relation means. */
  #onFrame = null;
  /** Whether the player is currently on screen. Defaults true so the time
   *  before the first observation lands renders unconditionally; the
   *  observer only ever suppresses off-screen churn and re-renders on
   *  re-entry. */
  #onScreen = true;
  /** Disposal flag; rAF cancellation is manual (the pending frame id is not
   *  signal-shaped). */
  #scope = new Scope();

  constructor(video, cueLayer, reference = null) {
    this.#cueLayer = cueLayer;
    this.#cueLayerStyle = cueLayer?.style;
    this.#video = video;
    this.#reference = reference;
    // Preallocate the pooled per-slot scratch now so sampler renders (the
    // hot subtitle path) stay completely allocation-free.
    for (let i = 0; i < MAX_SLOTS; i++) {
      this.#lastRender[i] = { text: null, top: null, left: null, x: null, maxW: null, prevLine: NaN, prevPosition: NaN, prevPictureSeq: -1 };
      this.#lastActive[i] = false;
    }
    // Pre-allocate all cue slot elements upfront for zero first-show latency.
    // Slots are hidden by default and toggled visible by #render().
    // DOMManager tracks them for automatic removal on destroy.
    // The trio's third pool (toast pill, history cards, cue slots) but
    // pool-by-construction rather than a DomPool consumer: MAX_SLOTS is
    // compile-time bound, slots never return to an available set - they
    // toggle through the #lastActive diff - so acquire/release would fit
    // nothing here and grow-on-demand is dead capacity.
    if (cueLayer) {
      for (let i = 0; i < MAX_SLOTS; i++) {
        this.#slots[i] = this.#dom.createElement("div", { class: "pf-cue", role: "caption" }, cueLayer);
      }
    }
    // Deferred crank wiring: pending frame handle bound at construction so
    // #armLoop can re-arm strictly and destroy cancels one id.
    const observer = new IntersectionObserver(([entry]) => {
      if (this.#scope.disposed) {
        return;
      }
      const was = this.#onScreen;
      this.#onScreen = entry.isIntersecting;
      if (this.#onScreen && !was) {
        this.#schedule();
      }
    });
    observer.observe(video);
    this.#scope.defer(() => observer.disconnect());
    // The fill box's change tick re-renders here (the re-anchor on fs flips,
    // stage resizes, orientation); the pool owner keeps the arming. A
    // stage-still video-relative move is ours: the video box itself (SDK
    // resizing the element inside a constant container) and its intrinsic
    // size (the media element's own resize signal + the first metadata
    // moment the picture math can finally see an aspect).
    // ReferenceBox ticks (scroll, fullscreen flip, orientation, ResizeObserver)
    // can fire at display rate during momentum scroll. Deferring the derive to
    // the next frame coalesces scroll storms into one geometry read per frame
    // instead of one per scroll event. During playback the rVFC crank already
    // calls #schedule() per presented frame; during pause this rAF is the only
    // path, so a scroll storm still derives at most once per frame. Cancelled
    // on dispose via #scope.
    reference?.subscribe(() => {
      this.#pictureDirty = true;
      if (!this.#pictureInvalidateId && !this.#scope.disposed) {
        this.#pictureInvalidateId = requestAnimationFrame(() => {
          this.#pictureInvalidateId = 0;
          this.#schedule();
        });
      }
    }, { signal: this.#scope.signal });
    const videoRo = new ResizeObserver(() => {
      this.#pictureDirty = true;
      this.#schedule();
    });
    videoRo.observe(video);
    this.#scope.defer(() => videoRo.disconnect());
    // Cancel any deferred picture derivation so the callback never runs
    // against a torn-down shell. #schedule() itself guards on #scope.disposed
    // as a belt, but cancelling the rAF avoids the call entirely.
    this.#scope.defer(() => {
      if (this.#pictureInvalidateId) {
        cancelAnimationFrame(this.#pictureInvalidateId);
        this.#pictureInvalidateId = 0;
      }
    });
    video.addEventListener("resize", () => {
      this.#pictureDirty = true;
      this.#schedule();
    }, { signal: this.#scope.signal, passive: true });
    video.addEventListener("loadedmetadata", () => {
      this.#pictureDirty = true;
      this.#schedule();
    }, { signal: this.#scope.signal });
    // The paused-seek cliff: whether a paused engine re-presents on seek is
    // unowned platform behavior - the presented-frame crank cannot promise
    // the cue refresh there. This event rider closes it both ways: fires on
    // every seek (the rider walk re-bases the floor via #schedule's own
    // backward reset at the new currentTime), while the playing cadence
    // stays the presented frames' alone.
    video.addEventListener("seeked", () => this.#schedule(), { signal: this.#scope.signal });
    // The crank: a stable bound field so the pending frame holds the
    // instance and destroy cancels one id. The callback's metadata carries
    // mediaTime - the presented frame's position on the media timeline.
    this.#onFrame = (metadata) => this.#tick(metadata);
  }

  /**
   * Replace all cues. Accepts plain cue objects from forgevtt; `offset` is
   * baked into the render list at build time (see the class docstring). The
   * unshifted list is remembered as the zero-offset base so later sync
   * nudges can rebuild instead of re-parsing (see setOffset).
   */
  load(cues, offset = 0) {
    if (this.#scope.disposed) {
      return;
    }
    this.#baseCues = cues;
    this.#offset = offset;
    this.#applyBase(offset);
  }

  /**
   * Rebuild the shifted cue list from the zero-offset base. Sort by start
   * (ties by end - sort stability is spec-mandated so this holds on every
   * engine): the walk's early exit reads list starts, and
   * the stack order follows - the active set collects in list order, so an
   * earlier-start overlap takes the lower slot, the deterministic shape the
   * native insertion order approximated in practice.
   */
  #applyBase(offset) {
    const base = this.#baseCues;
    const out = new Array(base.length);
    for (let i = 0; i < base.length; i++) {
      const src = base[i];
      out[i] = {
        start: shiftTime(src.start, offset),
        end: shiftTime(src.end, offset),
        text: src.text,
        line: src.line,
        position: src.position,
        align: src.align
      };
    }
    out.sort((a, b) => a.start - b.start || a.end - b.end);
    this.#cues = out;
    this.#floor = 0;
    this.#lastTime = -1;
    // An immediate sample re-answers the active set the frame the list
    // exists, before the next crank - the load-path mirror of the boundary
    // timing the native engine once provided.
    this.#schedule();
    this.#armLoop();
  }

  /**
   * Rebuild the shifted list under a new sync offset. The whole rebuild
   * replaces the native track's in-place startTime/endTime walk: no cue
   * object survives the old list, so the order question the old setOffset
   * carried (a large negative shift can cross starts, and the native engine
   * re-sorted list by index) cannot even arise - the fresh sort re-answers
   * it. The steppers debounce commits (150ms), so O(n log n) per commit
   * rides at most ~7 rebuilds a second over at most a few thousand cues.
   */
  setOffset(offset) {
    if (this.#scope.disposed || offset === this.#offset || !this.#baseCues) {
      return;
    }
    this.#offset = offset;
    this.#applyBase(offset);
  }

  /**
   * One frame of scheduling: sample the media clock, advance the dead floor,
   * collect the active set, hand the pooled list to the slot diff. The
   * active relation is the W3C one, start <= t < end - end EXCLUSIVE, so a
   * cue ends the frame its end time passes, and two cues sharing a boundary
   * swap inside one sample instead of coexisting.
   */
  #schedule(t = (this.#video?.currentTime ?? -1)) {
    if (this.#scope.disposed || !this.#cueLayer || !this.#onScreen || !this.#cues) {
      return;
    }
    const cues = this.#cues;
    if (t < this.#lastTime - PRESENT_LAG_EPSILON) {
      // Backward time jump (a seek, a media re-adopt, a ratechange-driven
      // restore): the dead floor re-opens from the list head - one-off O(n),
      // amortized to nothing on the forward cadence the plan rides. The
      // epsilon floor keeps cross-source presentation jitter (mediaTime
      // vs currentTime differing by one frame after an event rider) from
      // re-opening a walk the next presented frame answers.
      this.#floor = 0;
    }
    this.#lastTime = t;
    let floor = this.#floor;
    // Dead-floor advance: ends are not sorted, so an entry with a later end
    // may sit before an already-dead one; the floor only advances while the
    // head-adjacent entry is actually behind the clock, and a previously
    // passed entry is never revisited unless the jump above reset the floor.
    while (floor < cues.length && cues[floor].end <= t) {
      floor++;
    }
    this.#floor = floor;
    let count = 0;
    const pool = this.#activePool;
    for (let i = floor; i < cues.length; i++) {
      const cue = cues[i];
      // Sorted by start, so the first starts-ahead entry ends the scan -
      // everything spawned after it cannot be active at t.
      if (cue.start > t) {
        break;
      }
      if (cue.end > t) {
        pool[count++] = cue;
      }
    }
    pool.length = count;
    this.#render(pool);
  }

  #armLoop() {
    const video = this.#video;
    if (!this.#rafId && video && !this.#scope.disposed && this.#cues?.length) {
      // rVFC: the callback fires per PRESENTED frame (its metadata carries
      // mediaTime), never without one - re-arming per callback keeps the
      // chain alive through playback and goes silent under pause/stall for
      // free. Floor-real (Chromium 83), so there is no rAF arm.
      this.#rafId = video.requestVideoFrameCallback(this.#onFrame);
    }
  }

  /**
   * One presented frame: the callback's metadata.mediaTime IS the timeline
   * position of the frame the eye can see - closer to true than currentTime,
   * which is the playback position model and may run ahead during a stall.
   */
  #tick(metadata) {
    this.#rafId = 0;
    if (this.#scope.disposed) {
      return;
    }
    const t = metadata?.mediaTime ?? (this.#video?.currentTime ?? -1);
    if (t !== this.#lastTime) {
      // A sample that moved the clock re-runs the walk; a still sample (the
      // same frame re-presented) needs nothing - the last active set
      // already paints it.
      this.#schedule(t);
    }
    this.#armLoop();
  }

  /**
   * The picture answer for this render. Invalidations only mark the cache
   * dirty; two rect reads and one computed-style read happen on the next
   * derive, never on a steady presented frame. Inline transform/object-fit
   * shape reads are scalar and catch page or shell writes the observer set
   * has no signal for.
   */
  #currentPicture() {
    const video = this.#video;
    if (video) {
      const style = video.style;
      const live = style.willChange === "transform";
      const transform = style.transform;
      const fit = style.objectFit;
      if (live || this.#liveTransform || transform !== this.#lastTransform
        || fit !== this.#lastObjectFit) {
        this.#pictureDirty = true;
        // Inline object-fit changed - the computed value may have changed too.
        this.#computedObjectFitValid = false;
      }
      this.#liveTransform = live;
      this.#lastTransform = transform;
      this.#lastObjectFit = fit;
    }
    if (!this.#pictureDirty && this.#pictureCached) {
      return this.#pictureCache;
    }
    const picture = this.#derivePicture();
    this.#pictureCache = picture;
    this.#pictureCached = true;
    this.#pictureDirty = false;
    return picture;
  }

  #render(active) {
    if (this.#scope.disposed || !this.#cueLayer || !this.#onScreen) {
      return;
    }
    const count = Math.min(active.length, MAX_SLOTS);
    const picture = this.#currentPicture();
    const prevBox = this.#picture;
    if ((picture && (!prevBox || prevBox.x !== picture.x || prevBox.y !== picture.y
      || prevBox.width !== picture.width || prevBox.height !== picture.height))
      || (!picture && prevBox)) {
      this.#pictureSeq++;
      this.#picture = picture;
    }
    for (let i = 0; i < count; i++) {
      const slot = this.#slots[i];
      if (!slot) {
        continue;
      }
      const cue = active[i];
      const line = this.#lineOverride ?? cue.line;
      const position = this.#positionOverride ?? cue.position;
      const align = cue.align || "center";
      const prev = this.#lastRender[i];
      // Numeric dirty checks: skip string construction when values match
      // the previous render — avoids template-literal allocation per slot
      // per sample on the hot subtitle path. The picture sequence joins
      // the guards: a moved picture re-lays every anchored slot on the next
      // render (the tick-driven re-anchor) even when both percentages held.
      const boxMoved = prev.prevPictureSeq !== this.#pictureSeq;
      const lineChanged = boxMoved || line !== prev.prevLine;
      const positionChanged = boxMoved || position !== prev.prevPosition;
      if (lineChanged) {
        const top = picture
          ? `calc(${fmtPx(picture.y + (line / 100) * picture.height)}px - ${i * STACK_OVERLAP_EM}em)`
          : `calc(${line}% - ${i * STACK_OVERLAP_EM}em)`;
        if (prev.top !== top) {
          slot.style.setProperty("--pf-cue-top", top);
        }
        prev.top = top;
        prev.prevLine = line;
      }
      if (positionChanged) {
        const left = picture
          ? `${fmtPx(picture.x + (position / 100) * picture.width)}px`
          : `${position}%`;
        if (prev.left !== left) {
          slot.style.setProperty("--pf-cue-left", left);
        }
        prev.left = left;
        prev.prevPosition = position;
      }
      // The 80% width cap rides the picture too: a pillarboxed picture must
      // not invite a cue wider than the picture. Layer-relative stages
      // (picture unreadable) keep the sheet's 80% fallback - clear the
      // inline value once. The numeric width is the dirty field - the same
      // skip-string-construction rule the line/position checks follow, so
      // an unchanged picture allocates no css string either.
      const maxW = picture ? picture.width : null;
      if (prev.maxW !== maxW) {
        const css = picture ? `${fmtPx(0.8 * maxW)}px` : null;
        if (css) {
          slot.style.maxWidth = css;
        } else {
          slot.style.removeProperty("max-width");
        }
        prev.maxW = maxW;
      }
      const x = align === "start" ? "0" : align === "end" ? "-100%" : "-50%";
      if (prev.x !== x) {
        slot.style.setProperty("--pf-cue-x", x);
      }
      if (prev.text !== cue.text) {
        slot.textContent = cue.text;
      }
      if (slot.hidden) {
        slot.hidden = false;
      }
      prev.text = cue.text;
      prev.x = x;
      prev.prevPictureSeq = this.#pictureSeq;
      this.#lastActive[i] = true;
    }
    this.#dropSlots(count);
  }

  /**
   * The displayed video picture in the cue layer's coordinate space, or
   * null when the geometry cannot be read honestly (zero rects - the
   * layer-relative resolution stands; see the class docstring). Both rects
   * are read in the same pass (GBCR viewport coords, fresh at each
   * invalidation), so the deltas are truthfully reported whatever the
   * ancestors carry; #currentPicture caches that pass across steady frames.
   * Their mapping onto layer-local px writes is transform-shaped: it is
   * exact under an ancestor TRANSLATE (the deltas cancel), while an
   * ancestor SCALE re-scales the same write on the way out (delta error
   * (s-1)x, probed 159.0.1 - scale(2) lands a 450-local write at screen
   * 1000 where the intended point is 775). No known SDK host puts a
   * transform between the container and its compose surface, so translate
   * is the real case; object-fit resolves per pass against the element
   * (site-set styles included).
   */
  #derivePicture() {
    const layer = this.#cueLayer;
    const video = this.#video;
    if (!layer || !video) {
      return null;
    }
    const layerBox = layer.getBoundingClientRect();
    if (!layerBox.width || !layerBox.height) {
      return null;
    }
    const vBox = video.getBoundingClientRect();
    if (!vBox.width || !vBox.height) {
      return null;
    }
    let width = vBox.width;
    let height = vBox.height;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw > 0 && vh > 0) {
      // object-fit letterbox/pillarbox/cover of the stream inside the
      // element box - the exact relation pinch-to-fill's cover scale owns
      // from the other side. Centered: object-position honors its 50% 50%
      // default the shipped CSS never overrides (an inline style from the
      // page would shift the box yet still cancel in the layer-relative
      // deltas only if the layer moves with it - the centering answer stays
      // the honest default).
      const boxAspect = vBox.width / vBox.height;
      const vidAspect = vw / vh;
      // Cached computed object-fit: scroll/fullscreen/orientation/ResizeObserver
      // ticks never change it, so only re-read via getComputedStyle when the
      // inline style changed (#currentPicture invalidates the cache).
      let fit = this.#computedObjectFit;
      if (!this.#computedObjectFitValid) {
        fit = getComputedStyle(video).objectFit || "contain";
        this.#computedObjectFit = fit;
        this.#computedObjectFitValid = true;
      }
      if (fit === "contain" || fit === "scale-down") {
        if (boxAspect > vidAspect) {
          width = height * vidAspect;
        } else {
          height = width / vidAspect;
        }
        // scale-down never upscales: the intrinsic size wins when smaller.
        if (fit === "scale-down" && vw <= width && vh <= height) {
          width = vw;
          height = vh;
        }
      } else if (fit === "cover") {
        if (boxAspect > vidAspect) {
          height = width / vidAspect;
        } else {
          width = height * vidAspect;
        }
      } else if (fit === "none") {
        width = vw;
        height = vh;
      }
      // "fill": stretch to the element box, exactly as the rect reads.
    }
    const centerX = vBox.x + (vBox.width - width) / 2;
    const centerY = vBox.y + (vBox.height - height) / 2;
    // Universal clip: the picture ends at the one fill-box (the ReferenceBox
    // rect; its fallback answer covers the shell-less defensive read). Fill
    // mode makes the transform-scaled stream span the box and the clip is a
    // no-op there; letterbox modes leave the black bars OUT of the anchor.
    const ref = this.#reference?.get();
    const stage = ref && ref.width > 0 && ref.height > 0
      ? ref
      : { x: layerBox.x, y: layerBox.y, width: layerBox.width, height: layerBox.height };
    const left = Math.max(centerX, stage.x);
    const top = Math.max(centerY, stage.y);
    const right = Math.min(centerX + width, stage.x + stage.width);
    const bottom = Math.min(centerY + height, stage.y + stage.height);
    if (right - left <= 0 || bottom - top <= 0) {
      // Video and stage stopped sharing any viewport region (a stale stage
      // under a scroll the cache missed, a service-wide toggled layout) —
      // that is unreadable geometry, not a zero-area picture at the stage
      // origin: the collapsed clip computed exact 0s and every slot
      // anchored at the layer's own top-left. The layer-relative percent
      // resolution stands, as for the zero rects above.
      return null;
    }
    return {
      x: left - layerBox.x,
      y: top - layerBox.y,
      width: right - left,
      height: bottom - top
    };
  }

  /** The one slot retirement both exits share: hide from `from` onward
   *  (0 = all), each flip dirty-checked so an already-hidden slot never
   *  re-runs its exit transition. */
  #dropSlots(from) {
    for (let i = from; i < this.#slots.length; i++) {
      const slot = this.#slots[i];
      if (!slot.hidden) {
        slot.hidden = true;
        this.#lastActive[i] = false;
      }
    }
  }

  clear() {
    // Ended-content hiding: hide every live slot without touching the cue
    // lists - the crank keeps running and a later seek re-derives normally.
    if (this.#scope.disposed || !this.#lastActive.some(Boolean)) {
      return;
    }
    this.#dropSlots(0);
  }

  setVar(prop, value) {
    this.#cueLayerStyle?.setProperty(prop, value);
  }

  /**
   * Global caption placement (panel V/H steppers): 0-100 percentages, or null
   * to fall back to each cue's own line/position. Re-renders active slots so
   * the move lands immediately instead of at the next cue change.
   */
  setPlacement({ line = null, position = null } = {}) {
    if (this.#scope.disposed || (line === this.#lineOverride && position === this.#positionOverride)) {
      return;
    }
    this.#lineOverride = line;
    this.#positionOverride = position;
    // Re-render the LAST ACTIVE SET in place: the pooled list still holds
    // what the previous sample painted, so the override applies to the live
    // slots this frame instead of waiting for the next cue change. (The
    // argument-less call this once kept threw inside #render - a birth defect
    // the placement rows never machined; the pooled set is the render's real
    // input, the same handle #schedule hands it every sampled walk.)
    this.#render(this.#activePool);
  }

  destroy() {
    if (this.#scope.disposed) {
      return;
    }
    this.#scope.dispose();
    // Cancel the pending frame FIRST: the crank must not re-arm against the
    // torn-down pool (dispose already blocks the tick body; the explicit
    // cancel keeps nothing scheduled anywhere - the rVFC handle cancels
    // against the element whose frame request issued it).
    if (this.#rafId && this.#video) {
      this.#video.cancelVideoFrameCallback(this.#rafId);
      this.#rafId = 0;
    }
    // DOMManager removes all cue slot elements.
    this.#dom.destroy();
    this.#slots = [];
    this.#lastActive = [];
    this.#baseCues = null;
    this.#cues = null;
    this.#floor = 0;
    this.#lastTime = -1;
    this.#activePool.length = 0;
    this.#offset = 0;
  }
}

/* - Shell section - */
/** The ingest vocabulary's ONE source table: every machine-facing spelling
 *  below - the file-picker accept list, the extension regex, the srt-detect
 *  test, the display-name defaults - is a projection of this (the four
 *  hand-spelled forms this once kept drifted apart inside the same file). */
const SUBTITLE_EXTS = ["srt", "vtt"];
const SUBTITLE_FILE_ACCEPT = SUBTITLE_EXTS.map((ext) => `.${ext}`).join(",");
/* The two regex assemblers ride `RegExp.escape` per entry, not a raw
 * interpolation: a future `ext` table value built into the lattice raw
 * re-interprets metachar grammar (and a `{2}`-shaped one throws at the
 * construction), while the escape totalizes future table writes — and on
 * today's literal-safe values the two builds match by construction. */
const SUBTITLE_EXT_RE = new RegExp(`\\.(${SUBTITLE_EXTS.map((ext) => RegExp.escape(ext)).join("|")})$`, "i");
const SRT_NAME_RE = new RegExp(`\\.${RegExp.escape(SUBTITLE_EXTS[0])}$`, "i");
const SUBTITLE_NAME_FALLBACK = `subtitles.${SUBTITLE_EXTS[1]}`;

/** The user-facing projection of the extension pair: the three controls
 *  (load button, URL prompt, drop toast) hand their copy the same two
 *  extensions, spelled here once so a new extension type propagates. */
const SUBTITLE_EXTS_HINT = `(.${SUBTITLE_EXTS[0]} / .${SUBTITLE_EXTS[1]})`;

/** The drop-target affordance class (styles.css): toggled by the section's
 *  drag listeners. */
const DROP_ACTIVE_CLASS = "pf-drop-active";

/** The steppers' display defaults. The STATE itself carries null ("cue
 *  authoring wins") for untouched placement, so these belong to the display
 *  layer only - seed and reset read this one constant instead of re-spelling
 *  the literals beside a raw storage read. */
const PLACE_DEFAULTS = { line: 85, position: 50 };

/** The cue-style defaults: the five control seeds and the reset read this one
 *  constant (the stylesheet's own var fallback lines stay CSS-owned - that is
 *  its internal business, not this vocabulary). */
const STYLE_DEFAULTS = { size: 1.2, color: "#ffffff", shadow: 40, font: "", stroke: 0 };

/** Curated caption family stacks; "" keeps the embed's own family. */
const CUE_FONT_OPTIONS = [
  ["Inherit", ""],
  ["System", "ui-sans-serif, system-ui, sans-serif"],
  ["Serif", "ui-serif, serif"],
  ["Mono", "ui-monospace, monospace"],
  ["Rounded", "ui-rounded, system-ui"]
];

const SYNC_STEP = TUNING.subtitles.nudgeStepSeconds;
const SYNC_BOUNDS = TUNING.subtitles.syncMaxOffset;

/**
 * The sync-offset state machine as a per-frame singleton.
 *
 * The offset has TWO persistence grains: per-entry (the resume tracker's
 * `subOffset` field - remembering the offset the video that needed it) and
 * the legacy global key (the only available grain until a resume entry
 * adopts, which also keeps pre-tracker sessions working unchanged). The
 * section, the keyboard nudge, and the menu reset all drive this one object:
 * the section may not even be built when a nudge arrives (panel sections are
 * lazy), so the state cannot live in the section.
 *
 * A user commit marks the state dirty, which freezes the auto-resolution:
 * a late entry adoption must not overwrite a nudge the user already made
 * against the fallback grain - their nudge was directed at the video in
 * front of them, and a subsequent set() migrates it to the entry grain.
 */
class SubtitleSyncState {
  /** Resolved current value; null until first resolution or bind attempt.
   *  The seed carries the SAME clamp the commit path applies (set()):
   *  foreign-writable storage feeds both intakes, and one owner per
   *  behavior means the bound normalizes at every intake, not only the
   *  user-facing one — an unclamped ±1e8 seed would ride the render list
   *  (cues shifted out of existence) where a nudge commit could never go. */
  #value = clamp(Number(getConfigValue(SETTING_KEYS.subtitles.syncOffset, 0)) || 0, -SYNC_BOUNDS, SYNC_BOUNDS);
  #identity = false;
  #dirty = false;
  #tracker = null;
  /** State audience on the shared Fan (the ONE plain-fan-out owner). */
  #audience = new Fan("sync");
  #schedulePersist = debounce(() => this.#write(), TUNING.subtitles.syncDebounceMs);

  get offset() {
    return this.#value;
  }

  /**
   * Bind the sync state to the shell: the tracker (entry grain) and the
   * shell's toast surface (nudge feedback), plus the host gesture listeners
   * (keyboard nudge, menu reset) so they work before - and without - the
   * panel section. `signal` is the shell's lifecycle signal; the listeners
   * die with it.
   */
  bindShell(shell, signal) {
    const host = shell.shellHost;
    if (!host) {
      return;
    }
    this.#tracker = shell.resume ?? null;
    // Every adoption announcement resolves the grain (one resolution succeeds
    // iff the entry changed): the store's own-echo filter swallows our own
    // save notifications, which means the findMatch adoption path - silent,
    // it persists nothing - only reaches us through the tracker's announce().
    if (this.#tracker) {
      this.#resolve();
      this.#tracker.onChange(() => this.#resolve(), { signal });
    }
    host.addEventListener(GESTURE_EVENTS.subSync, ({ detail }) => {
      this.set(this.#value + (detail?.direction === "left" ? -SYNC_STEP : SYNC_STEP));
      shell.toastFlash("captions", `Sync ${signedSeconds(this.#value)}`, "sync");
    }, { signal });
    host.addEventListener(GESTURE_EVENTS.syncReset, () => {
      this.set(0);
      shell.toastFlash("captions", "Sync Reset", "sync");
    }, { signal });
  }

  /** One resolution: read the best available grain into #value. */
  #resolve() {
    const tracker = this.#tracker;
    this.#identity = !!tracker?.entryId;
    const target = this.#identity
      ? tracker.subOffset
      : (Number(getConfigValue(SETTING_KEYS.subtitles.syncOffset, 0)) || 0);
    // The entry-grain and fallback-grain reads land on the SAME bound the
    // commit path and the field seed apply: a hostile resume entry's
    // subOffset is just as foreign-writable as the raw config key.
    const bounded = clamp(target, -SYNC_BOUNDS, SYNC_BOUNDS);
    if (!this.#dirty && bounded !== this.#value) {
      this.#value = bounded;
      this.#emit();
    }
  }

  set(offset) {
    const next = clamp(offset, -SYNC_BOUNDS, SYNC_BOUNDS);
    if (next === this.#value) {
      return;
    }
    this.#value = next;
    this.#dirty = true;
    this.#schedulePersist(next);
    this.#emit();
  }

  onState(listener, { signal } = {}) {
    return this.#audience.subscribe(listener, { signal });
  }

  #write() {
    this.#schedulePersist.cancel();
    if (this.#identity && this.#tracker) {
      this.#tracker.setSubOffset(this.#value);
    } else {
      setConfigValue(SETTING_KEYS.subtitles.syncOffset, this.#value);
    }
  }

  #emit() {
    this.#audience.emit(this.#value);
  }
}

/** The per-frame sync singleton: bound by shell.js before the section builds. */
export const subtitleSync = new SubtitleSyncState();

/** The placement seed read: a stored number is the override; anything else is
 *  "cue-authored" (null) - the exact normalization both halves of the feature
 *  previously re-derived at their own boot (rule: one owner per read). */
function readPlacement(key) {
  // Number(null) is 0, not NaN: a falsy default would have read the ABSENT
  // placement as an override of 0 — line/top 0 and position/left 0, the
  // field-reported top-left corner. An absent key must answer null (no
  // override; each cue's own fields apply).
  const stored = getConfigValue(key, null);
  if (stored === null || stored === undefined || stored === "") {
    return null;
  }
  // The present-and-finite answer rides the SAME clamp the commit path
  // applies (setLine/setPosition: 0-100): a foreign-writable storage seed is
  // one of this grain's intakes, and an unclamped ±1e7 seed would land its
  // override past the steppers' whole grid (slots pushed off the picture).
  const value = Number(stored);
  return Number.isFinite(value) ? clamp(value, 0, 100) : null;
}

/**
 * The cue-placement state machine as a per-frame singleton: one write-point
 * owner for the V/H overrides that both halves read - the session at track
 * load, the (lazy) panel section's steppers at render - with no mirror fields
 * and no section-to-session transport hop.
 *
 * Persistence keeps the stepper cadence placement has always had: one direct
 * write per commit (the stepper quantizes; placement edits carry no drag
 * stream like the sync offset, so there is nothing to trail-persist). The
 * bound session applies each commit live through its track; track load asks
 * for `current` in the same build pass over the base cues.
 */
class SubtitlePlacementState {
  /** Stored overrides (0-100) or null until first customized. */
  #line = readPlacement(SETTING_KEYS.subtitles.line);
  #position = readPlacement(SETTING_KEYS.subtitles.horizontal);
  /** State audience on the shared Fan (the ONE plain-fan-out owner). */
  #audience = new Fan("placement");

  get line() {
    return this.#line;
  }

  get position() {
    return this.#position;
  }

  /** The live override pair; track load reads this in its build pass. */
  get current() {
    return { line: this.#line, position: this.#position };
  }

  /**
   * Bind to the shell's session: every committed change applies live through
   * the session's track (or at the next load). The stored grain re-reads at
   * each bind - a shell rebuild (SPA nav) must see newer storage exactly as
   * the per-shell seeds it replaces did (the seed is per-bind, not the
   * module-eval one). One registration - this state has no gesture events
   * and no grain adoption (placement is global style, not per-entry), so
   * there is nothing else to resolve.
   */
  bindSession(session, signal) {
    this.#line = readPlacement(SETTING_KEYS.subtitles.line);
    this.#position = readPlacement(SETTING_KEYS.subtitles.horizontal);
    this.#audience.subscribe(() => session.setPlacement(this.current), { signal });
  }

  setLine(value) {
    const next = clamp(Number(value) || 0, 0, 100);
    if (next === this.#line) {
      return;
    }
    this.#line = next;
    setConfigValue(SETTING_KEYS.subtitles.line, next);
    this.#emit();
  }

  setPosition(value) {
    const next = clamp(Number(value) || 0, 0, 100);
    if (next === this.#position) {
      return;
    }
    this.#position = next;
    setConfigValue(SETTING_KEYS.subtitles.horizontal, next);
    this.#emit();
  }

  onState(listener, { signal } = {}) {
    return this.#audience.subscribe(listener, { signal });
  }

  #emit() {
    this.#audience.emit(this.current);
  }
}

// In-module singletons: the panel section is the whole audience, and the
// session/section wiring is all in this file - the cross-module export face
// the grains once carried has zero importers (the zero-legacy sweep).
const subtitlePlacement = new SubtitlePlacementState();

/** One style seed read: storage per key, the font stringify carried from the
 *  session boot's exact normalization (rule: one owner per read). */
function readStyleValues() {
  return {
    size: getConfigValue(SETTING_KEYS.subtitles.size, STYLE_DEFAULTS.size),
    color: getConfigValue(SETTING_KEYS.subtitles.color, STYLE_DEFAULTS.color),
    shadow: getConfigValue(SETTING_KEYS.subtitles.shadow, STYLE_DEFAULTS.shadow),
    font: String(getConfigValue(SETTING_KEYS.subtitles.font, STYLE_DEFAULTS.font) || ""),
    stroke: getConfigValue(SETTING_KEYS.subtitles.stroke, STYLE_DEFAULTS.stroke)
  };
}

/**
 * The cue-style state machine as a per-frame singleton: one owner of the five
 * style values (size/color/shadow/font/stroke) - the panel section's steppers
 * and the session's boot application both read here, with the per-key var
 * mapping this class carries (the applyCue* closures the section used to keep
 * were the second copy of the same math).
 *
 * Like placement: seeds re-read at every bind (a shell rebuild sees newer
 * storage exactly as the per-shell seeds it replaces), and persistence keeps
 * the stepper cadence - one direct write per commit, the stepper quantizes.
 * Binding applies ALL five values to the cue layer: the former boot path
 * covered only font/stroke, which left a stored custom size/color/shadow
 * unapplied until the section built - the two-owner seam this owner closes.
 * Writing the font "" family keeps today's panel-build semantics (the cue
 * style recovers to the stylesheet's inherit through the var, as the section
 * already wrote it on every build).
 */
class SubtitleStyleState {
  /** The five style values; keys mirror the section's control table. */
  #values = readStyleValues();
  /** The bound session; one shell per frame (ShellSlot destroys displaced
   *  shells), so the last bind wins and the previous session dropped its
   *  own signal first. */
  #session = null;
  /** State audience on the shared Fan (the ONE plain-fan-out owner). */
  #audience = new Fan("style");

  /** Control-table key order; the boot apply walks it. */
  static #KEYS = ["size", "color", "shadow", "font", "stroke"];

  value(key) {
    return this.#values[key];
  }

  /**
   * Bind to the shell's session: re-seed from storage, then apply all five
   * values - the boot application, now complete (font/stroke's former
   * partial path rode this same seam). No signal: this state subscribes
   * nothing (the held session ref is the only channel), the commit path is
   * state -> session, like the sync grain's #-tracker.
   */
  bindSession(session) {
    this.#values = readStyleValues();
    this.#session = session;
    for (const key of SubtitleStyleState.#KEYS) {
      this.#apply(key);
    }
  }

  /** One style commit: the persist, the live var, and the fan-out ride one
   *  path (the section's stepper cascades wrote three of these by hand). */
  set(key, value) {
    if (this.#values[key] === value) {
      return;
    }
    this.#values[key] = value;
    setConfigValue(SETTING_KEYS.subtitles[key], value);
    this.#apply(key);
    this.#emit(key);
  }

  /** Reset to the defaults; per-key equality stops the no-op writes. */
  reset() {
    for (const key of SubtitleStyleState.#KEYS) {
      this.set(key, STYLE_DEFAULTS[key]);
    }
  }

  onState(listener, { signal } = {}) {
    return this.#audience.subscribe(listener, { signal });
  }

  #apply(key) {
    const session = this.#session;
    if (!session) {
      return;
    }
    const v = this.#values[key];
    if (key === "size") {
      session.setVar("--pf-cue-font-size", `${v}em`);
    } else if (key === "color") {
      session.setVar("--pf-cue-color", v);
    } else if (key === "shadow") {
      session.setVar("--pf-cue-text-shadow", v
        ? `1px 1px ${Math.round(v / 6)}px rgba(0, 0, 0, ${(0.4 + v / 100 * 0.6).toFixed(2)})`
        : "none");
    } else if (key === "font") {
      session.setVar("--pf-cue-font-family", v);
    } else if (key === "stroke") {
      session.setVar("--pf-cue-stroke", `${v}px`);
    }
  }

  #emit(key) {
    this.#audience.emit({ key, value: this.#values[key] });
  }
}

// In-module singleton (see the placement grain above).
const subtitleStyle = new SubtitleStyleState();

/**
 * Subtitle track state for one shell, constructed at boot - not with the
 * panel. Track ownership and the ingest paths (file, URL) must be live before
 * the user ever opens a panel, because a video whose entry remembers a
 * subtitle URL has to bring the track back silently on the next playthrough,
 * and the sync keyboard nudge applies without any panel open.
 *
 * Cue presentation is style-on-the-cue-layer: the vars live on the layer the
 * shell injected once (which survives cue list rebuilds), so setVar
 * is a plain style write whether or not a track exists yet.
 */
export class SubtitleSession {
  #shell;
  #forgeTrack = null;
  #trackMeta = null;
  #cueLayer = null;
  /** The last URL a restore attempted to load. The store notifies on every
   *  save, so without this dedupe a failed (or looping) fetch would be
   *  re-armed on each progress persist. */
  #restoreAttemptedUrl = "";
  #scope = new Scope();
  /** Presentation-state audience on the shared Fan. */
  #audience = new Fan("subtitle-state");

  constructor(shell) {
    this.#shell = shell;
    this.#cueLayer = shell.shellDom?.cueLayer ?? null;
    // Cue placement rides its own singleton state (like the sync grain): the
    // session holds no placement fields - track load reads the state, commits
    // apply live through the bound emit below.
    subtitlePlacement.bindSession(this, this.#scope.signal);
    // Cue style rides its own state: the bind applies ALL five values to the
    // cue layer here (the boot apply - it used to cover only font/stroke,
    // which left a stored custom size/color/shadow unapplied until the panel
    // section built), and every later commit lands live the same way.
    subtitleStyle.bindSession(this);
    // Sync offset rides its own singleton state: every commit rebuilds the
    // shifted cue list (setOffset), load-time application reads the
    // current offset in the same build pass over the base cues.
    subtitleSync.onState((offset) => this.#applySyncOffset(offset), { signal: this.#scope.signal });
    // The restore watch: the store announces only on adoption, so the
    // subscription fires once per entry identity (not per save).
    shell.resume?.onChange?.(() => this.#tryRestore(), { signal: this.#scope.signal });
    this.#tryRestore();
    // Off-screen cue job: captions end with the content they belong to.
    shell.video?.addEventListener("ended", () => this.#forgeTrack?.clear(), {
      signal: this.#scope.signal,
      passive: true
    });
    logger.log("subtitles", `Session ready (${shell.sdk.name})`);
  }

  /** Name of the loaded track, or null with none. */
  get trackName() {
    return this.#trackMeta?.name ?? null;
  }

  /** True while a track owns the cue layer. */
  get active() {
    return !!this.#trackMeta;
  }

  onState(listener, { signal } = {}) {
    return this.#audience.subscribe(listener, { signal });
  }

  /** Cue-layer presentation var; safe with no track (steppers stay disabled
   *  until one loads, so nothing writes early). */
  setVar(prop, value) {
    this.#cueLayer?.style.setProperty(prop, value);
  }

  /** Live placement application. The state is owned by `subtitlePlacement`
   *  entirely - this surface carries no fields, it only forwards to the live
   *  track (track creation applies `subtitlePlacement.current` instead). */
  setPlacement({ line = null, position = null } = {}) {
    this.#forgeTrack?.setPlacement({ line, position });
  }

  async load(file) {
    if (this.#scope.disposed) {
      return;
    }
    // Byte-level refusal BEFORE the read: `file.text()` is a whole-input
    // allocation, so the hostile byte bomb must die here, not after it
    // materialized (the #ingest text belt below is the one authority; this
    // pre-gate only avoids spending the allocation).
    if (file.size > TUNING.subtitles.maxFileChars) {
      this.#fail("load", file.name, new Error(`file too large (${file.size} bytes > ceiling)`));
      return;
    }
    try {
      const rawText = await file.text();
      // A file load does not remove the entry's saved URL (still useful next
      // playthrough), but a file TRACK feeds no URL-restore loop either.
      await this.#ingest(file.name, rawText, "");
    } catch (err) {
      this.#fail("load", file.name, err);
    }
  }

  /** Fetch a subtitle file from the web through the manager's xhr. */
  async loadFromUrl(rawUrl) {
    if (this.#scope.disposed) {
      return;
    }
    const url = String(rawUrl || "").trim();
    if (!url) {
      return;
    }
    // URL-layer admission BEFORE the network: the restore URL and panel input
    // arrive from foreign-writable surfaces, and the native URL.parse is the
    // one total read — refuse the address here so the manager request never
    // sees a garbage scalar (a typo'd panel input keeps its fail toast, a
    // hostile stored value stays bounded).
    if (!URL.parse(url)) {
      this.#fail("fetch", url, new Error("the URL layer refuses this address"));
      return;
    }
    let response;
    try {
      response = await gmRequestText(url);
    } catch (err) {
      this.#fail("fetch", url, err);
      return;
    }
    try {
      await this.#ingest(this.#nameFromUrl(response.finalUrl || url), response.responseText, url);
    } catch (err) {
      this.#fail("parse", url, err);
    }
  }

  remove() {
    if (this.#scope.disposed) {
      return;
    }
    this.#forgeTrack?.destroy();
    this.#forgeTrack = null;
    this.#trackMeta = null;
    this.#setSubsUrl("");
    // Allow a future identical URL to restore again.
    this.#restoreAttemptedUrl = "";
    this.#notifyListeners();
  }

  async #ingest(name, rawText, savedUrl) {
    if (this.#scope.disposed) {
      return;
    }
    // THE hostile-size belt (URL and drop paths converge here): normalization
    // (NFC re-encode) and the parser are whole-input operations, so the
    // ceiling fires before either touches the string. The `load()` byte
    // pre-gate avoids the allocation for File reads; this one is the owner
    // for every other path (URL responses, future callers).
    if (rawText.length > TUNING.subtitles.maxFileChars) {
      this.#fail("load", name, new Error(`subtitle too large (${rawText.length} chars > ceiling)`));
      return;
    }
    const normalizedText = SRT_NAME_RE.test(name) ? srtToVtt(rawText) : ensureVttHeader(rawText);
    // Content-hash memo: a re-ingest of the same text (rebooted entry's URL,
    // panel re-attach) skips the parse and reuses the same cue array. Big
    // tracks drain through the parser's own cooperative yield budget.
    const cues = await memoizedParse(normalizedText);
    // Parsing yields; the session may be destroyed mid-await.
    if (this.#scope.disposed) {
      return;
    }
    if (!cues.length) {
      this.#shell?.toastInfo("captions", "No cues found", "subtitles");
      return;
    }
    if (!this.#forgeTrack) {
      // The shell's ReferenceBox rides along: the renderer anchors its slots
      // to the displayed video picture within the one fill-box identity and
      // re-renders on its change ticks (see ForgeTrack).
      this.#forgeTrack = new ForgeTrack(this.#shell.video, this.#cueLayer, this.#shell.reference);
      this.#forgeTrack.setPlacement(subtitlePlacement.current);
    }
    this.#trackMeta = { name };
    this.#forgeTrack.load(cues, subtitleSync.offset);
    if (savedUrl !== undefined) {
      this.#setSubsUrl(savedUrl);
    }
    this.#notifyListeners();
    this.#shell?.toastInfo("captions", name, "subtitles");
    logger.log("subtitles", `Loaded ${name}`);
  }

  /** Delivery the watch guard defers to: silence after one attempt per URL. */
  #tryRestore() {
    if (this.#trackMeta) {
      return;
    }
    const url = this.#shell.resume?.subsUrl;
    // String admission: the resume entry is a foreign-writable storage
    // surface — a non-string subsUrl must not ride String() coercion into a
    // manager request ("[object Object]"); loadFromUrl's URL-layer gate
    // would catch it, but the restore path refuses the shape outright.
    if (!url || typeof url !== "string" || url === this.#restoreAttemptedUrl) {
      return;
    }
    this.#restoreAttemptedUrl = url;
    this.loadFromUrl(url);
  }

  /** Last path segment as a display name, defaulted to .vtt when unknown. */
  #nameFromUrl(url) {
    const parsed = URL.parse(url);
    if (!parsed) {
      return SUBTITLE_NAME_FALLBACK;
    }
    // Percent-decode totality: a served pathname may carry a bare `%`
    // ("http://host/sub%") that URL parsing leaves in place and
    // decodeURIComponent throws URIError on — today that poisons an
    // otherwise good fetch with the parse-fail toast for a display NAME.
    // The raw segment is a fine fallback; the decode only ever improved it.
    let last = parsed.pathname.split("/").pop() || "";
    try {
      last = decodeURIComponent(last);
    } catch {}
    if (!last) {
      return SUBTITLE_NAME_FALLBACK;
    }
    return SUBTITLE_EXT_RE.test(last) ? last : `${last}.${SUBTITLE_EXTS[1]}`;
  }

  #setSubsUrl(url) {
    // Skip-identical in the store: a same-URL loop from the drop-file button
    // would otherwise rewrite the entry (and bump LWW timestamps) per load.
    this.#shell.resume?.setSubsUrl(url);
  }

  #applySyncOffset(offset) {
    if (!this.#scope.disposed) {
      this.#forgeTrack?.setOffset(offset);
    }
  }

  #fail(verb, target, err) {
    logger.error("subtitles", `Failed to ${verb} ${target}:`, err);
    this.#shell?.toastInfo("captions", `Failed to ${verb} subtitles`, "subtitles");
  }

  #notifyListeners() {
    this.#audience.emit(this);
  }

  destroy() {
    if (this.#scope.disposed) {
      return;
    }
    this.#scope.dispose();
    this.#forgeTrack?.destroy();
    this.#forgeTrack = null;
    this.#trackMeta = null;
    this.#cueLayer = null;
  }
}

/**
 * Shell-owned subtitles section (panel): the load buttons, drag-drop target,
 * and the style grids. Track and ingest state lives in SubtitleSession,
 * constructed with the shell; every control here drives it.
 */
export class SubtitlesSection {
  #shell;
  #session;
  #fileInput = null;
  #hintEl = null;
  #loadButton = null;
  #removeButton = null;
  #urlButton = null;
  #styleControls = null;
  #positionControls = null;
  #resetBtn = null;
  #scope = new Scope();

  constructor(shell) {
    this.#shell = shell;
    this.#session = shell.subtitles;
    this.#fileInput = this.#createFileInput(shell);
    this.#buildPanelUi(shell);
    this.#session?.onState(() => this.#refreshHint(), { signal: this.#scope.signal });
    this.#refreshHint();
  }

  destroy() {
    if (this.#scope.disposed) {
      return;
    }
    this.#scope.dispose();
    this.#fileInput?.remove();
    this.#fileInput = null;
    this.#hintEl = null;
    this.#loadButton = null;
    this.#removeButton = null;
    this.#urlButton = null;
    this.#styleControls = null;
    this.#positionControls = null;
    this.#resetBtn = null;
    this.#session = null;
  }

  #buildPanelUi(shell) {
    const panel = shell.panel;
    const panelBody = panel?.body;
    if (!panelBody) {
      return;
    }
    const sectionRoot = panel.addSection("Subtitles", "captions");
    if (!sectionRoot) {
      this.#refreshHint();
      return;
    }
    const dragCounter = { count: 0 };
    const hasFiles = (event) => event.dataTransfer?.types?.includes("Files") ?? false;
    const isSubtitleFile = (file) => SUBTITLE_EXT_RE.test(file?.name || "");
    const { signal } = this.#scope;

    sectionRoot.addEventListener("dragenter", (event) => {
      if (hasFiles(event)) {
        event.preventDefault();
        dragCounter.count++;
        sectionRoot.classList.add(DROP_ACTIVE_CLASS);
      }
    }, { signal });
    sectionRoot.addEventListener("dragover", (event) => {
      if (hasFiles(event)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }
    }, { signal });
    sectionRoot.addEventListener("dragleave", () => {
      dragCounter.count--;
      if (dragCounter.count <= 0) {
        dragCounter.count = 0;
        sectionRoot.classList.remove(DROP_ACTIVE_CLASS);
      }
    }, { signal });
    sectionRoot.addEventListener("drop", (event) => {
      event.preventDefault();
      dragCounter.count = 0;
      sectionRoot.classList.remove(DROP_ACTIVE_CLASS);
      const files = [...(event.dataTransfer?.files || [])].filter(isSubtitleFile);
      if (!files.length) {
        shell.toastInfo("captions", `Drop a .${SUBTITLE_EXTS[0]} or .${SUBTITLE_EXTS[1]} file`, "subtitles");
        return;
      }
      for (const file of files) {
        this.#session?.load(file);
      }
    }, { signal });

    // Load row: upload button, remove button, hint text.
    const loadSection = panel.el("div", { class: "pf-panel-section" }, sectionRoot);
    const loadRow = panel.el("div", { class: "pf-panel-load-row" }, loadSection);
    const actions = panel.el("div", { class: "pf-panel-actions" }, loadRow);

    this.#loadButton = panel.addControl(actions, {
      type: "button",
      icon: "upload",
      title: `Load subtitles ${SUBTITLE_EXTS_HINT}`,
      ariaLabel: "Load subtitles",
      onClick: () => this.#fileInput?.click()
    });

    this.#urlButton = panel.addControl(actions, {
      type: "button",
      icon: "link",
      title: "Load subtitles from URL",
      ariaLabel: "Load subtitles from URL",
      ghost: true,
      onClick: () => this.#promptForUrl()
    });

    this.#removeButton = panel.addControl(actions, {
      type: "button",
      icon: "trash",
      title: "Remove subtitles",
      ariaLabel: "Remove subtitles",
      ghost: true,
      onClick: () => this.#session?.remove()
    });

    this.#hintEl = panel.addHint(loadRow, "Upload your file");

    // Load + Style grid: size / color / shadow / font / stroke / sync.
    const styleSection = panel.el("div", { class: "pf-panel-section" }, sectionRoot);
    const styleHead = panel.el("div", { class: "pf-panel-section-head" }, styleSection);
    panel.addLabel(styleHead, "Style & Sync");
    const styleGrid = panel.el("div", { class: "pf-panel-grid pf-panel-grid-compact" }, styleSection);

    const sizeStepper = panel.addControl(styleGrid, {
      type: "stepper",
      label: "Size",
      min: 0.6,
      max: 3,
      step: 0.1,
      value: subtitleStyle.value("size"),
      format: fmtEm,
      onChange: (v) => subtitleStyle.set("size", v)
    });

    const colorField = panel.addControl(styleGrid, {
      type: "color",
      label: "Color",
      value: subtitleStyle.value("color"),
      onChange: (hex) => subtitleStyle.set("color", hex)
    });

    const shadowStepper = panel.addControl(styleGrid, {
      type: "stepper",
      label: "Shadow",
      min: 0,
      max: 100,
      step: 5,
      value: subtitleStyle.value("shadow"),
      format: fmtPercentOrOff,
      onChange: (v) => subtitleStyle.set("shadow", v)
    });

    const fontSelect = panel.addControl(styleGrid, {
      type: "select",
      label: "Font",
      options: CUE_FONT_OPTIONS,
      value: subtitleStyle.value("font"),
      onChange: (font) => subtitleStyle.set("font", font)
    });

    const strokeStepper = panel.addControl(styleGrid, {
      type: "stepper",
      label: "Stroke",
      min: 0,
      max: 4,
      step: 0.5,
      value: subtitleStyle.value("stroke"),
      format: (v) => v ? `${v}px` : "Off",
      onChange: (v) => subtitleStyle.set("stroke", v)
    });

    const syncStepper = panel.addControl(styleGrid, {
      type: "stepper",
      label: "Sync",
      min: -SYNC_BOUNDS,
      max: SYNC_BOUNDS,
      step: SYNC_STEP,
      value: subtitleSync.offset,
      format: signedSeconds,
      onChange: (offset) => {
        subtitleSync.set(offset);
      }
    });
    // Nudges that arrive through the keyboard or a menu propagate here - the
    // stepper shows the state even when it was not its own edit that moved it.
    subtitleSync.onState((offset) => syncStepper.setValue(offset), { signal: this.#scope.signal });

    // Caption placement grid: V / H.
    const positionHead = panel.el("div", { class: "pf-panel-section-head" }, sectionRoot);
    panel.addLabel(positionHead, "Position");
    const positionGrid = panel.el("div", { class: "pf-panel-grid pf-panel-grid-compact" }, sectionRoot);

    const verticalStepper = panel.addControl(positionGrid, {
      type: "stepper",
      label: "V",
      min: 0,
      max: 100,
      step: 5,
      value: subtitlePlacement.line ?? PLACE_DEFAULTS.line,
      format: fmtPercent,
      onChange: (v) => {
        subtitlePlacement.setLine(v);
      }
    });
    const horizontalStepper = panel.addControl(positionGrid, {
      type: "stepper",
      label: "H",
      min: 0,
      max: 100,
      step: 5,
      value: subtitlePlacement.position ?? PLACE_DEFAULTS.position,
      format: fmtPercent,
      onChange: (v) => {
        subtitlePlacement.setPosition(v);
      }
    });

    this.#styleControls = { size: sizeStepper, color: colorField, shadow: shadowStepper, font: fontSelect, stroke: strokeStepper, sync: syncStepper };
    this.#positionControls = { vertical: verticalStepper, horizontal: horizontalStepper };
    // State display: every commit echoes back into its own controls
    // (including state-driven commits - reset - the cascade no longer
    // drives). The placement display keeps the null split: unset placement
    // still shows the display defaults while the state carries "authored".
    subtitleStyle.onState(({ key, value }) => this.#styleControls?.[key]?.setValue(value), { signal: this.#scope.signal });
    subtitlePlacement.onState((cur) => {
      this.#positionControls.vertical?.setValue(cur.line ?? PLACE_DEFAULTS.line);
      this.#positionControls.horizontal?.setValue(cur.position ?? PLACE_DEFAULTS.position);
    }, { signal: this.#scope.signal });

    this.#resetBtn = panel.addControl(styleHead, {
      type: "button",
      icon: "reload",
      title: "Reset style & sync",
      ariaLabel: "Reset style & sync",
      ghost: true,
      onClick: () => {
        // One write path per state: the style grain resets all five (each
        // control cascades through its own onState echo), the sync grain
        // cascades through its existing stepper subscription, and the
        // placement steppers ride the state the same way.
        subtitleStyle.reset();
        subtitleSync.set(0);
        subtitlePlacement.setLine(PLACE_DEFAULTS.line);
        subtitlePlacement.setPosition(PLACE_DEFAULTS.position);
        this.#shell?.toastFlash("reload", "Subtitle Style Reset", "subtitles");
      }
    });

    this.#refreshHint();
  }

  #createFileInput(shell) {
    const input = el("input", {
      type: "file",
      accept: SUBTITLE_FILE_ACCEPT,
      style: { display: "none" }
    }, shell.container);
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (file) {
        this.#session?.load(file);
      }
      input.value = "";
    }, { signal: this.#scope.signal });
    return input;
  }

  #promptForUrl() {
    // The sandbox forwards prompt() to the page; a hostile page can stub it,
    // in which case the dialog misbehaves and file loading stays untouched.
    const url = window.prompt(`Subtitle URL ${SUBTITLE_EXTS_HINT}`);
    if (url) {
      this.#session?.loadFromUrl(url);
    }
  }

  #refreshHint() {
    const hasTrack = !!this.#session?.active;
    if (this.#hintEl) {
      this.#hintEl.textContent = hasTrack ? this.#session.trackName : "Upload your file";
    }
    if (this.#loadButton) {
      this.#loadButton.disabled = hasTrack;
    }
    if (this.#urlButton) {
      this.#urlButton.disabled = hasTrack;
    }
    if (this.#removeButton) {
      this.#removeButton.disabled = !hasTrack;
    }
    if (this.#styleControls) {
      const disabled = !hasTrack;
      this.#styleControls.size.setDisabled(disabled);
      this.#styleControls.color.input.disabled = disabled;
      this.#styleControls.shadow.setDisabled(disabled);
      this.#styleControls.font.disabled = disabled;
      this.#styleControls.stroke.setDisabled(disabled);
      this.#styleControls.sync.setDisabled(disabled);
    }
    if (this.#positionControls) {
      this.#positionControls.vertical.setDisabled(!hasTrack);
      this.#positionControls.horizontal.setDisabled(!hasTrack);
    }
    if (this.#resetBtn) {
      this.#resetBtn.disabled = !hasTrack;
    }
  }
}
