# Firefox 162 (stable, 2026-12-08)

Developer notes verified from MDN's `mdn/content` release-notes source on
2026-12-09. Consumer items from firefox.com; enterprise from
firefox-admin-docs.mozilla.org; schedule from whattrainisitnow.com.

- **Stable:** 162.0, released **December 8, 2026**
- **Beta:** 163, ships **January 12, 2027** (five-week holiday gap)
- **Nightly:** 164, **January 26, 2027**
- **ESR:** 153.9.0 shipped the same day, **no policy changes**; ESR 153 is
  current ESR. Legacy 115.47.0 also shipped (Win 7–8.1 / macOS 10.12–10.14,
  EOL 2027-04-06).

For API version history beyond this delta (when a given interface or member
first shipped), see [apis](apis.md).

## HTML

- **`sectionheader` / `sectionfooter` ARIA roles** are supported. They mark a
  section's header/footer, distinct from the page-level `banner` and
  `contentinfo` landmarks. (bug 1893684)
- **`headingoffset` / `headingreset` global attributes** plus
  `HTMLElement.headingOffset` / `HTMLElement.headingReset`.
  `headingoffset="1"` raises the computed heading level of headings inside
  the element, so a reusable card's `<h1>` becomes level 2 inside
  `<section headingoffset="1">` without editing the card. `headingreset`
  stops ancestor offsets from applying. (bug 2044348)
- **`blocking="render"`** on `link`, `script`, and `style` is supported.
  It blocks rendering until the marked stylesheet has loaded or script has
  run, avoiding a flash of unstyled/incomplete content. `<link rel="expect"
  blocking="render">` blocks until a particular element has been parsed.
  (bug 2088945)

## CSS

- **CSS Typed OM enabled by default on all channels.** `attributeStyleMap`,
  `computedStyleMap()`, and numeric factory functions (`CSS.px()`, `CSS.em()`,
  …). (bug 2089681) Note: the **color value interfaces** (`CSSColorValue`,
  `CSSRGB`, …) are still not supported in Firefox or any browser.
- **`background-clip: border-area`** clips the background to the area inside
  the border, including beneath transparent border areas. (bug 2093287)
- **`:heading` and `:heading()` pseudo-classes.** `:heading` matches all
  headings (`h1`–`h6`); `:heading(2, 3)` matches headings whose **computed**
  level is in the list, honoring `headingoffset`/`headingreset`. (bug 2044348)

## JavaScript

- **Regex buffer boundary assertions `\A` and `\z`.** `\A` matches only at the
  start of input, `\z` only at the end, **regardless of the `m` flag**, unlike
  `^`/`$`. **Unicode mode only:** they parse with the `u` or `v` flag; without
  one, `\A` is an annex-B identity escape for the letter `A`. (bug 2059792)
  - The related `\Z` (end, or before one final line terminator) is present in
    the 162 release build but is **not named in the 162 notes**. Test it with
    `u`: `/foo\Z/u` — a bare `new RegExp("\\Z")` matches a literal `Z`.
  - BCD still records the whole row as `preview` with a pref flag on
    2026-12-09; the release build ships it unconditionally. The constructor
    probe with `u`/`v` is the reliable gate.
- **Multiple `<script type="importmap">` elements** are supported by default
  on all channels. Import maps are merged in document order; later entries
  override earlier ones for the same specifier. (bug 2093267)

## HTTP

- **Streaming request bodies.** Pass a `ReadableStream` as `Request.body` to
  upload incrementally without buffering the full payload. (bug 2089458)

## APIs

### DOM

- **Cross-document view transitions** via the `@view-transition` at-rule.
  Animates same-origin page-to-page navigation in an MPA. The `types`
  descriptor sets view-transition types so different navigations can animate
  differently. Customize with `pageswap`/`pagereveal`; inspect with
  `CSSViewTransitionRule`. (bug 2088945)
  - This is the stable-channel completion of the cross-document work that was
    Nightly-only behind `dom.viewTransitions.cross-document.enabled` in 161.
- **Declarative Web Push** in the Push API. Push messages in the declarative
  format display directly as notifications without a service worker. The
  notification's `navigate` URL opens on click. Subscriptions can be managed
  without a service-worker registration through the `PushManager` returned by
  `window.pushManager`. (bug 1935325)
