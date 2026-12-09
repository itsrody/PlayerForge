# Firefox desktop

Covers Firefox on Windows, macOS, and Linux. Android is in
[android](android.md). Engine internals are in [gecko](gecko.md).

## Channels and cadence

| Channel | Purpose | Cadence |
| --- | --- | --- |
| Nightly | in-development, 2 versions ahead | daily |
| Beta | stabilization, 1 version ahead | weekly-ish, ships with stable train |
| Release | stable | **two-week trains** (holiday gaps possible) |
| ESR | Extended Support Release, 1 major per year | monthly point releases |

- Stable **162.0** shipped **2026-12-08**. Beta **163** ships **2027-01-12**
  (five weeks, holiday gap). **164** follows **2027-01-26**.
- ESR **153.9.0** shipped the same day as 162 with **no policy changes**.
  ESR 153 is current ESR. Legacy **115 ESR** continues only on Windows 7–8.1
  and macOS 10.12–10.14 and is **EOL 2027-04-06**. New **ESR 175** branch
  starts **2027-06-29** (Firefox 175.0); ESR 153 goes EOL **2027-09-21**,
  when its users update to ESR 175.
- `about:preferences#general` → Firefox Updates; enterprise controls:
  `AppAutoUpdate`, `AppUpdatePin`, `ManualAppUpdateOnly`, `DisableAppUpdate`.

## Interface: Nova (mandatory in 162)

- Firefox 162 makes the **Nova** interface mandatory. `browser.nova.enabled`
  is **locked** and can no longer restore the pre-Nova design; Mozilla plans
  to remove the pref in Firefox 164.
- Customization paths that remain: **classic flat themes** (introduced in 161),
  **compact mode** (less toolbar/tab-bar space), toolbar customization,
  and `about:config` appearance prefs that are not the Nova switch.
- Do not tell users to "turn off Nova" in 162+; that switch is gone.

## Profiles

- `about:profiles` creates, renames, removes, and launches profiles, and shows
  each profile's root directory.
- CLI: `-P` (profile chooser), `--profile <path>`, `-no-remote`,
  `-new-instance`, `--new-window`, `--private-window`, `--headless`.
- Profile files: `prefs.js` (user prefs), `user.js` (reapplied at startup),
  `times.json`, `places.sqlite` (history/bookmarks), `cookies.sqlite`,
  `permissions.sqlite`, `cert9.db`, `key4.db`, `logins.json`, `extensions/`,
  `storage/` (Quota Manager). `profiles.ini` lists profiles.
- `about:support` → Profile Directory, "Refresh Firefox" (profile refresh),
  and "Troubleshoot Mode" are the repair surfaces. Back up with the profile
  folder or the built-in backup in current versions.
- Isolate work with a dedicated profile and `-no-remote`:
  `firefox -no-remote -P "work"` or
  `firefox --profile /path/to/profile --new-instance`.

## about: pages worth knowing

| Page | Use |
| --- | --- |
| `about:config` | live prefs; filter modified; reset; lock state |
| `about:policies` | active enterprise policies and errors |
| `about:profiles` | profile management |
| `about:support` | version, build ID, graphics/compositor, sandbox, prefs, profile path, crash reports |
| `about:processes` | per-process CPU/memory; identify runaway tabs |
| `about:memory` | memory reporters, minimize memory, GC/CC |
| `about:performance` | per-tab energy/CPU ("Task Manager") |
| `about:networking` | DNS, HTTP/3, sockets, logs |
| `about:webrtc` | WebRTC sessions, ICE, SDP |
| `about:media` | media element/decode diagnostics |
| `about:debugging` | temporary add-ons, workers, remote devices, USB Android |
| `about:addons` | extensions/themes/plugins, permissions, updates |
| `about:preferences` | settings UI (privacy, search, sync, updates) |
| `about:keyboard` | shortcut editor (including copy-URL-without-tracking) |
| `about:downloads` | download history |
| `about:crashes` | submitted crash reports |
| `about:profiling` | Firefox Profiler capture |
| `about:glean` / `about:telemetry` | telemetry inspection |
| `about:studies` | Nimbus experiments |
| `about:logins` | password manager |
| `about:compat` | site compatibility interventions |
| `about:third-party` | injected third-party DLLs (Windows) |
| `about:restartrequired`, `about:sessionrestore` | restart/session recovery |
| `about:config` → `browser.nova.enabled` | locked in 162+ |

## Preferences and deployment

