# Native engine operators ("C++ operators") on Firefox 162

"Native operator" here means an operation whose real work is done by Gecko
or SpiderMonkey C++ rather than by a JavaScript loop: selector matching,
style/layout queries, DOM mutation verbs, the scheduler, the regexp engine,
and the newer ECMAScript builtins (grouping, copy verbs, typed-array sort,
disposables). Firefox exposes far more of these than Blink-era advice assumes.

The rule that follows from the measurements below: **use the operator when it
owns the whole job; do not assume it is faster for a partial job.** Several
native devices (deep clone, `Intl` formatting, iterator-helper chains) are
materially slower than the hand-written shape, and several are parity-only.

All numbers were measured on **Firefox 162.0, macOS, headless, geckodriver,
2026-12-09** with dedicated probes (scripts were throwaway and live under
`check/.tmp/`, uncommitted). Read them as shape and ratio, not as benchmark
constants: the page-realm clock quantizes to **1 ms**, repeat passes on this
machine spread up to ~2×, and only totals ≥ ~20 ms are reliable. Ratios were
stable across passes; absolute ns were not.

## How to measure on this floor (do this before trusting any number)

```js
// The page clock is quantized to 1 ms. Size the batch, then divide.
const now = () => performance.now();
const bench = (fn, minMs = 25) => {
  let n = 1, ms = 0;
  for (;;) {
    n *= 2;
    const t = now();
    for (let i = 0; i < n; i++) fn(i);
    ms = now() - t;
    if (ms >= minMs) break;
  }
  return ms / n; // ms per call
};
```

- Warm up before timing; the first pass pays JIT/IC setup.
- Give both arms a **corpus that does equal work**. An all-miss predicate
  makes `findLastIndex` and a manual loop both walk N; an early match makes
  the reverse-scanning verb look infinitely fast when it is only short.
- Assert parity (`JSON.stringify(a) === JSON.stringify(b)` or an exact count)
  before comparing times. A predicate returning a number will make `some()`
  exit at the first truthy element and silently time the wrong algorithm.
- `performance.now()` costs ~0.4 µs per read and `Date.now()` ~40 ns; do not
  call either inside the measured body.
- `about:blank` has a reduced interface set; run probes on a real
  `http://127.0.0.1` page.

## Selection and traversal

| Operator | What it buys | Measured shape (162) |
| --- | --- | --- |
| `el.closest(list)` | one C++ fewest-hops ancestor-or-self walk through light DOM and shadow-internal trees | ~0.16–0.22 µs for a 16-hop chain; ~0.22 µs on a miss |
| `el.matches(list)` | one C++ match over a whole selector list | ~0.16 µs (1 selector) → ~0.3 µs (15) → ~0.76 µs (60) → ~1.3 µs (120) |
| `document.querySelectorAll(scope)` | scoped subtree search | native subtree walk; prefer over `querySelectorAll("*")` + filter |
| `el.getAnimations()` | element-scoped animation enumeration | cheap per-element scan; prefer it to a manual animation registry |

Selector-list cost in 162 is roughly **linear in list length** (~6–11 ns per
extra selector at these lengths) and the whole list is compiled/cached when
the selector is a stable string. A fresh, never-seen selector string costs
about an order of magnitude more on first use — keep selector strings in
module constants, do not build them per call.

**Hit position:** on 162 an early hit in a 60-selector list measured ~0.55×
the cost of a hit at the last position. A Firefox 159 substrate audit had
recorded a flat whole-list charge, so treat early-exit discounting as
engine-version-sensitive and measure if your list order matters. Ordering a
hot list "most likely first" is at worst neutral on these numbers.

`closest()` is the replacement for hand-rolled `parentNode` walks. It cannot
answer two shapes: an anchor **above the video's shadow host** (a boundary
crossing) and **detached** elements. Those still need a composed
`parentNode`/`.host` walk. The answer of `closest()` on an in-tree element is
by construction the fewest-hops answer.

## Style, layout, and geometry

| Operation | Measured (162) | Meaning |
| --- | --- | --- |
| clean `getBoundingClientRect()` read | ~0.3–0.55 µs | no pending style/layout work |
| write + one read | ~4–8 µs on a small box | pays one style+layout flush |
| write + two reads | ≈ write + one read | the second read is free inside the same flush window |
| write + `checkVisibility()` | ~1.4–2.4 µs | flushes style, but builds no box |
| same-value custom property + read | ~0.8–1.2 µs | the engine skips same-value invalidation; you pay only the write API call |
| changed custom property + read on 4,200 inheriting nodes | **~0.75–1.3 ms** | ~200–300 ns per inheriting node, even with no `var()` consumer |
| class toggle + read on the same tree | ~0.7–1.2 µs | element-local invalidation |