- **Mouse buttons 4/5** (typically Browser Back/Forward) now fire `mousedown`,
  `mouseup`, and `auxclick` on desktop, with `MouseEvent.button` = `3` and
  `4`. `preventDefault()` on **`mouseup`** (not `auxclick`) stops
  back/forward navigation, so the buttons can drive app actions.
  (bugs 2073171, 2094975)
- **Web Crypto `raw-secret` and `raw-public` key format aliases** accepted as
  the `format` argument to `SubtleCrypto.importKey()`/`exportKey()`.
  (bug 2086697)

### Media, WebRTC, Web Audio

- **`RTCAudioSourceStats.audioLevel`, `totalAudioEnergy`,
  `totalSamplesDuration`** for local audio tracks in `getStats()`
  `media-source` results. Enables mic level meters and "is audio actually
  sending" checks. (bug 1728364)
- **MP3 in Media Source Extensions.** Append MP3 to a `SourceBuffer` for use
  with `MediaSource`. (bug 1169485)
- **`iceCandidatePoolSize`** on the `RTCPeerConnection()` constructor and
  `setConfiguration()`. Gathers ICE candidates before
  `setLocalDescription()`, speeding connection setup. (bug 1529398)

### Removals / deprecations

- `Gamepad.hand`, `Gamepad.hapticActuators`, and `Gamepad.pose` are
  **deprecated** and log a console warning. They are Firefox-only and
  expected to be removed. (bugs 2089662, 2091012)

## WebDriver conformance

### WebDriver BiDi

- **`session.new` capability matching.** Firefox checks `browserName`,
  `browserVersion`, and `platformName` against the running browser and returns
  `session not created` on mismatch. (bug 1836288)

### Marionette

- **Fixed `marionette.navigate-after-click.enabled` and
  `marionette.navigate-after-click.timeout`**, which previously had no
  effect. They now disable the wait for a possible navigation after an element
  click, or change its duration. (bug 2086148)

## Changes for add-on developers

- `omnibox.setDefaultSuggestion` now returns a **Promise** (was `undefined`),
  matching Chrome. (bug 2090052)

## Experimental web features (shipped, disabled by default)

Set these in `about:config`:

| Feature | Pref | Notes |
| --- | --- | --- |
| `ident()` CSS function | `layout.css.ident-function.enabled` | Joins strings/integers/identifiers into one CSS identifier, e.g. from `var()`/`attr()`; enabled by default in Nightly. (bug 2088337) |
| `inherit()` CSS function | `layout.css.inherit-function.enabled` | Returns the parent's computed value for a custom property, with optional fallback; nestable in `calc()`. (bug 2091710) |
| `random-item()` CSS function | `layout.css.random-item.enabled` | Picks one value at random from a list. (bug 2092915) |
| `file:` cookie blocking | Nightly only | Blocks cookies for `file:` URLs so local HTML cannot set or read them. (bug 2094146) |
| Load Promises | `dom.document.load_promises.enabled` | `document.parsed`, `document.contentLoaded`, `document.loaded` resolve on parse completion, `DOMContentLoaded`, and `load`. (bug 2091511) |

## Desktop consumer changes (firefox.com)

- **Nova is mandatory.** `browser.nova.enabled` is locked in `about:config`;
  the pre-Nova design can no longer be restored. Mozilla plans to remove the
  pref in Firefox 164. Customize with the classic flat themes from 161 or
  compact mode.
- **Arc import**: Arc spaces and favorites import as bookmarks.
- **`--start-maximized`** command-line option opens Firefox maximized.
- **macOS**: right-clicking text selects the word or link under the pointer,
  matching other macOS apps; `Command+E` (Use Selection for Find) is listed in
  the Edit menu.
- **Copy current tab URL strips tracking parameters** (new keyboard action; no
  default binding, assign one in `about:keyboard`).
- **GNOME 51+**: fixed windows not restoring to saved positions when restoring
  the previous session.
- Fixed: page jumping out of view while typing on some sites (e.g. NYT
  crossword); blank context-menu labels after update; address-bar results
  covering the address bar in macOS fullscreen; copy issues; touchscreen taps
  not responding; washed-out HDR video in fullscreen on non-HDR Windows;
  white glow on tabs/bookmarks toolbar with some custom themes.
- "Various security fixes" (Mozilla advisory lists **114 vulnerabilities**
  fixed for 162; check the advisory for severities and CVE IDs).

## Android consumer changes (firefox.com)

- **Stronger fingerprinting protection in Standard ETP**: limits the device
  and browser information revealed, making cross-site tracking harder.
- **Save a link into a tab group without opening it**: long-press a link →
  **Open in tab group** → pick or create a group. The link waits there.
