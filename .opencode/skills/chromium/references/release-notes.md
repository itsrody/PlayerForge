# Milestone notes 157–161, with project relevance

Source: `https://chromestatus.com/release-notes/<milestone>` (server-rendered;
fetched 2026-12-05). chromestatus is the machine-readable per-milestone feature
list, and each note links its shipping intent; the guided UI at
`developer.chrome.com/release-notes` carries the same rows. Refresh with
`node .opencode/skills/chromium/scripts/chromium-status.mjs --features`.

The heading list mixes three kinds of row: web-platform ships (CSS/JS/DOM/
Multimedia/Network), origin trials, and Chrome product-UI changes (for example
"Updated Voice Search UI on Chrome for Android"). The first two can matter to a
userscript; the third never does.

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
| WebTransport datagram stream types, congestion control, keying material export | none |
| ServiceWorker static routing: distinct `TypeError` for a cancelled race-network-and-fetch-handler fetch | none — no service worker; the tree's one network egress is the GM xhr relay |
| Web Authentication Conditional UI passive mode (origin trial) | none (no credential surface) |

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
| Prompt API sampling mode | none (no on-device model surface) |
| `SharedWorkerConnectEvent` empty-string data | none — the tree's cross-realm transport is `MessageChannel` ports and `postMessage`, not SharedWorker |
| Web Bluetooth `maxWriteWithoutResponseSize` | none |
| RTP header extension encryption | none |
| WebAppLaunch: user activation on a focus-existing launch | none (no launch handler) |
| Opening links in a split tab (origin trial) | none |
| "Updated Voice Search UI on Chrome for Android" | none — a Chrome product-UI change, not a web platform surface |
| `RTCPeerConnection.createDTMFSender()` removed | none |

## 161 — Dev / Canary (Beta Dec 16 2026)

| Feature | Project relevance |
| --- | --- |
| **`color-mix()` with one or more colors** | the HUD already uses `color-mix()`; multi-color form is above floor |
| CSS `line-clamp` | none — above the floor, so unusable by `src`, and no clamping consumer exists (the hint text is balance-wrapped, not truncated) |
| CSS `random-item()` | none — the HUD is fixed ink; stochastic CSS has no consumer |
| Tree-scope animation timeline names | none |
| **`startViewTransition({ shadowRoots })`** | **This is the interesting one.** It implies pre-161 view transitions do not capture shadow-DOM elements — and the panel lives in the HUD shadow root. Measured on 158: shadow targets are NOT captured (see `css-engine.md`) |
| Translator API on Android | none |
| Protocol filtering changes | none |

## Android-gated surfaces (`chrome_android` vs `chrome`)

MDN BCD (`bcd.developer.mozilla.org/bcd/api/v0/current/<key>.json`, fetched
2026-12-05) is the Android witness; the gate runs desktop Chrome, so these are
the Android claims the skill makes without a device probe. `mirror` = same
version as desktop.

| Surface | Android | Desktop | Consequence for this tree |
| --- | --- | --- | --- |
| `DocumentPictureInPicture` | **absent** | 116 | no document PiP window on Android; PiP work goes through the video element only |
| `requestPictureInPicture` / `disablePictureInPicture` / `pictureInPictureEnabled` | 105 | 69 | present well below the floor on both; `media.js`'s `pictureInPictureEnabled` guard is the right shape |
| `MediaSession`, `setPositionState`, `setActionHandler` | 57 | 73 / 81 | the whole bridge API set sits below the floor on Android; nothing mobile-only to gate |
| `ScreenOrientation.lock` / `unlock` | 38 | 38, **always throws `NotSupportedError`** | the fullscreen orientation-lock retirement was right on both platforms |
| `meta viewport` `viewport-fit` | **135** | unsupported | `ensureViewportFitCover` is an Android-facing lever: inert on desktop, and the correct frame-side assertion where cutouts exist. BCD tracks the meta *value* (Chrome Android 135), which sits below the 158 floor, so the write is unconditional and safe |
| `meta viewport` `interactive-widget` | **108** | unsupported | the recorded vv decline's reason stands — it redefaults the host page's keyboard layout and is Android-only, covering the keyboard alone |
| `env(safe-area-inset-*)` | mirror (69) | 69 | reads `0px` without a cutout; the HUD rows emulate values with CDP `Emulation.setSafeAreaInsetsOverride` |
| `VisualViewport`, `WakeLock`, `Scheduler.postTask`, `Scheduler.yield`, `CloseWatcher`, `moveBefore`, `requestVideoFrameCallback`, `Element.requestFullscreen` | mirror / parity | — | no Android-specific gap behind any recorded premise |

Two rows actually change a decision:

- **`viewport-fit` is Android-only.** The tree's `ensureViewportFitCover` runs on
  every engine and is a no-op on desktop by construction — that is why it can be
  the unconditional frame lever. A "dead CSS" objection would be wrong; it is a
  runtime meta write whose effect exists only where cutouts do.
- **`interactive-widget` is Android-only and covers the keyboard alone.** The
  vv-mirror decline (AGENTS.md §4 redesign ledger) rejected it because it
  redefaults the host page's whole keyboard layout and misses the overlay toolbar
  and pinch zoom — BCD confirms it was never a desktop route either.

## How to use this table

- "Shipped on N" ≠ available. Check N against 158 before proposing anything.
- A feature that **reopens a ledger entry** (corner-shape, `shadowRoots`) is a
  prompt to re-read the recorded verdict, not to adopt.
- A feature with no consumer is recorded here once; re-verifying it every
  milestone is wasted motion.
- **"On Android" is a separate availability axis.** A row can ship on desktop
  and be absent on Android (`DocumentPictureInPicture`) or the reverse
  (`viewport-fit`); the Android-gated table above is the cross-milestone answer,
  and a milestone note that names Android belongs there too.
