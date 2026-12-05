---
name: chromium
description: Reference for the Chromium platform surfaces PlayerForge runs on — the Chromium 158 floor, Brave/Chromium release channels (desktop and Android) and milestone notes (157–161), MV3 userscript injection through chrome.userScripts and the Violentmonkey 2.50 manager contract (metadata block, matching, GM APIs), the media element/MediaSession surface, the CSS engine features the HUD rides, and the V8 operator/measurement facts the tree is built on. Use when touching src/ engine claims, when a platform capability question comes up (is this shipped on the floor? is it Chromium-only? is it desktop-only vs Android? does MV3 allow it?), when a manager behavior or GM API signature matters, when a probe/battery needs the right harness, when re-pricing a recorded native-operator decision, or when an immersive HUD redesign needs Liquid Glass / Material 3 Expressive vocabulary reconciled with the HUD design law.
---

# Chromium, as this project rides it

PlayerForge is a Chromium-target userscript (Brave desktop/Android, Violentmonkey
MV3 2.50+) built against a **Chromium 158 floor** and validated on the Google
Chrome build the check tool launches. Every "is this native?" / "is this
shipped?" question has one answer shape: *measure it on the floor, then record
the number with its date*.

Two laws bind everything in this skill:

1. **The floor is a measured floor, not a channel.** `158.0.8127.108` is what the
   gate runs. A feature shipping in 160 or 161 is *not available* to `src`, even
   when the release notes celebrate it. Do not read "shipped in Chrome N" as
   "usable" unless N ≤ 158.
2. **Numbers are date-stamped truth.** A Firefox-era or Chromium-era measurement
   stays true *of its engine and date*. Re-pricing it means re-measuring on the
   gate's Chromium and re-recording — never overwriting the old reading.

## Quick facts (verified 2026-12-05)

| Fact | Value |
| --- | --- |
| Floor | Chromium 158 (esbuild `target: ["chrome158"]`) |
| Gate engine | Google Chrome `158.0.8127.108`, headless `--headless=new`, `1440,900` |
| Page clock grain | `performance.now()` steps **0.1 ms** (Firefox floors were 1 ms) |
| Apply-args ceiling | last accepted **123,637** args, first throw **123,638** |
| Manager floor | Violentmonkey 2.50+ MV3, `runAt: 'document_start'`, `allFrames: true` |
| Injection API | `chrome.userScripts.register` + `configureWorld({csp, messaging})` |
| Bundle | `dist/playerforge.user.js` ~158 KB IIFE + `pfStyle` `@resource` |
| Battery | 295 rows, ~111 s, `npm test` |
| Channel parity | Android and desktop share the milestone schedule; both are mid-159 rollout on 2026-12-05 |
| Brave stable | `v1.100.62` = Chromium `158.0.8127.108` — the floor is the shipping desktop engine today |
| Brave for Android | extensions are a **flag-gated phase 1**, not plain support |

Release channels on 2026-12-05 (chromiumdash):

- **Stable** `159.0.8154.59` (Mac) / `159.0.8154.58` (Android) rolling (Dec 2)
  over `158.0.8127.109` / `158.0.8127.108`
- **Beta** `160.0.8195.7` (Mac) / `160.0.8195.6` (Android), Dec 2
- **Dev** `161.0.8198.0`, Dec 4 (both platforms)
- **Canary** `161.0.8202.0` (both platforms, Dec 5)
- Milestone schedule: 158 → stable Nov 17 2026 (the floor), **159 → full stable
  rollout Dec 8 2026** (rolling now), 160 → Beta since Dec 2 2026 (stable target
  Jan 5 2027), 161 → Dev since Dec 4 2026 (Beta Dec 16 2026, stable target
  Jan 19 2027)

