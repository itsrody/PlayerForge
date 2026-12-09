# Firefox Web API map (current through 162)

Version numbers below are Firefox **desktop release-channel first-ship**
versions unless marked otherwise. They were read from MDN's
`browser-compat-data` (`main`, 2026-12-09) plus the Firefox 156–162
developer notes; behavior notes and prefs come from the release notes and
the Experimental features page on the same date.

Two rules before using this table:

- **Interface-level version is not member-level support.** BCD records a
  version per interface *and* per member/property/method. Check the exact
  row before promising a specific method.
- **Desktop and Android share Gecko, not platform features.** The same
  train ships both, but OS/hardware gates (WebGPU, speech, PiP, some
  clipboard paths) differ. Feature-detect in the target build.

For version dates and ESR mapping see [versions](versions.md); for the 162
delta with bug numbers see [release-162](release-162.md); for measured native
operator costs and the "use the engine, not a loop" ledger see
[native-operators](native-operators.md).

## JavaScript / ECMAScript

| Feature | Shipped | Notes |
| --- | --- | --- |
| `Temporal` (whole namespace) | **139** | Do not say "Firefox lacks Temporal". Verify the sub-API row you use (`Temporal.Now`, `ZonedDateTime`, `PlainDate`, `Duration`, …). |
| `Iterator` helpers (`Iterator.from`, `.map/.filter/.take/.drop/.flatMap/.reduce/.toArray/...`) | **131** | Iterators, not arrays; helpers add wrapper allocation. |
| `Set` methods (`union`, `intersection`, `difference`, `symmetricDifference`, `isSubsetOf`, `isSupersetOf`, `isDisjointFrom`) | **127** | Set-algebra; no mutation of operands. |
| `Promise.try()` | **134** | Firefox 156 aligned it with `Promise.resolve`: a returned native promise passes through unchanged. |
| `Promise.withResolvers()` | **121** | The deferred pattern without exporting executor internals. |
| `Object.groupBy()` / `Map.groupBy()` | **119** | Grouping is native; `Object.groupBy` returns a null-prototype object. |
| `RegExp.escape()` | **134** | Use it when building a regex from a string; table-driven builds should escape each entry. |
| Regex buffer assertions `\A` / `\z` / `\Z` | **162** | Start / absolute end / end-or-before-one-final-newline; unaffected by `m`. **Unicode mode only** (`u` or `v`); without one they are identity escapes for the letters `A`/`z`/`Z`. `\Z` is not named in the 162 notes but is present in the release build. |
| Multiple import maps | **162** | Merged in document order; later entries win. |
| `RegExp` `v` flag (Unicode sets) | **116** | `u`-flag superset. |
| `Array.fromAsync()` | **115** | Async iterable → array. |
| Array copy verbs (`toSorted`, `toReversed`, `toSpliced`, `with`) | **115** | Non-mutating; `sort()`/`reverse()`/`splice()` stay in place. |
| `Array.prototype.findLast` / `findLastIndex` | **104** | `findLastIndex` scans backward and stops at the match. |
| `Float16Array` | **129** | Half-precision typed array. |
| `Uint8Array.fromBase64` / `toBase64` / `fromHex` / `toHex` (and `setFrom*`) | **133** | Native base64/hex, no `atob` loop. |
| Explicit resource management | 141 (`Symbol.dispose` / `Symbol.asyncDispose`) | `using` / `await using`; Firefox 156 made `using` bindings const-like (reassignment is now an error). |

JS behavior that surprises people:

- **No single "ES20xx" switch.** Features ship per train; feature-detect.
- Firefox's regex engine is V8's **irregexp** under a shim, so JS regex
  behavior tracks V8 more closely than SpiderMonkey's own historical engine.
- `\A`/`\z` are **not** `^`/`$`: `m` does not change them, and they only
  exist in Unicode mode (`/…/u` or `v`). In non-unicode mode `\A` is a literal
  `A`, so a `new RegExp("\\A")` feature test gives a false negative.
