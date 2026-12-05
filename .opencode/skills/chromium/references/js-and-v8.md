# JS and V8 on the gate engine

The project's rule (§5.1) is: if a native operation owns the job, the
implementation **is** that call. What follows is what that means on V8, with the
numbers that decided each entry. Firefox-era readings remain date-stamped truth
and are marked as such; **these are the Chromium readings**.

## The measured operator surface

All present on 158: `RegExp.escape`, `URL.parse` / `URL.canParse`,
`Promise.withResolvers` / `Promise.try`, `Object.groupBy` / `Map.groupBy`
(hostile keys land as own data properties on a **null-prototype** result),
`Set` algebra (`union`/`intersection`/`difference`/`symmetricDifference`/
`isSubsetOf`/`isDisjointFrom`), iterator helpers, Array copy verbs
(`toSorted`/`toReversed`/`toSpliced`/`with`), `findLast`/`findLastIndex`,
`structuredClone`, `Object.hasOwn`, `Symbol.dispose` / `await using`,
`AbortSignal.timeout` / `AbortSignal.any`, `scheduler.postTask` /
`scheduler.yield`, `crypto.randomUUID`, `checkVisibility`, `replaceChildren`,
`moveBefore`, `getAnimations({ subtree })`, `CloseWatcher`.

`crypto.randomUUID` is **Secure Context only**. On an insecure origin it is
`undefined` and calling it throws `TypeError`. `crypto.getRandomValues` ships
there, which is why `core.js` mints nonces through `randomNonce()` (randomUUID
first, `getRandomValues` + a module counter as the total fallback).

## Scheduler

| Reading | Chromium 158 |
| --- | --- |
| `postTask({ delay: 100 })` drift | ~1.0–1.3 ms |
| `AbortSignal.timeout(1200)` drift | ~0–1 ms |
| `AbortSignal.any` creation cost | ~2.6–7.3 µs |
| abort **before** a task starts | task never runs, promise rejects `AbortError` |
| abort **from inside** its own task body | no throw; the task still rejects `AbortError` |
| `yield` inside an own-aborted task | **rejects `AbortError`** — `yield_()`'s guard is load-bearing |
| yield already parked when an external abort lands | resolves normally |

