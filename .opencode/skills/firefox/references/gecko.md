# Gecko

Gecko is Mozilla's browser engine: HTML/CSS parsing, style, layout, DOM,
JavaScript (via SpiderMonkey), networking, graphics, media, and security. It
powers Firefox desktop, Firefox for Android (GeckoView), Thunderbird, and
other embedders. It is **not** Blink and not WebKit; engine behavior, defaults,
and debugging surfaces differ.

Source of truth: <https://firefox-source-docs.mozilla.org/>. Code lives in
`mozilla-central` (`https://hg.mozilla.org/mozilla-central`,
`https://github.com/mozilla-firefox/firefox` mirror).

## Architecture map

```
Front end (browser/, toolkit/, Firefox UI)
        │
Gecko platform
├── dom/            DOM, WebIDL bindings, events, storage, workers
├── layout/         Gecko layout engine (box tree, reflow, scroll)
├── style/          Stylo: Servo-derived CSS engine (Rust)
├── servo/          Servo components vendored (style, selectors, some utils)
├── gfx/            WebRender, compositor, text shaping (HarfBuzz), fonts
├── netwerk/        Necko networking stack
├── js/             SpiderMonkey
├── media/          decode, WebRTC, MSE/EME, Web Audio
├── modules/        XPCOM services, libpref, permissions, add-ons
├── security/       NSS, principals, sandbox, content security
├── xpcom/          component model, IPC (IPDL), threads, observers
├── accessible/     accessibility tree
├── intl/           ICU, Fluent, locale
└── widget/         platform widgets, native event loop
```

Layers to keep straight:

- **Stylo** does CSS parsing/matching/cascade/computed values. It does not do
  box layout.
- **Gecko layout** does box construction and reflow. Servo's parallel layout
  is not the shipping layout engine.
- **WebRender** draws and composites on the GPU; **APZ** (async pan/zoom)
  handles scrolling/zooming off the main thread.
- **Necko** is the network stack; **SpiderMonkey** is JS; **NSS** is crypto.

## Process model and Fission

- Firefox is multi-process. Process types include: parent (browser), web
  content, GPU, socket (networking), RDD (remote data decoder), utility, and
  forkserver on Linux. `about:processes` shows live processes and CPU/memory;
  `about:memory` shows reporters and can minimize memory.
- **Fission** is site isolation: cross-site iframes run in separate content
  processes, so a page from site B cannot read site A's process memory.
  `fission.autostart` is on by default. Site boundaries use scheme +
  eTLD+1 (+ origin attributes / container / private-browsing isolation).
- **BrowsingContext** is the cross-process tree of frames. **WindowGlobal**
  actors (JSWindowActorParent/Child) implement parent↔content messaging;
  **IPDL** protocols implement typed IPC (`PContent`, `PBackground`, etc.).
- Content processes are sandboxed: seccomp-bpf (Linux), Seatbelt (macOS),
  win32k lockdown + restricted token (Windows). The GPU and socket processes
  are also sandboxed.
- `about:support` → "Sandbox" section reports the effective sandbox level.

Implications for debugging: a page's DOM is in a content process; the
browser UI is in the parent. `about:debugging` can inspect content processes,
and the Browser Console (`Ctrl/Cmd+Shift+J`) shows parent-process messages
that the page console cannot.

## SpiderMonkey

- **Front end**: parser → AST → **Stencil** (bytecode + GC things), with
  lazy parsing and syntax parsing.
- **Execution tiers**: C++ interpreter → **Baseline Interpreter** →
  **Baseline Compiler** → **IonMonkey/Warp** optimizing JIT. Inline caches use
  **CacheIR**.
- **GC**: generational, incremental, compacting. Nursery (young objects) →
  tenured heap; zones → compartments → realms. `about:memory` and
  `about:gc`-style tools expose heap state; prefs under `javascript.options.*`
  and `dom.*` tune limits.
- **Wasm**: baseline compiler plus Ion and Cranelift (platform-dependent);
  `javascript.options.wasm_*` prefs.
- **RegExp**: V8's **irregexp** imported into SpiderMonkey, wrapped by a shim
  for non-unified syntax. This is why JS regex behavior tracks V8 closely.
