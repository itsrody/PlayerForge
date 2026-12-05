# Milestone notes 157–161, with project relevance

Source: `https://chromestatus.com/release-notes/<milestone>` (server-rendered;
fetched 2026-12-05). chromestatus is the machine-readable per-milestone feature
list, and each note links its shipping intent; the guided UI at
`developer.chrome.com/release-notes` carries the same rows.

Read the **relevance** column before proposing anything: a shipped feature with
no consumer in this tree is a record entry, not an adoption.

## 157 — prior stable (history)

| Feature | Project relevance |
| --- | --- |
| CORS support for Background Fetch | none (no fetch of our own) |
| `position-visibility: anchors-valid` | anchor-positioning family; the tree has no live anchored consumer (readout reverted) |
| `text-decoration-inset` | none (HUD ink is plain) |
| `text-overflow: <string>` | none |
| HTML-in-canvas | none |
| WebGPU `atomic-vec2u-min-max` | none |
| LoAF style/layout durations | `DebugRuntime`'s LoAF arm is retired by product decision |
| Renewed HTML insertion/streaming methods | none (`el()`/`replaceChildren` cover it) |
| Overscroll Areas (origin trial) | none |

## 158 — THE FLOOR (stable Nov 17 2026)

| Feature | Project relevance |
| --- | --- |
| `::highlight(*)` | none — captions are our own slots, not native highlights |
| `flow-start` / `flow-end` keywords | none today; note for any future logical-property sweep |
| `object-fit`/`object-position` on SVG in `<object>/<embed>` | none (fill plane runs on `<video>`) |
| **Media element pseudo-classes** `:playing/:paused/:seeking/:buffering/:stalled/:muted/:volume-locked` | **Real** — the sheet could key paused styling off the native state instead of the `--pf-media-paused` JS mirror; today the JS write is the shipped shape |
| OfflineAudioContext incremental rendering (`suspend`/`resume` for offline) | none |
| `<install>` / Web Install API | none |
| Focus without user activation | none |
| SVG `textPath` `side` | none |
| WebHID on Android, WebTransport additions | none |

**Floor-relevant takeaway:** the media pseudo-classes are the one 158 surface the
tree does not use and arguably should consider — but the shipped `--pf-media-paused`
write is one CSS var on a 4 Hz clock with a measured same-value skip, so switching
is a redesign question, not a defect.

**Measured floor truth beyond the release-note list** (`css-ledger-verify.mjs`):
`corner-shape`, `interpolate-size` / `calc-size()`, `text-wrap-style: pretty`,
`margin-trim`, and `text-box-trim` all ship on 158 even though they are not in the
chromestatus 158 feature rows. The tree's declines on them are product decisions;
do not re-add them as "not shipped".

## 159 — rolling to stable Dec 8 2026

| Feature | Project relevance |
| --- | --- |
| `AccentColor`/`AccentColorText` follow `accent-color` | none (HUD never sets `accent-color`; all controls are custom) |
| Background layer count independence | none |
| `CSSImportRule.styleSheet` null | none |
| Scroll snap applies per axis for single-axis scroll containers | **Watch** — the History list rides `scroll-snap-type: y proximity`; this changes cross-axis behaviour, not the single-axis behaviour we assert |
| Sanitizer `javascriptURLs` | none (no HTML injection surface) |
| Prerendered cross-origin iframes | none; relevant only as a future frame-model hazard |
| `SpeechRecognitionResult` timestamps | none |
| **MediaSession `setMicrophoneActive()`/`setCameraActive()` return promises** | none now; this is the MediaSession API family `media.js` already bridges |
| WebTransport additions | none |

## 160 — Beta (Jan 5 2027)

| Feature | Project relevance |
| --- | --- |
| CSS `corner-shape` **shorthand** + per-corner/edge logical shorthands | the basic `corner-shape` longhand + keywords already ship on 158 (measured); 160 adds the shorthand/logical form — the R5/R6 derived-px radii stay a product choice, not an availability one |
| `CSSPseudoElement.selectorText` | none |
| RegExp buffer boundaries `\A`, `\z`, `\Z` | none (no untrusted regex build; `RegExp.escape` covers table builds) |
| Canvas2D tone mapping | none |
| Enhanced Canvas `TextMetrics` | none |
| Capability elements icon-only mode | none |
| Case-sensitive anchor names in quirks mode | none |
| SVG Path Data API (`getPathData`/`setPathData`/`getPathSegmentAtLength`) | none (icons are static path strings) |
| Shared MessagePort for AudioWorklet | none |
| Spec-compliant XML MIME detection | none |
| WebTransport stats/errors | none |
| `RTCPeerConnection.createDTMFSender()` removed | none |

## 161 — Dev / Canary (Beta Dec 16 2026)

| Feature | Project relevance |
| --- | --- |
| **`color-mix()` with one or more colors** | the HUD already uses `color-mix()`; multi-color form is above floor |
| CSS `line-clamp` | none |
| CSS `random-item()` | none — the HUD is fixed ink; stochastic CSS has no consumer |
| Tree-scope animation timeline names | none |
| **`startViewTransition({ shadowRoots })`** | **This is the interesting one.** It implies pre-161 view transitions do not capture shadow-DOM elements — and the panel lives in the HUD shadow root. Measured on 158: shadow targets are NOT captured (see `css-engine.md`) |
| Translator API on Android | none |
| Protocol filtering changes | none |

## How to use this table

- "Shipped on N" ≠ available. Check N against 158 before proposing anything.
- A feature that **reopens a ledger entry** (corner-shape, `shadowRoots`) is a
  prompt to re-read the recorded verdict, not to adopt.
- A feature with no consumer is recorded here once; re-verifying it every
  milestone is wasted motion.