That last pair is why the façade keeps **two controllers**: the release
controller may be aborted on the fire path, while the task's own signal must not
be aborted from inside the body (doing so rejects the completed task's promise).

Non-finite options are rejected outright: `postTask({ delay: NaN })` and
`{ delay: Infinity }` throw `TypeError`; `{ delay: -5 }` throws out of range;
`{ delay: true }` is coerced. Every current call site passes a named constant.

## Mutation and moves

- One `MutationObserver` callback per **turn**, coalescing everything: 5,000
  appends in one task = one callback with 5,000 records; four rAF-separated turns
  = four callbacks.
- `attributeFilter` is applied engine-side: a filtered subtree observer woke **0
  times** over 402,000 unrelated writes.
- `Element.moveBefore` delivers `removed: 1` → `added: 1` for same-parent and
  cross-parent moves, flips `parentElement` on the cross-parent form, and keeps
  the subtree state. `document.moveBefore` on a parented child, and any
  detached-parent call, throw `HierarchyRequestError`.
- A whole `DocumentFragment` append coalesces into **one** record whose
  `addedNodes` carries every node; N individual `appendChild` calls produce N
  records. The feed's downstream pipes walk `addedNodes`, so both shapes survive.

## Real limits

| Limit | Chromium 158 |
| --- | --- |
| `Function.apply` argument count | 123,637 ok / **123,638 throws** |
| DOM's `PUSH_APPLY_LIMIT` | 65,536 (≈53 % margin below the ceiling) |
| `push.apply` cost | 0.87 / 0.95 / 0.80 ns/record at 100 / 1,000 / 10,000 |
| index-walk cost | 1.24 / 1.64 / 1.50 ns/record at the same sizes |
| at the 65,536 cap | walk wins (~1.2 vs ~3.0 ns/record) |

So `apply` is the fast path **below** the cap, and the walk is both the safe arm
above it and the faster one there.

## Allocation decisions, as measured on V8

| Candidate | Reading | Verdict |
| --- | --- | --- |
| Reuse a `CustomEvent` for Fan emits | ~1,458 vs ~1,660 ns/emit (~12 %) | **declined** — a listener that re-emits synchronously throws `InvalidStateError` on a pooled instance, and the settings bus is exactly that shape |
| `structuredClone` per record | ~780 ns vs ~10 ns spread copy (~78×); JSON ~310 ns (~31×) | declined — copy-on-write descent |
| `Object.entries` vs `for…in` + `hasOwn` | ~13.6 vs ~19.1 ns/op (prebuilt 3 keys), ~28.3 vs ~33.9 (fresh) | **adopted** for the tiny attr maps in `el()`, `createElement`, `setFields` |
| `findLastIndex` with a JS predicate | ~166 ms vs ~16 ms manual over 20 passes of 2M elements | declined — callback re-entry tax is real on V8 (unlike the Gecko reading) |
| Packed `Float64Array` key sort | 15.76 vs 31.96 ns/record at 19 k cues (2.03×) | **adopted** in `sortCues` (ties ride the low-bit index) |
| Regex timing-line twin | 6.80 / 8.68 / 3.06 / 10.62 ms vs the manual scanner's 4.94 / 6.97 / 2.49 / 8.68 ms | **reversed on V8** — the manual charCode scanner is shipped |
| `Intl.DateTimeFormat` for h:mm:ss | ~305 ns/call vs ~13 ns concat | declined |
| `Intl.DurationFormat` | ~706 ns and it will not produce `h:mm:ss` | declined |

Cursor for any re-pricing: **measure on V8 and say so.** Two of the entries above
inverted when the engine changed, which is exactly why the records carry the
engine name.

## Custom-property writes

On a 4,200-node descendant tree:

| Operation | Cost |
| --- | --- |
| clean rect read | ~200 ns |
| same-value `setProperty` | ~267 ns (the engine skips the flush; the API call itself is the cost) |
| **changed** custom property | ~241 ns/**node** (~1.01 ms) — the invalidation walks every inheriting descendant |
| changed class / attribute | ~1.53 µs, element-local |

The `cssVarSyncer`'s map-diff (write only on flip) is what keeps that tree-wide
flush off the per-render path.

## Keyboard, pointer, and IDL admission

- Pointer `clientX`/`clientY` and wheel `deltaY` are **non-unrestricted**
  doubles: `new PointerEvent(…, { clientX: NaN })` and `{ deltaY: Infinity }`
  throw `TypeError` at dictionary conversion. The engine is the admission gate
  for the gesture stream.
- `movementX` is **not engine-gated** (a loose init member): on Chromium 158 a
  NaN/Infinity init coerces to `0` and a finite init is honored verbatim
  (`check/.tmp/movement-witness-probe.mjs`; Firefox 159 differed — NaN rode
  through — which is why the case records both readings). It is inert only
  because no consumer reads `movement*`; a future reader must add its own bound.
- `CloseWatcher`: `cancel` and `close` both deliver **inside the keydown**
  dispatch; a page's capture-phase `stopPropagation` cannot shadow the close
  request. An Esc-path `cancel` is `cancelable: true`, but `preventDefault()` on
  it does **not** suppress close; a prevented `cancel` on the programmatic
  `requestClose()` path **does**.
- Keyboard repeat: guard with `event.repeat` rather than debouncing.

## Page lifecycle and other engine facts

| Fact | Chromium 158 |
| --- | --- |
| `onfreeze` / `onresume` / `document.wasDiscarded` | exposed — the freeze arms stay retired by product decision |
| LoAF (`long-animation-frame`) | exposed — the `DebugRuntime` LoAF arm stays retired (no consumer) |
| `HTMLMediaElement.fastSeek` | absent |
| `document.getAnimations({ subtree: true })` | present (probe surface) |
| `checkVisibility()` | present |
| `getCoalescedEvents` / `getPredictedEvents` | present; `pointerrawupdate` fires 1:1 with `pointermove` over real driver strokes |
| Custom-element callbacks | fire on detach, re-insert, cross-parent `moveBefore`; the one invisible shape is eviction while the container itself is detached |