Brave on the same date: stable `v1.100.62` = `158.0.8127.108`, Beta `v1.102.62`
= `159.0.8154.59`, Nightly `v1.103.10` = `159.0.8154.59`. A `Release v1.101.62`
tag exists (Dec 3, `159.0.8154.59`), but brave.com/latest still lists `v1.100.62`
as the newest Release note, so treat `v1.101.62` as built-and-tagged, not yet
promoted — re-check before claiming Brave stable has left the floor. Read the
release **name prefix** for the channel: GitHub's `prerelease` flag disagrees
with itself within one channel (`v1.103.10` true and `v1.103.7` false on
Nightly; `Release v1.101.62` true), so the prefix is the only stable classifier.
Brave for Android's extensions UI is flag-gated
(`brave://flags/#brave-android-extensions`, off by default; issue #59354):
tablets/foldables get the toolbar, phones run extensions with no entry point —
phase 2.

The floor does not move when stable does. A floor raise is a deliberate batch
(probe the floor, update `esbuild.config.mjs`, re-index floor-relative comments,
battery ×3) — see `references/platform-floor.md`.

## Reference index

Load only what the question needs; each file is self-contained.

| File | Load when |
| --- | --- |
| `references/platform-floor.md` | Floor policy, Mac + Android channel state, Brave channels and Brave-for-Android extension reality, milestone schedule, harness/driver facts, what a floor raise requires |
| `references/release-notes.md` | "Did N ship X?" — milestone 157/158/159/160/161 features with project relevance, plus the Android-vs-desktop gated-surface table |
| `references/userscripts-mv3.md` | Injection, worlds, CSP, `chrome.userScripts`, MV3 background/offscreen/DNR, the VM metadata block + matching decision, the Chromium 160 `CustomEvent` injection watch, GM grant mapping and signatures |
| `references/media-surface.md` | `HTMLMediaElement` writes, MediaSession bridge, rVFC, PiP, autoplay/policy errors, media pseudo-classes |
| `references/css-engine.md` | Adopted sheets, `@scope`/`@property`/`@container`, view transitions, anchor positioning, HUD-law surfaces |
| `references/design-languages.md` | Liquid Glass + Material 3 Expressive vocabulary for a HUD redesign: blur/translucency vs R1, dimming, tint, M3 durations/easings/springs (`linear()`), shape + `corner-shape`, state layers, emphasized type, floor-support table |
| `references/js-and-v8.md` | The native-operator ledger on V8: what is a measured win, what is a recorded decline |
| `references/probing.md` | Writing a floor probe, harness rules, measurement traps |
| `scripts/chromium-status.mjs` | Print current channel versions + milestone release-note titles |

## The verification recipe

Any claim about the engine gets one of three treatments:

1. **Already measured** — cite the record (gate row, `check/.tmp` artifact, the
   AGENTS.md paragraph) and move on.
2. **Unmeasured but cheap** — write a probe under `check/.tmp/`, driven by
   `BrowserSession` from `check/lib/driver.mjs`, run it once, keep the JSON.
3. **Never guess.** "Chromium supports X" without a floor reading is how inert
   CSS ships (the R4 `/ 1%` divisor, the pre-161 shadow-root capture limit).
4. **Android claims get a second axis.** The gate has no device, so an Android
   availability answer comes from chromiumdash build identity plus MDN BCD
   (`chrome_android` vs `chrome`) and is labeled as such — see
   `references/release-notes.md`'s Android-gated table. A desktop pass says
   nothing about an Android-only surface (`viewport-fit`), and an Android absence
   (`DocumentPictureInPicture`) is not a floor gap.

Probe skeleton:

```js
import { BrowserSession } from "../lib/driver.mjs";
const session = await BrowserSession.launch();
try {
  await session.navigate("about:blank");
  const result = await session.evalInFrame([], async function probe() {
    // everything self-contained: the body is serialized into the page realm
  });
  console.log(JSON.stringify(result, null, 1));
} finally {
  await session.destroy();
}
```

Rules that bite (full list in `references/probing.md`): one browser consumer at a
time, kill stale Chrome/chromedriver orphans, parity-assert before any cost row,
size every timed arm well above 0.1 ms, and keep evaluated bodies free of
module-scope references.

## Change checklist

Before a platform-facing change lands:

- [ ] The capability is **shipped on 158**, or the change is gated behind a
      runtime probe that degrades honestly.
- [ ] The implementation **is** the native call (§5.1) — no machinery around it.
- [ ] Any external-data intake carries its admission gate (one native op).
- [ ] Measured claims carry a number, an engine, and a date.
- [ ] Recorded declines are untouched unless new measured Chromium evidence
      reopens them.
- [ ] `npm test` green ×2–3 before summarizing; never commit without an explicit
      instruction.