- **Per-user**: `about:config`, or `user.js` in the profile (reapplied every
  start; a pref removed from `user.js` is not reverted automatically).
- **Defaults**: `defaults/pref/*.js` in the install directory (avoid editing
  shipped files; use policies/autoconfig instead).
- **Autoconfig**: `autoconfig.js` + `.cfg` in the install `defaults/pref`
  and install root, or platform locations; can set and **lock** prefs. Useful
  for labs, not the primary enterprise path.
- **Enterprise policies** (preferred, auditable via `about:policies`):
  - Windows: `policies.json` next to `firefox.exe`, or registry
    `HKLM\SOFTWARE\Policies\Mozilla\Firefox` (and `HKLM\SOFTWARE\Policies\Mozilla\Firefox\…`).
  - macOS: `policies.json` in `Firefox.app/Contents/Resources/distribution/`,
    or managed preferences `com.mozilla.firefox` (`.plist`).
  - Linux: `/etc/firefox/policies/policies.json` (or the install
    `distribution/policies.json`).
  - `about:policies#active` shows what applied; `#errors` shows parse/schema
    errors.
- Policy families: Updates (`AppAutoUpdate`, `AppUpdatePin`,
  `ManualAppUpdateOnly`), Privacy (`DisableTelemetry`, `EnableTrackingProtection`,
  `Cookies`, `SanitizeOnShutdown`, `DNSOverHTTPS`, `HttpsOnlyMode`),
  Extensions (`ExtensionSettings`, `InstallAddonsPermission`,
  `Extensions`), Security (`DisableSecurityBypass`, `Authentication`,
  `Certificates`, `SecurityDevices`, `PostQuantumKeyAgreementEnabled`,
  `DisableEncryptedClientHello`), Network (`Proxy`, `LocalNetworkAccess`,
  `HttpAllowlist`, `AllowedDomainsForApps`), UI (`DisplayBookmarksToolbar`,
  `DisplayMenuBar`, `SearchBar`, `NewTabPage`, `FirefoxHome`), AI
  (`AIControls`, `AIChatbot`, `GenerativeAI`), and `Preferences` (set/lock
  arbitrary prefs).
- **162 enterprise changes**: `AIControls.CustomWidgets`; `Containers` robot
  icon; Smart Window always blocked in Enterprise (`AIControls.SmartWindow`
  no longer needed); fixes for `PasswordManagerEnabled` context menu,
  `AIChatbot` Mistral Vibe alias, `DataLossPrevention` limit raised from
  ~256 MiB to **1984 MiB** (larger content gets `FallbackResult`),
  Admin Console proxy bypass, and `SecurityDevices`/`Certificates` sign-in.
- **Pocket policy** `DisablePocket` is deprecated in current admin docs.

## Add-ons and WebExtensions

- Add-ons install from **addons.mozilla.org (AMO)** or as signed XPIs.
  Release Firefox requires AMO signatures; `xpinstall.signatures.required=false`
  works only on ESR, Nightly, and Developer Edition.
- **MV2 and MV3 both work.** Firefox supports Manifest V2 (background pages)
  and V3 (service workers, declarativeNetRequest, etc.). Do not claim MV2 is
  removed.
- APIs are promise-based under the `browser.*` namespace (Chrome-style
  `chrome.*` callbacks also exist for compatibility in many APIs). Check MDN's
  WebExtensions compatibility tables; Firefox lacks some Chrome-only APIs and
  has Firefox-only APIs (`browser.sidebarAction`, `contextualIdentities`,
  `browserSettings`, `theme`, `menus`, etc.).
- Develop: `about:debugging#/runtime/this-firefox` → **Load Temporary
  Add-on** (manifest.json or XPI); `web-ext run` / `web-ext lint`; Developer
  Edition for unsigned testing; `about:config`
  `extensions.webextensions.*` for behavior.
- Debug: `about:debugging` → Inspect, Browser Console, extension's own
  DevTools; `about:addons` → gear → "Check for Updates", permissions, and
  "Report" surfaces.
- Themes: full themes (legacy XUL themes are gone), static/ dynamic
  WebExtension themes; `browser.theme.*`.
- **Userscripts** are not a platform feature: Violentmonkey (MV2, AMO),
  Tampermonkey (classic on AMO, BETA as a direct XPI), or Greasemonkey 4
  inject script text and provide `GM_*`/`GM.*` APIs. Semantics (sandbox,
  `@grant`, `@match`, `@inject-into`) come from the manager, not Firefox —
  see [userscripts](userscripts.md).

## DevTools

