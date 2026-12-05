---
name: chromium
description: Reference for the Chromium platform surfaces PlayerForge runs on — the Chromium 158 floor, Brave/Chromium release channels and milestone notes (157–161), MV3 userscript injection through chrome.userScripts and the Violentmonkey 2.50 manager contract (metadata block, matching, GM APIs), the media element/MediaSession surface, the CSS engine features the HUD rides, and the V8 operator/measurement facts the tree is built on. Use when touching src/ engine claims, when a platform capability question comes up (is this shipped on the floor? is this Chromium-only? does MV3 allow it?), when a manager behavior or GM API signature matters, when a probe/battery needs the right harness, or when re-pricing a recorded native-operator decision.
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
| Battery | 289 rows, ~108 s, `npm test` |

Release channels on 2026-12-05 (chromiumdash, Mac):

- **Stable** `159.0.8154.59` rolling (Dec 2) over `158.0.8127.109`
- **Beta** `160.0.8195.7`
- **Dev** `161.0.8198.0`
- **Canary** `161.0.8201.0`
- Milestone schedule: 158 → Nov 17 2026, **159 → Dec 8 2026**, 160 → Jan 5 2027
  (Beta), 161 → Jan 19 2027 (Dev; Beta Dec 16 2026)

The floor does not move when stable does. A floor raise is a deliberate batch
(probe the floor, update `esbuild.config.mjs`, re-index floor-relative comments,
battery ×3) — see `references/platform-floor.md`.

## Reference index

Load only what the question needs; each file is self-contained.

| File | Load when |
| --- | --- |
| `references/platform-floor.md` | Floor policy, channel state, milestone schedule, harness/driver facts, what a floor raise requires |
| `references/release-notes.md` | "Did N ship X?" — milestone 157/158/159/160/161 features with project relevance |
| `references/userscripts-mv3.md` | Injection, worlds, CSP, `chrome.userScripts`, MV3 background/offscreen/DNR, the VM metadata block + matching decision, GM grant mapping and signatures |
| `references/media-surface.md` | `HTMLMediaElement` writes, MediaSession bridge, rVFC, PiP, autoplay/policy errors, media pseudo-classes |
| `references/css-engine.md` | Adopted sheets, `@scope`/`@property`/`@container`, view transitions, anchor positioning, HUD-law surfaces |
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