- **Native operators**: selector matching, style/layout, DOM mutation records,
  the scheduler, and the `Array`/`Map`/`Set`/`RegExp` builtins are C++ work.
  Which of them actually beat a hand-written loop is release-specific and
  measured in [native-operators](native-operators.md) (162 baseline).
- **JS language features** ship on the train that completes them; there is no
  single "ES2026" switch. Feature-detect.
- SpiderMonkey is also embeddable (`js` shell, `mach jsapi-tests`).

Version-indexed JS facts:

- Firefox 159: no notable JS changes.
- 160: no notable JS changes.
- 161: no notable JS changes.
- 162: regex buffer boundary assertions `\A` and `\z` (**Unicode mode only** —
  `u`/`v`; without one they are identity escapes), plus `\Z` (end, or before
  one final line terminator, present but unlisted in the notes); multiple
  import maps merged in document order (later entries override earlier).
- 162 notes do **not** list `\Z`; the release build has it behind the same
  Unicode-mode syntax. Probe with `/\A/u`, never `new RegExp("\\A")`.

## Style system (Stylo) and CSS

- Stylo (Servo style) handles selector matching, cascade, inheritance, custom
  properties, and computed values, in parallel across threads.
- Modern CSS in current Firefox: cascade layers (`@layer`), nesting, `:is()`,
  `:where()`, `:has()`, container queries (size + style + scroll-state),
  `@property` registered custom properties, `@starting-style`,
  `transition-behavior: allow-discrete`, popover, view transitions
  (same-document; **cross-document shipped in 162**), scroll-driven
  animations (shipped **159**), anchor positioning (shipped; verify exact
  release for the sub-feature you need), `text-wrap: balance`, `text-box-trim`,
  `zoom`, `color-mix()`, relative color syntax, `:heading`/`:heading()`
  (**162**), `background-clip: border-area` (**162**).
- CSS Typed OM: enabled by default on all channels in **162** (introduced 161).
  `Element.computedStyleMap()`, `HTMLElement.attributeStyleMap`, `CSS.px()`
  etc. work. **Color interfaces such as `CSSColorValue`/`CSSRGB` do not
  exist** in Firefox or any browser.
- Not shipped (as of 162): `corner-shape`, `interpolate-size`/`calc-size()`,
  `text-wrap-style: pretty`. Experimental: `ident()`, `inherit()`,
  `random-item()`, `margin-trim` (Nightly), `quotes: match-parent` (Nightly),
  `text-autospace-size` (Nightly), `prefers-color-scheme` reflecting
  `<meta name="color-scheme">` (Nightly).
- Custom properties are typed only when registered with `@property`
  (`syntax`, `inherits`, `initial-value`). Unregistered properties animate
  discretely.
- `@container` style queries evaluate registered custom properties; this is
  used in the wild (and in PlayerForge) as a CSS-side state bus.

## Graphics and media

- **WebRender** is the GPU renderer/compositor. It builds scenes, uses a
  picture cache for tiles, and falls back to **SWGL** (software WebRender) on
  unsupported GPUs or when blocklisted.
- **APZ** handles async pan/zoom; scroll and pinch run on the compositor
  thread. This is why scroll performance can stay smooth while main-thread JS
  is busy.
- **WebGPU** is implemented on **wgpu** (Rust). As of late 2026: shipped on
  Windows 141 (some MDN tables list 142 — feature-detect), and on macOS
  Apple Silicon 147+ (macOS 26 Tahoe from 145). Intel macOS and Linux are
  **not supported in release builds** (Nightly/pref experimentation only);
  Android needs `gfx.webgpu.ignore-blocklist` on Beta/Nightly. Always verify
  per platform before recommending it.
- **Video**: platform decoders via PlatformDecoderModule — VideoToolbox
  (macOS), D3D11/DXVA and Media Foundation paths (Windows), VA-API (Linux);
  software fallback via FFmpeg. Hardware decode depends on driver/GPU and
  blocklists (`media.hardware-video-decoding.*`). `about:support` shows the
  decode backend; `about:media` shows per-element state.
- **HDR** video support varies by platform and display; Firefox 162 fixed
  washed-out HDR on non-HDR Windows displays.
