# Design languages: Liquid Glass and Material 3 Expressive

Design vocabulary for an immersive HUD, sourced Dec 2026 and reconciled with the
Chromium 158 floor and the HUD design law. This file is **not** floor truth on
its own: every value that becomes CSS is checked against a floor probe, and every
value that conflicts with HUD law is recorded as a **product tension**, not a
capability gap.

Sources, date-stamped:

- Apple HIG Markdown endpoints `.../human-interface-guidelines/materials.md`,
  `.../motion.md`, `.../color.md`, plus SwiftUI *Applying Liquid Glass to Custom
  Views* (read Dec 6 2026).
- Google `material-components/material-web`
  `tokens/versions/latest/sass/` — **Material 3, Version 34.0.21** (read Dec 6
  2026).
- Engine: Google Chrome `158.0.8127.108` (headless). Probe artifacts under
  `check/.tmp/design-floor-probe{,2}.mjs`.

The HUD it targets is `src/shell/chrome/styles.css`. Tokens cited below are the
shipped ones (sheet `#0e0e10`, radii 16/12/8/5/pill, fonts 10–14 px, ease
`0.15s`/`0.22s`/`0.16s`, spacing 4/6/8/10 px, z 2/3/4).

---

## Apple Liquid Glass

The model: a **functional layer** for controls and navigation that floats above
the **content layer**, letting content scroll and peek beneath it for depth — a
clear hierarchy between interactive elements and content.

Rules the HIG states outright:

- **Don't use Liquid Glass in the content layer.** Use standard materials for
  content surfaces. The one exception: a transient interactive control (slider,
  toggle) takes a Liquid Glass appearance *while active*, to emphasize the
  interaction.
- **Use it sparingly.** The material exists to draw attention to the content
  beneath, so overusing it in many custom controls distracts from that content.
  Limit it to the most important functional elements.

Two variants:

| Variant | Behavior | Use for |
| --- | --- | --- |
| **regular** | blurs **and adjusts luminosity** of background content for legibility | components with significant text (alerts, sidebars, popovers); most system components |
| **clear** | highly translucent; keeps visually rich background prominent | floating above **media** (photos/video) — the immersive case |

Clear over **bright** content wants a **dark dimming layer at 35 % opacity**
(SwiftUI `Glass.clear`); over sufficiently dark content, or when AVKit's own
media controls already dim, no layer is needed.

**Color**: Liquid Glass has **no inherent color**; it takes color from the content
directly behind it, so a tinted element reads as colored/stained glass. Tint is
the system's emphasis tool (the primary call-to-action), and symbols/labels on
the glass can carry color too.

**Motion**: Liquid Glass responds to **direct touch with greater emphasis** (the
tactile feel) and produces a more subdued effect for trackpad/indirect input.
Motion should be purposeful — status, feedback, instruction — never decoration.

### On the 158 floor, and against HUD law

- `backdrop-filter` **ships** on 158 (probed true). Liquid Glass's defining
  mechanism is buildable here.
- HUD law **R1 bans every `backdrop-filter` surface**, and R3 fixes one opaque
  resting ink. So Liquid Glass verbatim is a **redesign decision that reopens
  R1**, not a missing capability. Do not adopt its blur/translucency to "match
  Apple" without that direction and its own resource justification.
- What transfers **without** the blur, and is R1-legal:
  - the **functional-layer / content-layer split** (the HUD already is the
    functional layer over the video);
  - the **dimming idea** as flat ink or a flat scrim (opaque, no filter) when
    chrome sits over a bright frame;
  - **tint as emphasis** for a primary action (a flat tinted fill, not a filter);
  - **touch-emphasized motion** (already the direction of the gesture engine).

---

## Material 3 Expressive

### Motion — duration tokens (ms)

| short1 | short2 | short3 | short4 | medium1 | medium2 | medium3 | medium4 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 50 | 100 | 150 | 200 | 250 | 300 | 350 | 400 |

| long1 | long2 | long3 | long4 | extra-long1 | extra-long2 | extra-long3 | extra-long4 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 450 | 500 | 550 | 600 | 700 | 800 | 900 | 1000 |

