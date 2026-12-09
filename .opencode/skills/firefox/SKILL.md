---
name: firefox
description: Expert knowledge of the Gecko engine and the Firefox browser on desktop and Android, current through Firefox 162 (stable, released December 8, 2026). Use when a task involves Firefox-specific behavior, Gecko internals (SpiderMonkey, Stylo, WebRender, Necko, Fission, XPCOM), engine-native ("C++") operators and measured Web API costs, a Firefox release or version timeline, ESR support floors, Firefox desktop or Android settings, profiles, about:config prefs, enterprise policies, add-ons/WebExtensions, userscripts and the Violentmonkey/Tampermonkey/Greasemonkey `GM_*`/`GM.*` APIs, DevTools, WebDriver/Marionette/BiDi, or debugging a site, userscript, extension, or app that must work on Firefox 161/162+.
---

# Firefox and Gecko

Firefox is not Chromium. Feature availability, defaults, APIs, CSS support,
profiles, prefs, extensions, and debugging surfaces are all Gecko-specific.
Answer from Gecko behavior and the actual release floor, not from Blink/Safari
assumptions, and never quote a browser-support table without checking the
Firefox column.

## Current state (verified 2026-12-09)

| Track | Version | Date | Note |
| --- | --- | --- | --- |
| Stable | **162.0** | 2026-12-08 | current stable |
| Previous stable | 161.0.1 | 2026-12-02 | point release |
| Beta | 163 | ships 2027-01-12 | notes still WIP |
| Nightly | 164 | 2027-01-26 | in development |
| ESR | **153.9.0** | 2026-12-08 | current ESR, no policy changes in 162 |
| Legacy ESR | 115.47.0 | 2026-12-08 | Win 7–8.1 / macOS 10.12–10.14 only; EOL 2027-04-06 |
| Next ESR branch | 175.0 | 2027-06-29 | ESR 153 EOL 2027-09-21 (auto-update to 175) |

Cadence is **two-week trains** in this window (159 → 160 → 161 → 162 are each
14 days apart). Firefox 163 is **five weeks** after 162 (holiday gap), not two.
Android floor is **Android 8.0+** since Firefox 144 (minSdk 26; 32-bit x86
dropped, 32-bit ARM kept).

## What shipped in Firefox 162 (short form)

- **HTML**: `sectionheader`/`sectionfooter` ARIA roles; `headingoffset` /
  `headingreset` global attributes + `HTMLElement.headingOffset/headingReset`;
  `blocking="render"` on `link`/`script`/`style`, plus `<link rel="expect">`.
- **CSS**: CSS Typed OM enabled on all channels (still **no color interfaces**
  like `CSSColorValue`/`CSSRGB`); `background-clip: border-area`;
  `:heading` and `:heading()` (computed level, respects heading offset).
- **JavaScript**: regex **buffer boundary assertions** `\A` (start) and `\z`
  (end) — unaffected by `m`, unlike `^`/`$`, and **Unicode-mode only**: they
  parse with the `u` or `v` flag; without one, `\A` is an identity escape for
  the letter `A`. `\Z` (end or before one final newline) also ships but is
  absent from the notes. Multiple import maps merged in document order (later
  wins).
- **HTTP**: streaming request bodies (`ReadableStream` as `Request.body`).
- **APIs**: cross-document view transitions (`@view-transition`, `types`,
  `pageswap`/`pagereveal`, `CSSViewTransitionRule`); Declarative Web Push
  (no service worker; `window.pushManager`); middle mouse buttons 4/5 fire
  `mousedown`/`mouseup`/`auxclick` with `button` 3/4 and `preventDefault()`
  on `mouseup` suppresses back/forward; Web Crypto `raw-secret`/`raw-public`
  aliases; `RTCAudioSourceStats` level/energy/duration; MP3 in MSE;
  `iceCandidatePoolSize`; `Gamepad.hand/hapticActuators/pose` deprecated.
- **WebDriver**: BiDi `session.new` capability matching; Marionette
  `marionette.navigate-after-click.*` prefs now actually work.
- **Add-ons**: `omnibox.setDefaultSuggestion` returns a `Promise`.
- **Desktop**: Nova interface mandatory (`browser.nova.enabled` locked; removal
  planned in 164); Arc import (spaces/favorites → bookmarks); `--start-maximized`;
  GNOME 51+ window-position restore; macOS right-click selects word/link and
  `Command+E` "Use Selection for Find"; copy-URL shortcut strips tracking
  parameters (bind it in `about:keyboard`).
- **Android**: stronger fingerprinting protection in Standard ETP; long-press
  link → **Open in tab group** without opening it.