Built-in toolbox (`Ctrl/Cmd+Shift+I`): Inspector, Console, Debugger, Network,
Style Editor, Performance, Memory, Storage, Accessibility, Application
(service workers, storage, manifest), Responsive Design Mode, DOM, and
Screenshot. `Ctrl/Cmd+Shift+J` opens the **Browser Console** (parent process:
browser UI, extensions, network, CSP). `Ctrl/Cmd+Shift+K` is the page console
in some layouts; use the toolbox's Console to avoid ambiguity.

- **about:debugging** also targets remote devices (USB Android via
  `adb forward`), workers, and temporary extensions.
- **Performance**: DevTools Performance panel or `about:profiling` for the
  Firefox Profiler (sampling, markers, call trees, flame graphs). `MOZ_LOG`
  and `about:logging` for engine module logs.
- **Network**: DevTools Network for page requests; `about:networking` for
  DNS/HTTP3/socket-level state.
- **Storage**: DevTools Storage + `about:preferences#privacy` → Cookies and
  Site Data for quota/clear.
- **Responsive Design Mode** (`Ctrl/Cmd+Shift+M`) emulates viewport, DPR,
  touch, and user agent; useful for Android-ish layouts but it is not
  GeckoView.
- **Screenshot**: DevTools "Take a screenshot" or CLI
  `firefox --screenshot [path] --window-size=W,H <url>` (headless with
  `--headless`).

## Automation: WebDriver, Marionette, BiDi

- **geckodriver** is the WebDriver implementation for Firefox; Selenium and
  other clients talk to it. It launches Firefox with Marionette enabled.
- **Marionette** is Firefox's own automation protocol (port 2828 by default),
  enabled with `--marionette` or `marionette.enabled=true`. Prefs:
  `marionette.port`, `marionette.navigate-after-click.enabled/timeout`
  (fixed in **162**).
- **WebDriver BiDi** is the cross-browser bidirectional protocol. Firefox
  ships BiDi; clients connect via the `webSocketUrl` capability. In **162**,
  `session.new` performs **capability matching** (`browserName`,
  `browserVersion`, `platformName`) and returns `session not created` on
  mismatch.
- CDP: Firefox has partial/legacy CDP support through
  `remote.active-protocols`; prefer BiDi for new work. Playwright supports
  Firefox via its patched build, not the stock release binary.
- Useful launch flags: `--headless`, `--marionette`, `--remote-debugging-port
  <port>`, `--profile <dir>`, `--no-remote`, `--new-instance`,
  `--window-size=W,H`, `--kiosk`, `--private-window`, `--screenshot`.
- For flaky/CI runs: dedicated profile, disable updates
  (`app.update.auto=false`), disable telemetry/experiments, pin the binary,
  and set `MOZ_HEADLESS=1` if not using `--headless`.

## Privacy and security controls

- **Enhanced Tracking Protection**: Standard / Strict / Custom
  (`about:preferences#privacy`). Standard includes social media trackers,
  cross-site cookies (with partitioning), cryptominers, fingerprinters, and
  known trackers; Strict adds more. **162** strengthened fingerprinting
  protection in Standard on Android (see [android](android.md)); desktop
  fingerprinting protection is via ETP/FPP and `privacy.resistFingerprinting`
  (RFP) for the strictest mode.
- **Total Cookie Protection / dFPI**: state is partitioned by top-level site.
  `network.cookie.cookieBehavior` (5 = dFPI default in many builds) and
  `privacy.partition.*`. This breaks some third-party embeds; the Storage
  Access API and heuristics mitigate.
- **HTTPS-Only Mode**, **DNS over HTTPS** (TRR), **ECH**, **GPC**
  (`privacy.globalprivacycontrol.enabled`), **cookie banners** handling, and
  **clear-on-shutdown** (`SanitizeOnShutdown`) are the main switches.
- **Containers** (`contextualIdentities`, Multi-Account Containers extension)
  isolate cookies/storage per container via origin attributes.
- **Private Browsing** isolates state and disables some features; policy
  `DisablePrivateBrowsing` and `PrivateBrowsingModeAvailability`.
- **Password manager**: `about:logins`, `signon.*` prefs, `PrimaryPassword`,
  `OfferToSaveLogins`, `PasswordManagerEnabled`.
- **Sync**: Mozilla account, `services.sync.*`; enterprise `DisableFirefoxAccounts`,
  `SignOut`, `DisableAccounts`.

## Media, PDF, and other built-ins