### Motion — easing tokens

| Token | `cubic-bezier()` |
| --- | --- |
| emphasized-decelerate | `(0.05, 0.7, 0.1, 1)` |
| emphasized-accelerate | `(0.3, 0, 0.8, 0.15)` |
| standard | `(0.2, 0, 0, 1)` |
| standard-decelerate | `(0, 0, 0, 1)` |
| standard-accelerate | `(0.3, 0, 1, 1)` |
| legacy | `(0.4, 0, 0.2, 1)` |

The **emphasized** pair is the expressive default for surface/position changes;
**standard** is for small utility transitions. Long/extra-long durations are for
large-surface morphs (sheet→fullscreen, shared-element), not micro feedback.

### Motion — springs (damping, stiffness)

| Spring | damping | stiffness |
| --- | --- | --- |
| default.spatial | 0.9 | 700 |
| fast.spatial | 0.9 | 1400 |
| slow.spatial | 0.9 | 300 |
| default.effects | 1 | 1600 |
| fast.effects | 1 | 3800 |
| slow.effects | 1 | 800 |

*Spatial* springs move position/size; *effects* springs drive opacity/color/
scale. There is **no native CSS spring on 158**. The reliable path is a
multi-stop **`linear()`** easing on the animated property (probed: `linear()`
values above 1 overshoot, e.g. a 6 % tail renders past the endpoint). These are
sampled approximations of the damping/stiffness pairs (settle ≈ 4 time
constants), ready to drop into `transition-timing-function` / `animation-timing-function`:

| Spring | Approx. settle | `linear(...)` |
| --- | --- | --- |
| default.spatial | ~400 ms | `linear(0, 0.3 10%, 0.6652 20%, 0.8728 30%, 0.962 40%, 0.9927 50%, 1.0006 60%, 1.0015 70%, 1.0009 80%, 1.0004 90%, 1)` |
| fast.spatial | ~260 ms | `linear(0, 0.2663 10%, 0.6164 20%, 0.836 30%, 0.942 40%, 0.9845 50%, 0.9983 60%, 1.0014 70%, 1.0013 80%, 1.0008 90%, 1)` |
| slow.spatial | ~600 ms | `linear(0, 0.2925 10%, 0.6547 20%, 0.8653 30%, 0.9581 40%, 0.9912 50%, 1.0002 60%, 1.0015 70%, 1.001 80%, 1.0005 90%, 1)` |
| default.effects | ~240 ms | `linear(0, 0.2495 10%, 0.5719 20%, 0.7822 30%, 0.896 40%, 0.9523 50%, 0.9787 60%, 0.9907 70%, 0.996 80%, 0.9983 90%, 1)` |
| fast.effects | ~160 ms | `linear(0, 0.3492 13%, 0.7056 25%, 0.8837 38%, 0.9572 50%, 0.9849 63%, 0.9949 75%, 0.9983 88%, 1)` |
| slow.effects | ~340 ms | `linear(0, 0.2501 10%, 0.5728 20%, 0.783 30%, 0.8965 40%, 0.9526 50%, 0.9789 60%, 0.9908 70%, 0.996 80%, 0.9983 90%, 1)` |

A `@property`-registered custom property also transitions and surfaces in
`getAnimations()` (probed), so a sampled spring can drive one JS-read token if a
future surface needs the value, not just the paint.

### Shape — corner scale

| Token | Radius |
| --- | --- |
| none | 0 |
| extra-small | 4 |
| small | 8 |
| medium | 12 |
| large | 16 |
| large-increased | 20 |
| extra-large | 28 |
| extra-large-increased | 32 |
| extra-extra-large | 48 |
| full | 9999 px |

Side variants exist (`large-top` = `16 16 0 0`, `large-start` = `16 0 0 16`, …)
for sheets attached to an edge.

CSS mapping: `border-radius` for the rounded rectangle. For the expressive
"cookie/squircle" flavor use **`corner-shape`**, whose real keyword set on 158 is
`round | squircle | scoop | bevel | notch | square` plus `superellipse(n)` —
**`inset` is not a valid keyword** (probed false; the earlier note that it parsed
was wrong). `corner-shape: squircle` computes to `superellipse(2)`.

