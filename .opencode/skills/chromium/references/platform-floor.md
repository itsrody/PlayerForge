# Platform floor, channels, and harness

Verified 2026-12-05 against chromiumdash (`fetch_releases`) and the
`chromestatus.com/release-notes/<milestone>` titles.

## The floor

| Surface | Value | Set where |
| --- | --- | --- |
| Engine floor | **Chromium 158** | `esbuild.config.mjs` → `target: ["chrome158"]` |
| Product target | Brave desktop + Brave for Android (userscript manager surface; Android extensions are flag-gated phase 1 today) | `package.json` description, banner |
| Reference engine | Google Chrome 158 (Chromium baseline the gate runs) | `check/lib/driver.mjs` |
| Validated build | Chrome `158.0.8127.108` | `ensureChromiumDriver()` printout |
| Manager | Violentmonkey **2.50+ (MV3)** | AGENTS.md §1, §5 |

The floor is a policy number, not "whatever is stable today". It exists because a
userscript must run in the engine the user has, and Brave on both platforms
derives from Chromium. Raising it is a batch, never a drive-by edit.

### What a floor raise requires

1. Run a floor probe on the candidate engine and re-witness every capability the
   tree claims (`check/.tmp/floor*-probe.mjs` is the historical shape).
2. Bump `esbuild.config.mjs`'s `target` and any `CHROME_BINARIES` expectation.
3. Re-index floor-relative prose **only** where the claim is a capability
   premise — not where the sentence is a dated measurement record.
4. Re-run the full battery three times consecutively; a floor move that quotes
   Firefox-era numbers without a re-measure is a regression waiting to happen.