- **Media Source Extensions**: MP3 in MSE shipped **162**. EME/Widevine
  requires the Google Widevine CDM (installed on demand); OpenH264 is bundled
  for WebRTC.
- **Web Audio**, **WebCodecs** (shipping in stages; verify per codec),
  **WebRTC** with libwebrtc; debug via `about:webrtc`.

## Networking (Necko)

- Necko implements HTTP/1.1, HTTP/2 (nghttp2), and HTTP/3 over QUIC (neqo),
  with Alt-Svc, 0-RTT, connection coalescing, Happy Eyeballs, and proxy
  handling. `about:networking#http3` shows HTTP/3 state.
- **DNS**: native resolver or **DNS over HTTPS (DoH)** via TRR
  (`network.trr.*`), with ODoH and OHTTP relay options in recent releases.
  `about:networking#dns` lists entries and TRR mode.
- **ECH** (Encrypted Client Hello) and **post-quantum key agreement**
  (ML-KEM / X25519MLKEM768) are shipping and policy-controlled
  (`DisableEncryptedClientHello`, `PostQuantumKeyAgreementEnabled`).
- **Compression Dictionary Transport** shipped **161** (`Use-As-Dictionary`,
  `Available-Dictionary`, `dcb` Brotli / `dcz` Zstandard).
- **Streaming request bodies** (`ReadableStream` as `Request.body`) shipped
  **162**.
- **Partitioned storage / Total Cookie Protection**: cookies and other state
  are partitioned by top-level site (dFPI). `privacy.partition.*` and
  `network.cookie.cookieBehavior` control it. `about:networking#dns` and
  `about:preferences#privacy` expose user-facing switches.
- Debug: `about:networking` (DNS, HTTP/3, sockets, logs), `about:logging` /
  `MOZ_LOG` for module logs, `about:webrtc` for ICE/SDP.

## DOM, WebIDL, storage

- DOM is implemented in C++ with **WebIDL** bindings generated at build time
  (`dom/bindings`). A JS-facing interface must have WebIDL; the binding layer
  handles type conversion, which is often the first line of input validation.
- **Cycle collector** reclaims DOM/JS cycles; leaks show in `about:memory`
  and `about:bloat`-style tooling.
- **Storage**: Quota Manager owns origins' storage; IndexedDB is SQLite-backed;
  Cache API, Service Workers, and OPFS are quota-managed. LocalStorage has a
  newer backend (LSNG). `about:storage`-style diagnostics and
  `about:preferences#privacy` → Cookies and Site Data are the user surfaces.
- **Storage Access API** and **CHIPS** (partitioned cookies) are supported;
  third-party cookie behavior is configurable and being tightened over time.
- Workers: dedicated, shared, service workers, and worklets. `about:debugging`
  can attach to workers.

## Security model

- **Principals** (`nsIPrincipal`) encode origin, scheme, and **origin
  attributes** (container, private browsing, first-party isolation, user
  context). Origin attributes are why the same URL can be isolated per
  container/tab context.
- **Same-origin policy**: scheme + host + port. **Site** for isolation is
  scheme + eTLD+1 (public suffix list).
- **Fission** isolates sites into processes; **COOP/COEP** enable
  cross-origin isolation (SharedArrayBuffer, high-resolution timers).
- **Content security**: CSP, SRI, CORP, COEP, COOP, mixed-content blocking,
  secure contexts, HSTS, certificate transparency, CRLite/OCSP.
- **Tracking protection**: Enhanced Tracking Protection (Standard/Strict/
  Custom), Fingerprinting Protection in Standard (strengthened on Android in
  **162**), Global Privacy Control on Android, cookie partitioning.
- **HTTPS-Only Mode**, **DNS over HTTPS**, **ECH**, and **post-quantum** are
  the network-privacy surfaces.
- **Sandboxing** is per-process (see above). `about:support` reports it.
- **Add-on security**: extensions are signed by AMO by default;
  `xpinstall.signatures.required` can be disabled on ESR/Nightly/Developer
  Edition, not on release. MV2 and MV3 are both supported. Userscript
  managers are ordinary MV2 extensions that inject script text and expose
  `GM_*` APIs across the compartment boundary (Xray vision applies unless the
  script opts into the page realm) — see [userscripts](userscripts.md).