- Fixed: light/dark theme not following the device if changed while Firefox
  was open; long-pressing an image inside a link not showing its description;
  various security fixes.

## Enterprise changes (Firefox 162 / Enterprise 162)

ESR 153.9.0 ships the same day with **no policy changes**.

**Changes**

- **`AIControls`**: added `CustomWidgets` to control AI-generated custom
  widgets from Widget Studio (Firefox Labs, closed beta). (bug 2081015)
- **`Containers`**: added the **robot** icon. (bug 2074485)
- **Smart Window** is now **always blocked** in Firefox Enterprise; users
  cannot enable it. The `SmartWindow` option of `AIControls` is no longer
  needed. (bug 2073100, Enterprise only)

**Fixes**

- **`PasswordManagerEnabled: false`** left "Manage Passwords" visible in the
  context menu of login fields. (bug 1906916)
- **`AIChatbot`**: `Mistral Vibe` under `Providers.BuiltIn` was ignored after
  the rename from Le Chat Mistral in 155, so it could not be configured.
  (bug 2090015, Enterprise only)
- **`DataLossPrevention`**: the built-in DLP agent failed to analyze files and
  pasted text larger than ~256 MiB. The limit is now **1984 MiB**, and larger
  content gets `FallbackResult`. (bug 2088299, Enterprise only)
- **`Proxy`**: the Admin Console connection ignored the configured proxy and
  connected directly, breaking proxy-only networks. (bug 2101204, Enterprise
  only)
- **`SecurityDevices` / `Certificates`**: the browser closed right after
  sign-in when the Admin Console was only reachable with a certificate added
  by one of these policies. (bug 2027006, Enterprise only)

## Firefox 161 context (previous stable, 2026-11-24)

Useful for projects targeting 161 or 161.0.1:

- **SVG `referrerpolicy`** on `image`, `script`, `feImage` + corresponding
  `referrerPolicy` properties. (bug 2079321)
- **CSS `random()`** with optional step and `<random-key>` sharing.
  (bug 2072252)
- **Nested functions in the first parameter** of `var()`, `attr()`, `env()`,
  e.g. `var(attr(data-theme-prop type(<custom-ident>)))`,
  `env(var(--safe-area-block-start))`. (bug 2080511)
- **Compression Dictionary Transport** (`Use-As-Dictionary`,
  `Available-Dictionary`, `dcb`/`dcz`). (bug 2039320)
- **WebTransport** anticipated concurrent stream properties. (bug 2007825)
- **Clipboard custom formats** (`"web "`-prefixed MIME types, same-origin
  readable). (bugs 2053725, 2086505)
- **Navigation API `NavigationTransition.to`**. (bug 1991959)
- **CSS Typed OM** introduced (default in 162); no color interfaces.
- **Experimental in 161**: `margin-trim`, cross-document view transitions,
  render blocking, `quotes: match-parent`, `text-autospace-size`,
  `prefers-color-scheme` reflecting `<meta name="color-scheme">`.
- 161.0.1 was a point release (2026-12-02).

## Firefox 163 preview (Beta, 2027-01-12)

MDN's 163 notes are a **work in progress** as of 2026-12-09. Do not attribute
specific features to 163 yet; the page is a skeleton with commented headings.
Schedule: 163 ships **five weeks** after 162 (holiday gap), then 164 on
2027-01-26 and 165 on 2027-02-09.

## Practical checks for 162

```js
// Regex boundary assertions (162) — Unicode mode only
const re = /\Afoo\z/u;          // start/end, immune to /m
re.test("foo");                 // true
re.test("foo\n");               // false
/foo\Z/u.test("foo\n");         // true  (end, or before one final newline)
new RegExp("\\A").test("a");    // false — non-unicode: literal "A"
new RegExp("\\A", "u").test("a"); // true — the billing gate
```

```css
/* 162 */
:heading(2) { /* computed level 2, honors headingoffset */ }
@supports (background-clip: border-area) { /* 162 */ }
@supports (background: paint(x)) { /* not a 162 signal */ }
```

```js
// Cross-document view transitions (162)
// page A / page B, same origin
// CSS: @view-transition { navigation: auto; types: slide; }
window.addEventListener("pagereveal", (e) => { /* e.viewTransition */ });
```

Feature-detect rather than version-sniff where possible; BCD tables and
`CSS.supports()`/`try { new RegExp("\\A", "u") }` are the reliable gates.
