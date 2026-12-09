# Firefox for Android

Firefox for Android (codename **Fenix**) is a GeckoView app: the same Gecko
engine and web platform as desktop, wrapped in an Android UI. Focus/Klar are
Mozilla's privacy-first Android browsers (also GeckoView-based). Engine
internals: [gecko](gecko.md). Desktop: [desktop](desktop.md).

## Requirements and builds

- **Android 8.0 (Oreo, API 26) or newer.** Firefox 144 raised the floor from
  Android 5 and dropped 32-bit x86. Supported ABIs: **arm64-v8a**,
  **armeabi-v7a** (32-bit ARM), **x86_64**. Current builds target modern
  Android APIs (Nightly 159 targeted API 37 / Android 17).
- Devices on Android 5.0–7.1 are frozen at Firefox 143.0.4 and get no
  updates.
- **No Android ESR.** ESR is a desktop-only channel; do not point Android
  users at it.
- Channels: **Release** (Google Play), **Beta**, **Nightly** (Play or APK),
  plus **Firefox Focus** (privacy browser) and **Firefox Klar** (Germany).
- Update cadence matches desktop: **two-week trains** through this window
  (159 → 162 are each 14 days apart; 163 slips five weeks for the holiday).
  Android 162 shipped with desktop 162 on 2026-12-08.

## Hidden debug menu and settings

Firefox for Android hides developer controls behind a tap counter:

1. Three-dot menu → **Settings** → **About Firefox**.
2. Tap the Firefox logo **five times** until "Debug menu enabled" appears.
3. Back in Settings you get **Secret Settings**, **Secret Debug Info**,
   **Install extension from file**, **Enable Gecko logs**, and (on some
   builds) **Nimbus Experiments** / **Sync Debug**.

The menu may disappear after a restart; repeat the taps. **Secret Settings**
contains experimental toggles (process/GPU, debugging, certificate
authorities, search, homepage). **Reset switches to default** is at the
bottom. Treat these as diagnostics, not supported configuration.

`about:config` equivalent on Android:

```
chrome://geckoview/content/config.xhtml
```

Type it into the address bar (Android may strip `chrome://` when pasted; type
it). This is the Gecko preference surface, not a full desktop
`about:config`; many desktop prefs do not apply and some are compiled in.
Enterprise policies are far narrower on Android than desktop; do not assume
`policies.json` behavior.

## Add-ons (extensions)

- **Stable/Beta**: install from the **curated AMO collection** of
  mobile-compatible extensions (tens of thousands listed as of 2026, but the
  mobile-compatible subset is smaller than desktop). Manage in
  **Settings → Add-ons**.
- **Install from file**: unlock the debug menu, then
  **Settings → Install extension from file**, and pick a **signed** `.xpi`.
  Unsigned XPIs are refused on release. This works beyond the curated list,
  but unsupported APIs may break.
- **Nightly**: the same debug menu can enable broader installs; historically
  a custom AMO collection was the route. `web-ext` can temporarily install an
  unsigned extension over USB for development.
- APIs are a **subset** of desktop WebExtensions. Mobile-hostile or
  desktop-only APIs (some `downloads`, `browserData`, sidebar, etc.) may be
  missing. Check MDN compatibility tables. Userscripts (Tampermonkey,
  Violentmonkey) can run on Android where the manager supports it; the
  manager's own API surface and install route differ — see
  [userscripts](userscripts.md).
- Firefox **MV2 and MV3** both work; signing rules are the same as desktop.

## Debugging

- **USB remote debugging** (best path):
  1. Enable **Developer options** and **USB debugging** on the phone.
  2. Connect USB, authorize the computer.
  3. On desktop Firefox open `about:debugging#/runtime/this-firefox` →
     **Remote devices**; the phone appears. You can inspect tabs, run the
     console, and install temporary add-ons.
  4. `adb devices` confirms the device; `adb forward` is handled by
     `about:debugging`.
- **Logs**: `adb logcat` filtered for `Gecko`, `GeckoView`, `Fenix`, or your
  app tag. Secret Settings → **Enable Gecko logs** raises engine logging.
