# CSS engine surfaces the HUD rides

Everything here was measured on the gate engine (Google Chrome 158.0.8127.108 /
Chromium 158) unless it says otherwise. The sheet is
`src/shell/chrome/styles.css`, adopted once and upgraded monotonically by
`ShellStyle` in `src/shell/chrome/mount.js`.

## Sheet adoption model

- One `CSSStyleSheet` object (`replaceSync`), adopted at **document** level and
  into the shell host's **shadow root**.
- `@property` registrations only take effect from **document** adoption. A
  shadow-only adoption registers nothing. This is why `warmStyles()` adopts at
  the document first — it is load-bearing, not ceremony.
- `@container` **size** and **style** queries both evaluate from adopted sheets
  (document or shadow) on 158, provided `@property` came along at document level.
- Cascade: an unlayered adopted rule beats an unlayered `<style>` twin; a **layered**
  adopted rule loses to unlayered `<style>`. The compact-reader pocket that used to
  ride a real `<style>` carrier is gone; its ordered unit now lives in the sheet's
  layered tail (`@layer pf-hud { @scope (.pf-hud-layer) { … } }`).
- `replaceSync` propagation to 100 shadow roots ≈ 2 µs/root; re-adopting a fresh
  sheet per root ≈ 3 µs/root. Adopt-once + replace is both simpler and cheaper.

## `@scope` and anchor positioning — the recorded blocker

- An **anchor declared inside a `@scope`d adopted sheet does not resolve**
  (`anchorName` computes `"none"`). Unscoped adopted sheets and real `<style>`
  carriers do resolve.
- Gecko additionally needed a structural re-plan at pose-claim time; on Chromium
  the scoped-adoption limit is the binding one.
- No live consumer exists: the pointer-anchored scrub readout was shipped, then
  reverted by user direction. Any future retry must resolve the anchor outside a
  scoped adopted sheet.

## View transitions — and the shadow-root capture limit

`startViewTransition()` captures snapshots of the **light DOM**. On Chromium 158 an
element inside an open shadow root is **not captured**, even when it carries a
`view-transition-name`. Chrome 161 adds `startViewTransition({ shadowRoots })`;
on 158 that option is **accepted and silently ignored** (no throw, no capture).

Measured (`check/.tmp/vt-shadow-probe.mjs`, replica):

| Target | Captured |
| --- | --- |
| light-DOM element with `view-transition-name: vt-light` | yes — `::view-transition-group(vt-light)` created |
| shadow-root element with `view-transition-name: vt-shadow` | **no** — only the `root` group exists |
| `{ shadowRoots: [root] }` option on 158 | accepted, ignored |

Measured against the **real bundle** (`check/.tmp/panel-vt-probe.mjs`): the panel
lives inside `PfShellHost`'s shadow root, the panel hotkey flip delivers its type
(`pf-panel-open` / `pf-panel-close`) and flips the DOM, but the created pseudo
animations are only `::view-transition-group(root)`, `-new(root)`, `-old(root)`.
**No `pf-panel` group is ever created**, so the sheet's
`:root:active-view-transition-type(pf-panel-open)::view-transition-new(pf-panel)`
directional motion never paints.

What still works and is pinned by the `menus` battery row: the types are real
(`ViewTransition.types` is a live `ViewTransitionTypeSet`), the sheet carries
readers for both words, and the resting ink is byte-identical across the flip.

The motion now comes from a shadow-root-safe surface: `.pf-panel` carries its
own class-driven transitions. The closed base rule is the exit pose on
`--pf-ease-out`, `.pf-open` is the enter spec on `--pf-ease-bounce`, and
`@starting-style` sets the from-below start — CSS reads the transition from the
after-change style, so each direction gets its own duration **and** curve while
the endpoint pose and ink stay identical. `open()`/`close()` flip synchronously
(no UA-scheduled callback, so no destroy-between-scheduling race). The
view-transition surface (`view-transition-name`, the `::view-transition-*`
keyframes, the typed `:active-view-transition-type()` rules, and the
`startViewTransition` wrapper) was removed wholesale. The lesson: on 158, a
view-transition-driven effect that targets a shadow-root element is dead on
arrival — animate the element's own CSS instead, or move the surface to the
light DOM.

Other shipped view-transition facts:

- `{ types: [...] }` works (`Shipped: 158`), and `:active-view-transition-type()`
  matches on `:root`.
