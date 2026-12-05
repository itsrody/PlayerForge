import { clamp } from "../../shared/core.js";
import { yield_ } from "../../shared/runtime.js";

/** SRT timecode capture; global so srtToVtt rewrites every match in a line. */
const SRT_TIMECODE_RE = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/g;
const SRT_BLOCK_RE = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->/;
const METADATA_BLOCK_RE = /^(NOTE|STYLE|REGION)(?:[ \t]|$)/;
const ENTITY_MAP = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": "\xA0",
  "&lrm;": "\u200E",
  "&rlm;": "\u200F"
};
/** Single-pass tag-strip + entity-decode alternation: one regex scan over the
 *  payload instead of the previous three replace() sweeps on track load. */
const CUE_TEXT_RE = /<\/?[a-zA-Z][^>]*>|&(?:amp|lt|gt|nbsp|lrm|rlm);|&#(?:x[0-9a-fA-F]+|\d+);/g;
const BOM_RE = /^\uFEFF/;
const CRLF_RE = /\r\n?/g;

function normalizeText(raw) {
  // NFC at the boundary: composed accents keep matching/timing stable no
  // matter how the source encoded them.
  return raw.normalize("NFC").replace(BOM_RE, "").replace(CRLF_RE, "\n");
}

/** Convert an SRT document into VTT (fixes timecode format, escapes stray "-->"). */
export function srtToVtt(raw) {
  const lines = normalizeText(raw).split("\n");
  const out = [];
  let inTimingBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\d+\s*$/.test(line) && i + 1 < lines.length && SRT_BLOCK_RE.test(lines[i + 1])) {
      inTimingBlock = false;
      continue;
    }
    if (SRT_BLOCK_RE.test(line)) {
      out.push(line.replace(SRT_TIMECODE_RE, (_m, h, m, s, ms) =>
        `${h.padStart(2, "0")}:${m}:${s}.${ms.padStart(3, "0")}`));
      inTimingBlock = true;
      continue;
    }
    if (inTimingBlock && line.includes("-->")) {
      out.push(line.replace(/-->/g, "--\\>"));
      inTimingBlock = false;
      continue;
    }
    out.push(line);
    if (line.trim() === "") {
      inTimingBlock = false;
    }
  }
  return `WEBVTT\n\n${out.join("\n").trim()}\n`;
}

/** Ensure a plain text document carries the WEBVTT magic header. */
export function ensureVttHeader(raw) {
  const text = normalizeText(raw);
  if (/^WEBVTT\b/.test(text)) {
    return text;
  }
  return `WEBVTT\n\n${text.trimStart()}`;
}

/**
 * A numeric character reference is track-authored text. Explicit-radix
 * parseInt is the total intake: malformed digits become NaN and the bounds
 * gate below refuses them; lone surrogates are unencodable and must not
 * reject the whole track.
 */
function decodeNumericEntity(entity) {
  const isHex = entity[2] === "x" || entity[2] === "X";
  const code = parseInt(entity.slice(isHex ? 3 : 2, -1), isHex ? 16 : 10);
  // Lone surrogates are unencodable - fromCodePoint would throw and one
  // hostile entity must not reject the whole track.
  if (!(code >= 1 && code <= 0x10ffff) || (code >= 0xd800 && code <= 0xdfff)) {
    return "\uFFFD";
  }
  return String.fromCodePoint(code);
}

function decodeCueText(text) {
  return text.replace(CUE_TEXT_RE, (match) => {
    if (match.charCodeAt(0) === 38) {
      return match.charCodeAt(1) === 35 ? decodeNumericEntity(match) : ENTITY_MAP[match];
    }
    return "";
  });
}

/**
 * Shape-stable settings default, fast-returned for cues with no settings tail
 * (the common case on track load). One shared frozen object with the same
 * 3-key object shape as populated settings: parseCueBlock's settings reads stay
 * monomorphic and the no-settings path allocates nothing. Consumers only read
 * the fields into cue objects, so sharing is safe.
 */
const DEFAULT_CUE_SETTINGS = Object.freeze({ line: 85, position: 50, align: undefined });

/**
 * A settings token is track-authored text, and these two fields land in CSS
 * custom properties at render time. The stored placement grain clamps its
 * overrides to the same 0-100 band; the parse intake now owns that bound too,
 * with one native Number.isFinite read + clamp instead of letting NaN or 1e9
 * reach the renderer. Both defaults match the shape-stable frozen default.
 */
const percentSetting = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 100) : fallback;
};