- Cost and behavior of native builtins are measured (2026-12-09) in
  [native-operators](native-operators.md); use it before rewriting a loop.

## DOM, components, navigation, transitions

| Feature | Shipped | Notes |
| --- | --- | --- |
| Scoped custom element registries | **159** | `new CustomElementRegistry()` and `customElementRegistry` on `Document`, `Element`, `ShadowRoot`; definitions apply only to that subtree. Was Nightly-pref-gated (`dom.scoped-custom-element-registries.enabled`) in 156. |
| HTML Sanitizer API (`Sanitizer`, `Element.setHTML()`) | **148** | Safe methods always drop `javascript:` URLs. |
| `Element.setHTMLUnsafe()` | **123** | Unsafe path; pair with `Sanitizer.removeUnsafe()` / config. |
| `Document.parseHTMLUnsafe()` | **128** | The document-level unsafe parse (123–127 was partial and threw). |
| Sanitize-while-parsing | **159** | Adjacent text merges into one text node instead of being split around removed elements. `javascriptURLs` config + `setJavascriptURLs()` shipped **158**. |
| Popover API (`popover`, `showPopover()`, `hidePopover()`, `togglePopover()`) | **125** | Top layer; dismisses via light dismiss and `CloseWatcher`. A popover paints above the panel, so it is not a drop-in HUD layer. |
| Invoker Commands (`command` / `commandfor` attributes, `CommandEvent`) | **144** | Declarative button→target actions without JS click listeners. |
| `<dialog>` `requestClose()` / `closedBy` | `requestClose()` **139**, `closedBy` **141** | Programmatic close request and the close-request source (`none`/`closerequest`/`any`). |
| Navigation API (`navigation`, `navigate` event) | **147** | `NavigationTransition.to` shipped **161** (readable outside the `navigate` handler, e.g. in `navigateerror`). |
| `CloseWatcher` | **149** | Close-request API behind Esc/back gestures; also drives `<dialog>` and popover dismissal. |
| Same-document View Transitions | **144** | `document.startViewTransition()`, `::view-transition-*`, `types`. |
| Cross-document View Transitions | **162** | `@view-transition` at-rule, `types` descriptor, `pageswap`/`pagereveal`, `CSSViewTransitionRule`. Same-origin MPA navigations only. |
| `Element.moveBefore()` | **144** | State-preserving move (iframes keep their document); same-parent and, on this floor, cross-parent re-home both work. Delivers the same removed+added mutation pair. |
| `Notification` `navigate` option / `Notification.navigate` | **158** | Click opens the URL; `notificationclick` no longer fires for that notification. |
| Declarative Web Push | **162** | Push messages render as notifications without a service worker. `window.pushManager` manages subscriptions without an SW registration. |
| Clipboard custom formats | desktop **154**, Android **161** | MIME types prefixed `"web "`, e.g. `"web text/x-foo"`; readable only by a same-origin page. Android was pref-gated (`dom.clipboard.customFormatSupport.enabled`) in 156 before 161 shipped it. |
| `ClipboardItem` | **127** | Multi-format clipboard writes. |

## Media, WebCodecs, WebRTC, Web Audio