## Prefs, profiles, and configuration internals

- **Preferences**: `about:config` (live), `prefs.js` (per-profile user prefs),
  `user.js` (reapplied at startup), `defaults/pref/*.js` (defaults),
  `autoconfig` (`AutoConfig`/`*.cfg`) for locked deployments. `about:config`
  can show only modified prefs.
- **Locked prefs**: enterprise policies and autoconfig can lock values;
  `about:policies` shows policy state and errors.
- **Profiles**: `profiles.ini` lists profiles; `about:profiles` creates,
  renames, and launches them; `-P`, `--profile <path>`, `-no-remote`,
  `-new-instance` control selection. Profile groups/backup exist in current
  Firefox. `about:support` → "Profile Directory" opens it.
- **Enterprise policies**: `policies.json` (Windows/macOS/Linux),
  Windows registry `HKLM\SOFTWARE\Policies\Mozilla\Firefox`, macOS
  `com.mozilla.firefox` managed preferences, Linux
  `/etc/firefox/policies/policies.json`. `about:policies` is the audit view.
  See [desktop](desktop.md) for the policy families.
- **Build config**: `mach` drives builds/tests/lint. `moz.build` files declare
  sources; `mach build`, `mach run`, `mach test`, `mach lint`, `mach try`.
  Reviews use Phabricator + `moz-phab`.

## Telemetry, experiments, and updates

- **Glean** is the modern telemetry SDK; legacy Telemetry still exists in
  places. `about:telemetry` and `about:glean` inspect data; enterprise policies
  can disable telemetry (`DisableTelemetry`, `DisableRemoteImprovements`).
- **Nimbus** runs experiments/rollouts; `about:studies` (or the Nimbus
  surfaces) shows enrolled experiments. Remote Settings delivers lists and
  configuration.
- **Updates**: `app.update.*` prefs; channels Nightly/Beta/Release/ESR.
  Enterprise: `AppAutoUpdate`, `AppUpdatePin`, `ManualAppUpdateOnly`,
  `DisableAppUpdate`. `about:preferences#general` exposes update controls.

## GeckoView (Android embedding)

GeckoView is the reusable Android View/API around Gecko: `GeckoRuntime`,
`GeckoSession`, `GeckoView`, plus WebExtension support. Firefox for Android
(Fenix) is one consumer; others embed GeckoView directly. Consequences:

- Android Firefox behavior is Gecko behavior plus Fenix UI decisions; the web
  platform matches desktop on the same Gecko version (minus desktop-only APIs
  and some hardware features).
- GeckoView exposes `about:config`-style settings through
  `GeckoRuntimeSettings` and, in the app, `chrome://geckoview/content/config.xhtml`.
- Android add-on/API coverage is a subset of desktop; check MDN's WebExtensions
  compatibility tables per API.

## Gecko vs Blink/Safari: differences that bite

- **Feature timing differs.** Do not assume a Chrome-shipped CSS/JS feature is
  in Firefox, or vice versa. Check the Firefox column in MDN BCD.
- **Default styles and form controls differ.** `appearance`, focus rings,
  scrollbars (`scrollbar-width`, `scrollbar-color` are Firefox-first),
  date/time inputs, and `::-webkit-*` aliases (Firefox added some, e.g.
  `::-webkit-input-placeholder` in **160**, but not all).
- **Autoplay policy** is stricter and per-site; muted autoplay is allowed,
  unmuted often blocked until interaction. `media.autoplay.*` prefs.
- **Fullscreen** requires user activation; `Element.requestFullscreen()` from
  script without a gesture is refused. F11 window fullscreen is not the
  Fullscreen API (`document.fullscreenElement` stays null).
- **Storage partitioning** (dFPI/TCP) changes third-party cookie/storage
  behavior versus older browsers.
- **Extensions** are WebExtensions with Firefox-specific `browser.*` promise
  APIs; MV2 background pages and MV3 service workers both exist.
- **WebGPU** platform availability is narrower than Chrome's.
- **`about:` pages, prefs, and policies** are Firefox-only debugging and
  deployment surfaces; generic Chromium advice will not apply.