- **Crashes**: `about:crashes` opens on Android; `adb logcat` shows native
  crash traces. Release builds report to Mozilla Crash Stats.
- **DevTools**: there is no full desktop-style DevTools UI on the phone; use
  remote debugging from desktop Firefox or Chrome's `chrome://inspect`
  (limited). Responsive Design Mode on desktop approximates layout, not
  GeckoView behavior.
- **Performance**: `adb shell dumpsys gfxinfo <package>` for frame stats,
  `about:processes` if available, and the Firefox Profiler via remote
  debugging where supported.
- **Network**: remote debugging's Network panel; `adb logcat` for Necko
  errors; no `about:networking` UI on stable Android.

## Feature differences vs desktop

Same engine, different product. Notable Android-specific behavior:

- **Tab groups and collections**: tab groups in the tabs tray; long-press a
  link → **Open in tab group** to save it without opening (**162**).
  Collections remain a separate saved-groups feature.
- **Toolbar**: top or bottom placement; address bar and tabs in a single
  toolbar; pull-to-refresh; swipe between tabs (configurable).
- **Enhanced Tracking Protection**: **Standard** and **Strict** (no Custom
  in the mobile UI). **162** strengthened fingerprinting protection in
  Standard.
- **Global Privacy Control**: "Tell websites not to sell or share my data"
  toggle.
- **HTTPS-Only Mode**, **DNS over HTTPS**, cookie banner reduction, and
  site-data clearing are in Privacy settings.
- **Translations**: on-device Firefox Translations; download language models
  per language. No cloud translation.
- **Passwords/autofill**: Mozilla account sync, Android autofill framework,
  address and credit-card autofill (region-dependent).
- **PWA / custom tabs**: "Add to Home screen", Android custom tabs, and
  "Open in app" intents. Some sites serve a different UA/layout on mobile;
  "Request desktop site" changes the UA and viewport.
- **Media**: fullscreen video, Picture-in-Picture via the system, background
  audio, and hardware decode. Autoplay follows the same user-activation
  policy; muted autoplay is typical.
- **Reader Mode**, **find in page**, **print**, **screenshot**, **share**,
  **downloads**, and **PDF.js** viewer exist but with mobile UI.
- **No desktop surfaces**: no `about:profiles` UI, no profile manager, no
  `user.js` editing on-device, no `userChrome.css`, no full enterprise policy
  set, no ESR, no window fullscreen (F11 is desktop-only).
- **Voice search** and **QR scanning** are integrated into the search entry.

## Android-specific gotchas

- **`chrome://` URLs may be stripped** when pasted; type them or re-add the
  scheme.
- **Signed XPI only** for file installs on release; "damaged" errors usually
  mean unsigned or wrong package.
- **Add-on compatibility** is declared by AMO; an extension may install and
  still fail if it uses desktop-only APIs.
- **Downloading an XPI from AMO**: the page's Add button may not target
  Android; download the file and use Install extension from file.
- **Storage**: clearing site data clears Quota Manager storage; collections
  and tab groups are app data, not site data.
- **Back button**: Android's predictive back interacts with in-page history;
  test site navigation with gesture navigation enabled.
- **File access**: `file://` URLs are restricted; local HTML testing usually
  needs a local server or `content://` handling.
- **Fullscreen**: element fullscreen works; there is no desktop-style window
  fullscreen. Orientation changes can recreate the activity; test state
  restoration.
- **Memory**: Android kills background apps aggressively; long-running pages
  may be discarded. Persist critical state server-side or in storage.
- **Do not recommend desktop-only workarounds** (`about:config` via
  `user.js`, `policies.json`, `userChrome.css`, ESR) for Android without
  checking they exist.

## Useful Android `about:` pages

`about:crashes`, `about:addons` (via Settings), `about:preferences` (in-app
Settings), `about:license`, `about:rights`, `about:blank`. `chrome://geckoview/content/config.xhtml`
is the prefs page. Some desktop pages (`about:support`, `about:processes`,
`about:networking`) are unavailable or limited on stable Android.
