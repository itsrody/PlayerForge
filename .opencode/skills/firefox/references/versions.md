# Firefox version and support timeline

Verified **2026-12-09** against `whattrainisitnow.com` (calendar + per-version
release pages), MDN release notes, and firefox.com. Release dates are UTC.
When the user's version is newer than this table, re-check the sources before
answering.

## Channels and cadence

| Channel | Meaning | Cadence |
| --- | --- | --- |
| Nightly | next-next version, in development | daily builds |
| Beta | next version, stabilization | 2-week cycle |
| Release | stable | **2-week trains** (holiday gaps possible) |
| ESR | yearly-pinned major, security/backport only | point releases with each stable train |

- Nightly cycle and Beta cycle are both **2 weeks** on every 159+ release page.
- A stable release ships roughly 2 weeks after the previous one. The one
  exception in this window is **162 → 163: five weeks** (holiday gap).
- Stable releases roll out in stages. A version can read "25% rollout" on
  release day; dot releases (`.0.1`, `.1`) are normal and may ship mid-cycle.
- Feature work lands on the train that completes it. There is no single
  "ES2026" switch; feature-detect.

## Release timeline (159 → 188)

| Version | Release day | Nightly start | Beta start | Notes |
| --- | --- | --- | --- | --- |
| 159 | 2026-10-27 | 2026-09-29 | 2026-10-12 | 159.0.1 on 2026-11-03 |
| 160 | 2026-11-10 | 2026-10-13 | 2026-10-26 | 160.0.1 on 2026-11-17 |
| 161 | 2026-11-24 | 2026-10-27 | 2026-11-09 | 161.0.1 on 2026-12-02 |
| **162** | **2026-12-08** | 2026-11-10 | 2026-11-23 | current stable; 162.1 planned 2026-12-14 |
| 163 | 2027-01-12 | 2026-11-22 | 2026-12-03 | **5-week gap** (holiday) |
| 164 | 2027-01-26 | 2026-12-03 | 2027-01-07 | |
| 165 | 2027-02-09 | 2027-01-07 | 2027-01-21 | |
| 166 | 2027-02-23 | 2027-01-21 | 2027-02-04 | |
| 167 | 2027-03-09 | 2027-02-04 | 2027-02-18 | |
| 168 | 2027-03-23 | 2027-02-18 | 2027-03-04 | |
| 169 | 2027-04-06 | 2027-03-04 | 2027-03-18 | ESR 115 EOL |
| 170 | 2027-04-20 | 2027-03-18 | 2027-04-01 | |
| 171 | 2027-05-04 | 2027-04-01 | 2027-04-15 | |
| 172 | 2027-05-18 | 2027-04-15 | 2027-04-29 | |
| 173 | 2027-06-01 | 2027-04-29 | 2027-05-13 | |
| 174 | 2027-06-15 | 2027-05-13 | 2027-05-27 | |
| 175 | 2027-06-29 | 2027-05-27 | 2027-06-10 | **new ESR 175 branch** |
| 176 | 2027-07-13 | 2027-06-10 | 2027-06-24 | |
| 177 | 2027-07-27 | 2027-06-24 | 2027-07-08 | |
| 178 | 2027-08-10 | 2027-07-08 | 2027-07-22 | |
| 179 | 2027-08-24 | 2027-07-22 | 2027-08-05 | |
| 180 | 2027-09-07 | 2027-08-05 | 2027-08-19 | |
| 181 | 2027-09-21 | 2027-08-19 | 2027-09-02 | ESR 153 EOL (updates to 175) |
| 182 | 2027-10-05 | 2027-09-02 | 2027-09-16 | |
| 183 | 2027-10-19 | 2027-09-16 | 2027-09-30 | |
| 184 | 2027-11-02 | 2027-09-30 | 2027-10-14 | |
| 185 | 2027-11-16 | 2027-10-14 | 2027-10-28 | |
| 186 | 2027-11-30 | 2027-10-28 | 2027-11-10 | |
| 187 | 2027-12-14 | 2027-11-10 | 2027-11-25 | |
| 188 | 2028-01-11 | 2027-11-25 | 2027-12-16 | |

Dates further out exist (through 190 at time of writing) but are not needed to
answer product questions; the cadence is the fact that matters.