| Feature | Shipped | Notes |
| --- | --- | --- |
| WebCodecs: `VideoDecoder` / `VideoEncoder` / `AudioDecoder` / `AudioEncoder` / `VideoFrame` / `AudioData` / `EncodedVideoChunk` / `VideoColorSpace` | **130** | Actual decode/encode of media, not just playback. |
| `ImageDecoder` | **133** | WebCodecs still-image path. |
| `requestVideoFrameCallback()` / `cancelVideoFrameCallback()` | **132** | Presented-frame callback with `mediaTime`; pauses with a paused video. |
| `requestPictureInPicture()` | **153** | Still gate on `document.pictureInPictureEnabled` (policy/embed can disable). |
| Media Session API | **82** | `setPositionState()`, action handlers; no position getter exists. |
| MP3 in Media Source Extensions | **162** | Append MP3 to a `SourceBuffer`. |
| `RTCAudioSourceStats` `audioLevel` / `totalAudioEnergy` / `totalSamplesDuration` | **162** | In `media-source` stats from `getStats()`. |
| `RTCPeerConnection` `iceCandidatePoolSize` | **162** | Pre-gather ICE candidates before `setLocalDescription()`. |
| `RTCRtpSender.setParameters()` `setParameterOptions` | **161** | Ask for a key frame in the same call as an encoding change. |
| `alwaysNegotiateDataChannels` | **156** | Always include a data-channel m-line so `createDataChannel()` needs no renegotiation. |
| H.264/AV1 level clamping | **158** | Firefox lowers resolution/frame rate to stay inside the negotiated codec level. |
| Audio Session API | Nightly **155** (pref) | `dom.audio_session.enabled`; controls how page audio interacts with other audio. |
| Video/audio `loading="lazy"` | Nightly **160** (pref) | `media.lazy_loading.enabled`; defers media fetch, poster, and autoplay until near viewport. |
| On-device speech recognition | **160** (desktop) | Web Speech API, 40 languages; **not on Android**, and no remote/cloud recognition in Firefox. |

Not supported on this floor: **`ManagedMediaSource`** (BCD `false`), the
async `SourceBuffer.appendBufferAsync()`/`removeAsync()` pair (pref
`media.mediasource.experimental.enabled`), and `HTMLMediaElement.audioTracks`/
`videoTracks` (pref `media.track.enabled`, and Firefox only handles one
track anyway).

## Networking and transport

| Feature | Shipped | Notes |
| --- | --- | --- |
| WebTransport | **114** | HTTP/3 only; `supportsReliableOnly` is `false` (no HTTP/2 transport). |
| WebTransport `getStats()` + `supportsReliableOnly` | **158** | Stats for connection and datagrams. |
| WebTransport `headers`, `responseHeaders`, `datagramsReadableType`, BYOB datagrams, `exportKeyingMaterial(context, outputLength)` | **160** | The `exportKeyingMaterial()` signature **changed** in 160: `context` is required and `outputLength` is new (previously always 32 bytes). |
| WebTransport `anticipatedConcurrentIncoming*Streams` | **161** | Constructor options + properties. |
| Compression Dictionary Transport | **161** | `Use-As-Dictionary` / `Available-Dictionary`, `dcb` / `dcz` encodings. |
| Streaming request bodies | **162** | `ReadableStream` as `Request.body` (was Nightly-pref-gated in 158). |
| Speculation Rules (`<script type="speculationrules">`) | pref-gated | `dom.speculation_rules.enabled`; `prefetch` only, `moderate` eagerness and the `Speculation-Rules` header are Nightly-era experiments. Do not treat as shipped. |
| WebSocketStream | **not supported** | BCD `false`. |

## Security, crypto, privacy

| Feature | Shipped | Notes |
| --- | --- | --- |
| Web Crypto `raw-secret` / `raw-public` aliases | **162** | `format` argument for `importKey()` / `exportKey()`. |
| ML-KEM key encapsulation | Nightly **157** (pref) | `dom.webcrypto.encapsulation.enabled`; `encapsulateKey/Bits`, `decapsulateKey/Bits`; `ML-KEM-512/768/1024`; `raw-public` / `raw-seed` formats. |
| `SubtleCrypto.deriveBits()` validation | **156** | Now throws `TypeError` for `NaN`, `Infinity`, negative, or > 2³²−1 length (previously accepted or rejected the promise). |
| HTML Sanitizer API | **148** | See the DOM table. |
| Storage Access Handle | **not supported** | BCD `false`. |
| `FileSystemObserver` | **not supported** | BCD `false`. |

## CSS-adjacent APIs and CSS-in-JS