- **Experimental (off by default)**: `ident()`, `inherit()`, `random-item()`,
  `file:` cookie blocking (Nightly), Load Promises
  (`document.parsed/contentLoaded/loaded`).

Full receipts and bug numbers: [release-162](references/release-162.md).

## Route by question

| If the task is about… | Read |
| --- | --- |
| Engine internals: SpiderMonkey, Stylo, WebRender, Necko, Fission, processes, GC, prefs, profiles, build system | [gecko](references/gecko.md) |
| Desktop Firefox: channels, Nova, profiles, about: pages, policies, add-ons, DevTools, WebDriver, privacy, shortcuts, troubleshooting | [desktop](references/desktop.md) |
| Firefox for Android: GeckoView/Fenix, secret settings, add-ons, debugging, feature differences, `about:config` | [android](references/android.md) |
| Firefox 161/162/163 deltas, exact APIs, experimental flags, enterprise fixes | [release-162](references/release-162.md) |
| Web API support by version (JS, DOM/components, media, networking, security, CSS-in-JS, WebGPU), prefs, feature tests | [apis](references/apis.md) |
| Engine-native ("C++") operators: native builtins, DOM/CSS operators, measured 162 costs and ratios, pitfalls, probe recipe | [native-operators](references/native-operators.md) |
| Userscripts: metadata block, `@match`/`@grant`/`@run-at`/`@inject-into`, sandbox and `unsafeWindow`, `GM_*` vs `GM.*`, VM/TM/GM4 differences, Xray sharing, debugging | [userscripts](references/userscripts.md) |
| Version timeline, release dates, ESR schedule, support floors, feature-by-version index | [versions](references/versions.md) |

## Non-negotiable Firefox facts

1. **Release floor is explicit.** "Latest Firefox" means whatever the user
   runs; this skill is current through **162**, and its modern-platform
   guidance assumes the **161/162-era** feature set. ESR 153 trails by design
   (no 161/162 features until 175). Always state which channel/version you are
   targeting.
2. **Feature gates are real.** Some 162 features are **shipped but disabled**
   behind `about:config` prefs (`ident()` `layout.css.ident-function.enabled`,
   `inherit()` `layout.css.inherit-function.enabled`, `random-item()`
   `layout.css.random-item.enabled`, Load Promises
   `dom.document.load_promises.enabled`, Nightly-only `file:` cookie block).
   Check BCD/prefs before recommending one.
3. **Regex boundaries are Unicode-mode only.** 162 shipped `\A` and `\z`
   (and `\Z`: end, or before one final newline), but only with the `u` or `v`
   flag. Without it, `\A`/`\Z` are annex-B identity escapes for the letters
   `A`/`Z`, so `new RegExp("\\A").test("a")` is **false on a build that
   supports it**. Feature-test `new RegExp("\\A", "u").test("a")`. BCD still
   lists this row as `preview`/pref-gated; the 162 release build ships it.
4. **CSS Typed OM is partial.** `attributeStyleMap`, `computedStyleMap()`,
   `CSS.px()` etc. work; color value classes do not exist in any browser.
5. **Gecko-specific surfaces beat generic advice.** `about:config`,
   `user.js`, `policies.json`/registry/plist, `about:support`,
   `about:processes`, `about:memory`, `about:networking`, `about:webrtc`,
   `about:policies`, `about:debugging`, Marionette, and WebDriver BiDi are how
   you actually debug and configure Firefox.
6. **Android is the same engine, a different app.** GeckoView + Fenix:
   `about:config` via `chrome://geckoview/content/config.xhtml`, debug menu via
   5 taps on the logo, curated AMO add-ons, signed XPIs only, Android 8.0+.
7. **MV2 still works.** Firefox supports Manifest V2 and V3 extensions; MV3
   support is additive. Do not tell users MV2 is dead in Firefox.
8. **WebGPU support is platform-gated, not universal.** Windows 141+ (MDN's
   experimental-features page says 142 — feature-detect if it matters), macOS
   Apple Silicon 147+ (macOS 26 Tahoe from 145). Intel macOS and Linux are
   **not supported in release builds** (Nightly/pref experimentation only),
   and Android needs `gfx.webgpu.ignore-blocklist` on Beta/Nightly. Verify per
   platform before promising it.
9. **Nova is the interface in 162.** The old pre-Nova design is no longer
   restorable via `browser.nova.enabled`; classic flat themes and compact mode
   are the customization paths.
10. **Date-stamp your claims.** Firefox moves in two-week trains. Anything
    version-specific should name the version and date; refresh against
    [versions](references/versions.md) when the user's version is newer.