- The UA clips a transition itself when one is already running (an overlapping
  flip's `ready` rejects) — so both flips are null-guarded against the
  destroy-between-scheduling-and-callback window.

## Discrete transitions and `@starting-style`

- Cue enter fades for real: `transition` + `@starting-style` + `display
  allow-discrete` produces an opacity/translate tween into the resting pose.
- Cue **exit** across a `display: none` flip creates **no** transition on Chromium
  158 — the element is gone from the first frame. A visible cue's removal is
  instant; only the motion lane is animated, never the anchor lane.
- Unregistered custom properties animate **discretely** by spec; a smooth numeric
  ramp requires `@property` registration.

## Scroll-driven animations

- `animation-timeline: scroll(nearest)` with a `0px 24px` range works.
- The R4 scroll-edge band animates a registered `<percentage>` and must divide by
  **`100%`**, not `1%`: `calc(var(--pf-scroll-edge) / 1%)` yields 0–100 and
  clamps to `0 | 1`, i.e. a hard on/off instead of a 24 px ramp. (This exact bug
  shipped once; the divisor is now `100%`.)

## Anchor positioning

Shipped on 158 (`anchor-name`, `position-anchor`, `position-area`,
`position-try-fallbacks`, `position-visibility`, `anchor-center`). Geometry reads
come from the untransformed layout box, so a transformed anchor parks its
positioned element at the static fallback. No live consumer.

## Other floor surfaces in the sheet

| Surface | Constraint |
| --- | --- |
| `text-box-trim: trim-both` + `text-box-edge: cap alphabetic` | section labels; height assertions use a zoom-immune ratio band |
| `zoom` (automatic `@container pf-stage` ladder: 1 → 1.15 at ≥1400 px → 1.3 at ≥2400 px) | panel + toast; rects scale, computed radii/font-size stay authored px; the panel's own density query reads the unzoomed layout box |
| `text-wrap-style: balance` | cue text + panel hint; reflows line breaks only (line count/height unchanged) |
| `scroll-snap-type: y proximity` + `scroll-snap-align: start` | History list; `proximity` keeps free scrolling; Firefox computed-form elision does not apply on Chromium |
| `scrollbar-width` | panel: `none` (the R4 band is its scroll affordance); `.pf-history-list`: `thin` + `scrollbar-color` (no band, so its bar is the only affordance) |
| `content-visibility: auto` + `contain-intrinsic-size: auto 56px` | history cards |
| `color-mix()` | HUD ink/tokens; multi-color form is a 161 feature |
| `overflow: clip auto` | order is x then y (verified by scrollability) |
| `env(safe-area-inset-*)` | engine-owned and not overridable; bridged into `--pf-safe-*` tokens under fullscreen |
| `::backdrop` | UA default already black — undeclared, deliberately |
| SVG `focusable="false"` | **inert on Blink** (not an IDL property); `aria-hidden` carries the contract |

Measured on the gate engine (`check/.tmp/css-ledger-verify.mjs`), the set the
Firefox-era ledger had recorded as **NOT SHIPPED** actually ships on 158:
`corner-shape` (real keywords `round`/`squircle`/`scoop`/`bevel`/`notch`/`square`
and `superellipse()` — **`inset` is not one**; `squircle` computes to
`superellipse(2)`), `interpolate-size:
allow-keywords`, `calc-size()`, and `text-wrap-style: pretty`. The tree's
declines on them are therefore **product** decisions (opaque ink, fixed radii,
deliberate typography), not availability verdicts, and their battery rows are
expressed as Chromium floor truths. (`balance`, `margin-trim`, `text-box-trim`
and `zoom` ship too, and the sheet uses them.)

Not shipped on 158 (measured false) — do not use: `line-clamp` (161),
`random-item()` (161), and multi-color `color-mix()` (161; the two-color form
the HUD uses is fine).

## HUD law, as it interacts with the engine

- R1 zero `backdrop-filter`; R3 one opaque resting ink; R4 one sanctioned
  gradient (the scroll edge); R5 derived concentric radii; R6 largest radius on
  the panel; R7 title-case headers; R9 measured contrast, not screenshots.
- The sheet is minified by `minifyCss` (see `esbuild.config.mjs`) with two
  grammar rules: keep whitespace before `(`/`)` when an identifier-ish token
  precedes/follows, and keep whitespace around calc's `+`/`-`. A violation ships
  inert media blocks. Avoid parenthesized calc subtractions in new rules — the
  flat sum chain `calc(50% + var(--a) / 2 - var(--b) / 2)` survives minification.