The actionable facts:

- **Batch reads.** Read once per invalidation window and cache the rect.
  Additional reads before the next invalidation cost nothing extra.
- **`checkVisibility()` is cheaper than a rect** when you only need "is it
  rendered". It still flushes pending style.
- **Custom-property writes are not free.** A changed custom property
  invalidates the whole inheriting subtree in 162. Write it only when the
  value actually changes (compare first), and prefer a class or a single
  consumer element when the value is element-local.
- Geometry values that describe the *visual* box (including transforms) come
  from `getBoundingClientRect()`. `offsetWidth`/`offsetHeight` are untransformed
  layout numbers; they are not interchangeable.
- `ResizeObserver` delivers the box, so do not read a rect again for the same
  element in the same batch. (The 159 audit measured delivered `borderBoxSize`
  reads at a rect read's cost inside one batch; re-check on a new floor.)

## DOM mutation and observation

| Operator | Measured (162) | Notes |
| --- | --- | --- |
| 5,000 same-turn `appendChild` + one `MutationObserver` | 1 callback, 5,000 records | coalescing is per microtask checkpoint/turn |
| `attributeFilter` subtree observer vs 200,000 unrelated writes | **0 wakes** | filtering happens in C++; unrelated host churn never wakes you |
| `replaceChildren(...nodes)` | native clear/insert | replaces `removeChild` loops and `textContent = ""` reparses |
| `moveBefore()` | state-preserving move | ships 144; delivers the same removed+added record pair as a manual move |
| `push.apply(dst, src)` | 500,000 ok / 500,001 `RangeError` | the engine's applied-args ceiling on 162 |

Practical consequences:

- One observer per scope, not one per element; let the engine coalesce.
- Scope observers with `attributeFilter` or a container subtree rather than
  filtering in JS on every record.
- A whole `DocumentFragment` append delivers **one** record whose
  `addedNodes` carries every node; a loop of `appendChild` calls delivers one
  record per call. Downstream code must handle both record shapes.
- `moveBefore()` keeps state (focus, selection, iframes, shadow roots) and is
  the right verb for reordering live UI. A cross-parent `moveBefore()` also
  works in 162 and still delivers the standard removal/addition pair.

## Scheduling, abort, and dispatch

| Operator | Measured (162) | Notes |
| --- | --- | --- |
| `scheduler.postTask()` priority | all 20 `user-visible` tasks ran before the first `background` | absolute, not probabilistic |
| `postTask({delay})` drift | median 0 ms, max 1–3 ms | over a 20 ms delay |
| `EventTarget.dispatchEvent` | ~0.14–0.22 µs + ~0.1–0.17 µs per listener | delivery dominates |
| `scheduler.yield()` under external abort after parking | resolves normally; the task completes | abort does not reject an already-parked yield |
| aborting your own task before `yield()` | `yield()` rejects `AbortError` | the reason to keep a separate release controller |

- `postTask` validates options: `delay: NaN` or `Infinity` throws a
  `TypeError`; negative delays are out of range. Keep delays as named
  constants.
- `AbortSignal.timeout()` and `AbortSignal.any()` are the composition verbs;
  do not build timer+flag ladders.
- Listener dispatch is linear in audience. A hot event with 100 listeners
  costs ~10–17 µs per emit on this floor, so fan-out size is a design
  decision, not an implementation detail.

## JavaScript builtins (SpiderMonkey)

Presence was probed on 162.0; BCD may lag for the newest rows. The 162
release itself added no builtins — its only JavaScript change is the regex
boundary assertions below. The rest of this table predates the floor and is
included because these surfaces are still routinely mis-reported as missing
in Firefox.

| Operator | Replaces | Notes |
| --- | --- | --- |
| `Array.prototype.toSorted/toReversed/toSpliced/with` | `slice()` + in-place verb | copy verbs; use when callers must not observe mutation |
| `findLast` / `findLastIndex` | reverse loop | callback tax measured at parity; the win is direction, not speed |
| `Object.groupBy` / `Map.groupBy` | bucket loops | result has a **null prototype**; hostile `__proto__` keys are inert own data properties |
| `Map.prototype.getOrInsert` / `getOrInsertComputed` | has/get/set trio | present on 162 |
| `Set` methods (`union`, `intersection`, `difference`, `symmetricDifference`, `isSubsetOf`, …) | membership loops | only when the predicate is pure membership |
| `Iterator.from`, `Iterator.zip`, `Iterator.concat`, `chunks`, … | manual iteration | **slower** than an index loop (161-floor measurement: ~5× for array verbs, ~15× for an `Iterator.from` chain); see declines |
| `Promise.withResolvers` / `Promise.try` | executor boilerplate / sync-throw wrapper | `Promise.try` aligns with `Promise.resolve` |
| `Promise.allKeyed` / `allSettledKeyed` | keyed `Promise.all` bookkeeping | present on 162; new surface, feature-test |
| `structuredClone` | deep copy | correct for graphs/cycles, **slower** than a spread for flat records |
| `RegExp.escape` | hand-rolled regex escaping | escapes every metacharacter; see regex section |
| `Error.isError` / `Error.captureStackTrace` | `instanceof` / manual stacks | present on 162; `captureStackTrace` is non-standard (V8-compat) |
| `Math.sumPrecise` | naive float summation | exact rounding; `[0.1,0.2,0.3]` → `0.6` |
| `JSON.rawJSON` / `JSON.isRawJSON` | string concat to preserve numeric text | `JSON.rawJSON("1.0")` serializes `1.0` |
| `Uint8Array.fromBase64/fromHex/toBase64/toHex` | atob/btoa + char loops | native base64/hex |
| `ArrayBuffer.transfer/resize/detached/maxByteLength` | manual reallocation | resize only when `maxByteLength` was set |
| `Atomics.pause` / `waitAsync` | spin loops / blocking wait wrappers | workers only |
| `Temporal` | Date math | full namespace present on 162 |
| `DisposableStack` / `AsyncDisposableStack` / `Symbol.dispose` / `using` | manual try/finally teardown | `using` is const-like since 156 |
| `Float16Array`, `f16round` | manual half-float packing | |
| `String.prototype.isWellFormed/toWellFormed` | surrogate checks | lone surrogates stay intact through JSON and structured clone |

### Sorting: the packed-key trick

`Array.prototype.sort` with a comparator costs ~100–145 ns/record; a
`Float64Array` default sort is numeric, comparator-free, and measured
~23–40 ns/record (≈3.5–4× faster, 200k records). Pack
`sortKey * 2^21 + inputIndex` into a `Float64Array`, `sort()`, then scatter
back through held references. The input index in the low bits makes ties
deterministic regardless of sort stability, and the `2^21` scale keeps the
key exact in float64 for millisecond-quantized times (safe to 2^53).

This is worth it only when sorting is already a real cost; a comparator over
a few hundred rows is noise.

## Regexp on 162

**Buffer boundary assertions** (`\A`, `\z`, `\Z`) are **Unicode-mode only**.
They ship in 162 (bug 2059792, `fixed` for 162) but parse only with the `u`
or `v` flag:

```js
/\Afoo\z/u.test("foo");           // true
/\Afoo\z/u.test("foo\n");         // false  (immune to /m)
/foo\Z/u.test("foo\n");           // true   (end, or before ONE final line terminator)
/foo\Z/u.test("foo\n\n");         // false
/foo\Z/u.test("foo");             // true
new RegExp("\\A").test("a");      // FALSE — non-unicode: identity escape "A"
new RegExp("\\A", "u").test("a"); // true
new RegExp("\\q", "u");           // SyntaxError (strict unicode escapes)
```

- `\A` = start of input; `\z` = absolute end; `\Z` = end or before a single
  trailing line terminator. None are affected by `m`.
- In non-unicode mode, annex-B identity escapes make `\A` the letter `A` and
  `\Z` the letter `Z`. A feature test written as
  `new RegExp("\\A").test("a")` therefore returns **false on a build that
  supports it**. Test with the `u` flag: `new RegExp("\\A", "u").test("a")`.
- BCD still marks `javascript.regular_expressions.buffer_boundary_assertion`
  as `preview` with a pref flag; the 162 release build ships it regardless.
  Trust the build probe over the table for this row.

Other verified regexp facts (162):

| Surface | Status |
| --- | --- |
| `v` flag (unicodeSets) | shipped 116; present |
| Modifiers `(?i:…)`, `(?-i:…)` | shipped 132; present |
| `RegExp.escape` | shipped 134; `"a+b.c"` → `"\x61\+b\.c"`, `"{2}.com"` → `"\{2\}\.com"` |
| `RegExp.prototype.compile` | present (Annex B) |
| Lookbehind | shipped 78 |
| `hasIndices` (`d`) | present |
| `\A`/`\z`/`\Z` | 162, unicode mode only (above) |

`RegExp.escape` output begins with `\x61`-style hex for a leading
alphanumeric so the result cannot merge with a following quantifier; do not
compare escaped strings by hand — compare behavior.

## Text and formatting: keep the concat

`Intl.DateTimeFormat` is **roughly 7–15× slower** than integer arithmetic
plus string concatenation for `h:mm:ss` (measured ~260–430 ns vs ~25–37 ns per
call). `Intl.DurationFormat` is slower still (~0.6–0.7 µs) and its `digital`
style does not produce a bare `h:mm:ss` composite. Use `Intl` when you need
locale-correct dates/numbers/units; do not use it as a formatter for a fixed
machine format.

## Deep copy: spread beats clone for flat records

Per 1,000 flat cue-shaped records (162):

| Method | Time | Relative |
| --- | --- | --- |
| `{ ...record }` per row | ~35–55 µs | 1× |
| `JSON.parse(JSON.stringify(x))` | ~0.2–0.3 ms | ~5× |
| `structuredClone(x)` | ~0.5–0.8 ms | ~10–15× |

`structuredClone` is the right tool for cycles, `Map`/`Set`/`Date` graphs, and
transferables — not for copying a flat row. Note it preserves lone surrogates
exactly; the `DataCloneError` class is not reachable through strings on this
floor. Symbols and functions **do** throw `DataCloneError` synchronously at a
`postMessage`/port call, so type-gate payload fields before posting.

## Hostile-input gates the engine already provides

- **WebIDL dictionary conversion is an admission gate.** In `PointerEventInit`
  and `WheelEventInit`, `clientX`/`clientY`/`deltaY` are restricted doubles:
  `NaN` or `Infinity` throws `TypeError` at construction. A page cannot inject
  a non-finite coordinate. (`movementX` is an **unrestricted** double: it
  accepts `NaN`, and on 160+ it reads back as **0**. Verify before relying on
  either the throw or the passthrough.)
- **`URL.parse()` / `URL.canParse()` are total.** They return `null`/`false`
  on the same inputs that make the `URL` constructor throw, including lone
  surrogates and out-of-range ports. Use them at intakes instead of
  try/catch.
- **`Object.groupBy` results are null-prototype.** Keys like `__proto__` and
  `constructor` become ordinary own data properties. No pollution gate is
  needed on the result.
- **`AbortSignal.any()`** composes signals in one native call; do not merge
  listeners by hand.

## Measured declines (do not "optimize" these back)

| Candidate | Why it loses on 162 |
| --- | --- |
| `structuredClone` for flat records | ~10–15× a spread |
| `Intl` formatters for fixed formats | ~10× a concat |
| Iterator-helper chains (`Iterator.from().filter().map()`) | ~5–15× an index loop; wrapper allocation per stage |
| `findLastIndex`/`some` vs an index loop | parity, not a win; the callback tax is ~0 |
| `Object.entries` vs `for…in` + `Object.hasOwn` | ~3× slower for attribute-shaped walks |
| Fresh selector string per call | ~10× a cached selector string |
| `push.apply` beyond 500k args | `RangeError` at 500,001 |
| `setProperty()` with an unchanged custom property | skipped by the engine, but still pays API cost; compare first |
| Caching to avoid a second read in the same invalidation window | the second read is free; a cache only pays across windows |

The general shape: **engine operators win when they replace the whole job**
(selector walk, layout flush, sort, regexp parse, mutation batch); they lose
when they are used as a convenience wrapper around a few scalar operations.

## Refresh procedure

1. Re-run the two probe shapes on the new build (real page, not `about:blank`):
   selection, style/layout, dispatch, mutation, scheduler, sort, copies,
   WebIDL, and the builtin-presence set.
2. Re-derive only the rows whose **ratio** changed; absolute ns are not
   portable across machines.
3. For a newly shipped operator, check `browser-compat-data`
   (`javascript/builtins/<Name>.json`, `api/<Interface>.json`,
   `css/properties/<prop>.json`) and then confirm on the build — BCD's
   `preview`/`flags` rows lag release builds (the 162 regex boundaries are
   the current example).
4. When a row flips, update this file **and** the measured-facts summary in
   [apis](apis.md). Keep older numbers as date-stamped history; do not
   overwrite them silently.

Cross-links: [apis](apis.md) for versioned API support,
[gecko](gecko.md) for why these paths live in C++,
[release-162](release-162.md) for the 162 delta.