## ESR schedule

ESR majors are pinned for about 13 months. The current branch is **153**; the
next is **175** (there is no ESR 154–174).

| ESR release | Ships with Firefox | Date | Notes |
| --- | --- | --- | --- |
| 153.9.0 | 162 | 2026-12-08 | current ESR; no policy changes in 162 |
| 153.10 | 163 | 2027-01-12 | |
| 153.11 | 164 | 2027-01-26 | |
| 153.12 | 165 | 2027-02-09 | |
| 153.13 | 166 | 2027-02-23 | |
| 153.14 | 167 | 2027-03-09 | |
| 153.15 | 168 | 2027-03-23 | |
| 153.16 | 169 | 2027-04-06 | **ESR 115 branch EOL** |
| 153.17 | 170 | 2027-04-20 | |
| 153.18 | 171 | 2027-05-04 | |
| 153.19 | 172 | 2027-05-18 | |
| 153.20 | 173 | 2027-06-01 | |
| 153.21 | 174 | 2027-06-15 | last 153 release |
| **175.0** | 175 | **2027-06-29** | new ESR branch |
| 175.1 | 176 | 2027-07-13 | |
| … | … | … | 175.x continues |
| — | 181 | 2027-09-21 | **ESR 153 EOL**, users update to 175 |

Legacy **ESR 115** (115.47.0 shipped 2026-12-08) exists only for **Windows
7/8/8.1** and **macOS 10.12–10.14**, ends at 115.53 (2027-03-23), and is
**EOL 2027-04-06**.

Consequences for code:

- ESR 153 froze at the Firefox **153 web platform**. It does **not** get 159,
  160, 161, or 162 features (no scroll-driven animations, CSS Typed OM,
  cross-document view transitions, compression dictionaries, `\A`/`\z`,
  `:heading`, etc.) until ESR 175.
- ESR ships security and stability backports only. A site can legitimately see
  an ESR build with an older feature set than the version number suggests.
- There is **no Firefox for Android ESR**.

## Platform support floors

### Desktop

- **Windows 10 and 11** for current Firefox (Firefox 115 dropped Windows
  7/8/8.1; those users are parked on ESR 115 until 2027-04-06).
- **macOS 10.15 (Catalina) and later** for current Firefox (Firefox 115
  dropped 10.12–10.14; ESR 115 covers them until 2027-04-06).
- **Linux**: glibc-based distributions; Wayland and X11 both supported. Flatpak
  and Snap builds exist and have their own sandboxing behavior.
- 64-bit builds are the norm; 32-bit Windows builds still exist but are a
  shrinking target.

### Android

- **Android 8.0 (API 26) or newer** since Firefox 144.
- Firefox 143 was the last release for **Android 5.0–7.1** and the last with
  **32-bit x86** support. Those devices are frozen at 143.0.4.
- Supported ABIs today: **arm64-v8a**, **armeabi-v7a** (32-bit ARM), **x86_64**.
- Builds target recent Android APIs (Nightly 159 targeted API 37 / Android 17
  in this window).

## Web-platform features by version (159 → 162)

Only verified items are listed. For exact support of any CSS/JS/API feature,
check the **Firefox column of MDN BCD** or feature-detect; do not infer from
Chrome. For a version-indexed API table (JS, DOM, media, networking, security,
CSS-in-JS, WebGPU) with prefs and feature tests, see [apis](apis.md).

### 159 (2026-10-27)

- **Scroll-driven animations** (`animation-timeline`, `scroll()`, `view()`,
  `ScrollTimeline`/`ViewTimeline`) shipped.
- `scheduler.postTask()` and `scheduler.yield()` are the current scheduling
  surfaces; Page Lifecycle `freeze`/`resume` and `document.wasDiscarded` are
  still absent; Long Animation Frames (LoAF) is absent in page and worker
  realms.

### 160 (2026-11-10)

- `::-webkit-input-placeholder` alias works (its computed `::placeholder`
  color is honored).
- On-device **SpeechRecognition** shipped (desktop), exposed as both
  `SpeechRecognition` and `webkitSpeechRecognition`.
- `MozScrolledAreaChanged` was removed.

### 161 (2026-11-24)