### State layers

Overlay the content color at this opacity on the container:

| State | Opacity |
| --- | --- |
| hover | 0.08 |
| focus | **0.1** |
| pressed | **0.1** |
| dragged | 0.16 |
| disabled | 0.38 (content, not a layer) |

Note focus and pressed are both `0.1` (the older 0.12 focus value is gone). The
HUD today expresses interaction by authored surface states (container/surface
flips, the active tab capsule + accent), not a generic overlay layer — this table
is the vocabulary if a surface ever needs a flat extra layer.

### Elevation

Levels 0–5 → `0 / 1 / 3 / 6 / 8 / 12 px` shadow. **Conflicts with HUD law**: the
tree has zero shadow layers and separates by opaque ink + a hairline border.
Kept here as the reference the current rule deliberately replaced.

### Type — emphasized scale

Regular scale is weight 400 (label 500); the **emphasized** scale steps body to
500 and label to **600** — the "expressive" weight lift. Sizes (rem):

| Role | Large | Medium | Small |
| --- | --- | --- | --- |
| display | 3.5625 | 2.8125 | 2.25 |
| headline | 2 | 1.75 | 1.5 |
| title | 1.375 | 1 | 0.875 |
| body | 1 | 0.875 | 0.75 |
| label | 0.875 (14 px) | 0.75 (12 px) | 0.6875 (11 px) |

The absolute scale is for app surfaces; a player HUD has no display/headline
role. Borrow the **weight-emphasis idea** (one +200 step on the active/primary
row) and the label sizes, not the full ladder. The HUD's 10–14 px type is
deliberately tighter than M3 body/label at 14+ px.

---

## Reconciliation with the shipped HUD

| M3 / Apple idea | HUD reality | Verdict |
| --- | --- | --- |
| Corner scale large 16 / medium 12 / small 8 | radii lg 16 / md 12 / sm 8 (+ xs 5, pill 999) | near-exact; **R5 derivation** (R − padding) still governs, don't hardcode M3 absolutes |
| Expressive spring motion | ease tokens `0.15 s` snappy / `0.22 s` bounce / `0.16 s` exit | same feel; springs→`linear()` if a truer overshoot is wanted |
| Duration tiers | micro/enter/exit all land in short4–medium1 (200–250 ms) | never stretch a HUD flip into long/extra-long |
| Emphasized weight step | active tab carries accent + capsule (no weight bump, for width stability) | weight bump only where a layout is width-locked |
| State layers | authored surface states | overlay table only if a surface needs an extra layer |
| Liquid Glass blur / translucency | R1 no `backdrop-filter`, R3 opaque ink | **tension: reopens R1 if adopted** |
| Liquid Glass clear-over-media 35 % dim | flat ink/scrim is R1-legal | transfers as opaque dimming |
| Elevation shadows | no shadows, hairline border | declined by HUD law |
| `corner-shape` squircle flavor | floor-shipped, currently unused | product decision; battery rows already assert the floor truth |

## Floor-support facts (probed on 158)

| Surface | Shipped | Note |
| --- | --- | --- |
| `linear()` easing | yes | overshoot > 1 renders |
| `corner-shape` + `superellipse()` | yes | `inset` **not** a keyword |
| `backdrop-filter` | yes | **banned by R1** |
| `color-mix()` two-color | yes | multi-color is a 161 feature |
| `interpolate-size` / `calc-size()` | yes | |
| `text-wrap-style: pretty` / `balance` | yes | |
| `text-box-trim` / `text-box-edge` | yes | |
| `mask-image` gradient, `overscroll-behavior: contain` | yes | |
| `@starting-style`, `allow-discrete` | yes | cue/panel motion lane |
| View transitions | yes | **light-DOM capture only**; the shadow panel is not captured (see `css-engine.md`) |
| Scroll/view timelines | yes | R4 band |
| `font-variation-settings`, `font-weight: 700` | yes | |
| Native CSS spring | **no** | approximate with `linear()` |

When a design value is claimed to be "supported", re-run a floor probe rather
than trusting a release note — `corner-shape: inset` is the cautionary example.