| Feature | Shipped | Notes |
| --- | --- | --- |
| CSS Typed OM | **161**, on by default all channels **162** | `element.attributeStyleMap`, `getComputedStyleMap()`, `CSS.px()`/`CSS.em()`, `CSSNumericValue`. **No color classes**: `CSSColorValue`/`CSSRGB` do not exist in Firefox or any browser. |
| `CSSNumericValue.equals()` | Nightly **158** (pref) | `layout.css.typed-om.enabled`; compares values as written (no unit conversion). |
| CSS numeric factories in workers/worklets | Nightly **161** (pref) | `layout.css.namespace.exposed-in-workers-and-worklets`. |
| Anchor positioning | `anchor-name` **147**; `position-anchor` **151** | `position-anchor` was partial in 147–150 (initial value `auto`, not `normal`). |
| Scroll-driven animations | **159** | `animation-timeline`, `scroll()`, `view()`, `ScrollTimeline`, `ViewTimeline`; also `scroll-timeline` property. |
| `@view-transition` | **162** | Cross-document transitions; see the DOM table. |
| CSS `random()` | **161** | Optional step and `<random-key>` sharing. |
| Nested functions in `var()` / `attr()` / `env()` first parameter | **161** | `var(attr(data-x type(<custom-ident>)))`, `env(var(--safe))`. |
| CSS typed arithmetic | **158** | Divide same-type values with different units via `calc()`. |
| `text-box-trim` / `text-box-edge` | shipped before 159 | Trims the inline box to cap/alphabetic metrics; still no effect with `line-clamp`. |
| `background-clip: border-area` | **162** | Clips to the area inside the border (including transparent border area). |
| `:heading` / `:heading()` | **162** | `:heading()` uses the computed level (respects `headingoffset` / `headingreset`). |
| `@supports at-rule()` | **157** | Test for an at-rule, e.g. `@supports at-rule(@scope)`. |
| `named-feature()` support queries | pref-gated | `layout.css.anchor-positioning.follows-transforms.enabled` (experimental). |

## Graphics (WebGPU, WebGL, canvas)

**WebGPU** (BCD: `GPU` interface, version 141, *partial*):

| Platform | Status |
| --- | --- |
| Windows | 141+ (Firefox 141 release notes + BCD, bug 1972486). MDN's experimental-features page says **142** — treat 142 as the conservative floor when you cannot test the build. |
| macOS 26 (Tahoe) on Apple silicon | 145+ |
| Other macOS on Apple silicon | 147+ (bug 1993341; 147 notes say Tahoe was the only supported macOS before it) |
| macOS on Intel | **not supported** in release; Nightly/`dom.webgpu.enabled` experimentation only (bug 2004105) |
| Linux | **not supported** in release; Nightly/`dom.webgpu.enabled` experimentation only (bug 2006676) |
| Android | behind `gfx.webgpu.ignore-blocklist` on Beta/Nightly — verify the build |
| Service workers | not supported (`dom.webgpu.service-workers.enabled`, Nightly) |

WebGPU implementation is **wgpu** (Rust). Recent deltas: `TRANSIENT_ATTACHMENT`
usage (**157**), `float32-blendable` (**158**), `clip-distances` on macOS
(**158**), corrected storage-buffer/texture limit reporting (**159**).
Always `navigator.gpu.requestAdapter()` and handle `null`; do not infer
support from the `navigator.gpu` property alone.

WebGL/WebGL2 extensions: `EXT_clip_control` and
`EXT_texture_mirror_clamp_to_edge` (**159**), `EXT_texture_norm16` enabled by
default on capable drivers (**159**), `EXT_polygon_offset_clamp` (**158**).
Canvas 2D `colorSpace` (`"srgb"`/`"display-p3"`) is Nightly-pref-gated
(`gfx.canvas.colorspace.enabled`, 160); pixel data is not converted between
color spaces yet.

## Known gaps and deprecations (verify before promising)

