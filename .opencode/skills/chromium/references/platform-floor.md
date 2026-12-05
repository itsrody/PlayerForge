# Platform floor, channels, and harness

Verified 2026-12-05 against chromiumdash (`fetch_releases`) and the
`chromestatus.com/release-notes/<milestone>` titles.

## The floor

| Surface | Value | Set where |
| --- | --- | --- |
| Engine floor | **Chromium 158** | `esbuild.config.mjs` → `target: ["chrome158"]` |
| Product target | Brave desktop + Brave for Android (userscript manager surface) | `package.json` description, banner |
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

## Channel state (2026-12-05, Mac)

| Channel | Versions (newest first) | Date |
| --- | --- | --- |
| Stable | `159.0.8154.59`, `159.0.8154.58`, `158.0.8127.109`, `158.0.8127.91`, `158.0.8127.108` | Dec 2 / Dec 2 / Dec 2 / Dec 1 / Dec 1 |
| Beta | `160.0.8195.7`, `159.0.8154.33` | Dec 2 / Nov 24 |
| Dev | `161.0.8198.0`, `160.0.8171.0` | Dec 4 / Nov 20 |
| Canary | `161.0.8201.0`, `161.0.8200.0`, `161.0.8199.2` | Dec 4 |

Stable is mid-rollout: 159 has entered the stable channel at small percentage
(`159.0.8154.58/.59`) while the fleet still receives `158.0.8127.109`. **The gate
still runs 158**, so the floor is unaffected. When 159 rolls to 100%, the gate
engine string changes but the floor does not, unless a floor-raise batch runs.

## Milestone schedule

From the `chromestatus.com/release-notes/<n>` titles:

- 157 — stable (prior milestone; history in `release-notes.md`)
- **158 — stable Nov 17 2026 (current floor)**
- 159 — stable Dec 8 2026
- 160 — Beta Jan 5 2027
- 161 — Dev Jan 19 2027; reaches Beta Dec 16 2026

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