function parseCueSettings(settings) {
  const rest = settings.trim();
  if (!rest) {
    return DEFAULT_CUE_SETTINGS;
  }
  const parsed = { line: 85, position: 50, align: undefined };
  for (const token of rest.split(/\s+/)) {
    if (!token) {
      continue;
    }
    const colon = token.indexOf(":");
    if (colon <= 0) {
      continue;
    }
    const key = token.slice(0, colon);
    const value = token.slice(colon + 1);
    if (key === "line") {
      if (value.endsWith("%")) {
        parsed.line = percentSetting(value.slice(0, -1), 85);
      }
    } else if (key === "position") {
      parsed.position = percentSetting(value.endsWith("%") ? value.slice(0, -1) : value, 50);
    } else if (key === "align") {
      parsed.align = value;
    }
  }
  return parsed;
}

/**
 * Parse a WebVTT/SRT timecode ("HH:MM:SS.mmm", "MM:SS.mmm"; comma also
 * accepted as the fractional separator) into seconds.
 *
 * Manual charCode scanner instead of the anchored-regex + Number() shape:
 * the regex allocated a capture array (up to 4 groups) plus a Number() call
 * per field, and this runs a couple of times per cue line on track load.
 * Semantic match with the previous /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/
 * - the same inputs parse, the same garbage returns null.
 */
const ZERO = 48, NINE = 57, COLON = 58, DOT = 46, COMMA = 44;
const SPACES_RE = /^\s+$/;

function isDigitCode(c) {
  return c >= ZERO && c <= NINE;
}

function timecodeToSeconds(timecode) {
  const n = timecode.length;
  let f = -1;
  let colons = 0;
  for (let k = 0; k < n; k++) {
    const c = timecode.charCodeAt(k);
    if (c === DOT || c === COMMA) {
      if (f !== -1) {
        return null;
      }
      f = k;
    } else if (c === COLON) {
      if (f !== -1) {
        return null;
      }
      colons++;
    } else if (!isDigitCode(c)) {
      return null;
    }
  }
  if (f === -1 || colons < 1 || colons > 2) {
    return null;
  }
  const fdigits = n - f - 1;
  if (fdigits < 1 || fdigits > 3) {
    return null;
  }

  let i = 0;
  const field = () => {
    let val = 0;
    let count = 0;
    while (i < f && isDigitCode(timecode.charCodeAt(i))) {
      val = val * 10 + (timecode.charCodeAt(i) - ZERO);
      i++;
      count++;
    }
    return { val, count };
  };

  // H:M:S (2 colons) or M:S (1 colon). Two colons put the first group in hours.
  if (colons === 2) {
    const h = field(); // \d+
    if (h.count === 0 || i >= f || timecode.charCodeAt(i) !== COLON) {
      return null;
    }
    i++;
    const m = field(); // \d{1,2}
    if (m.count < 1 || m.count > 2 || i >= f || timecode.charCodeAt(i) !== COLON) {
      return null;
    }
    i++;
    const s = field(); // \d{2} exactly
    if (s.count !== 2 || i < f) {
      return null;
    }
    let ms = 0;
    for (let k = f + 1; k < n; k++) {
      ms = ms * 10 + (timecode.charCodeAt(k) - ZERO);
    }
    return h.val * 3600 + m.val * 60 + s.val + ms / 1000;
  }

  const m = field(); // \d{1,2}
  if (m.count < 1 || m.count > 2 || i >= f || timecode.charCodeAt(i) !== COLON) {
    return null;
  }
  i++;
  const s = field(); // \d{2} exactly
  if (s.count !== 2 || i < f) {
    return null;
  }
  let ms = 0;
  for (let k = f + 1; k < n; k++) {
    ms = ms * 10 + (timecode.charCodeAt(k) - ZERO);
  }
  return m.val * 60 + s.val + ms / 1000;
}

/**
 * Recognition of a cue timing line without a capture-heavy regex
 * (CUE_LINE_RE was removed: it ran a regex state machine with 3 capture groups
 * over every line of every block). A line is a timing line iff it contains an
 * arrow with the shape `(timecode) \s+ --> \s+ (end-timecode) (rest)` where
 * timecodeToSeconds mirrors the old pattern's shape constraints exactly
 * (`MM:SS` with `[.,]` + 1-3 fractional digits, `SS` exactly two digits, and
 * the end timecode's `\d{1,3}` is capped at three digits with any overflow
 * becoming settings text - matching the regex engine's backtracking).
 *
 * The unit's engine history, newest first: on Chromium 158 (V8) this manual
 * scanner is the measured winner over the single-exec regex twin that
 * briefly replaced it - the V8 ingest re-price (Dec 2026, the hotpaths corpus
 * mirror plus real SRT/prose/VTT corpora, exact cue-output and offset parity
 * on every collection and a 22-case hostile column with 0 mismatches) read
 * 4.94/6.97/2.49/8.68ms manual against the twin's 6.80/8.68/3.06/10.62
 * across dense/real/prose/VTT, so the twin pays 22-38% per parse on the
 * engine that now ships. The opposite direction was Gecko's: the Firefox-era
 * T2 reopen probe measured the twin 12-15% ahead on the tripwire shape, which
 * is why it landed; those numbers stay as dated truth for that floor. The
 * indexOf pre-guard stays the admission gate: no full parse runs on an
 * arrow-less line, the same guard the manual scanner opens with.
 */