- **Not supported:** `ManagedMediaSource`, `WebSocketStream`,
  `FileSystemObserver`, Storage Access Handle, Long Animation Frame timing
  (`PerformanceLongAnimationFrameTiming` — absent in page *and* worker
  realms).
- **Deprecated (162):** non-standard `Gamepad.hand`, `Gamepad.hapticActuators`,
  `Gamepad.pose` now log a console warning and are slated for removal.
- **Page Lifecycle:** `freeze`/`resume` events and
  `document.wasDiscarded` are **not exposed** to the page realm. Do not write
  Chromium recovery code that assumes them.
- **`(fullscreen)` and `(display-mode: fullscreen)` media queries:** neither
  evaluates on the Firefox floor; read `document.fullscreenElement` instead.
- **No color Typed OM**, no `CSSColorValue`/`CSSRGB`.
- **Regex boundaries need Unicode mode.** `\A`/`\z`/`\Z` parse only with the
  `u` or `v` flag on 162; without one they are literal letters. Feature-test
  with the flag, not `new RegExp("\\A")`.

## Feature tests that match this floor

```js
// JS surfaces
const js = {
  temporal: typeof Temporal === "object",
  webCodecs: typeof VideoDecoder === "function",
  regexBoundary: (() => { try { return new RegExp("\\A", "u").test("a"); }
                          catch { return false; } })(),
  typedOM: typeof CSS?.px === "function",
  closeWatcher: typeof CloseWatcher === "function",
  navigationAPI: "navigation" in window,
  crossDocVT: typeof CSSViewTransitionRule === "function" && "onpageswap" in window,
};

// WebGPU: property presence is not adapter availability
const gpu = "gpu" in navigator
  ? await navigator.gpu.requestAdapter() !== null
  : false;
```

```css
@supports (anchor-name: --a) { /* anchor positioning */ }
@supports (background-clip: border-area) { /* 162 */ }
@supports selector(:heading(2)) { /* 162 */ }
@supports at-rule(@view-transition) { /* 157 parser + 162 feature */ }
```

Prefer feature tests to UA sniffing; UA strings are frozen and unreliable.

## PlayerForge-relevant floor facts

The repo targets Firefox 161/162+, so these are the concrete versions behind
its platform assumptions (BCD-verified, 2026-12-09):

| Surface | Version |
| --- | --- |
| `scheduler.postTask()` / `scheduler.yield()` | 142 |
| `URL.parse()` | 126 (`URL.canParse()` 115) |
| `AbortSignal.timeout()` | 100 (`AbortSignal.any()` 124) |
| `Element.checkVisibility()` | **106** (not 105) |
| `Element.moveBefore()` | 144 |
| `ViewTransition` (same-document) | 144 (cross-document 162) |
| `CloseWatcher` | 149 |
| `requestVideoFrameCallback()` | 132 |
| CSS Typed OM | 161 (default 162) |
| Anchor positioning | `anchor-name` 147, `position-anchor` 151 |
| Scroll-driven animations | 159 |

Userscript managers add a non-platform API layer on top of these versions
(`GM_*`/`GM.*`, `unsafeWindow`, cross-compartment sharing). Those APIs are
manager-defined and version with the manager, not with Firefox — see
[userscripts](userscripts.md).

## Refreshing this map
1. BCD raw JSON per interface:
   `https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/<Interface>.json`
   (and `javascript/builtins/<Name>.json`, `css/properties/<prop>.json`).
   Read `support.firefox[*].version_added`, `partial_implementation`, and
   `flags` — a version with a `flags` entry is pref-gated, not shipped.
2. MDN release notes per train:
   `https://raw.githubusercontent.com/mdn/content/main/files/en-us/mozilla/firefox/releases/<ver>/index.md`.
3. Experimental features (prefs and channel tables):
   `https://raw.githubusercontent.com/mdn/content/main/files/en-us/mozilla/firefox/experimental_features/index.md`.
4. When a version is close, run the feature test in the actual target build
   instead of guessing — interface presence can precede usable member
   coverage.