The precedent (Firefox 159 → 161, and this branch's port) also shows the failure
mode to look for: one prose claim turned out **false** on the new floor
(`TextTrack.prototype.oncuechange` absent on 159, present on 161). The fix was to
keep the law and correct the reason, not to delete the paragraph.

## Channel state (2026-12-05)

Android and desktop share one milestone schedule, so the two channel tables move
together; only the maps and patch numbers differ.

### Mac — the gate's platform

| Channel | Versions (newest first) | Date |
| --- | --- | --- |
| Stable | `159.0.8154.59`, `159.0.8154.58`, `158.0.8127.109`, `158.0.8127.91` | Dec 2 / Dec 2 / Dec 2 / Dec 1 |
| Beta | `160.0.8195.7` | Dec 2 |
| Dev | `161.0.8198.0` | Dec 4 |
| Canary | `161.0.8202.0`, `161.0.8201.0`, `161.0.8200.0` | Dec 5 / Dec 4 / Dec 4 |

### Android — the product's second platform

| Channel | Versions (newest first) | Date |
| --- | --- | --- |
| Stable | `159.0.8154.58`, `158.0.8127.108`, `158.0.8127.94`, `158.0.8127.107` | Dec 2 / Dec 2 / Dec 1 / Dec 1 |
| Beta | `160.0.8195.6` | Dec 2 |
| Dev | `161.0.8198.0` | Dec 4 |
| Canary | `161.0.8202.0` | Dec 5 |

Stable is mid-rollout on **both** platforms: 159 has entered the stable channel at
small percentage while the fleet still receives 158. **The gate still runs 158**,
so the floor is unaffected — and because Android stable is in the same state, the
158 floor is a real engine on the product's Android leg too, not a desktop-only
construct. When 159 rolls to 100%, the gate engine string changes but the floor
does not, unless a floor-raise batch runs.

Probe note: `fetch_releases?platform=Android` is the working Android query;
`platform=AndroidWebView` answers HTTP 400 — do not use it.

## Brave channels (2026-12-05)

Brave's release tags are synthetic and GitHub's `prerelease` flag is unreliable,
so read the **name prefix** (`Nightly` / `Beta` / `Release`), never `prerelease`,
when classifying a channel. The flag flips within a single channel — on
2026-12-05, Nightly `v1.103.10` reads `prerelease: true` while `v1.103.7` reads
`false`, and `Release v1.101.62` reads `true`.

| Brave channel | Release (date) | Chromium |
| --- | --- | --- |
| Stable | `v1.100.62` (Dec 2) | `158.0.8127.108` |
| Beta | `v1.102.62` (Dec 4) | `159.0.8154.59` |
| Nightly | `v1.103.10` (Dec 5) | `159.0.8154.59` |

**Promotion witness.** A `Release`-prefixed tag is built and published before it
is announced: `Release v1.101.62` (Dec 3, `159.0.8154.59`) exists in the GitHub
tag list, but brave.com/latest still lists `v1.100.62` as the newest Release
note. So the table above keeps stable at `v1.100.62`; re-check brave.com/latest
before claiming Brave stable has left 158.

Brave's maintainer line on 2026-12-05: "nightly and beta are on 159 currently,
but stable is on 158." **Brave stable is on the floor**, so `target: ["chrome158"]`
is the shipping desktop engine for the primary product browser today even though
Chrome stable has begun its 159 rollout.

### Brave for Android extensions: flag-gated phase 1

From `brave-browser` issue #59354 (milestone `1.102.x - Beta`, closed 2026-11-19):

- Chromium's extensions system is built in but **off by default** behind
  `brave://flags/#brave-android-extensions`.
- With the flag on: install from the Chrome Web Store, load unpacked, or `.crx`;
  MV3 and MV2 both supported.
- **Phase 1** — tablets and foldables get upstream's toolbar extensions UI;
  phones get working extensions with **no UI entry point** (phone UI is phase 2).
- `.crx` install works only by drag-drop onto `brave://extensions`; a dedicated
  "Install crx" entry is planned.
- Preview pages have no tab id, so extensions cannot message them.
- Some extensions are incompatible (NTP-override ones such as TablissNG named).

Write "Brave for Android supports userscripts" as a **flag-gated phase-1**
surface, never as plain support: a tablet/foldable with the flag on can run
Violentmonkey; a phone runs it with no toolbar entry.

## Keeping up with stable (without moving the floor)

The skill tracks the stable channel because channel state answers "can this user
even have the API?", while the floor stays 158 until a floor-raise batch moves it.
When a channel moves:

1. `node .opencode/skills/chromium/scripts/chromium-status.mjs` prints Mac and
   Android channels next to the floor, with the drift line (`--features` adds the
   milestone note headings).
2. Update the two channel tables here and the `Release channels` block in
   `SKILL.md`; update `release-notes.md` when the new milestone's notes land.
3. Do **not** edit `esbuild.config.mjs`, any floor-indexed `src` prose, or the
   gate's browser expectation from a channel move. That is the floor-raise batch
   above.

Last refreshed: 2026-12-05 (chromiumdash `fetch_releases`, Brave GitHub tags).

## Milestone schedule

From the `chromestatus.com/release-notes/<n>` titles plus the channel builds
observed on chromiumdash:

- 157 — stable (prior milestone; history in `release-notes.md`)
- **158 — stable Nov 17 2026 (current floor)**
- 159 — rolling into stable now (`159.0.8154.x` builds dated Dec 2); full
  rollout target Dec 8 2026
- 160 — Beta since Dec 2 2026 (`160.0.8195.x`); scheduled stable Jan 5 2027
- 161 — Dev since Dec 4 2026 (`161.0.8198.0` / `161.0.8202.0` Canary), reaches
  Beta Dec 16 2026, scheduled stable Jan 19 2027

Do **not** use `chromiumdash/appspot.com/fetch_milestone_schedule?m=<n>` for a
historical schedule: it ignores `m` and returns the current milestone's schedule.

## Harness facts

- `BrowserSession.launch()` discovers the Chrome binary from `CHROME_PATH`, then
  `/Applications/Google Chrome.app`, then `~/Applications`; prints the resolved
  chromedriver and the browser version before any case runs.
- chromedriver is **major-locked**. A 158 driver cannot drive a 160 engine
  ("only supports Chrome version" at launch). The ladder prefers a
  major-matched driver from `~/.cache/selenium/chromedriver/<plat>/`, skips a
  mismatched Homebrew binary, and keeps Selenium Manager behind it.
- Headless: `--headless=new`, `--window-size=1440,900`, window rect re-asserted
  with the native `setRect` at session start and per case.
- Headless sessions report a `HeadlessChrome` UA and a populated
  `navigator.userAgentData`; probes should read `navigator.userAgent` or a
  read-only feature probe when they care.
- Real fullscreen changes the **window size** on this harness
  (1440×900 → 800×600 on entry, restored on exit). Rows that need real fullscreen
  should assert against the post-entry viewport, not the booted one.
- **There is no Android device in the loop.** The gate launches desktop Google
  Chrome, so Android capability claims come from chromiumdash build identity plus
  MDN BCD (`chrome_android` vs `chrome`) — see `release-notes.md`'s Android-gated
  table — and are labeled that way. A desktop pass proves nothing about an
  Android-only surface, and an Android-only surface (`viewport-fit`, cutouts) is
  invisible to the battery.
- Android cutout geometry has been measured only through CDP
  `Emulation.setSafeAreaInsetsOverride` on this harness (the HUD safe-area probe);
  there is no device leg to cross-check it against.
- Fixture server listens on both `127.0.0.1` and `::1` (same handler, same port),
  so `http://localhost:P` is genuinely cross-origin to `http://127.0.0.1:P`
  with zero second server. Byte-range (206) support is load-bearing for seeks.
- Run **one browser consumer at a time**. A killed run leaves Chrome/chromedriver
  owning the profile; clear orphans before relaunching.

## Clock and limit facts the probes depend on

| Fact | Chromium 158 |
| --- | --- |
| `performance.now()` grain | 0.1 ms |
| `Date.now()` / `performance.now()` in-page | both quantized; size arms ≥ ~20× grain |
| apply-args boundary | 123,637 ok / 123,638 throws |
| `scheduler.postTask` delay drift | ~1.0–1.3 ms at `delay: 100` |
| MO delivery | 0–2 ms per batch |
| RO / IO initial delivery | 1–7 ms |
| `moveBefore` cross-parent | allowed, flips parent, delivers remove+add |