- **Picture-in-Picture**: `media.videocontrols.picture-in-picture.*`; policy
  `PictureInPicture`. Keyboard toggle is platform-dependent; the video
  context menu is the reliable path.
- **DRM/EME**: Widevine CDM installed on demand; `media.eme.enabled` and
  `browser.eme.ui.enabled`. OpenH264 is bundled for WebRTC.
- **PDF.js**: built-in viewer; `pdfjs.*` prefs, policy `PDFjs`,
  `DisableBuiltinPDFViewer`.
- **Translations**: on-device Firefox Translations (Bergamot); `browser.translations.*`;
  policy `TranslateEnabled`.
- **Reader Mode**: `reader.*` prefs; `about:reader?url=…`.
- **Screenshots**: `screenshots.*`; policy `DisableFirefoxScreenshots`.
- **Search**: `about:preferences#search`, `browser.search.*`, policy
  `SearchEngines`, `SearchBar`, `SearchSuggestEnabled`.
- **AI features**: AI chatbot sidebar, link previews/summaries, Smart Window
  (Firefox Labs/closed beta), `browser.ml.*`, `browser.smartwindow.*`,
  `browser.aiwindow.*`-style prefs (names move). Enterprise controls:
  `AIControls`, `AIChatbot`, `GenerativeAI`. In **162 Enterprise**, Smart
  Window is always blocked.
- **Firefox Labs**: experimental feature toggles under
  `about:preferences#experimental` (names/availability change).

## Shortcuts and input

- `about:keyboard` edits shortcuts and shows conflicts. Firefox 162 added a
  **copy current tab URL without tracking parameters** action (no default
  binding; assign it in `about:keyboard`).
- Platform conventions: `Cmd` on macOS, `Ctrl` elsewhere. Common:
  `Ctrl/Cmd+L` address bar, `Ctrl/Cmd+K` search, `Ctrl/Cmd+Shift+P` private
  window, `Ctrl/Cmd+Shift+Delete` clear data, `Ctrl/Cmd+Shift+A` add-ons,
  `Ctrl/Cmd+Shift+O` bookmarks library, `Ctrl/Cmd+Shift+H` history,
  `Ctrl/Cmd+J` downloads, `F11`/`Ctrl+Cmd+F` fullscreen (window vs element).
- macOS 162: right-click selects the word/link under the pointer; `Command+E`
  "Use Selection for Find" appears in the Edit menu.

## Troubleshooting and repair

1. **Safe/Troubleshoot Mode**: disable add-ons and customizations
   (`about:support` → Troubleshoot Mode, or hold `Shift` at launch on some
   platforms).
2. **Refresh Firefox**: resets prefs/add-ons while keeping bookmarks,
   passwords, history, and open tabs; creates an "Old Firefox Data" folder.
3. **`about:support`**: copy the text block for bug reports; check Graphics
   (WebRender/SWGL, compositor, driver), Sandbox, prefs, and crash reports.
4. **`about:crashes`**: submit/retrieve crash IDs; minidumps live in the
   profile's `minidumps/`. `MOZ_CRASHREPORTER=1` / `MOZ_CRASHREPORTER_SHUTDOWN`.
5. **Graphics issues**: `about:support` → "Decision Log"; try
   `gfx.webrender.software=true`, `layers.acceleration.disabled=true`, or
   `gfx.webrender.all=true` as diagnostics, not permanent fixes.
6. **Corrupt profile**: move `prefs.js`/`user.js` aside, or create a fresh
   profile and copy data selectively.
7. **Windows**: `about:third-party` for injected DLLs; `about:support` shows
   antivirus/third-party modules.
8. **Linux**: check Wayland vs X11 (`MOZ_ENABLE_WAYLAND=1`), VA-API
   `media.ffmpeg.vaapi.enabled`, and sandbox messages.
9. **macOS**: check notarization/permissions, `about:support` GPU, and
   `browser.nova.enabled` lock status after 162.

## Deployment notes

- Installers: MSI/EXE (Windows), PKG/DMG (macOS), deb/rpm/tar (Linux),
  Flatpak and Snap. MSI supports `policies.json` via the install dir or
  registry; macOS can use configuration profiles.
- Pin versions for fleets with ESR + `AppUpdatePin` /
  `ManualAppUpdateOnly`, and stage updates through a test ring.
- For kiosks: `--kiosk`, `--private-window`, a locked profile, and policies
  to disable updates/devtools/telemetry.
- `distribution/` in the install directory can carry `policies.json`,
  search plugins, and bookmarks; `distribution/policies.json` is read at
  startup.