function parseTimingLine(line) {
  const arrow = line.indexOf("-->");
  if (arrow < 0) {
    return null;
  }
  const before = line.slice(0, arrow);
  const left = before.trimEnd();
  // The pattern requires `\s+` between the start timecode and the arrow; a
  // tight `000-->` is not a timing line.
  if (left === before || !SPACES_RE.test(before.slice(left.length))) {
    return null;
  }
  const start = timecodeToSeconds(left);
  if (start == null) {
    return null;
  }
  // After the arrow, `\s+` then the end timecode token up to whitespace.
  const after = line.slice(arrow + 3);
  let k = 0;
  while (k < after.length && (after.charCodeAt(k) === 32 || after.charCodeAt(k) === 9)) {
    k++;
  }
  if (k === 0) {
    return null;
  }
  let m = k;
  while (m < after.length && after.charCodeAt(m) !== 32 && after.charCodeAt(m) !== 9) {
    m++;
  }
  const run = after.slice(k, m);
  let sep = -1;
  for (let q = 0; q < run.length; q++) {
    const c = run.charCodeAt(q);
    if (c === DOT || c === COMMA) {
      sep = q;
      break;
    }
  }
  if (sep < 0) {
    return null;
  }
  // `\d{1,3}` caps the fraction at three digits; any overflow is settings text
  // (the regex engine's backtrack into `(.*)`).
  let digits = 0;
  while (digits < 3 && sep + 1 + digits < run.length && isDigitCode(run.charCodeAt(sep + 1 + digits))) {
    digits++;
  }
  if (digits === 0) {
    return null;
  }
  const end = timecodeToSeconds(run.slice(0, sep + 1 + digits));
  if (end == null) {
    return null;
  }
  return {
    start,
    end,
    settings: parseCueSettings(run.slice(sep + 1 + digits) + after.slice(m))
  };
}

function parseCueBlock(block, offset) {
  const lines = block.split("\n");
  if (METADATA_BLOCK_RE.test(lines[0])) {
    return null;
  }
  for (let i = 0; i < lines.length; i++) {
    const t = parseTimingLine(lines[i]);
    if (t) {
      const shiftedEnd = t.end + offset;
      if (!(t.end > t.start) || shiftedEnd <= 0) {
        return null;
      }
      const content = decodeCueText(lines.slice(i + 1).join("\n").trim());
      if (!content) {
        return null;
      }
      return {
        start: Math.max(t.start + offset, 0),
        end: shiftedEnd,
        text: content,
        line: t.settings.line,
        position: t.settings.position,
        align: t.settings.align
      };
    }
  }
  return null;
}

/**
 * Parse a VTT (or SRT already normalized to VTT) document into cue objects
 * using a single forward line scan. Blank/whitespace-only lines end a block
 * (the `\n[ \t]*\n` separator the old split produced), a block whose first
 * line is NOTE/STYLE/REGION is skipped wholesale - regions deliberately: the
 * Chromium 158 floor exposes no VTTRegion interface at all (`VTTRegion` and
 * `VTTCue.prototype.region` both absent, probed Nov 2026; the Firefox 159/161
 * floors expose it), so a REGION block has no consumer here even before its
 * per-region layout fails to express in this engine's percent-anchored slot
 * model, and consuming the native surface would route the render through the
 * track path the feature keeps closed -, a cue is its timing line
 * plus the payload after it, and any later timing-looking line inside a
 * payload stays cue text. `offset` shifts every cue by a constant number of
 * seconds; cues pushed fully before zero are dropped, partially shifted ones
 * are clamped.
 */
