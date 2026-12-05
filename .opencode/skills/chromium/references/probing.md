# Writing a floor probe

A probe is a throwaway script under `check/.tmp/` (gitignored) that answers one
engine question on the real gate engine, prints JSON, and is kept as the
artifact behind whatever the record claims. The battery is the pass/fail
interface; probes are the evidence-gathering one.

## Skeleton

```js
import { BrowserSession } from "../lib/driver.mjs";

const session = await BrowserSession.launch();
try {
  await session.navigate("about:blank");       // or the fixture server
  const result = await session.evalInFrame([], async function probe() {
    // fully self-contained: this body is serialized into the page realm
  });
  console.log(JSON.stringify(result, null, 1));
} finally {
  await session.destroy();
}
```

To exercise the **real bundle** (not a replica), replicate the boot ceremony:
`registerFixture("/check", FIXTURE_PAGE)` → `registerAsset` the video →
`navigate(...?boot=<ts>)` → `injectGMRealm({version, storage, grants, resources,
header})` → `injectBundle(bundle)` → `wakeVideos()` → `waitFor(".pf-shell")`.
`parseUserScriptHeader(bundle)` supplies the grants; `dist/playerforge.css` plus a
marker rule is the `pfStyle` resource. See `check/.tmp/panel-vt-probe.mjs`.

## Harness rules that bite

- **One browser consumer at a time.** A killed run leaves Chrome/chromedriver
  owning the profile; clear orphans before relaunching.
- **Async bodies must call `done`.** A body that never settles is a
  `ScriptTimeout`, not an error — a silent hang that looks like a slow probe.
- **Self-contained bodies.** Anything evaluated in the page cannot close over a
  module import or a node-side variable. Put the helpers inside the function.
- **Non-serializable returns fail the wire.** Symbols and functions throw
  `DataCloneError`; lone surrogates are rejected by the WebDriver wire in both
  directions. Compose hostile strings in-page (`String.fromCharCode`) and return
  code-point summaries.
- **Cross-origin errors are masked.** A throw inside a cross-origin frame
  surfaces as bare `"Script error."` — if the probe needs attribution, run it
  same-origin or return an explicit marker.
- **`about:blank` is a reduced surface.** Pointer methods in particular were
  unavailable there; navigate to a real fixture page for anything
  interaction-shaped.
- **Real fullscreen needs user activation.** Script `requestFullscreen()` is
  denied; a trusted chromedriver click/keydown grants it. Real entry also
  **resizes** the headless window 1440×900 → 800×600, restored on exit — assert
  against the post-entry viewport.
- **The loopback fixture is a secure context.** So `crypto.randomUUID`,
  clipboard, and friends all "work" in the battery while failing on a real
  insecure page. To probe a trust-class gap, serve over a LAN IP (`0.0.0.0` bind,
  navigate to the machine's LAN address).
- **Real pointer input** rides `raw.actions({ async: true })` with
  **viewport-origin** moves; an element-origin move in a chained action can
  deliver nothing.
- Forensics on failure: `session.snapshot("label")` writes a PNG + state JSON
  into `check/.tmp/`.

## Measurement traps

| Trap | Guard |
| --- | --- |
| Clock grain (0.1 ms here) | size each arm so the total is ≥ ~20 ms; derive per-op by division |
| Dead-code elimination | never time a computation whose result is discarded — accumulate or busy-wait until the clock steps |
| Early-exit corpora | an all-miss corpus forces full work on **both** arms; a hit early in the input can let a native reverse scan answer in one step |
| Unequal work between arms | assert **result parity** before comparing cost |
| Metric mismatch | time the unit the claim names (per timing line vs per line of a mixed file) |
| Arm-order cold bias | report the second pass, with both arms warm |
| Single quantized readings | a sub-grain difference reads as 0 ms and looks like a win |
| Wrong comparator index | a parity check that samples the wrong record reports a false negative |

## Where probes and records live

- Scripts: `check/.tmp/*.mjs`, plus the JSON they print, uncommitted by
  convention.
- The durable record is AGENTS.md prose (number + engine + date) and, when a
  decision must not drift, a `hotpaths` battery row that fails if the shape
  regresses.
- A probe that finds a **shipped inert surface** (a rule that never paints, a
  guard that never fires) is a finding, not a fix: record it, then get direction.