- SVG **`referrerpolicy`** on `image`, `script`, and `feImage`, plus the
  matching `referrerPolicy` properties.
- CSS **`random()`** (optional step, `<random-key>` sharing).
- **Nested functions in the first argument** of `var()`, `attr()`, and `env()`
  (e.g. `var(attr(data-x type(<custom-ident>)))`).
- **Compression Dictionary Transport** (`Use-As-Dictionary`,
  `Available-Dictionary`, `dcb`/`dcz`).
- **WebTransport** anticipated concurrent stream properties.
- **Clipboard custom formats** (`"web "`-prefixed MIME types, same-origin
  readable).
- **Navigation API** `NavigationTransition.to`.
- **CSS Typed OM** introduced; enabled on all channels in 162.
- Experimental (pref-gated): `margin-trim`, cross-document view transitions,
  render blocking, `quotes: match-parent`, `text-autospace-size`,
  `prefers-color-scheme` reflecting `<meta name="color-scheme">`.
- 161.0.1 shipped 2026-12-02 as a point release.

### 162 (2026-12-08)

See [release-162](release-162.md) for receipts, bug numbers, and pref names.
Headline items:

- HTML `sectionheader`/`sectionfooter` roles; `headingoffset`/`headingreset`
  and `HTMLElement.headingOffset/headingReset`; `blocking="render"` and
  `<link rel="expect">`.
- CSS Typed OM **by default on all channels** (still no `CSSColorValue`);
  `background-clip: border-area`; `:heading` / `:heading()`.
- Regex `\A` / `\z` buffer boundary assertions (Unicode mode only: `u`/`v`; `\Z` also present); multiple import maps merged.
- Streaming request bodies; cross-document view transitions; Declarative Web
  Push (`window.pushManager`); mouse buttons 4/5 events; Web Crypto
  `raw-secret`/`raw-public`; RTCAudioSourceStats levels; MP3 in MSE;
  `iceCandidatePoolSize`.
- WebDriver BiDi `session.new` capability matching; Marionette
  `navigate-after-click` prefs fixed.
- Add-ons: `omnibox.setDefaultSuggestion()` returns a `Promise`.
- Desktop: Nova mandatory; Arc import; `--start-maximized`; macOS selection
  and `Command+E`; tracking-parameter-stripped URL copy; GNOME 51+ restore fix.
- Android: stronger fingerprinting protection in Standard ETP; save a link
  into a tab group.

### 163 (2027-01-12) — not yet documented

MDN's Firefox 163 release notes are a **work in progress** as of 2026-12-09
(headings stubbed/commented, no feature list). Do not attribute features to
163 until the notes publish. Its five-week gap is the only scheduling fact to
state.

## Feature-introduction reference points

Useful "first shipped" anchors for compatibility advice. Verify unusual ones
in BCD before making a hard claim; these are the ones this skill has receipts
for:

| Surface | First shipped |
| --- | --- |
| `<dialog>` / `showModal()` | long-standing (pre-100) |
| `Element.checkVisibility()` | 105 |
| Container queries (`@container`) | 110 |
| `:has()` | 121 |
| `@starting-style` / `transition-behavior: allow-discrete` | 129 |
| Popover (`popover` attribute, `showPopover()`) | 125 |
| Same-document View Transitions | 144 |
| Scroll-driven animations | 159 |
| CSS Typed OM | 161 (all channels 162) |
| Cross-document View Transitions | 162 |

## How to refresh this file

1. `https://whattrainisitnow.com/calendar/` — upcoming release days.
2. `https://whattrainisitnow.com/release/?version=<ver>` — a single train's
   exact date, uplifts, dot releases, iOS dates.
3. `https://whattrainisitnow.com/release/?version=esr` — ESR mapping and EOL.
4. `https://raw.githubusercontent.com/mdn/content/main/files/en-us/mozilla/firefox/releases/<ver>/index.md`
   — developer feature list (authoritative for "what shipped").
5. `https://www.firefox.com/en-US/firefox/<ver>.0/releasenotes/` and
   `.../firefox/android/<ver>.0/releasenotes/` — consumer changes.

Update the tables, append a per-version section, and delete stale "next
version" claims rather than leaving them to rot. Mark measurements and
consumer claims with the date they were checked.