export function parseSubtitles(text, offset = 0) {
  const src = normalizeText(text);
  const n = src.length;
  const cues = [];
  let timing = null;
  let blockStarted = false;
  let metadataBlock = false;
  let payload = null;

  const finishBlock = () => {
    if (timing && timing.end > timing.start) {
      const shiftedEnd = timing.end + offset;
      if (shiftedEnd > 0) {
        const content = decodeCueText(payload.join("\n").trim());
        if (content) {
          cues.push({
            start: Math.max(timing.start + offset, 0),
            end: shiftedEnd,
            text: content,
            line: timing.settings.line,
            position: timing.settings.position,
            align: timing.settings.align
          });
        }
      }
    }
    timing = null;
    blockStarted = false;
    metadataBlock = false;
    payload = null;
  };

  for (let cur = 0; cur <= n; ) {
    const nl = src.indexOf("\n", cur);
    const lineEnd = nl === -1 ? n : nl;
    const line = src.slice(cur, lineEnd);
    cur = nl === -1 ? n + 1 : nl + 1;

    let blank = true;
    for (let k = 0; k < line.length; k++) {
      const c = line.charCodeAt(k);
      if (c !== 32 && c !== 9) {
        blank = false;
        break;
      }
    }
    if (blank) {
      if (blockStarted) {
        finishBlock();
      }
      continue;
    }
    if (!blockStarted) {
      blockStarted = true;
      if (METADATA_BLOCK_RE.test(line)) {
        metadataBlock = true;
        continue;
      }
    }
    if (metadataBlock) {
      continue;
    }
    if (timing) {
      payload.push(line);
    } else {
      const parsed = parseTimingLine(line);
      if (parsed) {
        timing = parsed;
        payload = [];
      }
    }
  }
  if (blockStarted) {
    finishBlock();
  }
  return sortCues(cues);
}

/**
 * Cooperative variant of parseSubtitles for large track loads. Checks a
 * ~50ms time budget between blocks and, when spent, hands control back via
 * the shared yield_() facade (scheduler.yield, the one cooperative backend)
 * so a huge VTT/SRT parse never blocks video playback or paint. The
 * isInputPending early-yield this once OR'd into the budget check is
 * deprecated (MDN: may report false, a removal candidate; Google's own
 * guidance is scheduler.yield instead) and its known failure mode is our
 * primary topology - it never returns true for input dispatched to
 * cross-origin frames, where this script mostly runs.
 * Intentionally separate from parseSubtitles so the hot,
 * on-the-fly sync reparse (sync-offset stepper) keeps its zero-await fast path.
 */
const YIELD_BUDGET_MS = 50;
export async function parseSubtitlesAsync(text, offset = 0) {
  const cueText = normalizeText(text);
  const blocks = cueText.split(/\n[ \t]*\n/);
  const cues = [];
  let last = performance.now();
  for (let i = 0; i < blocks.length; i++) {
    const cue = parseCueBlock(blocks[i], offset);
    if (cue) {
      cues.push(cue);
    }
    if ((i & 127) === 0 && performance.now() - last > YIELD_BUDGET_MS) {
      await yield_();
      last = performance.now();
    }
  }
  return sortCues(cues);
}

function sortCues(cues) {
  // Packed-key native sort: the ordering job hands to the C++ TypedArray
  // sort (comparator-free; a numeric sort with no callback per spec). Each
  // key packs the start's millisecond value in the high bits and the input
  // index in the low 2^21 bits, so ascending key order IS (start,
  // input-index) order — Array.sort's stability for equal starts reproduced
  // exactly, parity asserted including ties in the delegation probe and
  // re-priced on the Chromium 158 floor: 15.76 vs the comparator's 31.96
  // ns/record at the 19k ingest scale (2.03×, order parity exact including
  // 13,819 equal-start ties). The
  // pack is order-preserving because starts arrive ms-quantized: textual
  // timing parse plus the 0.25s sync-offset vocabulary (shiftTime's clamp
  // to 0 stays on the grid), so Math.round(start * 1000) is the parse's
  // own resolution, exact in float64 far past any track's length. Two
  // starts closer than 1ms would tie by input index instead of
  // exact-float order — a sub-ms ordering window the presented-frame
  // crank cannot see. The 2^21 index slots cap cue counts two orders
  // above the ~19k/1.1MB ingest tripwire.
  const CUE_KEY_SLOTS = 2097152; // 2^21
  const n = cues.length;
  if (n < 2) {
    return cues;
  }
  const keys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    keys[i] = Math.round(cues[i].start * 1000) * CUE_KEY_SLOTS + i;
  }
  keys.sort();
  // Scatter-back rides held references: an in-place scatter would let a
  // permuted read observe an earlier write (the read position can run
  // behind the write position), so the refs pass through one scratch
  // array before committing.
  const ordered = new Array(n);
  for (let i = 0; i < n; i++) {
    ordered[i] = cues[keys[i] % CUE_KEY_SLOTS];
  }
  for (let i = 0; i < n; i++) {
    cues[i] = ordered[i];
  }
  return cues;
}