11. **Native operators are not automatically faster.** On 162 the wins are
    whole-job operators — `closest()`/`matches()` selector walks, batched box
    reads, `replaceChildren()`, `moveBefore()`, `MutationObserver` coalescing
    with `attributeFilter`, `postTask`/`yield`, the regexp engine, packed-key
    `Float64Array` sort, `RegExp.escape`. The losses are convenience wrappers:
    `structuredClone` (~10–15× a spread for flat records), `Intl` formatters
    for fixed `h:mm:ss` (~10× a concat), iterator-helper chains (~5–15× an
    index loop), and fresh selector strings (~10× a cached one). Measure the
    ratio before rewriting a loop; numbers are in
    [native-operators](references/native-operators.md).
12. **Userscripts are manager-defined, not Firefox-defined.** `GM_*`/`GM.*`,
    the sandbox, `unsafeWindow`, and `@inject-into` come from Violentmonkey,
    Tampermonkey, or Greasemonkey, and they differ. In VM: **no `@grant` at
    all means a sandboxed minimal API** (`GM_info`, `GM.info`,
    `unsafeWindow`) since 2.32.0, `@grant none` disables the sandbox, `GM_*`
    is sync-style while `GM.*` is the async alias, and `@match` **ignores
    query string and hash**. Name the manager and version before answering;
    details in [userscripts](references/userscripts.md).

## Debugging playbook

| Symptom | Start here |
| --- | --- |
| Site renders/behaves differently only in Firefox | `about:support` (graphics, compositor, WebRender), then Web Console + Responsive Design Mode; check CSS support on MDN BCD |
| Performance / jank / memory | DevTools Performance, `about:profiling`, `about:processes`, `about:memory`, `about:networking` |
| Extension/userscript misbehaves | `about:debugging#/runtime/this-firefox`, `about:addons`, Browser Console (`Ctrl/Cmd+Shift+J`), check MV2/MV3 and host permissions; for userscript semantics see [userscripts](references/userscripts.md) |
| Settings/feature forced by an org | `about:policies` (active policy), `policies.json`, registry/plist/`/etc/firefox/policies` |
| Networking / HTTP/3 / DoH / proxy | `about:networking#dns`, `#http3`, `#logging`, `about:config` `network.*` |
| WebRTC / media | `about:webrtc`, `about:media`, `media.*` prefs |
| Fullscreen / PiP / autoplay | site permissions in `about:preferences`, `about:config` `media.*`, `full-screen-api.*` |
| Android-specific | [android](references/android.md): debug menu, `chrome://geckoview`, `about:debugging` over USB |
| Automation | [desktop](references/desktop.md): `--marionette`, WebDriver BiDi, Selenium/geckodriver, Playwright Firefox channel |

## Honesty rules

- Separate **shipped**, **shipped-but-pref-gated**, **Nightly-only**, and
  **proposed**. The 162 notes label experimental features explicitly.
- The 163 notes are a work in progress; do not invent 163 changes.
- Consumer release notes (firefox.com) and developer notes (MDN) answer
  different questions; use the right one.
- When a support claim is close, cite the version and offer a feature test
  rather than a guess.

## Refreshing this skill

Primary sources, in order:

1. MDN `browser-compat-data` (per-interface version truth):
   `https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/<Interface>.json`,
   also `javascript/builtins/<Name>.json`, `javascript/statements.json`,
   `css/properties/<prop>.json` — read `support.firefox`, `partial_implementation`,
   and `flags`.
2. `https://raw.githubusercontent.com/mdn/content/main/files/en-us/mozilla/firefox/releases/<ver>/index.md`
3. `https://www.firefox.com/en-US/firefox/<ver>.0/releasenotes/` (desktop)
4. `https://www.firefox.com/en-US/firefox/android/<ver>.0/releasenotes/`
5. `https://firefox-admin-docs.mozilla.org/release-notes/version/firefox-<ver>/`
6. `https://whattrainisitnow.com/calendar/` and `/release/?version=esr`
7. Userscript managers (re-verify before answering manager-specific
   questions): `https://violentmonkey.github.io/api/metadata-block/`,
   `/api/matching/`, `/api/privileged-apis/`, VM releases on GitHub,
   `https://www.tampermonkey.net/documentation.php` + changelog,
   `https://github.com/greasemonkey/greasemonkey` (tags = releases).
8. MDN cross-compartment pages for `wrappedJSObject`/`exportFunction`/
   `cloneInto`: `/Mozilla/Add-ons/WebExtensions/Sharing_objects_with_page_scripts`.

Update the version table, add a `release-<ver>` section, fix any
version-indexed claims, and refresh the API rows you rely on in
[apis](references/apis.md). Keep older releases as date-stamped history.
