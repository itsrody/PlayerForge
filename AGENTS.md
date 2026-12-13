# AGENTS.md — PlayerForge, the complete guide

Read this before touching code. It describes what the product is, how every
module fits together, the conventions that decide "is this a good change", the
full refactoring path the tree has walked (the OOP development program), the
HUD design law that still binds any visual change, and the testing tool that
proves a change real. Sections 1–3 and 5–8 are load-bearing; section 4 is the
history that explains why those conventions exist.

---

## 1. What PlayerForge is

A Userscript-exclusive HTML5 video player enhancer for **Chromium 158+
browsers with userscript-manager support** (desktop, and Android browsers
with extensions support).

- **Platform floor:** Chromium 158+ (`chrome158` esbuild target), macOS /
  Windows / Linux, and Android (where the browser provides an extensions
  surface — not all Chromium-based Android browsers do). Chromium 159
  (stable Dec 8, 2026) is now the reference engine the battery validates
  against; the floor itself is unchanged.
- **Userscript manager:** Violentmonkey 2.50+ (MV3), with "Allow User
  Scripts" enabled
- **Validation baseline:** the automated battery runs on Google Chrome
  (Chromium reference engine, now 159 stable); the product targets any
  Chromium 158+ browser that supports userscript managers on the platform
- This branch (`chromium`, forked from the Firefox-161 head that shipped
  until Dec 2026) retargets the engine, not the architecture: the same planes,
  the same conventions, and the Chromium deltas are premise-level and
  recorded in the port record at the end of this section. Module count is 24:
  the port kept the Firefox head's 23 and the Chromium-only haptics module
  rejoined the tree (the Firefox era had dropped it because Gecko owns
  vibration; `navigator.vibrate` is real on Chromium Android and a desktop
  no-op).
- Features: pointer/keyboard gestures, hotkeys, progress resume, watch
  history, subtitles (.srt/.vtt with per-cue placement, per-entry sync
  offset, URL/file restore), color filters with presets, fullscreen
  pinch-to-fill fill/fit, haptic feedback on committed gesture latches
  (Android Vibration API), in-player settings panel, toasts, extensible
  shell surface
- Not a general browser tool: ad-heavy hosts and player platforms are
  excluded in the header (YouTube, Vimeo, Netflix, streams, socials…), and
  `entry.js` keeps a runtime skip list above that.

**Repo shape (24 source modules, ~16k LOC):**

```
src/
  entry.js            install-time contract: which frames run the script
  kernel/  (4)        contract, detection, discovery, kernel orchestrator
  shared/  (5)        core, runtime, dom, page, store — the data planes
  shell/   (14)       shell, media, resume, filter, forge+actions,
                      subtitles(2), chrome(6 + styles.css)
check/                the one testing tool (see §7)
dist/                 generated, not the review target
esbuild.config.mjs    single build: IIFE userscript + css resource
```

**Shipping artifact** (`dist/playerforge.user.js`, ~165 KB one IIFE +
`dist/playerforge.css` via `@resource pfStyle`): match-all userscript with a
24-pattern exclusion list (`@exclude-match`, VM's strict match-pattern
surface — the old `@exclude` glob any-character semantics is why the bare
apex pairs existed; the released matcher's `*.` covers the apex), 8 grants
(`GM_setValue/getValue/registerMenuCommand/unregisterMenuCommand/
addValueChangeListener/removeValueChangeListener/getResourceText/
xmlhttpRequest`), `@connect *` + subtitlecat,
**`@run-at document-start`** (real under VM's MV3 registration: the manager
registers the script through `chrome.userScripts.register` with
`runAt: 'document_start'`, `allFrames: true`, `matches: ['<all_urls>']` —
`src/common/browser-scripts-api.js`),
deliberately **no `@noframes`**: every frame gets the script (§2).
`@downloadURL` pins the branch dist for VM's updater. Version is
derived from `package.json` by the build; never hand-edit the header version.
The bundled sheet rides the hand minifier (`minifyCss` in esbuild.config.mjs),
whose whitespace stripping carries two grammar-critical preservation rules
(build-pipeline A→Z sweep, probed on the floor): the run before `(`/`:` is
kept when an identifier-ish character precedes it — dropping it merges two
tokens into one, `) and (` into the function token `and(...)`, which the CSS
parser then drops as an unknown media row (measured on Firefox as a silent
rewrite to `@media not all`; the glue is invalid grammar on every engine, so
the rule is Chromium-load-bearing too),
and the run after `)` is kept when a letter or `+`/`-` follows — calc's `+`/`-`
infix demands whitespace on both sides of the operator even after a paren
(`)+ var(` dies at substitution time: the probe read the computed fallback
where the spaced form computes). Stripping elsewhere still collapses to one
space; calc arithmetic and descendant selectors survive as single spaces. The
shipped damage this fixed: the bottom-sheet row's `bottom` and `max-height`
calcs and the landscape coarse compact-panel row were all inert. The bundle
gate pins both glue signatures as a static artifact row, and the Chromium
battery re-proves the two compound media rows live.
The header↔runtime cross-check (sweep): the 8 `@grant`s map 1:1 onto real
call sites — setValue/getValue/addValueChangeListener/removeValueChangeListener
(store.js's storage plane), registerMenuCommand/unregisterMenuCommand
(kernel.js's MenuCommands), getResourceText (mount.js's `pfStyle` warm),
xmlhttpRequest (store.js's `gmRequestText`, the CORS-bypass subtitle ingest);
`GM_info` needs no grant (entry's version mirror) and `GM_setClipboard` is
deliberately absent — the store.js docstring's dead-permission-surface record
and the banner agree. There is exactly one network egress family in the tree:
the subtitle `loadFromUrl` path, user-supplied URLs from arbitrary hosts,
which is what `@connect *` is FOR; there is no plain `fetch` or
XMLHttpRequest anywhere in src (all cross-origin text rides the manager, whose
xhr relay honors `timeout`/`ontimeout` and gates nothing — MV3 routes the
request through the extension's offscreen document with DNR header rules, and
`timeout` still clamps in the injected layer). The
explicit `@connect subtitlecat` line predates the umbrella (`004bd6e`, a
per-domain pre-approval) and has no dedicated caller left — inert
documentation under the matcher, kept as a header surface (header edits are
interventions; sweep #5 re-verified the apex-coverage matcher semantics this
rests on). **The network floor is census-pinned (sweep #6)**: the census
stage derives the src-side counts (one `GM_xmlhttpRequest` relay site, one
`gmRequestText` consumer = the `loadFromUrl` voucher, zero plain
`fetch`/XHR/WebSocket/EventSource/`sendBeacon`/`importScripts`, zero
`.src =`/`srcset`/`createObjectURL` and script/iframe/img/track/link element
creation — closing the DOM-shaped channels the API can never grant — plus the
one `file.text()` drop-ingest read), and the bundle stage pins the header
half (exactly 2 `@connect` lines with the `*` umbrella among them; exactly 1
`@resource` — pfStyle is the one manager-fetched asset).

**Sweep #7 record (manager floor, premise-level, all verified against
Violentmonkey master at the v2.50.0-era HEAD — the same release the floor
names).** Five runtime premises the tree encodes as literal manager behavior,
each now source-cited: (1) the **echo contract** — `src/injected/web/
gm-values.js`: own writes call `notifyChange` with `remote = false`; the
background's `UpdatedValues` broadcast (`src/background/utils/values.js`) is
sent to every opener frame of every tab (sibling frames of the writing tab
included) and re-fires hooks through `changedRemotely(..., remote = true)` —
and self-receipt is deduped structurally: the writer's own `bridge.storages`
was updated at write time, so its broadcast re-read finds `oldRaw === raw` and
never re-fires (the "own-write echo arrives exactly once" shape the `gm` case
proves empirically in both directions); per-callback try/catch isolation is
the released behavior. (2) **the xhr relay gates nothing** — `src/background/
utils/requests.js` consumes no `@connect` vocabulary anywhere in the
background/injected request pair (`vetUrl` is URL-shape validation, not
host consent; the only "connect" in the pair is a forbidden-header regex), and
`timeout` is clamped and honored with `timeout` in `EVENTS_TO_NOTIFY` so
`ontimeout` propagates — the premise behind the store.js docstring and the
`gm` case's ontimeout row. (3) **the frame model's manager premise** —
`src/manifest.yml` the Firefox MV2 build ships `matches: <all_urls>`,
`run_at: document_start`, `all_frames: true`, byte-confirming "every frame,
top and cross-origin iframes, runs the full bundle". (4) **the `GM_info`
mirror** — `src/injected/web/gm-api-wrapper.js` sets `scriptHandler =
VIOLENTMONKEY` and `version = VM_VER`; the `gm` case's handler assertion and
entry.js's version mirror are manager-truth reads, not constants. (5) **the
matching surface** — sweep #5's `tester.js` record covers this floor's
matcher (`*.` apex coverage, strict `@exclude-match`). These premises are
what make Tampermonkey/Greasemonkey ports non-trivial: each is a
released-source behavior the runtime treats as given, and re-auditing them
against a different manager means re-proving each file's semantics from
that manager's released source (see the sweep's remote-verification
artifacts under `check/.tmp/`, left uncommitted per convention).

**Sweep #7 addendum (Nov 11 2026, re-audit against the RELEASED v2.50.0;
user direction "VM floor re-audit"; audit-clean, one wording refinement).**
The five premises were re-derived from the released v2.50.0 source itself
(`check/.tmp/vm250-audit/` — the nine premise files fetched at the tag,
uncommitted per sweep convention), not master HEAD, the first re-check
against a real release since the premises were pinned. The release's
v2.49.0→v2.50.0 commit log (53 commits) touches our planes in exactly four
commits: `3f9ae1b` (#2716, matcher), and three xhr-plane fixes (`a003039`
reqId strip on redirect, `b77352e` large incognito response, `5ce39a4`
dlInTab abort); the rest are sync/cron/MCP/locale. Per premise:

1. **Echo contract holds byte-true.** `gm-values.js` at the tag: own writes
   fire `notifyChange(..., remote = false)` via the default parameter,
   foreign updates ride `changedRemotely(..., remote = true)`; the
   own-write echo is still deduped structurally (`raw !== oldRaw` — the
   writer's `bridge.storages` was updated at write time); per-callback
   try/catch isolation intact in `notifyChange`'s dispatch loop. The
   background half (`values.js`): `broadcast()` walks `openers[id]` per
   script → per tab → per frame, one `sendTabCmd('UpdatedValues')` per
   opener frame, sibling frames of the writer included.
2. **The xhr relay still gates nothing by metadata — one wording
   refinement.** Zero `@connect` vocabulary across the whole pair at the
   tag; the clamp survives verbatim
   (`Math.max(0, Math.min(0x7FFF_FFFF, opts.timeout)) || 0`); the notify
   event list still carries `'timeout'` (now in `injected/web/requests.js`,
   the file that moved) so the user's `ontimeout` arms `events[0].timeout`
   and propagates through `initXHR`'s handler wiring. The refinement: the
   released `vetUrl` applies `testBlacklistNet(res)` — the
   **user-configurable net blacklist** (`BLACKLIST_NET`, default-empty,
   opt-in) can return a `Blacklisted` error for a host the user themselves
   banned. So "vetUrl is URL-shape validation, not host consent" now reads:
   no metadata consent; the one host gate is the user's own net blacklist,
   which gates nothing on a stock install. New engine facts recorded:
   `limitConcurrency(4-per-host)` applies ONLY to the `Request`
   own-command (extension's own fetches) — the gmxhr `HttpRequest` path is
   not throttled; every `__.MV3` branch (DNR rules, offscreen document,
   chunked responses) skips on our Firefox-MV2 floor where `initXHR` runs
   directly.
3. **The frame model holds byte-true.** `manifest.yml` at the tag:
   `matches: <all_urls>`, `run_at: document_start`, `all_frames: true`.
4. **The `GM_info` mirror holds byte-true.** `makeGmInfo` sets
   `scriptHandler = VIOLENTMONKEY` and `version = __.VM_VER` (the release
   build's version define), plus the additive `userAgent`/`userAgentData`
   getters.
5. **The matcher surface holds, and the #2716 port fix is now measured
   engine fact.** `RE_STR_ANY = '(?:|[^:/]*?\\.)'` (the `*.` apex
   coverage) and `RE_GLOB_HOST_SUFFIX` are unchanged; `@exclude-match`
   still rides the strict `MatchTest` surface (the new `testScriptDetailed`
   is an additive MCP-tool wrapper over the same builders). The port fix:
   `MatchTest` now `splitPort`s the host and `test()` matches when
   `!this.port` — **a portless pattern matches any port**. All 24 of our
   `@exclude-match` patterns are portless, so their ban coverage formally
   widened to explicitly-ported URLs — the safe direction for exclusions
   (we ban platforms, any port included); no pattern needed a change.

New surface notes, none premise-relevant: MCP integration (#2699/#2715) and
the cron update schedule are dashboard/updater planes the runtime never
rides. Disposition: record-only, no src change earned adoption; the store.js
docstring's "gates nothing" sentence stays correct under the refined
reading (stock install = no blacklist). Artifact: `check/.tmp/vm250-audit/`
(the fetched tag sources), uncommitted per sweep convention.

The two exclusion vocabularies are complementary, not
redundant: the 24 `@exclude-match` patterns ban the player *platforms* the
match-all lets sitewide, while `entry.js`'s runtime skip
(`AD_HOST_SUFFIXES`/`AD_HOST_PREFIXES` + the about:blank/data: gate) does the
hostname-anchored work the header cannot — rejecting ad/captcha *frames* of
sites the header allows, whose hostnames may appear only in a path or query
of a legitimate video page. The skip reads two hosts: the document's own
(`location.hostname`) and the TOP document's, the second through
`location.ancestorOrigins`' last entry (the engine's precomputed ancestry,
nearest-first) rather than a `window.top.location` read — that read throws
`SecurityError` cross-origin, which is exactly the shape an ad-hosted tab
embedding a player produces, so the old belt failed open there; the ancestry
leg is throw-free, document-start-populated, and still names the real parent
for an opaquely sandboxed frame (the Chromium floor probe record is in §4).

**Sweep #5 record (exclusion-vs-registry non-overlap, audit-clean).** The two
ban surfaces were cross-checked against the 15-record `SDK_REGISTRY` per
banned platform, both directions exhaustively: (A) no host is spelled on both
surfaces — `facebook.com`/`fb.watch` (header, platform) vs `facebook.net`
(runtime skip, the SDK-loader embed family) are complementary families, not a
dual spelling; the skip's 10 suffix families + `adservice.google.` prefix
touch no header pattern and vice versa. (B) no record is unreachable behind a
ban — every banned platform runs a proprietary player (studio DRMs, feed
players, the bilibili in-house player that is not the third-party DPlayer SDK
it shares history with; v.redd.it serves bare video files, correctly unbooted
under the no-generic-fallback law), and record identity rides names + CSS
anchor vocabulary, which cannot host-match — no record scopes a banned host.
(The registry's growth after this sweep — Shaka Player, OpenPlayerJS —
carries the same identity shape: names + anchor vocabulary only, so the
non-overlap invariant holds without a re-walk.) The sweep also re-verified the matcher ground truth the banner comment rests
on against Violentmonkey's released source (`src/background/utils/tester.js`):
`hostMatcher()` maps `*.` to `RE_STR_ANY = (?:|[^:/]*?\.)`, whose empty
alternative covers the apex domain, so `*://*.youtube.com/*` bans
youtube.com itself; `RE_GLOB_HOST_SUFFIX` rejects trailing-`*` TLD hosts in
favor of the `.tld` vocabulary — none of the 24 patterns is at risk. No gate
row added: the bundle stage already pins the strict `@exclude-match` surface
(and fails on any `@exclude` glob returning), and the audit surfaced no
further machine-enforceable invariant — the check's artifact is this record
(`check/.tmp/overlap-audit.mjs`, left uncommitted per sweep convention).

**The Brave/Chromium port (Dec 2026, user direction "port to Brave, same
architecture, Chromium floor 158+, Violentmonkey MV3 2.50"; branch
`chromium` forked at the Firefox-161 head `08279a3`).** The engine moved,
the architecture did not: the port carried the Firefox head's 23 modules
verbatim and the Chromium-only haptics module rejoined the tree (24 today),
every plane boundary, the source-table
law, the census set and the battery shape are the Firefox tree's. What the port
re-derived is the **engine and manager floor**, and every re-derived premise is
recorded here with its probe artifact (uncommitted per sweep convention, under
`check/.tmp/`).

*Manager floor (MV3, re-derived from Violentmonkey's released v2.50.0 source —
the same manager version the Firefox floor named, so the port is an MV2→MV3
re-read of one release, not a different vendored behavior).*
- **Injection model.** `src/common/browser-scripts-api.js`
  (`registerInjector`) registers the content realm through
  `chrome.userScripts.register` after `configureWorld({ csp: "script-src
  'self' 'unsafe-inline' 'unsafe-eval'; style-src * 'unsafe-inline' data:
  blob:", messaging: true })`: `INJECTED_API_ID = '1001'` with
  `runAt: 'document_start'`, `allFrames: true`, `matches: ['<all_urls>']`,
  `js: [injected-web.js, injected.js]`; per-URL script data rides
  `INJECTED_DATA_ID = '1000' + url` with the exact-URL match and the injected
  literal as its code. Page-realm code goes through
  `chrome.userScripts.execute` with `injectImmediately` for document-start
  runs. So the §2 frame model is unchanged: every frame, top and
  cross-origin, runs the full bundle.
- **Manifest.** `scripts/manifest-helper.js` strips `content_scripts`, sets
  `manifest_version: 3`, `background.service_worker: 'sw.js'`,
  `host_permissions: ['<all_urls>']`, `minimum_chrome_version: '135.0'` (the
  `chrome.userScripts.execute` gate) and adds `alarms`,
  `declarativeNetRequestWithHostAccess`, `identity`, `offscreen`,
  `userScripts`, `webNavigation` to the permission set. The **"Allow User
  Scripts" toggle** is the MV3 reality behind that permission: without it
  `chrome.userScripts` is inert and nothing injects (VM's own locale note:
  enable it in `chrome://extensions` → Violentmonkey → Details).
- **Echo contract.** `src/injected/web/gm-values.js` is
  version-independent: own writes fire `notifyChange(..., remote = false)`,
  foreign updates ride `changedRemotely(..., remote = true)`, and the
  background's `UpdatedValues` broadcast (`src/background/utils/values.js`)
  walks every opener frame of every tab. The MV3 background is a service
  worker, but the broadcast is a tab command, so `watchStorageKey`'s
  own-write filter (the `args[3] === false` site) is byte-unchanged.
- **XHR relay.** MV3 routes `GM_xmlhttpRequest` through the extension's
  offscreen document (`initXHR` in `src/offscreen/xhr.js`) with DNR session
  rules (`DNR_ID_XHR = 2e6` base in `src/background/utils/dnr.js`); the
  anonymous-cookie path pushes cookie/set-cookie header strips as DNR rules,
  and `makeXhrHeader`/`requests-core.js`'s origin-header filter runs the same.
  The `timeout` clamp (`Math.max(0, Math.min(0x7FFF_FFFF, opts.timeout)) ||
  0`) and the `'timeout'` notify event live in the injected layer, so the
  store.js docstring's contract and the `gm` case's `ontimeout` row hold.
  `vetUrl` still applies the opt-in user net blacklist and no `@connect`
  metadata consent; `@connect *` remains the whole reason the subtitle URL
  ingest works.
- **Matching surface.** `src/background/utils/tester.js` at the tag is the
  same builders (`RE_STR_ANY` apex coverage, strict `@exclude-match`,
  portless-pattern-matches-any-port). All 24 exclusions are portless, so the
  ban coverage is unchanged on Chromium.

*Engine floor (probed on Chromium 159 stable 159.0.8154.58 / V8, headless
through chromedriver; the 158.0.8127.108 readings recorded earlier are kept
as dated measurement truth on the floors they were taken).*
- **Clocks and scheduling.** `performance.now()` steps at 0.1ms (Firefox
  floors stepped at 1ms) — the census's grain premise moves, the arithmetic
  does not. `scheduler.postTask` delay drift ~1.0–1.3ms at delay 100ms;
  aborts: aborting a pending task before it starts means it never runs and
  rejects `AbortError`; calling `abort()` on the task handle from inside its
  own body does not throw and the task still rejects `AbortError`; a `yield`
  inside an own-aborted task rejects `AbortError` (so `yield_()`'s guard is
  **load-bearing on Chromium**), while a yield already parked when an external
  abort lands resolves normally — exactly the two-controller shape runtime.js
  ships.
- **Mutation/removal.** `moveBefore` (Element) delivers `removed:1` →
  `added:1` for same-parent and cross-parent moves, and the cross-parent form
  flips `parentElement`; `document.moveBefore` on a parented child and any
  detached-parent call throw `HierarchyRequestError`. RemovalWatch's
  record-shape premise and the "do not harden a TypeError arm" note therefore
  transfer unchanged.
- **Apply-args boundary.** Last accepted **123,637**, first throw
  **123,638** (Chromium engine limit; the Firefox floors measured 500,000).
  `PUSH_APPLY_LIMIT = 65536` still sits below it (~53% margin), so the
  fast-path/walk split stands; the dom.js docstring now carries the measured
  Chromium pair.
- **Page lifecycle.** Chromium 158 exposes `onfreeze`/`onresume` and
  `document.wasDiscarded` (Firefox exposed neither). The freeze/resume arms
  stay retired anyway — the kernel's reconcile duplicated the pageshow one and
  the freeze interrupt's onset classes are covered by blur +
  `visibilitychange` hidden — so the port keeps the Firefox-era deletion as a
  product decision, now recorded as deliberate rather than
  unreachable-by-absence.
- **Media.** `HTMLMediaElement.fastSeek` is absent, so `seekto` lost its
  hint-class branch entirely (every class routes
  `controls.seekTo(details.seekTime)`); the media docstring records the probe.
  `setPositionState` throws on `position > duration` and on a negative
  duration (ok on zero duration, negative rate, missing position), so media.js's
  quantize/clamp is measured-necessary on both engines.
- **Cue motion lane.** Chromium 158 runs the allow-discrete exit transition
  (a visible cue fades out across the `hidden` flip, mid-exit opacity reads
  ~0.58), the opposite of the Firefox-159 measurement (instant removal). The
  sheet's cue-exit prose now states the Chromium behavior; the geometry rows
  (pixel tops, anchor lane untouched) stay whole.
- **LoAF.** Long Animation Frames are exposed on Chromium. `DebugRuntime`'s
  LoAF arm stays retired on its own record (the Firefox arm was
  unreachable-by-absence; adding a Chromium-only arm would be a new
  measurement surface with no consumer).
- **Custom-element lifecycle, `PfShellHost`.** Probe-confirmed on Chromium:
  a container detach fires `disconnectedCallback`, a container re-insert
  after an eviction fires nothing on the (already removed) host,
  evict-while-detached fires nothing, and same/cross-parent `moveBefore` fire
  the callback pair. That is the same lifecycle matrix the mount probe
  measured on Firefox, so the detached-window childList arm keeps exactly its
  documented narrow job.
- **`@container`/`@property`/`@scope` (the pocket retirement).** Both
  `@container` SIZE queries and `@container style()` queries **do** evaluate
  from `adoptedStyleSheets` on Chromium 158 — shadow-root or document
  adoption — provided the `@property` registrations are carried by
  **document** adoption (the real `warmStyles()` path; a shadow-only adoption
  registers nothing). A container style query needs `container-type` on the
  container (the compact bus has it). Cascade probe: an unlayered adopted
  sheet beats an unlayered `<style>` twin, while a layered adopted rule loses
  to unlayered `<style>` — so the retired `<style>` pocket carrier
  (`CONTAINER_POCKET_CSS`) is gone from `mount.js` and its ordered unit
  (density 330px block + landscape token adjustment → compact reader **last**)
  now lives in `styles.css`'s layered tail inside
  `@layer pf-hud { @scope (.pf-hud-layer) }`, after the coarse/landscape media
  blocks and before `@starting-style`. The `media` case carries the carrier
  row proving all four arms (adopted size, adopted style, inline size, inline
  style) light, plus the source-order row
  (`density + compact: source order keeps compact ahead`). The bundle gate's
  HUD class-vocabulary corpus now reads `styles.css` only.
- **Anchor positioning, recorded as a reopen blocker.** On Chromium 158 an
  anchor declared in a `@scope`d adopted sheet does not resolve
  (`anchorName: "none"`). The pointer-anchored scrub readout that once rode
  anchor positioning was already reverted by user direction, so no live
  consumer exists; any future retry must resolve the anchor outside a scoped
  adopted sheet (a real `<style>` source) and re-plan at frame construction.
- **Redesign ledger.** Chromium 158 ships `corner-shape`,
  `interpolate-size`, `text-wrap-style: pretty`, `margin-trim` and link
  `blocking` — the surfaces the Firefox ledger recorded as NOT SHIPPED. The
  ledger's declines stay **product** decisions (opaque ink, fixed radii,
  deliberate typography), not availability verdicts; the battery rows that
  witnessed the closures were re-expressed as Chromium floor truths instead of
  being deleted. Chromium 159 stable (Dec 8, 2026) re-confirms the NOT-SHIPPED
  set: `corner-shape`, `interpolate-size`/`calc-size()`, and
  `text-wrap-style: pretty` all still compute false — the redesign ledger's
  declines remain product decisions, not availability gaps.
- **Native-helper ledger.** Re-derived on V8: the callback tax IS real on
  Chromium (`findLastIndex` with a JS predicate ~166ms vs ~16ms for the manual
  walk over 20 passes of 2M elements) and `Object.entries` beats the
  `for...in` + `Object.hasOwn` attr walk (~176ms vs ~191ms) — the Firefox
  readings reversed both. Both declines/choices stay as shipped: the manual
  walks win on shape (windows, floors, non-array data), and the attr walk stays
  inside the V8 band. The `hotpaths` rows now pin the Chromium numbers.

*Harness floor.* `check/lib/driver.mjs` drives the installed Google Chrome
through **chromedriver** (`ensureChromiumDriver`), headless (`--headless=new`,
`--window-size=1440,900`); the Firefox headed/moz-launch/profile-tmpdir/brew
machinery is gone, and the chromedriver major-match ladder is the launch
contract (`~/.cache/selenium/chromedriver/mac-arm64/…`; a mismatched
Homebrew chromedriver is skipped). Chrome's binary is discovered from
`CHROME_PATH`, then `/Applications/Google Chrome.app`, then
`~/Applications`; the gate's engine is the Chromium build Chrome ships
(158.0.8127.108 on the validated machine). UA-dependent probes read
`navigator.userAgent` / read-only feature probes rather than relying on
`navigator.userAgentData`. Everything else in
§7 — the case list, the ceremony, the row-status law, the fixture server's
dual-loopback listener — is engine-agnostic and unchanged.

**Commands:** `npm run build` (or `--watch`), `npm run lint` (eslint src/),
`npm test` — the alias for `check/run.mjs`, the repo's one testing interface.
`npm run check:browser`, `check:flaws` (the syntax+flaws pair),
`check:census` — the individual quick gates. `npm run check:perf` is the
separate measurement trace (Batch 0), not a gate: it writes
`check/.tmp/perf-report.json`.
A clean run is ~2 min.

---

## 2. Frame model (the most load-bearing fact)

The manager injects the script into **every frame** of every page — top and
iframes, same-origin and cross-origin:

- Each frame document runs the full bundle: its own kernel, its own bridge
  installation, its own GM realm. A kernel boots only when **its own
  document** holds a qualifying video, and it adopts exactly **one main
  video per document** — the product's scope law: the first qualifying
  candidate wins (identity + presence proven together at the boot probe —
  the pick; the kernel boots adopted, not discovery-first), later
  qualifying candidates are refused while a shell is live or mid-boot, and
  the registry-empty edge re-arms discovery so the next candidate adopts
  when the main leaves. Enforcement is **per document only** — cross-frame
  coordination machinery does not exist, so a Top video plus a
  separate-iframe video still yields two shells. Exactly one document boots
  a shell per embedded player, neighbors stay inert, a video-less host
  page never boots, and neither does a page whose only videos carry no SDK
  anchor — the probe's identity ask makes that literal, where the old
  pipeline booted a kernel that then refused every candidate.
- Menu commands install **top-frame only**.
- `window.top !== window` frames push fullscreen provisioning up the chain on
  shell creation: every ancestor document grants `allowfullscreen` on its
  *direct child* iframe only (`installContextBridge` /
  `requestFullscreenProvision` in `page.js`).
- Page context (`domain/path/title`) is read from `window.top` directly when
  same-origin-capable; cross-origin frames go through the frame bridge
  (postMessage `pf:`-prefixed, MessageChannel ports; a nonce-broadcast belt
  survives only for a genuinely refused port transfer, with no chain memo —
  the refuse-to-remember arm retired with its jsdom premise), so the resume
  entry always carries the **top document's** context. Zero timed retries:
  the bridge resolves event-driven — one send,
  then a `pf:ready` announce-down (install + relay echo to pending
  requesters, parent-hop-limited) re-issues requests and re-arms latched
  fullscreen provisions when an ancestor's handlers armed late; an
  ancestor's armed state is script-fact invisible to layout, so the
  announcement is the real reading (the deadline watchdog settles null for
  bridgeless embeds). The bridge's returned teardown is deliberately never
  consumed at its entry install — the same page-lifetime arrangement as the
  kernel shell-ready handle: the bridge must stay armed across kernel boots
  and bfcache restores, and a real unload disposes the realm with it. When
  nothing answers, the frame falls back to its own
  context rather than losing resume.
- Navigation: `pagehide` tears the kernel down unless `event.persisted`
  (bfcache keeps it); `pageshow` re-arms it — restoration re-adoption rides
  the orphan reconcile (`#reconcileOrphan`: a detached shell video is
  destroyed and the registry-empty edge re-arms the full discovery tap) —
  and the non-persisted hide tears the probe's capture listeners down with
  the realm (entry.js). The bfcache/freeze-recovery plane sweep (A→Z) probed
  the Page Lifecycle vocabulary twice: on the Firefox floors it read
  **`freeze`/`resume` exposed in no realm and no `document.wasDiscarded`**
  (159 and 161 alike), while the Chromium 158 floor **does** expose all
  three (`onfreeze`/`onresume` + a `wasDiscarded` boolean). The
  freeze/resume arms stay retired on the Brave floor by the same product
  reasons the Firefox deletion carried, now deliberate rather than
  unreachable-by-absence: the kernel's `resume` reconciliation listener
  (its work was one duplicate of the pageshow reconcile), resume.js's
  `freeze` flush and forge.js's `freeze` session interrupt (blur +
  `visibilitychange` hidden cover every swallow onset the interrupt could
  claim, so a third listener would add no onset class), and
  `#onPageShow`'s `wasDiscarded` guard clause (a discard-restore is a
  reload — a fresh realm boots a fresh kernel — so the clause buys no
  reconciliation even where the flag exists). Recovery on the floor is
  exactly:
  `visibilitychange` hidden + `pagehide` flushes (the pagehide belt is live
  on the persisted leg only — a real pagehide dispatches the kernel's own
  pagehide listener first, whose scope dispose aborts the tracker belt
  mid-dispatch, and that leg's final save rides the shell destroy inside
  the kernel's destroyAll), persisted-hide state preserved, `pageshow`
  reconcile + registry-empty re-arm.

## 3. Module map (A→Z)

### shared/ — five data-shaped planes, import-clean of each other
- **core.js** — clamping `P()`, tuning constants (`TUNING`, resume cadence,
  gesture timings, `RESUME_*` floors), formatters (`formatTime`,
  `fmtPercentOrOff`, …), error classification, `delay/debounce` moved out
  (they live in runtime's scheduler). Zero imports.
- **runtime.js** — the scheduling engine: a `postTask` façade over
  `scheduler.postTask` (single native arm, no emulation anywhere — the real
  engine is the check's proof surface; the retirement audit is re-probed live:
  no upstream sunset movement, priority tiers honored natively on 159, the
  two-controller shape load-bearing because an abort landing inside the task
  body rejects the completed task's promise, and the `yield_()` guard still
  recovers what raw `scheduler.yield()` rejects in an own-aborted task —
  pinned by the `scheduler` check case), `delay()`/`debounce()` handles (the
  one timer backend), `runSteps`/`runStepsAsync` (ordered declarative step
  lists for every boot/teardown sequence), `Scope` (one destroy-root per
  feature, every listener/timer/observer routed through it; the cleanup
  verb is `defer(fn)` — the platform's DisposableStack vocabulary on this
  floor, with the queue deliberately NOT the platform's: a disposed stack
  refuses late registration where the contract runs it immediately, and the
  platform rethrows disposer errors where the treaty isolates and logs every
  throw; the `#disposed` flag died into `signal.aborted` — the abort flip
  completes synchronously before any listener runs, so a re-entrant dispose
  no-ops from the flip onward), `Fan` — the ONE plain-fan-out
  owner, a native `EventTarget` carrying one event per instance
  (`emit(payload)`/`subscribe(cb, { signal })`; the FsGate, FilterSession,
  ResumeStore, ConfigStore, SubtitleSyncState,
  SubtitleSession, and kernel shell-ready audiences all rode it — the
  kernel's per-listener try/catch retired with the conversion, native
  dispatch isolation is the real thing). Audited census: ten instances —
  kernel shell-ready (entry's page-lifetime only; its returned handle is
  never consumed), FsGate, ReferenceBox change-ticks (exactly ONE
  subscriber: the subtitle renderer; every gesture consumer
  reads-and-discards via `get()` — the emit heat is scroll-frequency but
  one-tap-deep), FilterSession, the three SubtitleState grains +
  SubtitleSession's presentation state, ConfigStore's `settings` bus (the
  echo-storm hot path: 1000 foreign writes ride the robust row inside
  400ms) and ResumeStore's entry set.
  **Subscriber census (the audience axis, recorded alongside the instance
  axis)**: fs-gate 5 (ReferenceBox's fs-flip re-seed, the pinch wheel's
  fill-release, `ViewershipTransform`'s reset, the panel's close-on-fs, and
  the shell's edge-to-edge meta re-assert on entry);
  sync grain 2 (session offset apply + panel stepper echo); placement
  grain 2 (the grain's forward into the session + the panel position
  echo); settings bus 2 (the action layer's hotkey recompute + the
  panel's cross-tab sync); resume store 2 (the sync grain's re-resolve
  via the tracker + the subtitle restore); kernel shell-ready 1
  (multi-boot across destroy-readopt and registry-empty recovery);
  reference-box ticks 1; FilterSession 1 (the VideoFilter section);
  style grain 1 (the panel echo — the five values boot-apply directly at
  bind, no subscription); session presentation state 1 (the section's
  hint refresh; the renderer's crank re-reads state, it does not
  subscribe). Five relays, five true fans. The relays stay on purpose
  (the few-fans review batch): a direct callback drops native dispatch
  isolation (a throwing subscriber strands the notify chain) and
  hand-rolls signal teardown the §5.6 census retired — and three of the
  five exist because of import direction (`shared` cannot import
  `shell`; `dispose` has no reverse surface on this floor). The one true
  reducer audited and declined: merging the four subtitle-module Fans
  into one grain-tagged bus (10→7) — robustness identical, but the
  saving is a few EventTarget allocations per frame, the same noise
  scale the pooled-dispatch measurement declined (~1µs/emit), while the
  per-grain event identity that makes the one-owner-per-grain record
  audit-checkable would live in payload tags instead. The one deliberate
  non-fan: DomWatch
  cannot ride it — EventTarget exposes no listener census, which the feed
  needs three ways (liveness-gated observer teardown, tombstone
  compaction, logged throw containment). The subscribe handle is a
  Disposable (`[Symbol.dispose]` on the old callable — FF 134, floor-real;
  `using` verified live on the 159 page realm; one shape on every subscribe
  path — the already-aborted no-op returns the same Disposable over a
  release spent at once, the bare-closure fast path this once kept was a
  second shape whose protocol was aliasing luck); pooling the dispatched
  CustomEvent was measured (~680 ns/emit vs ~1690 fresh) and declined: an
  in-dispatch event re-dispatched synchronously throws InvalidStateError,
  and the settings bus is exactly the re-entrant shape, while ~1µs/emit is
  noise against the delivery-dominated budgets. Observable/
  `EventTarget.when()` was un-adoptable on the Firefox floors (Mozilla's
  negative standards position, bug 1871732) and now ships on Chromium 158
  (probed present), yet Fan remains the fan-out definition either way:
  switching the emit path to a stream abstraction would rewrite the
  audited ten-instance / twelve-subscriber census and the Disposable
  subscribe contract for no behavior change, which is a redesign the
  ledger has not opened — `DebugRuntime` (the one debug flag, private to
  the instance; the LoAF arm retired on its own record — unreachable by
  absence on Firefox 159/161, exposed on Chromium 158, and still not
  adopted because a Chromium-only arm is a new measurement surface with
  no consumer), logger facade.
  **Sweep #13 record (core + runtime A→Z, audit-clean; the sweep map
  closes).** core.js and runtime.js read front-to-back — the last pair
  without a series record. **core.js**: the zero-import leaf claim holds,
  and the pass's one mechanical audit ran reference-counted: every
  `TUNING` leaf key, every timing constant, and every formatter carries at
  least one live consumer — the dead-constant class this file's own history
  records (13 exports retired once, which was where "single source of
  truth" went honest) has not regrown. `isBenignMediaPolicyError` is
  exactly the two-name classification the media record names. One
  ownership note verified deliberate: `FRAMEWORK_TUNING` (contract.js) is
  the kernel's single constant — `removalGraceMs`, consumed once at
  kernel.js's removal-grace delay — disjoint from the behavior `TUNING` by
  domain and by owned key, so no duplicate-tuning-table drift exists.
  **runtime.js**: the facade choreography verified at statement level —
  the fire path aborts ONLY the release controller (the two-controller
  shape's measured reason: aborting the task signal inside the body would
  reject the completed task's promise); `end()` aborts both on the
  handle/owner paths; and every rejection lands behind
  `task.catch(() => {})`. Newly pinned: that swallow IS the timer-callback
  boundary semantics — a throw inside a `delay`/`debounce` callback lands
  silent, never on the page error surface (the deliberate inverse of Fan's
  native-dispatch reporting sentence; both real debounce consumers'
  writes — filter's `#writePersist`, subtitles' `#write` — carry their own
  log-then-continue classes, so nothing depends on a callback throw
  surfacing). `debounce`'s `.flush()`/`.cancel()` hold their
  sinks-with-owners shape — exactly one real consumer each (filter destroy
  flush; subtitles destroy cancel), matching the trailing-write-before-
  teardown premise spelled in the export. Scope's abort-flip idempotency
  and the late-`defer`-runs-now path verified against `#runDisposer` (the
  census's one catch-log-never-rethrow isolation site); Fan's handle
  carries `[Symbol.dispose]` unconditionally — the same Disposable over a
  spent release on the aborted fast path, exactly the one-shape contract
  the §4 record pins. `DebugRuntime` is the one console-flag owner; the
  `setRuntime` alias survives as the consumed path (`setDebugRuntime` →
  `setRuntime` → `setLogs`), not a dead surface.
- **dom.js** — the shared mutation feed (`onDomMutations`: ONE page-level
  MutationObserver; its three real subscribers are discovery's media tap +
  detached-target prune and the page.js pipe diff — the feed's fourth
  subscriber, inject.js's reconnect watchdog, retired with the shell-mount
  adoption (the host's own custom-element lifecycle replaced it) — the
  module's other exports ride the same plane, not the feed),
  `DomPool`
  (element recycling; the three reusable DOM pools are the toast pill, the
  panel's history cards, and the subtitle cue slots — the first two are
  DomPool consumers, the cue slots are pool-by-construction: a
  MAX_SLOTS-bound fixed pre-allocation that never acquires/releases, so a
  grow-on-demand recycle fits nothing there), `ReferenceBox` — the ONE
  fill-box identity and ONE read in
  both modes: the same SDK container discovery resolved (detection's
  composed-ancestry `host`/anchor walk), a single `getBoundingClientRect()`
  filling dims AND origin — the read the discovery presence gates use on
  the same element. The fullscreen convergence is structural: the fs gate
  only arms in the video's own document now, and there the fullscreened
  tree IS the SDK's container tree — the SDK's fullscreen expands the
  container edge-to-edge, so its rect becomes the gesture space on its own
  and the class needs no fs branch at all (the letterboxed-frame /
  document-kind shapes the former viewport arm served are dark under the
  API-only gate by construction); the fs `layoutViewport()` arm, the
  `(0,0)` origin rule it carried, and the inline clientWidth/Height
  "untransformed layout numbers" dual-source all retired with the
  direction (a site-scaled container now reports the scaled box the real
  gestures land in);
  pools per invalidation so the hot path stays layout-free; carries the
  full rect — `x/y` origin at the same reveal-on-invalidation instant, the
  consumer class that anchors against it rather than merely sizing needs
  the position — and broadcasts change ticks over the one Fan at exactly
  its four invalidate sites (container RO, fs flip, orientation,
  and scroll — the origin-bearing arm: scroll repositions the viewport
  origin with no size signal, so the size-only cache the pool once was
  was silently wrong for anchor consumers; the audited subscriber census:
  every gesture consumer
  read-and-discards per flow, the subtitle renderer is the tick
  subscriber) — and
  `layoutViewport()`: the ONE real-world viewport read (the root element's
  laid-out box first, reported innerWidth/innerHeight as fallback; kernel
  presence and the inline gesture-zone width consume it). Real-reading candidates audited against the floor and
  declined: `devicePixelContentBoxSize` (delivers live on the floor, probed
  via the boxes option — device-pixel units no CSS-px consumer can
  couple), IO (intersection-clipped, episodic),
  anchor positioning (a positioning surface; its styles.css verdict), vv
  (the §4 witness-absence verdict; the sheet's mirror, not this class).
  Headless so far: reports a real synthetic screen (1366×768 probed — the
  old screen-width-0 note died). The `fs` gate (FsGate) keeps ONLY the
  native fullscreen API's own surfaces, by user direction: truth is
  `document.fullscreenElement` (per document — the video's own top/frame
  document) read per update from `fullscreenchange` and the lifecycle
  pageshow re-seed, and both fullscreen media queries retired with the
  probe record from this batch's run: the old `(fullscreen)` query never
  evaluates on the Firefox floor under ANY kind (probed
  element/document/frame/exit, headed + headless; the "Chromium evaluates
  both" note was Chromium-side on a Firefox-only floor), and
  `(display-mode: fullscreen)` — probed Firefox's universal fullscreen
  witness (both kinds, a fullscreened frame and its parent, false on exit,
  the letterboxed frame under a fullscreened window too, where the frame
  viewport stays the gesture space) — is a display-mode surface, not the
  API, so it left with the rest. That verdict is engine-agnostic (a
  display-mode reading is not the API state on any engine, so the Brave
  port needed no re-probe); window
  fullscreen (F11) presents no fullscreenElement and fires no
  fullscreenchange, so the gate goes dark there by construction on both
  floors (the same reading real Firefox shipped before the probe run; the
  gate's own breadcrumb names the blind kind).
- **page.js** — site identity (`getDomainKey`, `domainsMatch`, `domainScore`,
  `hashEntry`, title sanitizer), page context, the frame bridge (`pf:` prefix,
  `ContextPipe` class owning pipe state, context responders,
  fullscreen provisioners). The Navigation-API `onNavigate` surface (plus
  resume's whole route-follow chain it armed) is retired: same-document
  navigation is outside the product's topology — the swap machinery's one
  unique value was the route-change + in-place-swap conjunction, an in-place
  src swap without a route change never had a watcher even then, and a
  route change with document unload is the kernel's pagehide + fresh boot.
  Reintroducing it needs new scope direction: a same-document URL change is
  now a blind spot, accepted.
- **store.js** — the storage data plane: `KEYS` = three roots (`pf:configs`,
  `pf:resume`, and the transient `pf:diag` — NOT a state; each write is a
  one-shot "dump now" gesture consumed by its own echo, `randomUUID` values
  mean no read ever re-acts and a stale residue is inert, so it owes no
  cleanup deadline),
  `gmSetValue`/`loadJsonObject`, and `watchStorageKey(key,
  handler)` — the cross-instance subscription that filters own-write echoes
  (`remote === false`) in exactly one place. The echo contract is VM-truth
  (read from its released GM-values source): own-instance writes flag false,
  every foreign instance — another tab OR another frame of this tab — hears
  `remote=true`, so a top-frame menu flip reaches sibling frames. Storage is
  **synchronous GM storage, deliberately not IndexedDB** (manager-space
  portability; a cross-tab live-reload needs echo events, not thread offload).

  **Sweep #10 record (store.js proper A→Z, audit-clean).** The module read
  front-to-back with every seam reconciled against the wider records, no src
  gap: the **grant guards are the deliberate survivor class** — the §4
  single-backend census retired double-typeof *platform-capability* checks but
  kept "grant guards (manager policy, not platform)", and every GM wrapper
  here (`gmRegisterMenu`/`gmUnregisterMenu`/`gmAddValueChangeListener`/
  `gmRemoveValueChangeListener`/`gmGetResourceText`, plus `gmRequestText`'s
  route) is exactly that shape: `typeof GM_*` guards the grant surface, not a
  platform capability — a missing grant degrades to a null handle / null
  resource, never a throw. `watchStorageKey` owns the echo contract the tree
  rides: the `args[3] === false` own-write filter in exactly one place, the
  lenient default (a 4th-arg-omitting implementation behaves as foreign writes
  — the contract only ever widens deliverability, never silently drops), the
  `{ stop() }` handle idempotent across double-stop and failed-install
  (callback-first order: an install throw still returns a usable stop), and
  its premises are the sweep-#7 source-cited manager truths (per-tab+frame
  broadcast, `remote=false` only on the writer's own delivery). `ConfigStore`
  carries the census's storage claims exactly: the parse-once `#cache`
  (`loadJsonObject(configs, { version: 1 })` boot default) served from the
  module cache with `invalidate()` as the cross-tab refresh arm; the
  copy-on-write descent (whole-doc `structuredClone` was the dominant CPU cost
  of one stepper-step write) with the for-in-with-own-guard attr-walk repeating
  ui.js's measured ~78→~20 ns/op finding; the `isSafeKeySegment` guard is
  applied along BOTH the read path (get — "a hostile stored doc must not turn
  a read path into prototype traversal either") and the write/delete paths
  (`__proto__`/`constructor`/`prototype` rejected as segments), with
  `Array.isArray` gates in the `setFields`/`deleteField` walkers refusing
  arrays as intermediate nodes (the strict-CSP census's dead `structuredClone`
  vocabulary is gone — the walkers ARE the shape guarantee). The two-dot
  divergence is deliberate and stays unshared: `setFields` warns-and-drops the
  whole batch on an unsafe segment ("a write must stay visible"), while
  `deleteField`'s walker silently no-ops — the documented "four behaviors
  under one mode flag" refusal where a shared walker with a mode flag would
  tie two error verbs to one table. `#persist` is the log-then-continue class
  (log, return `false`, keep the cache as-was — a failed write leaves memory
  ahead of disk, and the next cross-tab echo re-serves the foreign doc).
  `loadJsonObject` itself is the plain truthiness-object read — missing/corrupt
  yields the fallback; no array-read gate exists at load level because the
  tree's writers project through field whitelists (the resume entry
  projection; the configs doc's setFields shape guards) and the walkers make
  an array-valued segment inert rather than polluting.

  **Sweep #12 record (shared geometry/context planes A→Z, audit-clean).**
  dom.js and page.js read front-to-back — the last two shared planes without
  a series pass — and both seam rings reconciled against the wider records,
  no src gap. **dom.js**: the census claims re-derived live exactly as
  recorded — one mutation feed with its four real subscribers (discovery's
  media tap + detached-target prune, the iframe registry's added-node diff,
  inject.js's detach watch — the feed's fourth subscriber retired with the
  shell-mount adoption; three ride it now), ten Fans, eleven Scope roots with the
  DOMManager as the shared-side root. Newly pinned: the feed's two
  proven-bug stories are measured engineering record, worth holding — the
  pooled batch double-buffer swaps then re-arms the incoming buffer EMPTY
  (without it, every flush from the third onward re-delivered stale records
  witnessed as `[1,1,2,2,3]`; each a redundant DOM walk over already-handled
  mutations), and the `PUSH_APPLY_LIMIT` index walk exists because
  `apply()` spread on a mass-DOM-teardown batch hits the engine's
  applied-args RangeError (measured: V8 at ~124k) that would escape the
  observer callback before `#queued` is set — the whole batch silently
  dropped (the fast path stays apply, the walk is the safe arm); the 4:1
  tombstone compaction rides slot-IDENTITY unsubscribe (the returned
  `off()` closes over its slot object, so reindexing can never orphan a
  handle — the positional-tombstone zombie the comment records); the
  hidden-tab belt parks dispatch on a background-priority postTask capped
  500ms and resumes on visibilitychange (the zero-timer census's
  coalescer class, armed only while the feed awaits). FsGate: the
  persisted-pagehide force-false writes the `fs` binding DIRECTLY, not
  through `#set` — silent by design: no emit to subscribers on a page going
  away, the restore's `#update()` then no-ops (fs already false), and the
  erased on-claim was a stale future anyway (the browser exits fullscreen
  on navigation; the belt exists because a persisted restore would never
  fire fullscreenchange to correct it). ReferenceBox's four invalidate arms
  verified (container RO, fs flip, orientation, capture-phase scroll), its
  audience is exactly the four fullscreen subscribers the census names
  (ReferenceBox, the forge pinch fill-release, `ViewershipTransform`'s
  reset, the panel close-on-fs), and the two traversal helpers + the ONE
  layout-viewport read hold their consumer lists (forge's control-focus
  gate and zone width, the panel's focus-return, shell's shadow-host
  check, discovery's presence gate). **page.js**: the census holds — zero
  timers; both of the module's deadline classes are activity-paired, not
  polled (TopFrameResponder evicts idle pipes inside `#touchPipe` on
  request activity — a truly idle pipe closes only on messageerror or a
  later request; FrameRelay's nonce TTL sweep runs per incoming
  request/ready echo). Newly pinned: `isOwnFrame`'s nested-frame walk caps
  at depth 4 and only while layers stay same-origin-readable — a
  cross-origin `contentDocument` catch ends the subtree (the strict vouch
  posture unchanged, merely visibility-bounded); the single-bridge-handler
  ordering is load-bearing (iframeRegistry.arm runs first inside the
  dispatch so the synchronously-seeded cache lands before the next
  handler's vouch, re-establishing the old listener-registration-order
  guarantee the three-listener shape got for free); and the
  fullscreenerror remediation seam is closed on both sides — the gate's
  own docstring names shell.js as the HUD-layer owner, and shell's
  `#watchFullscreen` re-arms + re-hops via `retryFullscreenProvision`
  exactly on the failure path the provision latch re-opens for.

### kernel/ — policy layer
- **contract.js** — the shared vocabulary both layers import in isolation:
  gesture registry (`GESTURES`/`GESTURE_IDS` are formula-derived from `{id:
  label}` pairs), `GESTURE_EVENTS` (`pf:gesture-<id>`), `DEBUG_HASH_TAG =
  "pf-debug"`, tuning knobs, and `AdoptionHome` — the frozen adoption
  identity the kernel→shell watcher protocol carries (one record per
  adoption through the provider, the `RemovalWatch` anchors, and the
  destroy-readopt compare; every seam previously re-spelled the
  `{video, container, sdk}` shape by hand). The record's single
  vocabulary is `video` + `sdk.<fact>`: the descriptor (`name`/
  `container`/`hops`) is the one holder of the SDK facts and no alias
  getter re-spells them (user direction — rely on the sdk descriptor
  alone; the container hop-count facts are per-match resolved and
  cannot derive from the name alone). The frame bridge's message types derive from
  their own single prefix inside `page.js` (module-local by documented
  design); key bindings derive in `actions.js`. No machine-facing string is
  hand-spelled anywhere else.
- **detection.js** — the SDK identity engine, registry-driven, importing only
  its contract.
  22 supported SDK records (JW Player, Video.js, Plyr, ArtPlayer, DPlayer,
  MediaElement.js, XGPlayer, Aliplayer, Fluid Player, Flowplayer, Clappr,
  Vidstack, Mux Player, Radiant, Laravel Video Embed, Shaka Player,
  OpenPlayerJS, OvenPlayer, Bitmovin Player, Kaltura PlayKit, NPlayer,
  AblePlayer), each a set of
  **SDK-namespaced anchor selectors** resolved by the native `closest()`
  walk — the primary arm: `closest(ANCHOR_PROBE)` answers the nearest
  matching ancestor-or-self in ONE C++ call (light DOM AND shadow-internal
  trees; the answer is the fewest-hops answer by construction, since any
  boundary-crossing match is strictly more hops), with the composed
  parentNode/`.host` walk kept as the shadow-boundary arm for exactly the
  shapes `closest()` cannot answer — an anchor above the video's shadow
  host, and detached videos. Identity at the matched element comes from
  the ordered per-record tie loop (`RECORD_PROBES` — each record's anchors
  joined into one list, one C++ `matches()` call per record answering
  "any of this record's anchors match"; registry order is the tie law,
  and anchor order within a record is internal to the join); measured
  ~2µs → ~1µs per first-resolve in §7's hotpath row (the composed arm's
  miss path stays hop-ascending, one `matches()` call per hop). The join
  constraint: an anchor must carry no top-level comma (a separator spelled
  into an anchor would silently become two arms under the record's name; a
  comma inside a quoted attribute value is one selector to the engine and
  fine). There is deliberately **no generic fallback** — a bare
  `<video>` with no SDK anchor never boots. Record provenance is
  source-verified, not assumed: Clappr's compound lead anchor
  `.container[data-container]` (the vendor-set `{ class: "container",
  "data-container": "" }` Container element, one hop closer than the Core's
  `data-player` fallback arm — verified in clappr/clappr main) resolves the
  shell home to the tight video box. The kernel A→Z audit re-proved the
  ring against current vendor releases: XGPlayer's `xgplayer` root class
  (v3 source + docs, the `xg-` elements are plain non-canonical elements),
  MediaElement's dual namespace (`mejs__` default + the legacy `mejs-`
  stylesheet route, verified through 7.1.0), Flowplayer's `.flowplayer`
  setup container (the OSS release's own minimal-setup markup), and
  ArtPlayer's `art-video-player` (256 occurrences across the current 5.x
  dist) all hold; the audit found one record GAP — Radiant's single
  custom-element anchor covered only its secondary WC install route, so it
  gained `.rmp-container` (the primary script route's appended wrapper,
  verified in the served rmp 10.7.9 `wc.rmp.min.css` class set), and the
  media element's own `.rmp-video` is deliberately not an anchor — a 0-hop
  match would resolve the video element as the shell home, a box the shell
  cannot host its DOM in. The two newest records carry the same vendor
  receipts: Shaka Player rides `[data-shaka-player-container]` (the
  Overlay constructor stamps it on EVERY programmatic use, ui/ui.js)
  leading `.shaka-video-container` (the auto-setup div's class,
  ui/less/containers.less), and OpenPlayerJS rides `.op-player` (the
  wrapper `createUI` injects on both the audio and video paths,
  packages/player/src/ui.ts — the media's own `.op-player__media` stays
  off the list, the 0-hop law). THEOplayer was verified and DECLINED as a
  record: v5 through v11 (the OptiView-era latest) all document the
  container as `<div class="video-js theoplayer-skin">` (npm README +
  ui.css, both releases read) — THEOplayer is Video.js-based at every
  release, the existing Video.js record already covers the topology, and
  a `.theoplayer-skin` record would be dead on real pages (the video.js
  wrapper resolves nearer). The registry's second growth round verified
  three more records from vendor source: Bitmovin Player rides
  `.bmpui-ui-uicontainer` (the UI container `UIManager.ts` appends into
  `player.getContainer()` BESIDE the video — the sibling relationship is
  the vendor's own comment that display:none on the outermost UI
  container must not "block any events on the video"; the class ships
  95× in the built bitmovinplayer-ui.css, prefix default `bmpui` from
  _variables.scss), Kaltura PlayKit rides `.playkit-container`
  (playkit-js's `_createPlayerContainer` stamps it and the README mount
  contract appends `player.getView()` — that same div — into the page's
  target; the video carries `.playkit-engine` ON itself, the 0-hop law
  keeps it off), and NPlayer rides `.nplayer` (`player.ts`:
  `this.el = $('.nplayer', …)` with the video appended directly into it;
  the media's plain `.video` class is not vendor-namespaced and stays
  off). Three more candidates verified and DECLINED: dash.js carries no
  container vocabulary at all — the auto-embed attribute
  `[data-dashjs-player]` rides the video element itself (the `create()`
  requires `nodeName === VIDEO`, the 0-hop law) and the one
  "dashjs-player" hit in the dist is the `_dashjs_player` JS expando, not
  a DOM anchor; hls.js carries zero DOM vocabulary (no className/
  classList writes anywhere in the min dist); Pillarbox is
  Video.js-based (`<video-js class="pillarbox-js">`, `.video-js` ×293 +
  `vjs-*` throughout its CSS) and is covered by the existing Video.js
  record — the THEOplayer verdict shape. One deliberate exception stands, closed: Laravel
  Video Embed's anchors are Inertia's `data-page` vocabulary, not
  the package's own (every Laravel embed package renders iframes), so the
  record matches any Inertia app with a bare video — it was added for a
  real-target site with a named fullscreen fix. The record-and-weigh-later
  path rode the problem-site diagnostics pass that served the
  reverted fs-ui plan; with that pass closed (not master work — it died with
  its branch), retire-vs-narrow has no standing re-open: the exception is
  deliberate, and re-opening it needs a new named site with real markup
  facts. The registry is
  exported as `SDK_REGISTRY` so the check's registry-coverage case proves
  every record against a real anchor-satisfying stub per record.

  **Registry-coverage batch 3 (Nov 12 2026, user direction "suggest batch"
  → "Registry batch 3"; src — detection.js + sdk case; two records added,
  four verified declines; the tie law's first cross-record split).** The
  batch-2 verification method over the embed ring. **OvenPlayer added**
  (OvenMediaLabs dist bundle): the ViewTemplate renders the player root
  into the caller's container — `<div class="ovenplayer op-wrapper"
  tabindex="-1">` — and inside it `<div class="op-player op-clear">` around
  the media; `.ovenplayer` is unambiguous vendor vocabulary (OpenPlayerJS
  ships no such class), and the second arm `.op-player.op-clear` exists
  because the inner root ALSO matches OpenPlayerJS's `.op-player` anchor —
  the first cross-record collision in the registry, resolved by the tie
  law: the record is placed BEFORE OpenPlayerJS, whose wrapper is
  `className="op-player op-player__keyboard--inactive"` (2.14.12 dist;
  `op-clear` appears nowhere in its dist, so the compound can never
  misattribute an OpenPlayerJS page — the ovenplayer-tie sdk row proves
  the split live: the vendor-shaped stub resolves OvenPlayer at the
  `.op-player` element, not OpenPlayerJS). **AblePlayer added** (ableplayer
  v5.0.0 `injectPlayerCode`, vendor inline comment naming the layers):
  video → `.able-media-container` (the player box that also carries
  captions/controls; leads as the fewest-hops tight home) → `.able` →
  `.able-wrapper` (outer fallback arm); `.able` itself is deliberately NOT
  an anchor — a single unprefixed English word is not SDK-namespaced
  vocabulary. Four candidates verified and DECLINED: **Amazon IVS Player**
  is headless — the standard path is
  `attachHTMLVideoElement(theIntegratorOwnVideo)`, and the only
  vendor-owned DOM (the gpu-feature `surfaceContainer` div and the
  `ivs-player-canvas-surface` canvas) is classless or an optional overlay;
  no vendor-namespaced container ever enters the page DOM (v1.58.0 dist) —
  a record would need the generic fallback the tree refuses. **Brightcove
  Player** is Video.js-based at every release: video.js itself stamps the
  `video-js` class onto the `<video-js>` element in the custom-element
  path (`De(i,"video-js")||Pe(i,"video-js")` in the Player constructor,
  v8.23.4 bundle), so the existing Video.js record covers the standard
  embed (the THEOplayer verdict shape). **TCPlayer (Tencent)** is
  Video.js-based — the dist CSS is the video.js `.video-js` sheet and the
  bundle carries the `video-js` vocabulary (tcplayer.js 5.3.4, Brightcove
  copyright + `vjsstandard` lint). **Bunny Stream Player** is an iframe
  player — the host page carries no video DOM at all
  (`player.mediadelivery.net` iframe per the docs receipt), and the
  in-frame player is closed-source with no verifiable anchor vocabulary,
  the no-generic-fallback law leaving it alone. Registry is now 22
  records; sdk case rows 260 → 263. Two export faces, one engine:
  `resolveAdoptionHome` is the kernel's wrap face (one `AdoptionHome` per
  adoption attempt), `findSdk` the boot probe's descriptor face — the
  cached matcher answer with no record wrap, because the probe's #consider
  runs per surfacing event and its repeat path must stay allocation-free
  (the descriptor cache's own contract); the ONE `AdoptionHome` is built at
  the probe's finish, where the adoption decision lands.
- **discovery.js** — presence machinery: min-size thresholds (100×60),
  on-screen/layout deferral gates (`PresenceGate`, per-instance
  MutationObserver check), the media feed (`DiscoveryTap`: lazy escalation —
  cheap tap first, full listeners only for rendered candidates), the
  identity-aware boot sentinel — the probe asks detection's descriptor face
  TOGETHER with presence at every consider and fires the kernel boot with
  the ONE frozen `AdoptionHome` (identity re-asked at the finish so deferred
  fires hand a fresh answer; a page whose videos carry no SDK anchor never
  boots the kernel at all), and ONE presence ask per consider — the
  painted-box fact answers both the size gate and the escalate branch
  (`boxAtLeast` is the size-only compare; the old shape ran
  `checkVisibility` twice per consider on the hidden candidate's media-event
  repeat path), `RemovalWatch` (grace-per-disconnect observer, re-parent
  aware, and `moveBefore`-aware by derivation: state-preserving moves land
  as the same remove+add record shape, both primitive forms live on the 159
  floor, and the watch's decisions re-derive from live DOM state — no
  per-shape code exists).
- **kernel.js** — the orchestrator: `whenDomSettled` boot sequencing
  (`runSteps`), the one-main-video scope guard on adoption — the pick policy
  "first-qualifying wins": a candidate meeting SDK identity is refused while
  a shell is live or mid-boot (`#registry.occupied || #booting != null`), never
  pinning a presence gate on a refused video, and recovery is the
  registry-empty edge re-arming the full discovery tap — identity flows as
  ONE frozen `AdoptionHome` (`resolveAdoptionHome` resolves at adoption and
  at the re-wrap seam; the provider, `RemovalWatch`, and the
  container-equality compare all read the same record, whose container
  fact is read through the `sdk` descriptor after the alias getters
  retired) — the boot itself receives the probe's handed home
  (`init(home)` → `#adoptVideo(video, home, true)` skips the detection
  re-scan and both presence re-proofs, all proven in the same synchronous
  boot task; the destroy-readopt hand-off rides the same seam identity-only
  — `#onRewrap` passes its compare's resolution as the readopt's identity
  proof, while presence stays re-proved because a live re-home can move the
  box; the seed walk becomes recovery-only — `#armDiscoveryTap` runs at
  the registry-empty edge, and init-without-home keeps the discovery-first
  posture) — the `ShellSlot`
  (one shell per session; a displaced shell is **destroyed**, never
  orphaned; the adoption guard makes the displaced-destroy a backstop),
  `MenuCommands` (debug toggle + the two one-shot reset
  commands + the frame-state diagnostics dump, installed from script eval
  and resolving their shell host through the entry's kernel reference —
  works even kernel-less; menus
  are top-frame only, and `#armDebugWatch` rides the storage echo to
  propagate the debug flip into sibling frames mid-flight),
  `installFrameDiagnostics` + `dumpFrameState` — the one-tap field triage:
  the dump command writes `pf:diag`, the top realm answers by direct call
  (its own write is echo-filtered), and every script realm
  — another tab or another frame — answers through the echo with one
  `logger.warn` state line (warn rides the NOT-debug-gated belt on purpose;
  the dump must land on a stock install — that gate is the surface's
  premise: it exists because the fs-ui field loop burned ten console probes
  answering "which document holds the player's state"). Page-lifetime
  install like the frame bridge; per-realm record carries realm/domain,
  videos with per-video SDK identity + min-size + on-screen, the live
  shell's SDK name, the mid-boot latch, fullscreenElement, and the debug
  flag),
  pagehide teardown, pageshow recovery (the orphan reconcile; the freeze/
  resume arm retired — its reconcile duplicated the pageshow one, and the
  onset classes are covered by blur + `visibilitychange` hidden, so the
  retirement is a product decision that holds on Chromium too where the
  events exist), per-boot
  manage-ability downgrades, and the universal-container-identity seam on
  `RemovalWatch`'s re-parent branch: container identity is a shell-lifetime
  fact resolved by detection alone — a live re-home re-runs
  `findSdkForVideo` (the parent-stamped cache invalidates on exactly this
  parent change), and a DIFFERENT container destroys the boot-identity
  shell and re-adopts through the boot path (destroy-readopt; the
  equality shape and the unresolvable shape stand untouched). The boot
  hands itself its `RemovalWatch` and carries an explicit shell-less-exit
  release (`#abandonBoot`): a settle that resolves disconnected, and a
  mid-boot `shell.create` throw / `ready` reject, never touch the
  registry-empty edge (nothing registered), so without this the pre-boot
  pin refuses every later event for that video and the downgrade strands —
  the release stops the watch (onStop = pin release, exactly-once) and
  re-arms the full tap when the registry is empty; skipped under pagehide
  (the scope defers already stopped it).

### shell/ — the feature layer
- **shell.js** — composes the boot step list (realm → settle → DOM layers →
  HUD wiring → media session → sections → markers), stamps managed markers,
  owns destroy and re-anchor paths. The shell stores the frozen
  `AdoptionHome` the provider hands it and exposes `video`/`container`/`sdk`
  as read-only aliases of the same record (identity is a shell-lifetime
  fact; the container alias reads through the record's `sdk` descriptor
  since the record's alias getters retired). The panel-section destroy loop rides ONE uniform bare `catch` (the
  release-tail class): a section destroy that throws must not strand the
  inputs/panel/toast/DOM teardown steps behind it — they are the shell's
  only unregister on that path, so the broken member dies contained and the
  tail gets everything below it done (a future member without an honest
  destroy surfaces as leftover DOM in the rows, not as a leak). Destroy
  releases an active fill right after the scope flip (`#view.exitFill(false)`): the
  reachable mid-fill destroy is the destroy-readopt seam, and a video left
  riding its inline fill transform + claimed object-fit would carry them
  into the re-adoption — the fresh shell's ViewershipTransform boots
  `#fillActive=false`/`#priorObjectFit=""` and never sees the hostage.

  **Sweep #8 record (shell lifecycle A→Z, audit-clean).** The module read
  front-to-back with every seam reconciled against the wider records:
  the boot contract is two-phase (`#mountDom` → one `yield_` → the eager
  component set + lazy `PANEL_SECTIONS` builder → the watcher `runSteps`
  with the managed-marker stamp as its tail), and `#mountDom`'s three
  deferrals (host disposal, `SHELL_MARKER` on the host, the static→relative
  position fix) all ride the shell's `DOMManager` — the fourth, the parasite
  watchdog's cleanup defer, retired with the shell-mount adoption (the
  host's one `dispose()` verb latches the lifecycle dead before the removal,
  merging the removal and the watch teardown into a single defer).
  The teardown ownership matrix is the record's real deliverable — five
  components, five disjoint release stories, each pinned to exactly one
  root: `resume`/`subtitles`/`filters` own their `destroy()` verbs and are
  nulled in build order; `MediaSession` listeners ride the `claimMediaSession`
  `signal`; the input machinery (forge engine + `attachInputActions` +
  `ViewershipTransform`'s fullscreen/resize/loadedmetadata arms, whose
  `attach(signal)` is handed the forge's signal at the `attachInputActions`
  call site) dies at `#inputs.destroy()`; `ReferenceBox` tears down from
  the kernel scope abort alone (its RO disconnect rides the abort
  listener, orientation/scroll/capture-scroll ride `{ signal }` options)
  and needs no explicit destroy; and the `DOMManager` is the eleven-root
  census's second shell-side `new Scope(` — a separate machine disposed
  by its own `destroy()` verb at the destroy tail, after the `#scope`
  flip, with no cross-cascade between the two roots (the never-disposed
  `#dom`-without-`#scope` shape cannot happen: `shell.destroy` is the
  only caller and runs both). The re-entrant destroy guard rides
  `#scope.disposed` returning early; mid-boot destroys are legal (every
  post-`#mountDom` field guards `?.`, the sections array is empty by
  construction). Idle-state facts recorded for the next reader:
  `#home` stays intentionally (identity is a shell-lifetime fact),
  `#view` is not nulled because `exitFill(false)` restores every byte
  it can mutate (transform + claimed object-fit) and it holds no
  listeners of its own (they die with the forge signal). One subtlety
  kept deliberately rather than "fixed": a section destroy that throws
  mid-loop abandons its later siblings before the array clears — the
  documented belt premise, not a bug to repair.
- **media.js** — the media plane A→Z's single-writer population: every
  HTMLMediaElement property write in the tree (7) lives in this file — three
  clamped `currentTime` writes (stop/seekTo/latched-scrub), clamped volume,
  muted flip, and two playbackRate writes whose release (`endBoost`) is
  deliberately UNGATED so a mid-hold source swap cannot strand a boosted
  rate; the reads outside are shell aliases and resume/cue consumers, and
  both play call sites own their failure the same way: forge's bare tap and
  media.play() log a real rejection at debug instead of rethrowing (measured
  Chromium 158: no caller owns a promise surface for either - the gesture and
  OS-media verbs fire and forget - and a terminal media failure already has
  its owner in the shell's `error`-event watcher; the gate-reachable
  rejection classes are exactly the two benign ones). Readiness is two
  gates: `#isReady()` (readyState ≥ HAVE_METADATA) for everything
  timeline-independent, and `#canSeekNow()`, which additionally recognizes
  the MSE window (duration set, readyState still 0) where the spec's
  default-playback-start parking makes a restore issued there real. Benign
  media policy errors classify as exactly AbortError/NotAllowedError
  (load interruptions, autoplay policy). The MediaSession bridge pushes a
  1s-epsilon-deduped position state (~1 IPC/s steady vs 4; state changes
  bypass the quantum immediately) and clears ONLY its six registered
  actions on teardown (prev/next stay the page's); the two metadata
  witness observers (documentElement subtree for the title, `poster`
  attribute for artwork) ride the HOST page's mutation axis for their
  fingerprint compare — that page's userscript tax (2 getter reads + 1
  template per mutation batch), the tree's one per-host-mutation cost
  surface, with the candidates (title-node-only observer, part-compare
  without the concat) parked unless a site surfaces real cost. `URL.parse`
  as the null-guarded poster parse; `HTMLMediaElement.fastSeek` is a
  Gecko-only surface (absent on Chromium 158, probed), so the seekto
  handler's `fastSeek: true` hint rides the one clamped precise write; PiP
  keeps the
  `pictureInPictureEnabled` runtime policy read (enterprise/embed can
  disable) while the method-presence checks that died floor-dead (70) stay
  dead. — `MediaControls` (play/pause/seek/scrub-latch/volume/rate/
  boost/PiP/stop), `MediaSessionOwner` claim/lifecycle — the bridge carries a
  plain disposal boolean, not a Scope root: every listener it owns rides the
  claim's caller signal and the had-scope held no signal consumers and no
  disposers (the roots census's one retirement, 12→11). The wake-lock and
  fullscreen orientation-lock companions retired by user direction: both
  engines already keep the screen awake during media playback and handle
  fullscreen orientation on their own, so the pair added no watched
  behavior on either floor (the ReferenceBox orientation-change
  listener in dom.js stays - it is the fill-rect's geometry feed, not the
  lock).
- **resume.js** — the resume tracker: store warm → context resolve → entry
  match/create → restore → progress drive. One adoption per tracker
  lifetime — a same-document route change is out of scope (see the page.js
  bullet), so there is no route-follow/`#adopting` machinery. The restore
  pipeline is lean by construction: context and store warm run eagerly in
  the constructor (parallel to shell construction + paint), the duration
  wait is event-driven and owns the duration proof — `#adoptEntry` follows
  it synchronously and consumes the fact, not re-proves it. Save cadence
  = 10s checkpoint span; flushes on `seeked`, on pause, on visibility loss,
  on pagehide (persisted leg; the freeze leg retired — blur +
  `visibilitychange` hidden already cover the swallow onsets, and pagehide
  is the belt's one suspension surface even where `freeze` exists);
  `RESUME_MIN_POSITION` (5s) floor; bounds cutoff; the entry
  carries per-viewing extras (`subOffset`, `subsUrl`); cross-tab merges
  arrive through `watchStorageKey` and require the tracker's `#loaded`
  latch (`#adoptExternal`, which announces so grain consumers re-resolve).
  The merge adopts REMOVALS too — a foreign doc omitting a known entry is a
  deletion made elsewhere, adopted under doc-side LWW (entry revision older
  than the foreign doc's stamp) so a background tab's next checkpoint
  cannot resurrect a panel-deleted entry; the "Start over" toast action
  writes its reset through the store (an explicit boundary outranks the
  drift epsilon, like the completion state does). The never-written
  `pending` entry field (entrance-only across the whole repo history) is
  retired with its load-time sweep — the one wall-clock read that went with
  it is the Date.now census 10→9. The resume-plane A→Z sweep read the
  module end to end and verified the whole seam ring against the shared
  planes — no src gap: the store's persistence shape (fixed-whitelist
  entry projection blocks field injection and prototype traversal since
  `__proto__`/`constructor` are outside RESUME_ENTRY_FIELDS; foreign and
  future writers adopted with a restamp, malformed entries dropped with a
  count-warn, the echo attestation never minted on a load), the merge's
  exact invalidation contract (in-place LWW updates touch only `updatedAt`,
  so `#byId`/`#byPath` stay exact and only the sorted snapshot drops; the
  doc-side removal adoption keeps the entry when it is exactly-recent -
  under `<=`, deliberate), the strict four-field echo fast path
  (docUpdated + version + count + maxEntry stamp; any foreign writer bumps
  one), the checkpoint mathematics (span = clamp(duration·0.01, 10, 60)s,
  completion 0.95 outranks the 3s epsilon on the terminal state, the
  store's no-op guards churn-skip repeats), the id-trust rule (an
  `hashEntry` id matches only when `domainsMatch` agrees, so legacy
  domain-less ids and true collisions fall through to the fuzz-scored
  path-bucket match), and the two classified subtleties the sweep cleared
  rather than fixed: destroy's `currentTime ?? NaN` fallback is
  unreachable (`#shell` is never nulled) and even a fired NaN write would
  be Number.isFinite-guarded at every consumer, and the `#persist`
  embedded foreign-merge window (an echo-miss race) rewrites the disk
  with the converged set immediately after, without a structural notify —
  the remote-write path proper announces, so History staleness is bounded
  to a same-instant race whose writer is the writer tab itself.
- **filter.js** — `FilterSession` (eager state machine: values, apply,
  trailing persist, the menu reset gesture) + `VideoFilter` (the lazy panel
  section over it). The filter lives on the video from first play — a
  stored preset needs no panel open — and reset works with none.
- **inputs/forge.js** — the pointer/keyboard gesture engine: the stream
  router (passive press/move streams under the prevent-scope rule — a plain
  tap's whole native sequence passes unclaimed, no press-time cancel
  anywhere; the SDK-control exemption lattice — the tag/role shape list
  plus the affordance-cursor clause (pointer/grab on a small box outside
  the gesture-surface family) — sorts SDK surfaces out of gesture ownership
  so their streams stay theirs; the touchmove belt, the wheel pinch
  listener, and the post-gesture activation suppressors are the only
  cancel-default listeners), pointer tracking, the session
  latch feeding the shared `fs` gate, and click/dblclick suppression, over
  per-story recognizer
  machines: `ScrubStroke` (pointer move-stream scrub with coalesced samples,
  the exp-smoothed velocity filter, and the bounded predicted-events wash;
  the move stream is pointermove+coalesced alone — `pointerrawupdate` is
  live on the floor but fires 1:1 with pointermove over real driver
  strokes (probed) and is non-cancelable, so a second stream buys no
  samples and the committed seek stays rAF-bound),
  `SwipeStroke` (the translate-drag transform writes and their eased
  restore), `TapWindow` (the dbltap window: observation only, no seed and
  no replay — by the prevent-scope rule there is nothing held back to hand
  back), `PressHold` — the ONE press-hold qualifier (timer + latch + pooled
  hold/release dispatch) both trigger shapes ride — and `KeyHoldSession`
  (the INPUT_ACTIONS session keys — today the hold-speed row's Space:
  hold-to-speed + bare-tap toggle, settle-on-next-press hygiene for a
  swallowed keyup; the KeyHoldSession copy it replaced was the keyboard
  spelling of a story the engine's pointer press owned inline, with the
  same null-check timer-clear body spelled twice — the channel-shape facts
  are constructor options (`method`; `zone` as a string for keys or a `()
  =>` live reader for the pointer shape) and the per-press facts are
  `arm()` parameters (`gate`, and the pointer's `onArm` claim effect, so
  the claim is a parameter, not a second class)). Gesture detail carries
  `dx` and the mirrored `dy` as
  engine geometry (the detail payload shape is source-table fixed); pinch
  and trackpad-pinch handshake stay engine-core; hold/scrub timers ride
  the shared scheduler. Keyboard arbitration filters its candidates by
  engine liveness (`#isActive`: `readyState > 0 && !ended` — an ended
  engine must not steal keys from a live one), deliberate for the
  multi-engine case, but answers **vacancy outright**: when no engine
  holds a playable video (`candidates === 0` — every live video ended or
  not yet loaded), playback arbitration is vacuous and the method returns
  true, so the page-level chrome keys (panel/history/settings) still work
  after the credits roll — exactly when the keyboard has nothing else to
  do; one shell per realm-document (the scope law) makes vacancy
  single-engine, so no cross-engine routing question survives. The
  gestures case proves the shape: seek to duration marks `ended` on the
  paused fixture video, the real driver KeyS still opens the panel, and
  the row restores (seek-back + panel close) before the hold-speed rows.
- **inputs/actions.js** — the action layer: the unified `INPUT_ACTIONS`
  table (one row per user-facing function, each gathering every trigger
  under its `inputs` — pointer families and key codes, one-shot or
  hold-session; the hold-speed row defines 2x hold-to-speed ONCE, its
  pointer hold and Space hold both riding it) + `IntentGates`,
  and the per-story state machines `SkipStreak`, `ScrubSession` (the input/
  commit decoupling: moves accrue `#pendingDelta`, requestAnimationFrame —
  the compositor tick — commits one clamped seek per display refresh (the
  pump's clock probed against rVFC and declined: 30 pipelined paused-seek
  writes over 500ms landed as ONE `seeked` + ONE presentation callback while
  rAF held 60 commit ticks over the same window, rVFC idles outright on a
  paused video with no presented frames, and its playing cadence is content
  fps — 50 fires vs rAF's 241 across a 2s play window on a 120Hz display —
  so a presented-frame pump either quantizes to the decoder's display rate
  or strands at pause, while the UA coalesces burst seeks with zero dropped
  frames, making the rAF pump the efficient shape already), the
  readout shows the authored target, `end()` flushes the backlog; a dead
  zone with a residue accumulator keeps slow strokes alive while holding
  jitter nets to zero) — and the pump's idle arm measured and declined
  (a still hand keeps a 120Hz early-return tick whose self-time rounds to
  0 at the probe's resolution — the noise scale the pooled-dispatch verdict
  declined at higher frequency — so a dynamic disarm buys nothing), while
  the native guarantees the floor hands the pump for free are recorded
  (the rAF argument IS the frame clock — equal to document.timeline.currentTime
  to the digit, so a callback never buys a second clock read; cadence is
  pinned to the display's vsync with 8.34ms median interval and no drift;
  a hidden tab pauses rAF outright and resumes within 11ms of re-show), the hold bookkeeping (`#activeHolds` first-source-
  wins boost; any real pause mid-hold cancels through the release teardown —
  a paused video resuming must not carry a stale boost), and
  `ViewershipTransform` (the fill-mode cover scale composed as one
  `scale(s)` — pinch-to-fill's transform, released on pinch-in or fullscreen
  exit) — the one class allowed to write the video transform, exposed on
  the shell as `shell.view`.

  **Sweep #11 record (inputs plane A→Z, audit-clean).** Both modules read
  front-to-back — the pair's first dedicated series pass — and the seam
  ring reconciled against the wider records, no src gap:
  the pooled-detail rewrite discipline holds at every dispatch site
  (advance/hold/release/scrub-end/pinch/swipe/dbltap/key each rewrite every
  field its payload owns, the no-stale-carry contract stands intact), the
  pool boundary is exactly the allocation record's (events per engine via
  the per-instance `GestureChannel` — the in-flight-re-dispatch hazard is
  event-scoped; details module-level singles whose consumers never
  retain), and the two release-tail bare catches the error census named
  ARE the pointer-lift races (`#pointerOp`'s NotFoundError lift race, the
  lost-capture `hasPointerCapture` read — the farewell subtlety that a
  stale pre-subtlety docblock over `#handleLostCapture` duplicated; the
  stale block deleted, the surviving one carries the hasPointerCapture
  story). Newly pinned facts: the engine idempotently pairs its zone
  pointerup/pointercancel with window-level twins (both run the same
  handlers; the second dispatch no-ops on emptied tracking state); the
  `#gestureFsActive` session latch is dropped on every session-end path
  (up, cancel, lost-capture, destroy teardown, pinch re-entry,
  blur/hidden release); the hold bookkeeping's `#savedRate` ordering is
  proven safe (the second-source attempt returns BEFORE the rate
  capture, so a foreign release can never restore a rate it didn't
  save); `#cancelHoldOnPause`'s set-drain makes a trailing stray release
  a no-op, as the docstring claims; `attachInputActions` runs exactly
  once per shell (no re-attach duplication risk for
  `ViewershipTransform`'s video listeners, which the single call's
  signal owns); and `detail.timestamp` has exactly ONE consumer
  (ScrubSession's per-move clock, with its in-situ synthetic fallback).
  Recorded product fact: the swipe verb has TWO consumers, one per
  direction — the down direction exits fullscreen through ShellActions,
  and the UP direction toggles the panel (the section's `#wireEvents`
  consumes `GESTURE_EVENTS.swipe` detail.direction "up"); the engine's
  fs-gated swipe intent makes both fullscreen-only, as the README's
  gesture table now states. The IntentGates snapshot plan stays
  verified-as-recorded (bus re-sample + per-query fs revalidate; keys
  live-read per keystroke); the stacked TransformEase docblocks
  re-classified as prologue + class doc (both live, left).
- **subtitles/** — `forgevtt.js` = the parse engine (~.srt→WEBVTT normalizing)
  whose async variant IS the ingest arm — a 50ms block budget hands the
  thread back through scheduler.yield, so even a multi-megabyte track drains
  without stalling playback or paint (the dedicated-Worker offloader retired
  with the subtitles A→Z batch: its 512KiB floor gate fired virtually never
  — real .srt/.vtt files are tens of KB and offsets/memo reparse nothing —
  its one real-floor row could not produce a spawn in the shipped bundle,
  and the in-band fallback rendered byte-identical cues; the native `<track>`
  parse stays ledger-rejected on ingest ownership, so the cooperative arm
  is the whole decision space). The timing-line recognizer is the manual
  charCode scanner — the Chromium ingest re-price (Dec 5 2026) restored it
  over the T2 regex twin on V8 evidence (4.94/6.97/2.49/8.68ms against the
  twin's 6.80/8.68/3.06/10.62 on the dense/real/prose/VTT corpora, exact
  cue-output parity plus a hostile column), opening with the `indexOf`
  pre-guard as the intake admission gate and walking separators and digit
  runs once through `digitsToInt` accumulation — no per-field closure, no
  capture array. The cue-index gate is the same shape (`isCueIndexLine`
  over the exact `\s` code-point set, so an SRT index line never builds a
  regex match), and `parseCueBlock` finds its timing line by scanning the
  block in place instead of splitting it into a line array. Normalization
  is the converters' contract: `parseSubtitlesAsync` consumes
  already-normalized text (a second `normalizeText` there was a same-task
  re-proof of what `srtToVtt`/`ensureVttHeader` just established; dropping
  it measured ~10% of a parse), and the dead sync `parseSubtitles` face
  retired with the same batch — the cooperative async arm is the one live
  path; `subtitles.js` — the main-thread surface:
  eager `SubtitleSession`
  (ForgeTrack renderer 8 concurrent cue slots, cue scheduling is OURS — no
  native TextTrack anywhere on the path: the file never enters the video's
  track list, so a host can never list/restyle/mode-flip our captions;
  the presented-frame rVFC crank (re-adopted by the clocks direction —
  samples the callback's `mediaTime`, the painted frame's own timeline
  position, so the active set is answered by what the eye sees; a paused
  seek carries its own `seeked` rider, and the cross-source gap rides the
  presentation-lag epsilon), a sorted-start walk with an amortized dead
  floor, the
  W3C relation `start <= t < end`; slot entry/exit rides the hidden flip in
  the HUD sheet itself — `@starting-style` +
  `display allow-discrete` over `&[hidden]`, transitioning ONLY the motion
  lane (opacity/translate — centering lives in `translate` so `transform`
  stays free), never the anchor lane, so posture corrections land instantly;
  picture-anchored cue
  placement — percent cue fields resolve against the displayed video
  picture derived from the ReferenceBox rect + the element's own
  box/intrinsic/object-fit re-derived per render, slots laid in the
  env-inset layer space; unreadable geometry and zero-area clips fall back
  to the old layer-relative resolution — re-anchoring rides the ReferenceBox
  change tick, video-relative marks ride the renderer's own signal-scoped
  RO + the media `resize` event; drag-drop/URL ingest with
  per-entry restore, parsing memoized, the `SubtitleSyncState`,
  `SubtitleStyleState` (all five values boot-apply at bind; the former
  partial font/stroke boot left a stored custom size/color/shadow unapplied
  until the section built), and `SubtitlePlacementState` grain singletons —
  one owner per grain, no mirror fields between session and section) + lazy
  `SubtitlesSection` (panel UI).
- **chrome/** — `config.js` (state: `SETTINGS_SCHEMA`, `getSetting`,
  `onSettingsChanged`, `SETTING_KEYS`, cross-tab live-reload cache;
  `SETTING_KEYS` is the ONE key-vocabulary table — the four machine-read
  root handles plus the `subtitles` group the subtitle state machines ride
  through raw-config handles, and the key-census sweep proved the handle
  discipline: every `getSetting`/`setSetting` site passes a table handle
  (`SETTING_KEYS.*`, `definition.key` from the schema,
  `GESTURES.*.setting`/`SETTING_KEYS.hotkeys` in INPUT_ACTIONS) — with one
  live exception, the Chromium-only haptics gate: its schema row spells
  `"gestures.haptics"` literally (as every schema row spells its own key at
  its definition) and `haptics.js` reads that same literal through
  `getSetting("gestures.haptics")`, the tree's one raw-string consumer read,
  a known deviation the haptics hygiene pass tightens to a `SETTING_KEYS`
  handle. The other dotted families of the configs doc each keep
  exactly one spell site derived from their own source table (the real
  source-table-law claim; this rewords the formerly over-broad "no second
  table spells a dotted key"): `settings.<row>`
  via the schema + `SETTINGS_PREFIX` in config.js, `gestures.<id>`
  formula-derived contract-side (`gestures.${id}` like the event names),
  `filter.<channel>` via the filter defs + `CONFIG_PREFIX` in filter.js;
  the only hand-spelled literals are entry's `meta.firstRun` plus the
  two legacy names (`pf:first-run`, `firstRun`) its boot absorbs and
  sweeps once — all three spelled in exactly that migration line),
  `panel.js` (the `Panel` builder + settings/history section renderers;
  open/close is a plain synchronous class flip — the sheet carries the
  directional motion itself (styles.css): the closed base rule is the exit
  pose on the plain ease-out, `.pf-open` is the enter spec on the bounce
  curve, and `@starting-style` supplies the from-below start, so the two
  directions differ in duration AND curve, endpoint pose identical, ink
  untouched (the redesign-verdict ledger's directional motion shipped first
  as view-transition types, then was re-expressed here: a probe on Chromium
  158 measured `startViewTransition` capturing LIGHT DOM only, so the
  shadow-root panel never produced a `::view-transition` group and the
  type-keyed rules painted nothing — the class flip is the whole motion
  surface). The flip is synchronous, so the open-restore
  and containment focus fallback share one `#focusFallback()`;
  the product sections return their instances into the shell's
  section-handle table — the `PANEL_SECTIONS` entries are the build *and*
  teardown source of truth, so attempt-rollback and shell destroy call
  `section.destroy?.()` on real handles, and the history subscription rides
  the shell scope's signal into the resume store's Fan),
  `ui.js` (`el`/`button` construction, the SVG icon factory), `mount.js`
  (`ShellStyle` sheet lifecycle: adopt-once, monotonic
  `@resource` upgrade; viewport-fit-cover; the shell host is a custom
  element — `PfShellHost`, lazily built and defined under the
  `pf-shell-host` tag ladder — whose own attachment lifecycle is the
  eviction defense; the old watchdog is retired; named for its primary
  verb `mountShell` — the file was `inject.js` before the shell-mount
  adoption), `toast.js` (`ToastManager`,
  pooled custom element), `haptics.js` (the Android Vibration API gate: one
  `gestureHaptic(latch)` entry the action layer fires at its committed
  gesture latches, with a per-latch pulse table, the `gestures.haptics`
  setting plus the `prefers-reduced-motion: reduce` posture as gates, and
  `navigator.vibrate` presence-gated so desktop/fine-pointer realms are a
  no-op), **styles.css** (the HUD — §6; the sheet holds no layout state —
  compact layout and the panel scale are both fully automatic in the style
  pipeline, the stage container query lighting the compact bus and the scale
  ladder, §6/§4; the section labels carry the `text-box-trim` cap rule).

  **Sweep #9 record (chrome/ A→Z, audit-clean).** The three small modules
  read front-to-back with no src gap:
  `ui.js` — the construction helpers are the measured-allocation shapes
  the allocation sweep pinned (`el`'s for-in + hasOwn over the attr map,
  the ~78→~20 ns/op finding; `button`'s one-mutated attrs object with
  forwarded rest keys, so the `data-action` contract never silently
  drops); the icon plane is the two-table vocabulary (`ICONS` +
  `ALIASES`, `canonicalName` hasOwn-gated) feeding the document-keyed
  WeakMap template cache with cloneNode derivation — the string path
  (toast markup) and the element path (panel buttons) hit the same
  cache; `DOMParser`-not-innerHTML is the strict-CSP/Trusted-Types belt
  (one of the census's bare catches) with
  `importNode` keeping the parsed node in the requesting realm;
  `flashElement` is the WAAPI restart grammar (cancel finished
  background animations + scan running ones for `backgroundColor`, the
  null-effect half kept spec-nullable; `!el` the only guard; FLASH
  constants from core, no re-spelled durations).
  `toast.js` — singleton `DomPool(initial: 1)`; `acquire` is consumed at
  construction and never released (the held-side contract the pool's
  destroy comment names); pointer-events follow the stylesheet's
  hidden/interactive state so no inline writes go stale across reuse;
  the repeated-show skip is the 4-field render fingerprint (irrelevant
  churn is the ~100ms scrub-hint tick); auto-hide rides the scheduler's
  `delay` (feature-timer class) with the WCAG 2.2.1 hover/focus hold
  carried uniformly on (this is behavior, not an a11y branch — the
  pause machinery runs on every realm); destroy cancels the pending
  delay and latches `#paused` before `#pool.destroy()` (available-side
  only — the held pill rides the hud-removal defer in shell.js); the
  four pointer/focus listeners are element-owned and die with the layer
  at natural GC.
  `mount.js` — `ShellStyle` is the one-object sheet story (adopt-once,
  the strictly-monotonic `@resource` upgrade with its parity guard and
  last-good-keep on a bad `replaceSync` — the log-then-continue class
  the error-path census pins; `settled()` never rejects); the container
  pockets ride a real `<style>` element because `@container` size rules
  do not evaluate inside `adoptedStyleSheets` in either harness engine
  (gate-probed), restating the sheet's old tie order as source order
  (density → landscape adjustment → compact reader LAST);
  `watchShellHost` retired with the shell-mount adoption (Nov 2026) — the
  container childList MO + the shared-feed detach leg it carried are now the
  host element's own custom-element lifecycle: every connectivity
  transition of the host delivers a callback (floor-probed on 160,
  `check/.tmp/shell-mount-probe.mjs` — eviction, container detach/reattach,
  connected re-home and `moveBefore` moves all deliver d/c around the move),
  so the steady state carries ZERO observers; the one lifecycle-invisible
  shape — eviction while the container itself is detached, which the
  container's re-insertion cannot recover — arms a container childList
  observer for exactly that detached window, whose immediate re-append into
  the detached container lets the container's own re-insertion announce
  recovery through `connectedCallback`. No timers, no surrender — the same
  indefinite-fight posture the hand-rolled watchdog carried, one native
  machine instead of observation machinery around one;
  `ensureViewportFitCover` is idempotent, and *forcing* cover over an
  embed's own fit keyword is the point, not an overreach.
  One classified surface (kept, not fixed): `pf-toast` is never
  registered in any `customElements` registry — it is a valid
  unregistered tagname styled by tag selector — and it is created in
  the PAGE document (`hudLayer.ownerDocument`), so a page that
  pre-registered the `pf-toast` name could upgrade it. The reach is
  toast behavior only, by a page that already owns every other byte of
  the document; the shadow-host isolation story does not require
  creating the element in a different realm, so no new registry or
  realm-juggling was added for the theoretical shape.

## 4. The OOP development path (A→Z chronicle)

The tree was rebuilt by a sequence of review-and-unification passes. Each pass
had one rule: prove the current shape wrong first, then move code, then prove
behavior unchanged by gates. This is the reason for every convention in §5.

**HUD design era.** The redesign started from an Apple Liquid-Glass
applicability audit, landed the still-current rules (§6), then retired the
accessibility honors it discovered: the HUD now renders and animates uniformly
(no cpu-tier detection, no reduced-transparency/motion/contrast branches — the
collapse machinery went to `--pf-surface`-style flat tints and then away). The
one surviving `prefers-reduced-motion` read is behavioral, not visual: the
Chromium-only `haptics.js` silences vibration under `reduce`, carrying the same
a11y posture in the haptic lane the CSS motion honors in the paint lane.

**Vocabulary unification.** Key vocabularies collapsed onto single sources:
one gesture registry; `BRIDGE_MSG_PREFIX` for all bridge message types;
`DEBUG_HASH_TAG`; `SETTING_KEYS`; `KEYS` imported by consumers instead of
retabled. All derived strings were asserted byte-identical to the hand-spelled
ones.

**Architecture steps.** Boot/teardown sequences became declarative lists
(`runSteps`), the two observer gates collapsed onto one `PresenceGate`
engine, the discovery taps onto one `DiscoveryTap` with `escalate()`.

**Layer reviews, three rounds.** Kernel first ("one detection cache, one
provider check, one seeding walk"), then shared ("one registry owner, one
response gate, one close path"), then shell ("one session-end path"):
each round found the duplicated ownership in a layer and owned it.

**Module consolidations (whole-tree, several rounds).** The tree went from
45 modules to the current 24 with these absorbed/merged shapes, always by
_subtype or data shape_, never by feature-share:
- Wiring/lifecycle-only files absorbed into their single consumer (`guard`,
  `lifecycle`, `time`, `viewport`, `probe`, `menus`). Haptics is NOT in this
  list: the Firefox era absorbed it (Gecko owns vibration), but the Chromium
  port brought `haptics.js` back as a live 50-line module — one of the 24.
- Data-shape splits keep honest names: `sdk.js` split into `detection.js`
  (identity engine, import-free) + `discovery.js` (presence machinery);
  `context.js` split `domains.js` primitives later folded into `page.js`.
- Layer unifications: shared 20→5 planes, kernel 5→4, chrome 8→5,
  subtitles 5→3, each keeping exactly the build-boundary files separate.

**Closure-machines → classes (the OOP turn).** Every stateful factory whose
state was split between module-level `let`s and closure variables became one
class owning its story, with public factory names kept stable so consumer
churn was import-paths only:
`ContextPipe`, `DebugRuntime`, `FullscreenProvisioner`,
`PresenceGate`, `DiscoveryTap`, `RemovalWatch`, `ShellSlot` (state kept as a
class because its displacement/`onEmpty` contract is unit-pinned),
`ShellStyle`, `HoldRepeater`, `MediaControls`,
`MediaSessionOwner`, `TransformEase`, `ForgeRegistry`/`GestureChannel`,
`ConfigStore`, `VideoProbe`, `DomSettleWatch`, `MenuCommands`, plus the
DomWatch/FsGate/Settings/SdkMatcher/panel-section family and — in the input
pass — `IntentGates` + `ShellActions`.
Rule applied everywhere: a class may own mutations; a consumer that just
calls a function must NOT be forced to spell `new` (plain-function wrappers
stay for those seams).

**Single-backend contract.** Production ships exactly one platform-native
implementation per platform capability; the jsdom check harness owns all
emulation (see `check/lib/node-realm.mjs`). The method: census every
dual-arm/dual-check probe in the tree; keep the arm whose semantics are real
(and pin it with a test), delete the harness-only arm, and make jsdom win by
having genuine matching semantics elsewhere. What stayed vs died:
- Stayed: grant guards in store.js (manager policy, not platform), and
  the down-ownership checks (deliberate, each pinned by a test). The signal
  plane ships one arm: every deadline and
  composition rides native `AbortSignal.timeout`/`AbortSignal.any`
  unconditionally (the manual-deadline arm this record once kept died with
  the harness-only consumers).
- **Zero-timer pipeline (closed by census).** The architecture carries
  zero poll-style timers — `setTimeout`/`setInterval` never appears in src;
  the cadence that was once a wall clock (resume checkpoints every 10s)
  rides the native `timeupdate` broadcast + `currentTime` (the element's own
  media clock, ~4Hz while advancing, idle while paused/stalled; the rVFC
  presented-frame crank retired with user direction), and the bridge's
  retry ladder died into the `pf:ready`
  announcement (event-driven, last commits). Every timer that remains is
  one of three deliberate classes: a **coalescer** — the `DomSettleWait`
  trailing quiet period re-armed per mutation (no native "settled" event
  exists), removal-grace one-shot deferrals, and the three persist
  debounces that batch trailing writes under stepper drags; a **deadline**
  over witness absence — bridge watchdogs (bridgeless embed settles null),
  and the hidden-tab flush cap with its
  `visibilitychange` resume; or a **feature timer** whose semantics the
  product defines as temporal — hold-to-speed, press qualifying, toast
  auto-hide, the first-run hint cap. All ride the shared scheduler
  (`postTask`/`delay`/`debounce`, abort-scoped). A future timer needs to
  name one of these three classes, not merely be a `delay`.
- Died: the `postTask` façade's whole setTimeout arm, `yield_`'s
  scheduler→rAF→noop ladder, `onNavigate`'s popstate/hashchange backend that
  could never see a pushState-only change, `MessageChannel`/MutationObserver/
  `isInputPending`/`vibrate`/window-resize double-typeof checks, and all
  manual `Date.now()` deadline math behind watchdogs. The gate family's
  fallback arms joined them (the jsdom host that swapped `MutationObserver`
  and the "harness deletes the globals" exercising both died): the
  ResizeObserver/IntersectionObserver null-observer stand-ins with their
  `fallbackWatch` synchronous-rect/inert-gate arms, the per-instance
  `#pruneSupported` read, and `checkVisibility`'s API-less permissive arm
  (floor: 79/51/105 all below 156). The element-level capability arms
  followed (`requestVideoFrameCallback`/`cancelVideoFrameCallback` 83,
  `getCoalescedEvents`/`getPredictedEvents` 58/92, `getAnimations` 84,
  `requestPictureInPicture` 70, `setPositionState`'s optional-chain field 73
  — "jsdom elements honestly lack them / some host surfaces" died with the
  jsdom host), leaving the guard family to genuine refusals: PiP's
  `pictureInPictureEnabled` policy flag, the GM grant read,
  and null/parameter-shape guards
  like the stream router's non-element eventTarget check.

**Native allocation & subscription hygiene.** The 129-listener census
produced signal-scoped teardown everywhere (`{ signal }` options, native
aborts with no per-path removal loops), document-keyed WeakMaps for icon
templates, a lazily-armed `onDomMutations` prune that `unobserve()`s detached
observer targets natively, and direct iteration over pointer sweeps.

**Method consolidation.** Duplicated and dormant methods deleted across
layers (unused sections, clipboard passthroughs, twin gate builders), shared
paths promoted to formatters, destroy paths routed through the timer helpers.

**The check tool era (most recent).** The old `tests/`, `bench/`,
`platform/` suites were retired wholesale (`7d33d32`) in favor of the
`check/` tool (§7), whose browser gate replaced the entire behavioral test
surface with real-Chromium proofs; the glass measurement harness rides the
same retirement (its target state is recorded in §6 instead). The frames
round added per-frame injection (§7), and chromedriver robustness hardened
launch (§8).

**Redesign-verdict ledger (final; closed).** The redesign-class questions the
tool era left open are closed on evidence, in-repo. The canon that decided
them (user direction, batch 19): a platform surface earns adoption only when
it is BOTH native-backed AND universal across every topology the frame model
serves (top-frame big page, same-origin, cross-origin embed) — native but
context-scoped retires, the same test that killed the emulation arms in the
single-backend contract. Reopening any of these needs new user direction AND
new code-level evidence:
- **`<dialog>` panel migration — rejected on modal scope, not stack doctrine.**
  `showModal()`'s `::backdrop` is unconditionally document-modal: while the
  panel is open the entire frame document goes inert. That happens to match the
  iframe topology (embed document ≡ player region), but is fatal for the
  top-frame/same-origin big-page topology — the panel must stay
  *player-region* modal, where an outside press on the host page acts on the
  site AND closes the panel (the shell-local shield's whole point); a
  top-layer backdrop absorbs the press and hands the page to the dialog. No
  API scopes `::backdrop` to a region. The earlier recorded ground (toast
  3<4 repaint arithmetic) was incidental — the z tokens put panel(4) >
  toast(3), so a top-layer panel *matches* the doctrine instead of fighting
  it; the verdict stands on the weaker reason alone. Non-modal `show()` buys
  nothing (no top layer, no close-request wiring). The dismissal machinery is
  already native-honest: `CloseWatcher` is the close-request API on the floor,
  per-open arming costs a never-opened panel zero document budget, and the
  `pfEscArmed` revert-then-close lattice maps onto `cancel`.
- **Native `<track>` VTT parser migration — rejected on ingest ownership.**
  Subtitle ingest is `GM_xmlhttpRequest` (CORS bypass, `@connect *`); a native
  `<track src>` fetch rides only the media element's own fetch path and can
  bypass neither CORS nor the GM grant. The fallback (fetch text → blob-track)
  is async and media-lifecycle-timed, which strands boot-restore behind a
  fetch/parse round-trip; and the ingest owns its cue list outright (the
  sync-offset stepper rebuilds from the parsed list through `#applyBase`,
  never a reparse), which is the boundary a native track cannot cross —
  parsing costs were never the complaint the main-thread parser fixes.
- **Toast popover migration — rejected on top-layer push.** `popover` surfaces
  render in the top layer, so a toast could then paint above the open panel,
  inverting the documented z doctrine (`panel(4) > toast(3)`) the panel owns;
  staying in the HUD layer keeps the order the tokens express.
- **`visualViewport` retirement in favor of real-world reads — rejected on
  witness absence.** The vv mirror serves the portrait bottom sheet's two
  needs — staying above the on-screen keyboard and inside the collapsed-URL-bar
  visible area — and both are *out-of-layout occlusions*: no DOM element or
  laid-out box carries them, so the real-world reads the geometry plane
  unified (root client box, element rects, ReferenceBox) cannot witness them;
  vv IS the real reading for that datum. The only non-vv arm — merging
  `interactive-widget=resizes-content` into the host page's viewport meta
  (keyboard resizes the layout viewport, Chrome 108+) — redefaults the entire
  host page's keyboard layout and covers the keyboard alone (not the overlay
  toolbar, not pinch zoom). The mirror stays, hardened: coarse-pointer boot
  gate (the sheet block is the vars' only consumer and exists behind
  `(pointer: coarse)` — a desktop arms nothing) and a pinch-scale guard
  (readers emit the CSS-default neutrals `"100vh"`/`"0px"` while
  `vv.scale !== 1`, real values at scale 1).

**The allocation drift re-audit (Nov 2026, record-only; the sweep-series
close).** The pools-and-shared-scratch record from the allocations sweep
(`2369e3f`) re-derives over the tree as shipping now, driven by a fresh
comment-stripped ripgrep inventory (`check/.tmp/alloc-slim.mjs`,
uncommitted per sweep convention — ~310 slim hits over the seven true
allocator vocabularies: spread, map/split/slice array-builds,
map/set/controller constructors, event constructors, clone/JSON/site-walk
APIs, rest params; every hit carries line context for the axis
classification). The census-proven drift fact comes first: between the
allocation sweep and this audit exactly ONE commit touched src (`4f2ea18`,
the Page Lifecycle retirement) and it is pure subtraction — three listener
arms deleted, comment prose swapped, no new statement that can allocate.
So the hot axes were re-verified, not re-measured: forge's pooled per-name
gesture event + detail (module scratch, the per-engine scope still the
safety contract), media's `setPositionState` scratch, dom's pooled
mutation buffer + DomPool + ReferenceBox's one-read pooled box, and
toast's pooled pill all hold byte-true; the declined poolings (fresh
CustomEvent per emit for the re-entrancy rule, the per-render picture
derive, the sync-offset cue-list rebuild) stay declined and their hotpaths
tripwires — the only honest re-measuring surface — sit green in the gate
battery. The inventory's claims not already in the sweep record, audited:
(a) every `logger.log` site sits at boot/refuse/gesture-start boundaries —
zero on a per-event or per-render path — so the disabled-logger cost is
one rest-array per human gesture (the disabled-path doc's promise held
beyond its own wording; `log`'s rest param allocates before the gate, but
nothing hot ever calls it); (b) every `getBoundingClientRect`/
`getComputedStyle` read on the tree is claimed by an explicit rule —
ReferenceBox's one-read-per-invalidation, forge's press-arm/session-start,
the subtitles render (the measured shape), discovery's boot gate,
shell's inject-time style read; no unclaimed hot read; (c) page.js's
iframe-registry diff is already added-node-scoped (`#diff` walks only the
added element's subtree — the full-document reseed is retired prose), so
the per-mutation-batch host tax is one `nodeType` check per added node and
zero on text/attribute batches; (d) the remaining hits are boot/
module-init derived tables (config's schema maps, filter defaults,
media's sync-event set, panel's section maps) or per-subscription release
controllers — the human-rate tail the sweeps already classify. No
allocation change on the tree earned adoption; the sharing posture is
maximal under the recorded constraints, and the sweep's artifact is this
record plus the inventory scripts under `check/.tmp/`.

**The native-operator saturation audit (Nov 2026, record-only; post-`75437f2`,
audit-clean).** After the adoption probe batch took the matrix's last
hot-path JS loop into the C++ selector engine, every remaining JS-facing
call site was re-inventoried per operator family over comment-stripped
source (`check/.tmp/native-saturation.mjs`, uncommitted per sweep
convention; 23 modules) with one question per row: is this call already a
single native-engine operation, and if JS work survives around it, does a
named native operator exist that can take the rest? Verdicts, each with its
rate axis: **(1) DOM-query families are fully native-delivered** — the
three matcher `matches()` sites (the probe, the tie loop, the host-override
walk), forge's press-arm `closest(SDK_CONTROLS_SELECTOR)` (module-static
selector string; the affordance-cursor clause's one `getComputedStyle` read
is the claimed press-arm shape), page.js's iframe-registry `#diff` riding
native `node.querySelectorAll("iframe")` per added subtree, flashElement's
element-scoped `el.getAnimations()`, and the panel/toast builders' scoped
`querySelector` meshes — no per-anchor JS loop survives anywhere.
**(2) The cleared-family backend is native wholesale** — `replaceChildren()`
is the pooled-clear backend at every pooled render site (panel title/meta,
toast icon/actions), leaving no `removeChild` loop or `textContent=""`
reparse in src. **(3) The relational operators already ride the sheet** —
the sheet's `:has()` readers (the toast action row, the open backdrop, the
icon leaves) are the live `:has()` adoption, `:is()` rides the matcher probe, and `Map.groupBy`
is the derived-table backend at both real sites (the `POINTER_INTENTS`
family map at module scope, resume's `#buildByPath` on the merge path) —
the constructor's C++ hashing replaced the hand loops the derived-table
law used to spell. **(4) The survivors audited and DECLINED**, each recorded
so none re-opens silently: entry.js's skip-probe `new URL` parses (boot-rate
— the try is the cross-origin `top.location` read belt, not a parse guard;
`URL.parse` would index null into the identical TypeError arm with zero
call-site saving), `hashEntry`'s djb2 `charCodeAt` loop (checkpoint-rate,
~30 short strings, and no native in-realm hash exists — `crypto.subtle.digest`
is async and sized for the wrong job), `shouldSkipUrl`/`URL.canParse`
(the two-call form duplicates a parse `URL.parse` already does in one),
the forgevtt timecode `charCodeAt` fast paths (measured engine-tight at
11ms/1.1MB — the census's own tripwire row), a `Float64Array` numeric sort
for the 19k-cue ordering (no native key-sort API exists; the comparator
closure is log-n and the whole parse is budgeted), and the subtitle
placement/re-anchor rects (getBoundingClientRect reads all claimed per the
drift audit's reading rule, and `anchor()`/`position-anchor` cannot express
object-fit picture math anyway — the earlier anchor-positioning verdict
stands with no JS-positioned consumer). The sheet side already saturates
the CSS-native operator ledger (`contain` variants, `overscroll-behavior:
contain` ×2, the scroll-timeline R4 band, `@property` tokens, the
`@container` style query bus) with nothing left that a native operator
claims. No src change earned adoption; the artifact is this record plus
the saturation inventory script.

**The C++-operators-first re-audit (Nov 2026, record-only; post-`eb2f34c`,
  audit-clean).** The user-directed re-audit asked one question of the whole
  tree: is every JS-facing operation already one Firefox C++/engine operation,
  and where it is not, does the operator floor now supply the named operator?
  Three artifacts under `check/.tmp/`, uncommitted per sweep convention:
  `cpp-ops-census.mjs` (comment-stripped call-site census over all 23
  modules, prior families re-derived + the new twin classes scanned),
  `cpp-ops-floor-probe.mjs` (the candidate operator ledger evaluated in REAL
  Firefox 159.0.1), and `cpp-ops-scanner-ab.mjs` (the ingest scanner's A/B,
  below). **(0) The floor probe pinned the ledger** — Firefox 159 ships the
  full modern operator surface: `Promise.withResolvers`/`Promise.try`, the
  whole Set-integration family (`union`/`intersection`/`difference`/
  `symmetricDifference`/`isXSubsetOf` + `isDisjointFrom`), the whole Iterator
  helpers family, the Array copy verbs (`toSorted`/`toReversed`/`toSpliced`/
  `with`) + `findLast`, `RegExp.escape`, `URL.parse`/`canParse`,
  `Object.groupBy`/`hasOwn`, well-formed-string verbs, `structuredClone`,
  `using`. Every one audited for a matching tree shape: all
  **declined on consumer-absence** — runtime.js's one `new Promise(`
  consumes its resolver inside the constructor (not a deferred shape; no
  stored-resolver site exists), the tree's nine `new Set(` sites are
  module tables or work-carrying walks (the one algebra candidate,
  resume's `foreignIds` removal predicate, is bounded by `updatedAt`
  comparisons, not pure membership — `Set.difference` cannot express the
  predicate), every iteration is for-of (already the single native op;
  helpers would ADD wrapper allocation), the three `.sort(` sites are
  deliberate in-place (resume's 0.1Hz snapshot, cue ordering under the
  parse budget — a copy verb is strictly more allocation), and no untrusted
  string is ever built into a regex (the two `new RegExp(` sites assemble
  from the module-constant `SUBTITLE_EXTS`; `RegExp.escape` has no input,
  no twin exists). The `hasOwnProperty`-class census also came back empty —
  every ownership probe already rides `Object.hasOwn`/`hasOwn`-gated shapes
  from the allocation sweep. **(1) All prior saturation families re-derived
  clean over the reverted tree** (the only src commit since the audit is
  the readout revert — pure subtraction, no new statement that can carry a
  loop). **(2) The ingest engine's manual scanner is the one place a
  full C++-regexp rewrite could claim, and the A/B proved the recorded
  verdict holds live**: the `CUE_LINE_RE`-removal docstring's history
  (a capture-heavy regex state machine once ran over every line of every
  block) re-applied on today's floor with one-exec twins built from the
  corpus both engines agree byte-behavior on (0 mismatches across 38k
  timecodes + 19k timing lines): the timing-line twin is ~3x faster at the
  narrow unit (1ms vs 3ms / 19k lines) but that unit is ~2ms of the
  11ms/1.1MB whole-parse tripwire, at ingest rate — once per explicit
  subtitle load, under the file's own 50ms block budget — so the shave is
  noise-scale on the recorded rate axes, and the twin's hybrid-gate shape
  (an `indexOf` pre-guard to keep the regex off the 57k non-candidate
  lines, or the twin's 8 capture-slice allocs ×19k per load) is strictly
  more code and allocation than the landed scanner; declined, measured.
  The timecode unit is parity (2ms vs 2ms / 38k tokens) and the
  blank-line pre-scan twin is fused into the line walk with no separate
  pass to claim (manual ≈ regex/`.test` per line, all sub-ms at 76k
  lines). **(3) The two not-yet-shipped CSS operator words re-probed
  unchanged** on 159.0.1: `corner-shape` and `interpolate-size`
  (and `text-wrap-style: pretty`) still false — the redesign-floor
  probe's NOT-SHIPPED set holds. No src change earned adoption; the
  artifact is this record plus the three census/probe scripts.

**The belt-and-suspenders loop-body walk (Nov 2026, user-directed;
post-`d9e229f`, record-only, audit-clean).** A per-module re-read at the
narrowest grain the earlier audits can be wrong at: every loop body in
every JS module spot-read against the module's own sweep/saturation/
drift record, asking not "is there a faster shape" (the saturation and
C++-ops scans answered that exhaustively) but "does the shipped body
still match the shape its record claims" — a trust-but-verify pass over
the records themselves. All 22 JS modules read whole or spent at their
bodies (styles.css carries no loops); every flagged site reconciled;
**no adoptable site and no record drift found** — the verdict is
byte-true confirmation, recorded because an unverified record is a
premise, not a fact. The walker's bar held throughout: a body earns
adoption only on a measured win or an unclaimed behavior, for-of is
already the single native op, and pool/dirty-check shapes are recorded
allocation contracts, not candidates. The confirmation roll, per module
against its record:

- `subtitles/subtitles.js` (1584) — pooled dirty-checked slot render,
  amortized dead floor, ParseMemo FNV-1a keyed hash: the drift audit's
  record classes, byte-true. `forgevtt.js` (447) — the C++-ops A/B
  record confirmed live-shaped: charCode timecode walk (measured
  parity), single-capture timing scanner (the regex twin declined on
  the live A/B), blank-line pre-scan fused into the one-pass line
  walk, shape-stable `DEFAULT_CUE_SETTINGS` frozen default, in-place
  `sortCues` (copy-verb decline), the 50ms budget with the `(i & 127)`
  yield throttle; the sync fast path / async ingest split stands.
- `inputs/forge.js` (1778, effectively whole) — pooled detail walk,
  ScrubStroke's coalesced samples without a materialized array, scalar
  exp-velocity filter, indexed wheel-panel scan, `#shouldHandleKeys`
  vacancy arbitration, `#ownedKeyCodes` repeat shield: all engine-tight
  or recorded contract.
- `chrome/panel.js` (1449) — Stepper drag `while` payback (bounded,
  scalar), `#rollbackTo` spread confined to failure rate, History's
  pooled positional index reconcile + `replaceChildren()` clears, the
  indexed `querySelectorAll` walk kept spread-free as its comment
  records.
- `page.js` (1275) — `DomainKeyCache` quarter-bounded eviction, bounded
  Levenshtein over reusable `Int32` scratch (no native exists),
  `hashEntry` djb2 (the declined no-seed shape), `stripNonAscii` 8
  single-native regex passes + one-slot memo, bridge resolves already
  on `Promise.withResolvers()`, depth-4 capped `isOwnFrame`,
  added-node-scoped `#diff`.
- `inputs/actions.js` (1068) — ScrubSession's sqrt fast path (measured
  ~1.6×, gated on the exact exponent), pooled toast payload refilled
  in place, dirty-checked toast string cache, the rAF commit pump,
  IntentGates' early-break recompute at settings-bus rate, the
  `Map.groupBy` derived tables.
- `resume.js` (868) — `toSorted` adopted where the record claims it;
  `foreignIds` walk (the `Set.difference` decline — the removal
  predicate bounds on `updatedAt`, not membership); deliberate
  in-place `#enforceBounds` sort; allocation-free `#diskEchoMatches`/
  `#stampDiskEcho`; the groupBy path bucket.
- `kernel/kernel.js` (1013) — `RemovalWatch`'s bounded parent-chain
  walk (≤8 hops + margin, multi-root native observe), live-DOM
  re-derivation (`#checkAnchors`, zero queued-record reads),
  `DomSettleWait` on `Promise.withResolvers()`.
- `dom.js` (860) — the pooled double-buffer with the re-armed-empty
  swap (the `[1,1,2,2,3]` proof), `PUSH_APPLY_LIMIT` index walk (the
  ~124k RangeError story), slot-identity tombstone compaction,
  `ReferenceBox.get`'s ONE read into the pooled box.
- `discovery.js` (578) — `forEachVideoInMutations`' indexed NodeList
  drain (the generator allocation decline recorded in-file),
  PresenceGate's WeakMap + lazy prune, `entryBoxSize` delivering
  observation (no forced reflow), `isOnScreen`'s claimed rect read,
  the probe gates all floor-guaranteed single-native arms.
- `detection.js` (270) — `#fillComposedChain`'s indexed flat walk into
  the reusable scratch (length truncated against detachment),
  hop-ascending one-native-`matches()`-per-hop probe + the ordered tie
  loop: the measured ~2µs/walk / ~70ns/hit budget shapes, byte-true.
- `entry.js` (242) — the ad-host suffix/prefix scans: boot rate, one
  realm eval. `contract.js` (136) — module-init derived tables only.
- `core.js` (205) — zero loop statements exist in the file;
  `formatTime` is the recorded integer-arithmetic + concat shape.
- `filter.js` (323) — `presetMatches`' ~11ns/op literal-field shape,
  the closure-free index scan, native joins; per-key table loops at
  human/interaction rate over the 9-key schema.
- `shell.js` (607) — `cssVarSyncer`'s for-of over a ≤2-spec array with
  the Map-diff invalidation-only guard (the measured shape); the
  `MEDIA_SESSION_SYNC_EVENTS` loop arms nine listeners once per shell;
  the section destroy loop under the release-tail belt;
  `PANEL_SECTIONS` construction at first-open rate.
- `media.js` (498) — the `CLEAR_ACTIONS` teardown loop, the pooled
  `#positionState` scratch on the ~4Hz clock (the recorded alloc row),
  scalar clamp/quantum/dedup math, `URL.parse` adopted as the one-call
  null-guard.
- `runtime.js` (534) — loops only at boot/teardown rate
  (`runSteps`/`runStepsAsync`, `Scope.dispose`'s reverse walk); the
  per-task `AbortController` pair is the recorded measured
  two-controller contract, not a pooling candidate; `debounce`'s
  bookkeeping scalar.
- `store.js` (337) — byte-true to sweep #10: the for-in +
  `Object.hasOwn` walk (the measured ~78→~20 ns/op finding), the
  copy-on-write descents with the deliberate two-dot divergence,
  `split(".")` at interaction rate, `gmRequestText` on
  `Promise.withResolvers()`.
- `inject.js` (380) — one `[...adoptedStyleSheets, sheet]` copy at
  boot; `watchShellHost`'s nested walk riding the scoped childList
  observer at eviction rate; the viewport-fit regex passes at boot
  rate.
- `ui.js` (259) — `el`/`button`'s measured for-in + one-mutated-attrs
  shapes verbatim; the document-keyed WeakMap icon-template cache
  with `cloneNode` derivation; `flashElement`'s `getAnimations` scan
  at per-human-flash rate with its scan rule in the comment.
- `toast.js` (217) — the action-button build loop at per-show rate,
  the 4-field render-fingerprint skip, `replaceChildren()` pooled
  clears, scalar timer bookkeeping; `config.js` (219) — schema walks
  at constructor + echo rate (the budgeted 1000-echo storm path),
  derived tables at init.

The walk's one structural observation worth holding (no action): the
operator floor is saturated enough that every remaining loop on the
tree is either (a) the recorded allocation contract itself, (b)
rate-bounded below measurement, or (c) the semantics the feature
means — and none of the three classes can be rewritten native without
deleting the behavior. The allocator/operator record series is
re-verified all the way down; no artifact script was produced (the
reads were full-file reads, and the committed census scripts remain
the machine-checkable distillation).

**The C++ substrate audit (Nov 2026, user-directed "deeper than operators";
post-`23c0cb2`, record-only, one drift surfaced).** The operator audits
proved every JS-facing call is ONE native op; this probe descends a layer
and re-measures the load-bearing *engine-behavior premises* — what Gecko's
C++ actually does UNDER the ops — on real Firefox 159.0.1 headless.
Artifacts: `check/.tmp/substrate-floor-probe.mjs` (7-axis PLAN runner,
per-axis try/catch with an in-body watchdog that always fires `done`;
`node ... [axis ...]` filters) and its `check/.tmp/substrate-report.json`,
plus `check/.tmp/substrate-isolate.mjs` (the harness-semantics single-taps),
all uncommitted per sweep convention. Harness premises worth holding for
any future floor probe: an `executeAsyncScript` body that never settles its
`done` strands as a ScriptTimeout (a missing `done` call or a never-ending
await — both ship as a bare timeout, not an error), so bodies ride the
watchdog `done` belt; an abort scheduled before a postTask task starts
prevents the task from ever running (the yield-inheritance re-probe aborts
AFTER the park, not synchronously after scheduling); MutationObserver
callbacks deliver at microtask checkpoints, so any count read needs a
settle before it; and page-realm `performance.now` on this build quantizes
coarsely, so sub-µs per-op rides many-iteration division and premise rows
must run at a subtree scale (A was re-run at 4200 nodes) where any flush
dominates quanta rather than contesting them. Verdicts, one per axis:

- **(A) style substrate — the engine SKIPS same-value writes; custom-
  property inheritance is the expensive axis.** On a 4200-node descendant
  tree: clean rect read 250ns; same-value `setProperty`+read 375ns (the
  write API call itself, no flush — same-value class-add 187ns and
  attr-set 187ns read the same); a CHANGED custom property costs
  ~379µs/pair (≈90ns/node — the invalidation walks every inheriting
  descendant even with no consumer of the var), while a changed
  class/attribute on the host costs ~333ns/pair (element-local
  invalidation). Premise reconciliation: the shell's `cssVarSyncer`
  docstring claims a same-value setProperty "invalidates (recolors) the
  host subtree even when the value matches" — **contradicted on this
  floor** (same-value ≈ clean read). The guard itself stays exactly
  right-shaped: the Map-diff write-on-flip is what keeps the 379µs
  value-change flush entirely off the per-event path, and a `state.get`
  compare is free against the write's ~125ns — but the docstring's flush
  rationale is written as an engine fact the probe now measures false
  (docstring correction landed with user direction, post-record: the
  comment now states the measured skip + the inherited-tree flush axis,
  riding 3x green battery runs).
- **(B) selector substrate — `matches()` scales linearly in list length;
  NO hit-position discount.** list1 100ns → list15 900 → list60 2900 →
  list120 5600 (~47ns per selector entry); a hit costs ~3000ns regardless
  of position (hitFirst 3000 ≈ hitLast 3000 ≈ a full 60-miss scan) —
  Gecko charges the whole list, no ordering shortcut. ANCHOR_PROBE's
  folded-list premise holds proportionally, and the tie loop's
  registry-order law was never engine-assisted — this confirms nothing
  was lost by assuming it isn't.
- **(C) layout substrate — the flush amortizes.** Clean read 250ns;
  write+rect-read 1600ns/pair; write+2 reads 1133ns/3 ops (the second
  read ~free — layout happens once); write+`checkVisibility` 700ns/pair
  (flushes too, but cheaper than a rect read — no box construction).
  ReferenceBox's one-read-per-invalidation law confirmed at substrate
  depth: reads after the first within one invalidation window cost
  ~nothing, so the layout-free hot path is real, and a second read in
  the same window buys nothing extra.
- **(D) dispatch substrate — delivery-dominated, no boundary tax.**
  EventTarget: 0 listeners 133ns/emit; 10 → ~1233 (~110ns/listener);
  100 → ~11400 (~114ns/listener) — dispatch cost is pure delivery,
  linear in audience. Node dispatch (`bubbles`+`composed`): 250ns at 0
  listeners, ~195ns/listener at 10. Dispatching ON a shadow host with an
  empty outer audience: 250ns — no shadow-boundary crossing tax when no
  outer listeners exist. Fan's recorded premises (delivery-dominated,
  the zero-subscriber warm read, the audience snapshot) hold.
- **(E) mutation substrate — per-turn coalescing is absolute; the C++
  filter never wakes on unrelated churn.** One document-level observer +
  one 5000-append turn = ONE callback invocation carrying all 5000
  records; four rAF-separated turns = four invocations of 1000 each
  (turn granularity, the shared-feed batch-per-turn premise).
  **Filter locality: an `attributeFilter`'d subtree observer over 402,000
  unrelated writes woke 0 times (121ms of churn), while 200 related
  writes produced one ~1ms delivery sweep** — filtering is engine-side,
  so container-scoped attribute observers are invisible to unrelated
  host churn; the shared-feed premise holds.
- **(F) scheduler substrate — honest deadlines, absolute priority, the
  yield divergence exactly as recorded.** `postTask` delay:100ms over 30
  sequential samples: median drift 0ms, max 2ms. A 400-task mixed burst:
  all 200 user-visible tasks landed before the first background
  (`firstBgIndex` 200/400) — priority honored absolutely at burst scale,
  not probabilistically. Yield inheritance: yield called inside an
  own-aborted task **rejects AbortError** (the runtime.js `yield_()`
  guard recovers exactly this), and a yield parked while pending
  **resolves** when an external abort fires after the park — the
  two-controller shape's reason (an abort landing in/after the parked
  yield does not reject the aligned completion) confirmed in both
  directions.
- **(G) sheets substrate — replaceSync propagation wins per root.** 100
  shadow roots adopting one sheet: `replaceSync` ≈ 2µs/root;
  per-root re-adopt of a fresh sheet ≈ 3µs/root. The inject.js
  warmStyles parity guard's premise (re-parsing + re-adopting buys
  nothing) holds with the measured margin — the adopt-once,
  replace-on-upgrade shape is also the cheaper path.

Sweep disposition: no src change earned adoption — every re-measured
premise is the shape the tree already rides, except the one record drift
surfaced (A): the cssVarSyncer docstring's "even when the value matches"
flush claim. That correction landed on user direction (docstring-only:
the comment now records the measured same-value skip and the real
value-flush axis, guard shape unchanged) after 3x green full-battery
runs (79.4/79.5/79.6s).

**The kernel-plane substrate audit (Nov 2026, user-directed "deeper than
operators", scoped to src/kernel/ + src/entry.js; post-`20b07da`,
record-only, audit-clean).** The same substrate discipline as the
tree-wide audit, descended on the boot/adoption plane's own engine
premises — the claims written into detection.js, discovery.js,
kernel.js, and entry.js. Artifacts: `check/.tmp/kernel-substrate-probe.mjs`
(a 7-axis PLAN runner — H entry skip surface, I ANCHOR_PROBE at
substrate depth, J removal record shapes, K observation gates, L1/L2/L3
sequencing-timer + moveBefore semantics — each axis filterable on the
CLI), isolates `kernel-substrate-isolate{,2..6}.mjs` (the bisection
trail), and `kernel-substrate-report.json` (the consolidated,
all-axes-green run), all uncommitted per sweep convention. Harness
lessons worth holding for any future floor probe: a replica must ride
SIGNAL-abort (native `TaskResult.abort()` from inside a running task
throws `TypeError` on self-abort, and an abort on an unrelated PENDING
task does not cancel it — two bisection isolates pinned each; a replica
built on direct handle-aborts hangs by construction, the same
first-fire-wins lockout shape in miniature); a subtree re-home
observation needs `{ childList: true, subtree: true }` (a stage-level
childList-only watch sees nothing on grandchildren — the cross-parent
arm's first pass recorded empty on exactly this miss); and the page's
timers fire exactly on a steady page (a sanity isolate landed a
delay-50 `postTask` at 50.0ms — the hard-hang shape earlier in the
batch was the replica's own backend mischoice, not throttle/cache).

- **(H) entry skip substrate — boot-rate trivial, audit-clean.** A
  `data:`-iframe cross-origin realm throws `SecurityError` on
  `top.location.href` at ~1000ns/throw-catch; warm `new URL` parse
  800ns; `hostname` getter 50ns; the suffix/prefix scan misses at
  ~150ns (the common miss walks most of the 10-suffix list) and hits at
  ~0 (the first suffix's `endsWith` short-circuits the ad-host case);
  the whole skip-probe pass lands 0–500ns. `shouldSkipUrl`'s shape and
  cost premises hold at substrate depth.
- **(I) detection ANCHOR_PROBE substrate — the compiled-selector cache
  IS the module-constant string.** The REAL 27-arm registry list, warm
  `matches()` at 375ns median per call, hit or miss, zero
  hit-position discount (re-confirming substrate B's whole-list charge
  at this list's length); a FRESH unique selector string per call costs
  3333ns (~9x) — Gecko's compiled-selector cache is the warming, so the
  single-constant probe string is a measured caching decision, not
  style. The full 16-hop miss walk lands at 8500ns (~530ns/hop including
  the chain build). The descriptor-cache steady state (the ~70ns/hit
  repeated-resolve budget) is a distinct plane and stays pinned by its
  own hotpath row.
- **(K) observation substrate — PresenceGate's gates are all
  frame-scale, audit-clean.** MO delivery for an append lands within
  0–2ms across runs; RO initial 1–7ms / grow 1–8ms; IO initial 1–7ms
  all run-to-run bands inside one-frame territory. Delivered-box reads
  over one captured RO batch: `borderBoxSize` read ≈ rect read (≈5ns/
  entry at 200 entries) — the layout flush amortizes across the batch
  (substrate C's law at observer scale), so `entryBoxSize`'s served
  form and a rect re-read cost the same inside one invalidation window
  and the one-read law stands on the hot-path frequency argument it
  always carried, not a per-window flush gap. The
  `contentvisibilityautostatechange` event fires exactly once on
  reveal, target = the `cv:auto` element, non-bubbling — capture-at-document is the only delivery
  route, confirming discovery.js's reveal-listener wiring as the
  measured necessity, not a convention.
- **(J/L3) removal substrate — record-shape identity confirmed in all
  four shapes; one engine finding.** Every state-preserving move
  delivers the IDENTICAL one-batch pair (removed:1 then added:1, targets
  naming the two parent DIVs): `moveBefore` reorder, cross-parent
  `appendChild` re-home, and remove+reinsert-in-one-task alike —
  RemovalWatch's "lands as the same removed/added records" docstring
  premise confirmed at the batch level. Hot reads: `isConnected`
  30–80ns, `parentElement` 30–60ns median. **The engine finding:
  Firefox 159's `Element.moveBefore` performs a CROSS-PARENT
  state-preserving re-home without throwing** — `p1.moveBefore(el,
  null)` with el parented in p2 FLIPS the parent (probed twice,
  isolated + in-axis; the element stays connected) — while
  `document.moveBefore` (a parented child) and a detached-parent call
  both throw `HierarchyRequestError`, and the cross-parent move STILL
  delivers the standard removed/added pair. This is more permissive
  than the same-parent-only reading the era's prose assumed. No src
  premise binds a throw there — the watch re-derives from live DOM
  state and carries no per-shape code, so the extra freedom costs
  nothing and needs nothing; recorded so a future reader does not
  "harden" a TypeError arm into existence at the cross-parent shape.
- **(L) sequencing-timer substrate — DomSettleWait's realized edges
  land where the tuning claims, audit-clean; the facade's cancellation
  channel gains its substrate citation.** On a replica of the kernel's
  quiet/cap shape: a quiet page settles at 50–53ms (≈ quietMs 50); a
  churning container (1 append/10ms) settles exactly at the cap
  (150–152ms), the deadline winning over the churn as designed; a
  burst-then-quiet container settles 49–50ms after the LAST mutation,
  the trailing window re-armed per mutation. `AbortSignal.timeout(1200)`
  (the entry hint cap's deadline class) fires with median 0ms drift,
  max 1ms over 10 samples; `AbortSignal.any` costs ~2.6–7.3µs/creation
  and propagates an abort synchronously (0ms). The measured caveat is
  the harness finding above: the CANCEL channel on this floor is
  signal-abort — a task's own `signal`, which is exactly the facade's
  release-controller shape — because a native `Task` handle cannot
  cancel (pending-abort is a no-op) and cannot even be touched from
  inside its own task (self-abort throws TypeError). DomSettleWait and
  every other postTask consumer on the tree ride the facade, so nothing
  is exposed to the unusable channel.

Sweep disposition: no src change earned adoption — every re-measured
premise is the shape the tree already rides, the one engine finding
(cross-parent `moveBefore`) widens a spec-reading rather than moving any
src claim, and the two docstring premises named in the axes (RemovalWatch
record identity, the capture-only reveal route) were re-proven, not
corrected. Artifact scripts under `check/.tmp/`, uncommitted per sweep
convention.

**The shell-plane substrate audit (Nov 2026, user-directed "deeper than
operators", scoped to `src/shell/` — media, resume, subtitles, chrome,
inputs — plus the chrome sheet's engine premises; post-`ea5a8f1`,
record-only, with three premise-wording corrections and one src-relevant
finding flagged for user direction).** The kernel-plane batch descended on
the boot plane's engine premises; this one does the same for the feature
layer's. Artifacts: `check/.tmp/shell-substrate-probe.mjs` (a 7-axis PLAN
runner — S1 media clock, S2 cue motion lane, S3 picture geometry, S4
pointer/click substrate + S6 Esc lattice driven by REAL geckodriver input
in node mode, S5 WAAPI flash grammar, S7 R4 scroll-edge timeline — every
evaluated body self-contained, watchdog-belted) and
`shell-substrate-report.json` (the consolidated all-axes-green run; the
trailing `done` line stripped at write time), all uncommitted per sweep
convention. Verdicts, one per axis:

- **(S1) media-clock substrate — the resume drive's clock reads exactly as
  recorded; the clamp guards are engine-required.** Flight `timeupdate`
  fired 4.0Hz (16 ticks / 3.97s, median inter-tick 280ms — the ~250ms
  doc constant is the same neighborhood, no correction), PAUSED read
  ZERO ticks over a quiet second (the first version of the axis measured
  3+ ticks — it had not paused the video before its quiet window; the
  pause ordering is part of the harness lesson), and the tick stream
  carries seek-injected ticks (the seek targets 5/9/9.5 appear verbatim:
  the clock broadcasts on seeks too — harmless for the tracker, whose
  checkpoint math is span-clamped, but worth knowing before anyone reads
  tick counts as a cadence witness). `fastSeek(9.5)` landed 9.5 in 44ms.
  `setPositionState` throws TypeError on `position > duration` AND on a
  negative duration, while negativeRate/zeroDuration/missingPosition are
  all ok — media.js's quantize/clamp (`currentTime < duration` cap) is
  measured-necessary, not defensive.
- **(S2) cue motion-lane substrate — the ENTER fade is real; the EXIT
  fade is not, and the exit prose needs its correction.** The replica
  matched the shipped rows byte-for-byte (`transition: opacity, translate,
  display … allow-discrete`, `@starting-style`, mirrored `&[hidden]`
  targets). Enter: the curve tweens from the starting-style pose
  (opacity 0→0.09→…→0.9 over ~15 frames with the 3px settle-in), reaching
  rest inside the authored 0.2s; a mid-exit un-hide re-fades cleanly from
  0. Exit: the display:none flip creates NO transition — the synchronous
  in-flush probe (the flip's own forced recalc, the exact instant a
  transition would be created) returns an EMPTY `getAnimations()`, display
  none, opacity 0 from that first frame, identical for the attribute
  flip and a class flip, while a control that flips opacity/visibility
  WITHOUT touching display creates two running transitions at that same
  flush (translate progress 8ms, opacity mid-flight 0.037). So on 159
  Gecko builds enter transitions through `@starting-style` and the
  allow-discrete lane, but never an exit transition across a display:none
  flip — the sheet's "holds to a real fade" claim for cue exit is
  measure-false, and shipped cue exit is an instant removal, not a 200ms
  fade (invisible at cue cadence; no check row pins it; acceptance is
  live). Correction candidate: the styles.css exit prose.
- **(S3) picture substrate — the transform-split reading confirms; the
  "any ancestor transform" universality does not.** GBCR carries the
  element's OWN transform scale (1000×562.5 under scale(1.25) vs the
  untransformed offsetWidth 800×450) — the rect-vs-offsetWidth
  transform-split premise confirmed. Ancestor `translate(50px,50px)`:
  the layer-relative delta equals the local write exactly (the shipped
  formula lands 487.5 on screen — deltas cancel). Ancestor `scale(2,
  origin 0 0)`: a viewport-derived delta written as a local px
  OVERSHOOTS — a video top 450 local px lands on screen 1000 vs the
  intended 775 (delta error = (s−1)×viewportDelta). `#derivePicture`'s
  "deltas stay truthful under any ancestor transform" docstring is
  measure-false for scale (true for translate). The mismatch class is
  bounded on this tree — the reference and the layer live inside the SDK
  container's own compose surface, which no known SDK puts under an
  ancestor transform — but the universal wording needs its correction
  (prose-only, correction candidate). The fill-claim premise confirmed:
  the 1.25×-scaled stream clipped to the container yields exactly the
  800×450 box, i.e. the stage clip is a no-op when fill/contain is
  aspect-aligned with the container.
- **(S4) pointer substrate (real geckodriver Actions input) — the
  prevent-scope rule gains its click-survival pin; the lift-race belt is
  unexercised by every tried shape.** Real driver taps: pointerdown/move/
  up all `cancelable: true`; a plain tap keeps its whole sequence AND the
  UA click; a pointerdown preventDefault suppresses the compat mousedown
  (absent from the event census) but still delivers exactly 1 click —
  forge's time-based `#suppressClickUntil` suppression is
  measured-necessary: pointerdown cancellation does not own the click.
  Lift race: release-in-up, double-release-in-up, and a DEFERRED release
  (setTimeout-0) after the implicit release ALL landed `ok-noThrow` with
  `hasPointerCapture` false — no NotFoundError shape was reachable from
  any race tried on this floor/driver; the two recorded lift-race catch
  belts stay as defensive release-tail machinery (teardown must complete,
  the census's classification), now with the record that their named
  shape did not fire under either probe arm.
- **(S5) WAAPI flash substrate — flashElement's finished-cancel leg is a
  belt with zero measured debt, and the restart pass is trivial.** A
  finished fill:`none` animation is AUTO-REMOVED from `getAnimations()`
  (count 0 after finish) on 159 — nothing accumulates for the scan to
  reap; `cancel()` on finished and running entries surfaced zero
  unhandled rejections and zero page errors across full cycles; the
  restart pass (scan + cancel + animate) measures ~13–43µs on the page's
  coarse clock with the animation count pinned steady at 1 through an
  instrumented 30-pass growth probe (no accumulation).
- **(S6) dismissal substrate (real trusted Esc through the driver) — the
  lattice's ordering premise holds, but the keyup wording and one
  sentence about cancellation are both due.** Three readings: (1) the
  CloseWatcher's cancel+close deliver INSIDE the keydown — plain Esc:
  keydown → `cw-cancel` → `cw-close` all at the same ms, keyup 1ms
  later. panel.js's "the watcher fires on the Escape KEYUP" engine
  sentence is measure-false; what the lattice actually needs — close
  lands AFTER the page's keydown listeners ran, so a field's
  `pfEscArmed` is already set when close re-enters — is measured TRUE,
  and the design's own close-handler armed re-check
  (`active.dataset.pfEscArmed`) is exactly the guard that defers the
  watched close on the armed press; only the keyup wording needs
  correcting (correction candidate). (2) A page's capture keydown with
  stopPropagation cannot shadow the close request — both keydown
  listeners ran, then `cw-cancel`/`cw-close` delivered anyway (the UA
  close-request stage rides outside the DOM dispatch tree). (3)
  **Cancellation is asymmetric on the keyboard path: the Esc-path cancel
  arrives `cancelable: true`, but preventDefault on it does NOT suppress
  close** (close fired, same ms), while a prevented `cancel` on the
  programmatic `requestClose()` path DOES suppress close (close absent).
  On 159 the keyboard-path close is not gated on cancel prevention. No
  impact on this tree — the panel never relies on cancelled cancels
  (its guards are armed-state re-checks inside the keydown and close
  handlers) — recorded so a future consumer of cancel-prevention against
  real Esc is not burned by this floor.
- **(S7) scroll-edge substrate — the batch's src-relevant finding: the
  shipped R4 band's ramp is arithmetically dead.** The replica carried
  the shipped rows byte-for-byte (`@property --pf-scroll-edge: <percentage>`
  / inherits false / initial 0%; keyframes animating it; `opacity:
  calc(var(--pf-scroll-edge) / 1%)` over `scroll(nearest)` at `0px
  24px`). Measured: the animated var interpolates PERFECTLY on this
  floor (8.33333% at 2px → 16.6667% at 4px → 50% at 12px → 100% at 24px,
  clock progress 0.4999… at the 12px sample) — the interpolator is not
  the problem; the SHIPPED DIVISOR is. `calc(8.33% / 1%)` = 833 (the
  idiom multiplies the 0–100% share by 100) and opacity clamps to [0,1],
  so the band's computed opacity is exactly 0 at rest (0%/1% = 0) and 1
  at ANY other timeline position: the 24px ramp never paints; the band
  turns fully on with the first pixel of scroll. Both control routes
  that carry the intended mapping ramp byte-identically — direct scalar
  opacity keyframes AND the same var route with `/100%` (0.083 → 0.167 →
  0.5 → 1.0 against scrollTop/24). Two replica-artifact classes closed
  on the way: an UNregistered custom property animates discretely by
  spec (midpoint flip between 12–14px — the first run's "hard flip"
  verdict was the missing `@property`, corrected with a registration
  control), and `%/% division evaluates fine (0%/1% = 0) — the failure
  mode is the size, not invalidity (a div-by-invalid reading would have
  pointed the fix the wrong way). Impact: visually benign in normal use
  (passing content and scrolled state coincide; the 24px gradient tail
  itself still fades), but the R4 engagement story ("ramped by the
  scroll timeline") is not what ships. The one-line fix is `/ 1%` →
  `/ 100%`, pending user direction (record-only batch).

Sweep disposition: record-only at write time — no adoption earned; every
re-measured premise held except four flagged items, ALL LANDED with user
direction in the same batch: the styles.css cue-exit prose rewritten to
the measured instant-removal fact (S2), the `#derivePicture` and
`ReferenceBox` wording split into its report/write halves with the
translate-true / scale-overshoot boundary and the probe numbers (S3), the
panel's Escape ordering sentence corrected to the measured keydown
post-dispatch delivery (S6), and the R4 divisor one-line fix `/ 1%` →
`/ 100%` (S7) — the src pass rode 3x green full-battery runs
(79.8/79.5/79.5s). Harness lessons worth holding for any future
shell-floor probe: a
media-clock quiet window must PAUSE first (the axis's own first version
counted flight ticks into its paused bucket); exit-transition questions
need synchronous in-flush `getAnimations()` probes at the flip's own
forced recalc — per-frame sampling alone cannot separate "no transition
created" from "not yet ticked" (S2); a CSS anime replica must carry its
`@property` registrations or it answers a different question (S7's first
verdict was a replica artifact); real-driver pointer taps ride
`raw.actions({ async: true })` with viewport-origin moves (an
element-origin move in the `bridge` chain delivered nothing in this
harness) — and S6's real-Esc legs ride `sendKeys` over the same action
chain. Artifact scripts under `check/.tmp/`, uncommitted per sweep
convention.

**The redesign-class decisions (Nov 2026; user direction opened the ledger).**
The saturation audit closed with "everything further is a redesign
decision of its own" — this batch is that decision, taken with receipts.
**The floor probe** (`check/.tmp/redesign-floor-probe.mjs`, uncommitted)
ran the real Firefox 159.0.1 through the redesign-class operator set:
SHIPPED — view-transition `types` + `:active-view-transition-type()`
(the `types` slice is a live `ViewTransitionTypeSet`, not an array — the
first probe's `Array.isArray` test misread it), `scrollbar-color`/
`scrollbar-width`/`scrollbar-gutter`, `text-wrap-style: balance`,
`text-box-trim`/`text-box-edge`, `field-sizing`, `scroll-snap-type`,
`zoom`, `color-mix()` + relative color, and the full CSS anchor-
positioning module (`anchor-name`/`position-anchor`/`position-area`/
`position-try-fallbacks`/`position-visibility`/`anchor-center`); NOT
SHIPPED — `corner-shape` (the squircle HUD radii stay unclaimable),
`interpolate-size`/`calc-size()`, `text-wrap-style: pretty`. The `popover`
reflection probe corrected: the attribute ships (the first check compared
the wrong default value). **Adopted: directional panel motion** — the
one closure on the ledger the floor now unblocked, the frame model's own
vocabulary completing itself rather than a new feature: the panel's
open/close flips carry route-specific motion — open arrives from below on
`--pf-ease-bounce`, close sinks back on `--pf-ease-out`; endpoint pose
identical in both directions, zero ink movement (R1/R4/R6 untouched, no
gradient, no backdrop-filter — the panel motion is a motion-lane change
only). **Re-expressed on the Chromium floor (later batch):** the first
shape rode `startViewTransition` + typed `::view-transition-*` rules, and a
real-bundle probe measured Chromium 158 capturing **light DOM only** — the
panel lives in the `PfShellHost` shadow root, so no `pf-panel`
`::view-transition` group was ever created and neither the typed nor the
un-typed rules painted. The motion is now the sheet's own CSS on
`.pf-panel`: the closed base rule is the exit pose with `--pf-ease-out`,
`.pf-open` carries the enter spec with `--pf-ease-bounce`, and
`@starting-style` supplies the from-below start — CSS reads the transition
from the after-change style, so each direction still gets its own curve.
The VT surface (`view-transition-name`, the `::view-transition-*`
keyframes, the `:active-view-transition-type()` rules, `PANEL_VT_TYPES`,
and the `startViewTransition` wrapper) was removed wholesale; `open()` /
`close()` flip synchronously. R9 asserted at full depth in the menus case:
the two lanes' computed transition specs differ in duration AND curve with
all four motion properties in both, the sheet carries the
`@starting-style` start, and the panel's computed surface/border ink stays
pinned identical across the motion endpoints; the media case witnesses the
synchronous flip plus an immediate destroy-readopt leaving no stray state.
Staying open on the ledger until their own product direction:
pointer-anchored readouts (which would CREATE the first
JS-positioned consumer for anchor positioning), balance/trims, steppers'
`field-sizing`, history `scroll-snap`, `zoom` density. (Scrollbars
corrected: the panel and history list already ride `scrollbar-width: thin`
+ `scrollbar-color` in the sheet — that ledger entry was a miss against
the shipped rows, caught on the dist-CSS review.)

**Adopted: Balance + snap (the second redesign batch, same receipts).**
  A shipped-sibling re-verification over the dist caught one more ledger
  miss first: `content-visibility: auto` already rides `.pf-history-card`
  (`contain-intrinsic-size: auto 56px`) — it never was an open item. And
  `field-sizing` is DECLINED on a consumer-absence axis: every HUD text
  input is flex-filled (`width: 100%`/`flex: 1`), so no unconstrained
  auto-sizing input exists for `field-sizing: content` to change.
  **`text-wrap-style: balance`** adopted on the two multi-line prose
  surfaces that exist — the cue slot (`.pf-cue`, after `text-align:
  center`) and the panel hint (`.pf-panel-hint` base arm; the
  load-row's nested nowrap arm is unaffected by construction) — balance
  reflows internal line breaks only, so line count/height and the
  anchored slot geometry stay identical (the subtitles case's pixel-top
  rows are the geometry guard and stayed whole: top=557.5px etc.;
  computed `text-wrap-style: balance` pinned on the visible slot in a
  new row). **`scroll-snap-type: y proximity` + `scroll-snap-align:
  start`** adopted on the History list/cards — a rest near a card edge
  settles it to the top edge, motion away is untouched (proximity, not
  mandatory: the list still scrolls freely); asserted as a computed pin
  (list snap-type + card snap-align) riding the open-panel pool stages
  in persist.mjs, with the floor fact recorded: Firefox 159 computes
  `y proximity` as `y` (the default strictness elides in the computed
  form; `y mandatory` would show whole) — the row accepts both
  serializations and documents this.
  Chromium 159 ships **scroll snap for single-axis scroll containers**:
  `.pf-history-list` (`overflow: clip auto`, `scroll-snap-type: y
  proximity`) now only captures snap areas on its scrollable (y) axis
  instead of both axes, so cross-axis snap capture no longer interferes
  with horizontal gesture zones — a strict improvement to the adopted
  surface with no code change needed.

**Adopted: trims + zoom; the anchored readout shipped and was reverted
  the same day by user direction (the third redesign batch, closing the
  ledger).** Two of the three remaining items ride the sheet; the third
  rode the probe record the furthest before real use returned the
  verdict:
  - **Pointer-anchored scrub readout — shipped, then REVERTED by user
    direction.** The gesture-scrub pill rode CSS anchor positioning at a
    zero-size `.pf-gesture-point` element (a fixed sibling inserted
    BEFORE the pooled pill — anchor validity is tree order): the
    producers wrote ONLY the point's inset at the ~100ms beat cadence,
    and the pose class carried
    `position-anchor`/`position-area: top center`/
    `position-try-fallbacks: flip-block, flip-inline` — above the point,
    flipped inside the viewport at both edges, ink untouched. Two engine
    defects had to be dodged and diagnosed, both gate-probed with
    receipts — the durable survey artifacts of the batch (kept because
    they bind any future anchor-positioning retry; the per-poke exhaust
    and the fs geometry census live under `check/.tmp/
    anchor-warm-probe.mjs` and `fs-box-census.mjs`, uncommitted per
    sweep convention): (a) the anchor lattice does not resolve inside
    `adoptedStyleSheets` under a scoped sheet's `@scope` (scoped+adopted
    falls back to the static position; the verbatim rule set in a real
    `<style>` anchors live, unscoped doc-level and scoped shadow-level
    both proved) — the pose rules therefore rode a real-`<style>` pocket
    (`ANCHOR_POCKET_CSS`) joined into the same carrier as the container
    pockets; (b) **Gecko re-derives an element's anchor plan only at
    frame construction** — a pose claimed on an element already in the
    tree resolves as static fallback forever, and the per-poke exhaust
    proved every restyle arm stale (sheet re-cascade, pocket re-adopt,
    class retoggle, inline anchor-name/position-anchor rewrites, hud
    paint writes, anchor-element reinsertion): only reinserting the
    QUERY element (the pill) re-plans it. The repair was a one-arm
    structural rewarm at the pose-claim transition — the pose class add
    re-appended the pill to its parent (an already-parented appendChild
    is a pure move: same parent, same last-child slot, listeners live).
    Also probed and recorded: anchor geometry reads from the
    untransformed layout box (the point must move via left/top — a
    transform-moved point parks the readout at the origin) and per-move
    cost is ~13µs. The revert landed on the user's one-line report
    ("the scrub broke the toast?! it follows the pointer" — a real-fs
    repro, `fs-scrub-repro.mjs`, entered REAL fullscreen headless
    through a trusted WebDriver `sendKeys("f")`: script-launched
    `requestFullscreen` is denied for missing user activation, not for
    headless — the trusted keydown grants it, a harness fact worth
    holding for any future real-fs row) whose full diagnosis proved
    the report was the design verdict itself, not a defect: detail x/y
    == client coords == the written inset, the hud layer sits at the
    viewport origin in real fullscreen (the box census; the "−40/+15
    drift" the first repro chased was geckodriver move-interpolation
    comparing a mid-drag beat against the final move target), the seek
    commits, the pose clears — mechanics sound end to end, and the
    product question was the one the user answered: the readout made
    the resting toast follow the pointer, and the resting pose stays.
    All readout surfaces retired wholesale — toast.js/inject.js/
    forge.js/actions.js/styles.css byte-true from the pre-batch commit,
    gestures.mjs's readout row removed; trim + zoom stay.
  - **`text-box-trim: trim-both` + `text-box-edge: cap alphabetic`** on the
    section labels (`.pf-panel-label`) — the label's content box
    tightens to the cap height, computed serializations pinned verbatim,
    with the height assertion on a zoom-immune ratio band
    (`h/fs` in a range covering the zoom variants) so the row holds
    under the zoom write below.
  - **`zoom` panel scale** as the new `ui.panelScale` setting (0.9, 1,
    1.15, 1.3, default 1, percent format), applied per-open as inline
    `style.zoom` on the panel root next to compact. NOT a compact-reader
    replacement (declined on semantics: compact is non-uniform —
    thumb-sized coarse targets and the bottom-sheet swap — while zoom is
    a uniform monotone scale). The R9 row pins the R5 identity at full
    depth: rects scale by the seeded factor while computed radii and
    font-size read unzoomed authored px, computed `zoom` reads the
    inline write, and the resting ink is byte-identical before/after (a
    zoom-immune motion lane).
  With trim + zoom landed and the readout reverted, the redesign-class
  ledger is closed; nothing further remains open on it.
  *(Revision, Dec 2026: the `ui.panelScale` setting retired — user direction
  — in favor of the stage-automatic scale ladder, and `ui.compact` retired
  with it so compact is auto-only; the `zoom` surface the ledger adopted is
  the same one the ladder now drives, and the R5/R9 assertions moved with
  it. See §4's automatic panel layout batch.)*

**The native-replacement wave-2 audit (Nov 2026, user-directed "explore
more Firefox's C++ replacing JS loops"; post-`5479871`, record-only,
audit-clean).** The three loop-catalog walks (saturation audit,
C++-operators-first, loop-body walk) closed the space from the JS side —
every surviving loop was an allocation contract, rate-bounded, or product
semantics. This wave re-entered from the engine side on the one lens
those walks never priced: **the JS-callback re-entry tax inside native
array verbs** — the assumed standing reason callback-shaped verbs
(`findLastIndex`/`some`/`filter`) can never claim a manual walk even
though the OUTER loop of a verb is engine code. Artifacts:
`check/.tmp/native-wave2-probe.mjs` (G1/G0 sanity + three axes) and
`native-wave2-report.json`, both uncommitted per sweep convention.

- **Harness findings worth holding.** (a) The page-realm
  `performance.now()` quantizes to EXACTLY **1ms** on this floor (G0:
  every distinct step 1.000ms; a 20M-element burst reads 12ms on both
  `performance.now()` and `Date.now()` — G1's clock cross-check). Any
  measurement must size raw totals to ≥ ~20ms and derive per-element by
  division, and every row carries its raw total plus a `quantized` flag
  (min round < 20×grain) so an under-grain reading cannot masquerade as a
  number. (b) The corpus must force honest work on BOTH arms — the first
  draft ended its corpus on a predicate match, which let the
  reverse-scanning `findLastIndex` answer after ONE element and read
  0ms/scan while the manual walk paid the full N; the fix is structural
  and recorded in the probe: an all-miss corpus (both arms walk all N)
  with parity sanity rows (same answer from both arms) before any cost
  comparison, plus a one-match corpus as its own honest row.
- **(T1) the callback tax is ZERO on 159 — the old standing reason is
  dead; shape, not per-element cost, defends the manual walks.** On an
  all-miss 2M-element Float64Array (predicate never matches, so the verb
  and both manual walks pay the full N): manual constant-folded walk
  **0.46 ns/element** (23ms raw), the same walk calling the SAME
  predicate through a JS closure **0.46** (+0.00), and the C++ verb
  `findLastIndex` scanning the whole array with that JS predicate per
  element **0.45** (−0.01, 72ms raw). SpiderMonkey inlines a simple
  numeric predicate to parity with the hand loop — the callback re-entry
  costs nothing beyond the scan. What stays for the manual walks: the
  tree's scans answer at amortized windows (16-entry gesture/HUD
  scale: manual window 0.59 ns/elem ≈ 9.4ns/window vs the verb paying the
  forced full 16 at 0.92 ≈ 14.7ns/window), the loop body carries state
  the verb's contract cannot (the sorted-start walk's moving dead floor),
  and most tree scans ride strings/DOM/cue structures where no array-verb
  shape exists. Engine finding recorded: `findLastIndex` scans BACKWARD
  and stops at the match — forced match at N/2 lands 0.42 ns/elem while
  walking half — the verb's native direction IS an amortized floor, the
  shape the tree's manual dead-floor rides already; nothing to adopt,
  a premise to know.
- **(T2) scanner primacy re-derived with the shipped unit verbatim — the
  regex return-path decline stands, now with a floor reading.** The
  shipped `timecodeToSeconds` + `parseTimingLine` replicated verbatim
  over a 38k-line corpus (19k timing lines + 19k junk): **13.2 ns/line**
  (30ms raw), 0 semantic mismatches. The capture-array + `Number()`
  regex twin — the shape the scanner was written to replace — measured
  **27.2 ns/line** (62ms raw): 2.1× SLOWER today; the JIT did not shrink
  the twin's per-line allocation tax (two capture arrays, three regex
  entries, eight `Number` coercions per timing line). The unit is a
  0.25ms share of the ~11ms/1.1MB whole-parse budget at ingest rate —
  the same axis the original A/B declined on. The manual scanner is
  re-recorded correct, not re-opened.
- **(T3) flash-scan native identity — cancel-by-scan has no native
  replacement, now measured above grain.** A runtime WAAPI
  `Element.animate()` animation carries `animationName` = `undefined`
  (`kindOf Animation`); a foreign looped CSS animation carries a readable
  `@keyframes` name (`"wf-foreign"`, `kindOf CSSAnimation`). No native
  filter can select only flashElement's flash — name-selecting would
  INVERT the scan (drop the foreign background-animating animation the
  scan must reap too). The shipped `getAnimations()` +
  `getKeyframes().some(backgroundColor)` scan measured **3.8µs/pass** on
  the loaded element (ours + a foreign loop running; bare
  `getAnimations()` alone 1.4µs) at per-human-flash rate, zero unhandled
  rejections across 150k passes.
- **(T1b, same-day extension by user direction "take on T1") the zero
  tax generalizes to tree-real predicate shapes.** T1 proved the re-entry
  tax zero for the JIT's best case (one numeric compare); T1b re-asked
  the question for the four predicate shapes the tree's scans actually
  carry, all-miss corpora with parity asserts, all rows above grain:
  (a) **string-suffix scan** — the entry.js `isAdHost` shape replicated
  verbatim (the exact 10-suffix loop with its per-check template
  allocation) over 50k hosts: manual inline 70.0 ns/element, the same
  loop through the `isAdHost` closure 72.5 (+2.5 = the observable closure
  call, 3% against the work), the verb `some(isAdHost)` 72.5 — callback
  tax over the closure **0–2.5ns across runs**; (b) **object field
  reads** (the cue-lookup start/end shape, 200k): inline 0.97, pred 1.06,
  verb 1.03 — tax −0.03 (absorbed); (c) **megamorphic property shapes**
  (50/50 shape churn, 200k): inline 3.13, pred 3.38, verb 2.88–4.25 —
  tax −0.5..+0.9, the JIT installs the closure fine inside the verb over
  shape churn; (d) **DOM getter reads** (`isConnected`, 40k detached):
  inline 36.9, pred 37.5, verb 38.1 — tax +0.63. The verb's apparatus
  (dispatch + element bookkeeping) adds NOTHING on top of the closure
  call itself on any shape; the only visible "tax" is the closure call,
  and its ceiling here is ~2.5ns/element against a 70ns/element body.
  Harness lesson worth holding: the first T1b draft's megamorphic verb
  read O(1) with parity false — the predicate returned a NUMBER and
  `some()` coerces truthiness, so it early-EXITED at the first truthy
  sum; parity asserts before every cost comparison are what catch a
  silently early-exiting corpus.

Sweep disposition: no src change earned adoption. The wave-2 probe
re-measured the one premise the saturation audits never priced and the
floor answers it at zero on 159 — but every callback-shaped verb row
still loses to the manual shapes on the axes that matter (windows pay
delta, the walks carry floors the verbs cannot, and the per-element
predicates ride string/DOM data no array verb accepts). The scanner
primacy and the flash scan's cancel-by-scan identity re-recorded with
floor numbers. Artifact scripts under `check/.tmp/`, uncommitted per
sweep convention. Postscript (same-day, user direction): the
`flashElement` surface axis T3 priced is now RETIRED wholesale — design
language: a press's feedback is the action's own surface (the state
change, the toast), not a layered background pulse on the button; the
identity finding above stands as the record of why name-selecting could
never replace the scan it measured.

**The census-premise substrate audit (Nov 2026, user-directed "explore
firefox' C++ audit for censuses", record-only, audit-clean;
post-`ef8393e`).** The census stage (check/stages/census.mjs) is pure
source counting — comment-stripped literal occurrences — so its real
premises live in the engine-behavior cells BEHIND the recorded counts
and constants, exactly the layer the earlier substrate batches (which
went after the kernel/boot/media planes) never descended to. Artifacts:
`check/.tmp/census-substrate-probe.mjs` (a 5-axis PLAN runner — G0 grain,
C1 wall-clock, C2 apply-args, C3 catch belt, C4 table units; every
evaluated body self-contained and watchdog-belted) and
`census-substrate-report.json`, all uncommitted per sweep convention.
Verdicts, one per axis:

- **(G0) grain — `performance.now()` quantizes to EXACTLY 1ms on this
  floor** (re-derived live: distinct steps {1, 3, 5}ms, median/min 1ms —
  the 3–5ms steps are scheduler hiccups, not finer grain), confirming
  wave-2's G0 premise; every axis sizes totals ≥20× the latched grain.
- **(C1) the wall-clock floor — `Date.now()` reads at ~36ns;
  `performance.now()` reads at ~425ns on the page realm (12× more
  expensive), both at exactly 1ms resolution.** The zero-timer deadline
  class (page.js nonce/TTL + pipe idle eviction, resume staleness
  cutoffs, the 9 `Date.now()` sites) rides the CHEAP clock at call
  time — the measured-correct choice, not incidental; the 1ms
  resolution is irrelevant at the class's scales (3s drift epsilon,
  10s checkpoint, seconds-scale deadlines). The wave-2 harness
  premise — that page-realm `performance.now` is the expensive read —
  is now a pinned floor number.
- **(C2) the apply-args RangeError floor on THIS engine is exactly
  500,000 (verified at the boundary: 500000 applies, 500001 throws) —
  the dom.js `PUSH_APPLY_LIMIT` guard (65536, sized against a V8-era
  ~124k reading) rides at 13% of the Firefox floor.** The fast path
  (`push.apply` under the limit) can never die under a real
  MutationObserver batch on Firefox: the V8 reading was the
  conservative one, and the Firefox margin is 7.6×. At limit scale the
  fast path costs 1.9ns/record vs the index-walk fallback's 3.8ns —
  the walk's safety premium is ~2×/record on a path that exists only
  above 65k records.
- **(C3) the bare-catch belt unit — a thrown-into `catch {}` cycle
  costs ~52ns warm; the miss path (try entry, no throw) ~1.9ns.** The
  error census's release-tail/witness classes sit under a 28× hit/miss
  ratio: misses are engine-free at the belt's real rate, each hit is a
  rare edge priced at ~52ns — the 7 verb-less belts' cost model is
  measured, not assumed.
- **(C4) module-table unit costs, all in the declared boot/
  interaction-rate band** — `new Set(ten words)` ~54ns, an
  `Object.hasOwn` 4-key attr walk ~20ns (~5ns/key, the measured shape
  behind the attr-walk rows), `Map.groupBy` over a 10k-row
  50-group-bucket shape ~83µs per construction (~8.3ns/row) — none competes with
  a real scan; the census's "boot/interaction-rate trivial"
  classifications hold on the floor.

Sweep disposition: record-only, no src change earned adoption — every
re-measured premise is the shape the tree already rides (the cheap
epoch clock, the conservative apply guard, the belt cost model, the
trivial table units). Artifact scripts under `check/.tmp/`, uncommitted
per sweep convention.

**Deepening round (same day, user direction "take on the 4 items"; the
four axes extended in place as C1b–C4b in the same probe, record-only,
audit-clean).** Second-round probes over the same five-axis harness,
no src change. Verdicts:

- **(C1b) the real call-site shapes land 38–41ns per check** — the
  eviction-walk shape (one `Date.now()` read at fn top + 10 stamp
  compares) 39ns, the merge-stamp field write (`updatedAt =
  Date.now()`) 41ns, the per-echo staleness compare 38ns. Derived duty
  budgets: the 4Hz checkpoint drive spends ~40ns per 250ms (0.016%);
  a 1000-echo storm spends ~40µs total against the 400ms window
  (0.01%). The class rides the cheap clock in its cheapest shape —
  one read amortized over the whole check, never per compare.
- **(C2b) the guard's limit operates on RECORD count, not record
  payload — two live batches on the real engine decide it.** Fragment
  hydration of 70,000 nodes delivers as ONE coalesced childList record
  whose `addedNodes` carries the whole count: `records.length` = 1, the
  fast path drains it for free (`applyFastPath65535` = 1.9ns/record;
  the walk's safety premium holds at 3.8ns/record on plain-array
  object-record sources). Individual `appendChild` calls in one task
  (70,000 of them — the E-axis per-append precedent scaled) reach
  `records.length` = 70,000: the WALK arm engages on a real batch and
  drains all 70,000 records intact in ~6ms — correct, not merely safe.
  Engine note: this refines the shell-substrate E-axis premise —
  its per-append-records shape holds for a loop of separate append
  calls; a whole DocumentFragment append coalesces into one record
  with multi-node `addedNodes` (the feed's downstream pipes walk
  `addedNodes`, so the payload survives either record shape).
- **(C3b) the belt's edge shapes: depth-5 unwind ~200ns/cycle, and the
  fresh-code cold reading is an honest UPPER BOUND ~2µs/cycle**
  (fresh `new Function` parse+compile amortized into the throw —
  subtraction-based cold estimates proved meaningless: a no-capture
  arrow's allocation is elided on discard, so a create-only baseline
  measured ABOVE create+call). Warm ~52ns (C3); the rare-edge price
  holds to ~2µs at the absolute coldest credible fire.
- **(C4b) the tables at TREE scale: AD vocabulary `Set(11)` ~194ns**
  (longer strings hash slower than the generic ten-word probe's
  ~54ns), **resume's `Map.groupBy` at real bounds** — ~19µs per merge
  at 500 entries, ~85µs at 2000 (~40ns/entry on real path-string
  keys) — and the config schema's 30-row derive loop ~780ns. All
  boot/interaction-rate; the merge-path window (one groupBy per
  foreign-write merge) is within microseconds at the store's real
  entry bound, never a hot path.

Deepening disposition: record-only, no src change earned adoption —
every axis lands on the shape already shipped; the one NEW engine fact
(C2b's fragment record coalescing) refines the XML-mutation-batch
premise recorded for the shared feed without moving any src claim.

**The C++-internals delegation probe (Nov 2026, user-directed "explore
firefox' C++ internals usage possibilities to improve native-like
performance", record-only, audit-clean; post-`d5c2b81`).** The audit
series walked the space from the JS side (every call site already one
native op); this batch walked it in reverse — jobs still EXECUTED by
JS that a Firefox C++ facility could take over WHOLE, priced with
both-arms parity asserts before every cost row (axes D1–D4 + G0 grain
in `check/.tmp/cpp-internals-{probe.mjs,report.json}`, uncommitted per
sweep convention; rows auto-sized by geometric-batch sizing). Verdicts:

- **(D1) the cue comparator sort CAN be a comparator-free native sort
  — and it is not an adoption.** The 19k-cue
  `sort((a,b)=>a.start-b.start)` vs a `Float64Array` of
  `(ms-start << 21 | input-idx)` packed keys under the TypedArray
  DEFAULT sort (pure C++ numeric per spec, no callback at all):
  parity exact at both scales including ties — the low-bit index
  reproduces `Array.sort`'s stability, and ms-quantized starts are the
  real parsing output so the pack is order-preserving (exact in
  float64 to 2^53). **8.4ns/record vs 34ns (4×) at ingest scale,
  7.5 vs 32.6ns at live scale.** But the raw saving is ~0.5ms against
  the recorded 11ms/1.1MB ingest tripwire — noise on the rate axis —
  and the adoption code carries two extra encode/decode passes plus an
  ms-quantize premise: declined on rate, the scanner-A/B verdict class.
  The C++-ops record's decline wording ("no native key-sort API
  exists") is refined: one exists via the pack; the decline stands on
  rate.
- **(D2) the compiled C++ alternation beats the suffix loop 3.6×/host
  and still declines.** One prebuilt `RegExp` (suffix alternation +
  prefix lead) reproduces the entry.js `isAdHost` semantics EXACTLY
  (5/5 hit agreement + the full 20k miss corpus, throw-guarded):
  **24.5ns/host vs the loop's 90.5** — but the scan runs once per
  realm and the kernel-plane substrate H axis measured the whole skip
  probe at 0–500ns total; a ~0.06µs saving at boot rate is nothing
  against a regexp semantics twin that must stay in lockstep with the
  loop's prefix/suffix vocabulary. Declined on rate.
- **(D3) Intl delegation loses 23× — and DurationFormat is shipped but
  not the product's shape.** A cached `Intl.DateTimeFormat` (hour/
  minute/second UTC) measured **305ns/call vs formatTime's 13.2ns**
  concat (the per-read `Date` allocation is the shape) — migrating the
  HUD formatter to ICU pays 23× on the hotpath battery's 250k-call
  synthetic for zero real gain at human-gesture rate.
  `Intl.DurationFormat` IS shipped on 159 but costs **706ns/call**
  and its `digital` style does NOT produce the numeric composite
  (default and digital both sample the same "1 hr, 23 min, 47 sec")
  — the one ICU surface shaped like h:mm:ss can neither express the
  product's format nor beat the concat. Declined.
- **(D4) `structuredClone` declines as a device at batch scale,
  re-affirming the walker decisions.** 1000 flat cue-shaped records:
  structuredClone **594ns/obj**, JSON round-trip 281ns, manual spread
  loop **19ns** — the native deep-copy device is 31× slower than the
  spread at the shapes the tree would face; the copy-on-write walker's
  adoption re-prices as correctness, not just pruning.
- **Delegations already complete (verified from source, not probed):**
  the fill-transform eased snap rides WAAPI `fill: "both"` (a
  compositor animation, one owned cancel handle, final commit on
  finish); the scrub/readout rides the native rAF pump; resume
  checkpoints ride the native `timeupdate` media clock; cue slots ride
  the CSS engine (`@container`, `@starting-style`, scroll-timeline,
  `text-box-trim`, view-transition types); every remaining JS loop is
  one of the recorded allocation contracts, rate-bounded below
  measurement, or the feature's semantics.

Harness lessons worth holding for future probes: (a) nested template
literals inside an eval'd body TERMINATE the outer `makeAsync`
template — string concat only (the D2 first draft hung the parser);
(b) single-call timing reads are invisible under the page's 1ms clock
(a 160µs arm reads 0ms), so sizing rides a geometric batch (×4) until
the total crosses 5ms, and the sizing helper's first draft carried a
µs/ms unit mismatch that turned a 100ms budget into 65s rounds; (c)
the hit corpus initially included `adservices.google.com` (plural
"services") — the shipped prefix vocabulary claims only continuations
OF "adservice.google.", so that host is claimed by NEITHER arm: a
vocabulary fact, not a parity failure (the throw-guard's 5/5
agreement surfaced it).

Sweep disposition: record-only, no src change earned adoption — the
delegation surface is already maximal on every rate axis that matters;
the one genuinely faster native unit (D1's packed sort) saves noise at
its real rate and the placed margins (D2/D3/D4) lose to the shipped
shapes. Recorded so any future "hand the whole job to C++" argument
must first beat these numbers.

**Adoption addendum (user direction: "Adopt the 2 winners" — D1 and D2
landed in src; D3/D4 stay declined per the record).** The record's
declines were rate-motivated, not semantic; the user direction overrode
the rate call on the two networks that also pay back in shape:

- **D1 landed — `sortCues` rides the packed-key native sort**
  (`forgevtt.js`). The `Float64Array` of `(ms-start × 2^21 + input-idx)`
  keys sorts comparator-free under the TypedArray default sort and
  scatters back through held references (an in-place scatter would let
  a permuted read observe an earlier write — one scratch pass commits).
  The order-preserving premise is now the docstring's: starts arrive
  ms-quantized (textual timing parse + the 0.25s sync-offset vocabulary,
  `shiftTime`'s clamp to 0 stays on the grid; both parse call sites are
  fed offset 0 by the parse memo — sync offsets rebuild through
  `subtitles.js`'s own `#applyBase` comparator sort, untouched), exact in
  float64; two starts closer than 1ms would tie by input index — a
  sub-ms window the presented-frame crank cannot see. Lives in the file
  as content, not a procedure: the parity story (equal starts keep
  input order = `Array.sort`'s stability) rides the probe record + this
  addendum.
- **D2 landed — `isAdHost` rides one compiled alternation**
  (`entry.js`), derived from the two source tables (the suffix
  alternation **end-anchored**, the prefix alternation lead-anchored;
  dots escaped so a suffix's literal dots stay literal;
  `new URL().hostname` is spec-lowercase, no flag). The end anchor is a
  semantic fix over the probe draft, which used `(?:\.|$)`: that form
  accepts a trailing-suffix trap `doubleclick.net.evil.com` the loop (=
  the shipped semantics) refuses; the adoption pins `(?:^|\.)(suffixes)$`
  and node-verified exact agreement with the loop on that trap, the
  neither-arm `adservices.google.com` vocabulary shape, case handling,
  and the hit/miss corpus. The tables stay the ONE source vocabulary —
  they are now consumed exactly once, by the regex build. The tree
  carries a third `new RegExp(` site (joined to the two `SUBTITLE_EXTS`
  assemblers the C++-ops record names); the census carries no
  `new RegExp` row, so no gate move was needed.
- **D3/D4 stay declined** — 23× and 31× slower than the shipped shapes
  on the floor; adoption never earned.

**The native-robustness probe (Nov 2026, user-directed "explore native
firefox cpp operators and internals can be useful in polished and improve
the project's robustness"; post-`a85dbc0`, record-only, three adoption
candidates flagged for user direction).** The audit series priced SPEED
(operators, saturation, callback tax, delegation, substrates); this probe
prices HARDENING — which native Firefox operators/engine behaviors polish
the tree's robustness surfaces (hostile inputs, non-finite data,
cross-realm payloads, exotic strings). Artifacts: `check/.tmp/
native-robustness-probe.mjs` (8-axis PLAN runner, R0–R7, every body
self-contained and deadline-belted) and `native-robustness-report.json`,
uncommitted per sweep convention. Harness lesson worth holding: the
WebDriver wire's own serialization rejects lone surrogates BOTH in the
command payload and the response value ("unexpected end of hex escape") —
hostile-string corpora must be composed in-page via
`String.fromCharCode` and returned as code-point summaries, never as raw
strings (the probe's R4/R5 bootstrap documents the shape). Findings, one
per axis:

- **(R0) clock grain — both clocks quantize to exactly 1ms** (`Date.now()`
  and `performance.now()` alike; the C1/G0 records re-derived live). An
  earlier sampler shape (a summing spin before a tight loop) was
  dead-code-eliminated and sampled zero steps — the probe now
  busy-waits until the clock crosses a step, which cannot be elided.
- **(R1) RegExp.escape totality — the adoption candidate #1.** The floor
  ships `RegExp.escape`; an escape-per-entry rebuild of the shipped
  `AD_HOST_RE` shares EVERY verdict with today's hand-escape build over
  both table families and the full legal/illegal host-shape column
  (0 parity misses) — adoption is byte-parity on today's tables. The
  future-table column is where the shipped build fails: over an
  11-entry metachar corpus (`a+b.c`, `[a-z].com`, `a|b.com`, …), the
  escape build is truthful everywhere (escLie 0/11) while the
  dots-only hand-escape lies on EVERY row — ten entries silently DROPPED
  by the metachar's grammar reinterpretation (a future table entry like
  `a+b.c` would simply never match any host) and one (`{2}.com`) throwing
  a SyntaxError AT REGEXP CONSTRUCTION — a future table entry that kills
  the realm's boot instead of degrading. The subtree sites carry the same
  class worse: `subtitles.js`'s two `SUBTITLE_EXTS` assemblers do NO
  escaping at all (a future `ext` value is constructed into the lattice
  raw). Totalizing all three build sites through `RegExp.escape` per
  table entry is the adoption; today's behavior is unchanged by
  construction, tomorrow's table write becomes total.
- **(R2) groupBy hostile keys — pollution-inert by spec.** Firefox 159's
  `Object.groupBy` result carries a NULL prototype (the final-proposal
  grounding; a plain `{}` control still matches `Object.prototype`) —
  `__proto__`, `constructor`, `hasOwnProperty`, `toString` all land as
  own data properties whose value is the group array (each own-key count
  1, groups are plain arrays, `poisoned.__proto__` READS the group, the
  object's own prototype link untouched; `Map.groupBy` control keyed the
  same row set cleanly). The recorded derived-table premise holds at the
  hostile pole: no adoption needed, the read is a floor fact.
- **(R3) stamp comparator table — Infinity is the immortal shape
  (adoption candidate #3).** The full semantic column over
  NaN/±Infinity/""/null/undefined/0/1e13 through the tree's comparator
  vocabulary (`(s || 0)`, `>`, `<=`, eviction cutoff, strict echo):
  NaN/""/null/undefined/0 degrade to epoch-0 — they lose every LWW
  compare and ride an immediate eviction cutoff (poisoned toward
  removal, bounded damage); -Infinity degrades the same. **Infinity (and
  any finite stamp beyond the horizon, e.g. 1e13) wins every `>` compare,
  is never `<=` the doc stamp NOR the eviction cutoff — a
  removal-adoption never lands and eviction never fires: an
  Infinity-stamped resume entry is immortal in both merge planes**, and
  the strict `===` echo fast path can never pin it either (Infinity
  === Infinity dismisses, so no echo storm — the entry just silently
  outlives every boundary). The count is a one-line
  `Number.isFinite(stamp)` gate at resume's entry projection (the
  load/projection path the resume record pins as the field whitelist),
  not per-comparer surgery.
- **(R4) lone surrogates — the persistence/bridge corpus, whole.**
  `structuredClone` CARRIES them intact — no throw, no U+FFFD (the
  DataCloneError class is NOT reachable through lone-surrogate strings on
  this floor; the clone path preserves loneliness exactly, both the bare
  string and an object carrier). JSON.stringify/parse round-trips them
  EXACTLY (ES2019 well-formed JSON escapes; length arithmetic exact), so
  the gmSetValue/realm decode surface is safe on the
  surrogate axis by the floor's own default. `String.prototype`
  ships both verbs: `isWellFormed()` witnesses the corpus false,
  `toWellFormed()` delivers the U+FFFD twin (well-formed output). And the
  pointer-recorded title note CONFIRMS: the sanitizer's `NON_LATIN_RE`
  (u-flag Script=Latin/Common complement, script Unknown/Cs) strips
  lone-surrogate code points whole — `sanitize()` output is well-formed,
  the stored/bridged title path is already total. No adoption on the
  title axis; the earlier note retracts to a confirmed claim.
- **(R5) the bridge post surface — the hostile-path class pinned,
  narrowed (adoption candidate #2).** The platform's structured-clone
  gate is measured at the exact sites the frame model rides:
  lone-surrogate-carrier payloads post through `window.postMessage` AND
  `MessageChannel` ports delivered INTACT (no throw, no replacement —
  the echo witnesses the d800 byte verbatim), so surrogates are not the
  re-post hazard; **Symbols and functions throw `DataCloneError`
  SYNCHRONOUSLY at the post site** ("unsupported type for structured
  data" / "Function object could not be cloned"), which is exactly
  `mapContextPayload`'s seam: its other fields are type-gated by
  `looksLikeContextResponse` but `data.path` passes through unvalidated
  onto the context re-post — a hostile in-frame document poisoning
  `path` with a Symbol/function makes the TOP-frame re-post line throw
  into the tree. The adoption is the same shape the gate already
  enforces elsewhere: a `typeof data.path === "string"` admission
  (lone-surrogate strings ride fine per this axis, so string admission
  alone covers the measured classes).
- **(R6) URL/host totality — the two-call identity is exactly already
  total.** `URL.parse(u) === null` and `URL.canParse(u) === false` land
  on precisely the constructor-throw rows (empty, port 65540, **a
  lone-surrogate URL — the URL layer itself refuses them**, a space
  host, a bare-userinfo host), while IDN/punycode parses to its punycode
  form and a trailing-dot host lowercases cleanly. The AD matcher over
  the lookalike column (soft-hyphen split, Cyrillic homoglyph, punycode,
  wrong TLD, carrier suffix) reads 0/12 — the literal-matcher isolation
  holds over the homoglyph class (an isolation record, no security
  claim; punycode/soft-hyphen hostnames simply do not spell the
  suffixes).
- **(R7) the operator floor ledger — every prior-record operator
  re-witnessed present on 159.0.1** (RegExp.escape, URL.parse/canParse,
  Promise.withResolvers/try, both groupBys, the well-formed-string
  verbs, Set algebra, iterator helpers, the Array copy verbs, findLast,
  structuredClone, `using`, randomUUID, hasOwn).

Sweep disposition: record-only at write time — no adoption earned on the
floor's OWN behavior (the groupBy spec, the URL totality, the JSON and
clone paths, the title sanitizer are all already total or exactly the
shape the records claim); three adoption candidates carried to user
direction because the measured gap is in src, not the engine: (1)
`RegExp.escape` totalization of the three table-driven regex build sites
(parity exact today, totality tomorrow, `{2}.com` is the construction
throw the totality kills); (2) a `typeof data.path === "string"`
admission gate in `mapContextPayload` (the Symbol/function
DataCloneError class is measured real and unguarded); (3) a
`Number.isFinite(stamp)` gate at resume's entry projection (the
Infinity-immortality class is measured real). Each is small, each is
behavior-additive only on today's flows, and each needs its own green
battery run if adopted.

**The native-robustness wave-2 probe (Nov 2026, user-directed "explore more
native-robustness adoption"; post-`29906fb`, one adoption carried and
landed).** The first robustness batch re-entered at the axes its column shape
suggested; this batch re-enters at the axes the column never reached. Artifacts:
`check/.tmp/native-robustness2-probe.mjs` (N1 insecure-origin engine leg + N2
delay-totality leg + a node-side C2 census, all uncommitted per sweep
convention) and `native-robustness2-report.json`. **Harness finding worth
holding: the loopback fixture origin is a SECURE CONTEXT — every probe, gate
row, and screenshot in the battery's history ran where the trust-gated API
surfaces hold — so any real-world trust-class gap is invisible to the gate by
construction.** The insecure leg rode a tiny 0.0.0.0-bound http server
navigated to the machine's LAN IP, the one way to reach a genuinely
non-trustworthy origin without leaving the fixture harness. Findings:

- (N1) **`crypto.randomUUID` is Secure Context Only — the wave-2 adoption.**
  On a plain-http origin: `isSecureContext false`, `typeof crypto.randomUUID`
  `"undefined"`, calling it throws `TypeError: "crypto.randomUUID is not a
  function"` at the call site; `crypto.getRandomValues` ships in the same
  realm and the fallback recipe builds a string. The three src consumers were
  the pipe nonce (page.js, inside the transfer try — protected), the
  first-attempt nonce (page.js `attempt()` at the boot resolve — a synchronous
  TypeError), and the `pf:diag` dump write (kernel.js — the menu tap dies).
  The blast radius mapped statically: `getPageContext`'s catch-block
  `return await requestPageContextFromParent()` re-throws into a REJECTED
  `#contextPromise`, whose `await` lands inside `#init()` — its `.catch`
  logs `resume Init failed` — so on any insecure page with a cross-origin
  embed, resume silently lost that document (no restore, no progress drive).
  Battery/loopback runs never saw it because the fixture is trustworthy.
  **Adopted: `randomNonce()` in core.js (a new Fresh-value mint section),
  consumed at all three sites.** randomUUID stays the first choice (the
  well-known shape on every trust level that has it), so secure pages are
  byte-unchanged; the fallback rides `getRandomValues` (insecure realms ship
  it) with a module counter making uniqueness exact rather than
  probabilistic — the cross-reboot collision needs the same counter AND the
  same 64-bit hex, and the `pf:diag` protocol only needs "fresh ⇒ no read
  ever re-acts".
- (N2) **`postTask` delay totality — native-honest, no adoption.** For
  computed-delay future callers: `{delay: NaN}` and `{delay: Infinity}` throw
  `TypeError: 'delay' member of SchedulerPostTaskOptions is not a finite
  value`; `{delay: -5}` throws the out-of-range class; `{delay: true}` is
  accepted (coerced). `AbortSignal.timeout(NaN)` builds (fires at ~grain).
  Every current caller is a named constant; the engine's crash classes are
  an honest floor, recorded so a future computed-delay call site chooses
  deliberately.
- (C2) **the static census over comment-stripped src**: 18
  `.replace`/`.replaceAll` sites, ZERO with a dynamic replacement argument —
  the native `$`-pattern injection class (`$&`/`$'` reinterpreting
  host-authored text) is unreachable; every substitution rides a literal or
  a callback. Zero `JSON.parse` in src — stored docs arrive manager-parsed
  (`loadJsonObject`'s truthiness-object read documented in sweep #10), so the
  hostile-JSON column has no intake. Both numeric parse intakes sit behind
  measured gates (the stepper's `Number.isFinite` commit gate; forgevtt's
  entity `parseInt` inside the shape scanner). Waves the census closes.

Sweep disposition: one adoption (`randomNonce` totalization of the
trust-gated API call sites), two record-only verdicts (N2 native classes, C2
census closure). Proved on 3 consecutive all-green battery runs (234 rows
each, ~86s).

**The uBO-grade additive wave (Nov 2026, user-directed "all functions that
can't be native to be built on native ones with robust additives, uBO-like";
post-`bcb4dc0`, five admission gates landed).** The audit series
(saturation, C++-ops, callback tax, loop-body walk) had already closed the
"can it be one native op" side: every remaining manual function is engine-
tight, an allocation contract, or product semantics. The actionable side of
the direction is the second half — every manual engine that takes EXTERNAL
data now carries uBO-style total admission at its intakes, and every one of
the landed gates is a single native operation (typeof, `length` read,
`slice`, `size`, `URL.parse`) — no new manual machinery anywhere; hardening
rides the C++ substrate to the last byte. The intake census first (what was
audited and needed nothing): forgevtt's scanners are shape-total (digit-only
fields, bounded decode), the dual stepper intakes ride their `Number.isFinite`
commit gate, the placement grain's `readPlacement` is index-gated and the
sync/style seeds coerce at their seeds, `coerceSetting` annihilates wrong-type
bool/options rows (no numeric rows exist in the schema — nothing to add),
`domainScore` is band-bounded with early exits over short keys, and the
title/hash planes were proven total by the first robustness batch's R4/R6.
None of those earned a change. The five landed gates, per intake:

- **Subtitle ingest ceiling — `TUNING.subtitles.maxFileChars` (16 MiB of
  UTF-16 text).** The drop and URL paths converge at `#ingest`, whose belt
  fires before NFC normalization or the parser own the string; `load()` adds
  a `file.size` byte pre-gate so the hostile byte bomb dies before the
  whole-input `file.text()` allocation spends it. Real tracks (tens of KB;
  the >512KiB cooperative-parse case rides far below) unaffected — a drop
  of 18 MiB of junk now lands the ordinary fail toast instead of taking
  the frame's memory down with it.
- **URL-layer admission in `loadFromUrl`** — `URL.parse(url)` refuses a
  garbage scalar before the manager request ever sees it (the restore URL
  and the panel input arrive from foreign-writable surfaces; a typo'd panel
  input keeps its fail-toast feedback, a hostile stored value stays
  bounded and network-silent).
- **`#nameFromUrl` percent-decode totality belt** (the census's eighth
  bare catch, named why) — a served pathname with a bare `%`
  (`http://host/sub%`) is left in place by URL parsing but throws `URIError`
  in `decodeURIComponent`; today that poisoned an otherwise good fetch with
  the parse-fail toast for a display NAME. The raw segment is the fine
  fallback.
- **`#tryRestore` string admission** — a non-string `subsUrl` in the
  foreign-writable resume entry is refused outright instead of riding
  `String()` coercion into a "[object Object]" fetch attempt.
- **`mapContextPayload` deterministic truncation** — domain 256 / path
  2048 / title 512 chars at the bridge arrival: every downstream consumer
  (the context re-post, resume hashing, the snapshot sort, the title regex
  strip) had been working on the whole hostile value; the caps fire once at
  admission and stay stable (a same-input truncation keeps entry ids
  consistent across visits). Proven by the census and the frames case's
  cross-origin rows, which ride real short payloads (236-row battery
  all-green three times over).

The battery grew one honest row to prove the ceiling on the floor
(subtitles case): an over-cap synthetic drop through the REAL panel path
lands the fail toast and renders no bomb cue. Battery note: run 1 came
back with two robust-case clock-row fails (hidden-flush, checkpoint
cadence) — clean captures (no console/page errors, shell present), a green
isolated rerun of the case, no src path into those rows, and neither recur
in three subsequent all-green runs: environment-correlated scheduling flake,
recorded so the next reader does not chase a ghost. Proved on 3 consecutive
all-green runs (236 rows each, ~86s).

**The Native-first bar law ledger — batch 1 (Nov 2026, user-directed "open a
ledger for Native-first implementation bar law audit exploring the first
sweep batch"; post-`6bbe8a3`, audit-clean, record-only).** The law (§5.1)
became a receipt-bearing ledger: the first sweep batch audited the whole
tree against it in three planes — the day-of-law delta, a per-module
machine inventory, and the residual manual-engine roll — and certified the
tree audit-clean. Artifacts: `check/.tmp/law-ledger-batch1.mjs` (the
comment-stripped inventory; uncommitted per sweep convention), **one
census addition**: `RegExp.escape build sites = 4` (the two
`AD_HOST_RE` arms in entry.js, the two `SUBTITLE_EXT` assemblers — the
reasoning-commit row pinning the totality adoption: a future table entry
with a metachar must degrade as a literal, never reinterpret the grammar
or throw at `RegExp` construction; a hand-dot-escape twin or an
unescaped assembler returning is the law regression the row catches).
Measurement note for the inventory class: template-interpolation content
COUNTS as code (`RegExp.escape(ext)` lives inside a template literal;
a naive comment-strip ate it until the stripper lifted `${...}` contents
out of the backtick span before dropping it).

1. **The day-of-law delta audit.** Every src commit between the loop-body
   walk (`d9e229f`) and the law commit (`6bbe8a3`) — 7 commits, 15 files,
   +252/−124 — classified from the diff, each native-ward, subtraction, or
   a recorded prose/docstring correction: `20b07da` (shell.js docstring
   only — the measured same-value skip), `5479871` (the four shell-plane
   flag fixes: the S7 R4 divisor `/ 1%` → `/ 100%` one-line, S2/S3/S6
   prose), `eb90825` (flashElement retirement, pure subtraction),
   `a85dbc0` (the two delegation winners — forgevtt's packed-key sort
   verified live in working src as `keys.sort()` on the `Float64Array`,
   comparator-free per spec, and entry.js's compiled `AD_HOST_RE`
   alternation with node-verified parity incl. the trailing-suffix trap),
   `29906fb` (`RegExp.escape` ×3 build sites + the `typeof data.path`
   admission + the `Number.isFinite` stamp gate), `bcb4dc0`
   (`randomNonce()` + its 3 consumers), `b8e53c9` (the five uBO
   admission gates), `6bbe8a3` (the law itself, AGENTS only). No commit
   regressed toward hand-rolled work; the delta is the law's own history,
   not a violation pool.

2. **The machine inventory** (23 modules; 16 ride the counted
   native-operator vocabulary, classified by verdict not by raw counts):
   - **Native-delivered** (the implementation IS the operator: detection's
     ONE `matches()` probe per hop; resume's `Map.groupBy`
     path bucket + `toSorted` + seven `isFinite` gates; page's bridge
     with `withResolvers` + `AbortSignal.any` + the truncation
     `slice` caps; subtitles' escape-built tables + `URL.parse`
     admission + the decode belt; media's `URL.parse` null-guard;
     actions' `Object.groupBy` pointer-intents; panel/toast's
     `replaceChildren` pooled clears; forge's `closest` press-arm and
     kernel/entry/core's operator-floor sites).
   - **Platform-API planes** (primaries are platform APIs the operator
     vocabulary never counts; zero counted native hits is expected, not
     a violation): dom (ResizeObserver/MutationObserver/FsGate — the
     native observers story), runtime (the `scheduler.postTask` façade —
     the native scheduling engine), store (the GM storage plane and its
     echo contract), inject (`adoptedStyleSheets` + the `@container`
     pockets), discovery (presence gates over MutationObserver), config/
     contract/ui/shell (source-table derives, EventTarget Fan
     construction, composition — init/interaction-rate loops in the
     loop-body walk's recorded classes).
   - **Manual engines, law-clean through receipts**: forgevtt's scanner
     (the C++-ops A/B + wave-2 T2 measured declines; intakes shape-total;
     its one native adoption = the packed sort), page's
     Levenshtein/`hashEntry` (no native in-realm equivalent; band-bounded
     over short keys; the string planes R4/R6-proven total), resume's
     stamp comparators (the R3 `isFinite` gate over the immortal shape).

3. **Verdict: audit-clean.** The residual manual set is exactly the
   recorded declines — nothing on the tree violates the bar, no manual
   engine duplicates a named native op, and every external-data intake
   carries its admission gate. Next batches append to this ledger per
   the delta-audit shape (each src commit classified at its law
   surface), instead of re-walking the whole tree.

**Ledger batch 2 — the subtitles family (Nov 2026, directed batch; two
seed-clamp adoptions + the CSS intake receipt; proven on 3 consecutive
all-green runs, ~86s each).** The family read at its own intakes with the
law's two-halves bar: the manual engines (forgevtt scanner, the rVFC
sampler, the placement derive) ride their recorded receipts unchanged; the
new ground was the three state grains that consume FOREIGN-WRITABLE
storage at their seeds. **The seed-bypass class — adopted (2 adoptions).**
Both `SubtitleSyncState` and `SubtitlePlacementState` clamped their
COMMIT intakes (`set()`'s ±`SYNC_BOUNDS`, the steppers' 0–100) but their
seed paths — the field initializer, `#resolve()`'s entry-grain read, and
`readPlacement()` — consumed storage values past the same bounds: a
hostile `pf:configs` key or resume entry could ride a ±1e8 sync offset or
a 1e7 placement override straight into the render math a commit could
never reach (cues shifted out of existence, slots pushed off the picture —
bounded damage, but the bound the owner already owned was not applied at
every intake). The adoptions are the same native `clamp` op at the same
bounds, three one-line sites, no new machinery; legit storage (steppers
write in-range) is byte-unchanged. **The CSS intake receipt (row added,
no adoption).** `SubtitleStyleState` writes stored size/color/shadow/
font/stroke strings into custom properties via `setProperty` — the floor
probe (a battery row after the over-cap refusal row) replicates the exact
call with hostile token streams (`url()` fetch attempts, a selector-shape
value, an overflowing unit, an unterminated string): computed color falls
back to the sheet default (IACVT), computed font-size reads 14px, and the
before/after `performance` resource census moves ZERO — the consume chain
(color/font-family/font-size/text-shadow/-webkit-text-stroke) paints
only, so the CSSOM value parser is the total engine and the string
pass-through degrades safely; a `url()`-carrying custom-property value
has no fetch surface on this floor. **The astral truncation boundary
(node-verified, no change).** A `.slice()` cap can split a surrogate pair
(locally ill-formed); the title strip's u-flag Script regex removes the
lone halves whole, so every stored/bridged context value stays
well-formed after truncation — the R4 record re-derived at the new cap
sites. The remaining family intakes re-verified against their landed
records: the ingest ceiling + `URL.parse` admission + decode belt +
`#tryRestore` string admission (b8e53c9), the scanner's shape-total
digit-only fields, and `MAX_SLOTS`' active-set bound over any parsed
list.

**Ledger batch 3 — the inputs family (Nov 2026, directed batch;
record-only + one battery row, no src adoption; proven on 3 consecutive
all-green runs, ~86s each).** The family read at its own intakes with
the law's two-halves bar: the manual engines (ScrubStroke's
coalesced-sample wash, SwipeStroke's transform writes, the pinch
comparator, KeyHoldSession) ride their recorded receipts unchanged
(saturation/loop-body swept, rate-bounded, or the feature's semantics);
the question was the EVENT-STREAM plane — page-originated event payloads
whose numeric members a hostile page can synthesize with garbage, and
every math sink they feed. The full intake trace: the engine's numeric
reads are `clientX/clientY` (press/move → pointer tracking, ScrubStroke
samples, the hold-cancel distance), `deltaY` (trackpad pinch — sign
read only), and the detail members forge itself re-spells from those
raws (`dx`, the velocity filter); `movementX/movementY` are consumed by
ZERO src code. The sinks behind them all own their bounds: ScrubSession
accrues `#pendingDelta` and commits `clamp(currentTime + pending, 0,
duration)` per rAF (clamp returns NaN for NaN input, but NaN is
unreachable per the premise below); `scrubToLatched`'s unguarded clamp
is the same shape and unreachable on the same grounds (media's
`#clampTarget` carries the explicit isFinite gate: cold duration 0 →
target 0); SwipeStroke writes the drag number into `translateY(px)`
strings the CSSOM drops silently when unparseable, and `easeTransformTo`
keyframes read the clean computed `#baseTransform`, never a hostile
value; pinch dispatches `detail.direction` — a string derived from
compare result, no number crosses; the wheel handler reads the deltaY
sign only. **The load-bearing premise — the IDL conversion IS the
native admission gate (pinned by a new gestures battery row).**
`PointerEventInit`'s `clientX/clientY` and `WheelEventInit`'s `deltaY`
are non-unrestricted doubles: a synthetic `new PointerEvent("...",
{ clientX: NaN })`/`{ clientX: Infinity }`/`{ clientY: NaN }` and `new
WheelEvent("wheel", { deltaY: NaN })` all throw TypeError at the
dictionary conversion (measured, real realm, the row machines all four
rejections against a finite-control ACCEPTED so it cannot pass
vacuously) — a hostile page cannot deliver a non-finite coordinate into
the engine at all. **The measured witness: `movementX` is an
unrestricted double and rides NaN through** (the row carries it as a
non-gated attempt) — inert by non-consumption today, recorded so any
future engine reader of `movement*` knows that intake is NOT
engine-gated and must carry its own bound. Finite garbage beyond the
gate (1e308 coords, huge deltas) degrades through the same
bounds-owning sinks: seek clamps saturate at the duration, a
`translateY(1e9px)` string is real CSS and renders off-picture only for
a session the user is already driving. No gate belonged in the engine.

**Ledger batch 4 — the kernel/discovery plane (Nov 2026, directed
batch; record-only, audit-clean, no rows, no src; one green battery run
(~86.4s) as the receipt since nothing gate-relevant changed).** The
family read at its intakes with the law's two-halves bar. The kernel
plane's intake map, exhaustively: **the storage reads** — `debug.logs`
(boot truthiness-OR with the hash tag, the mirror's strict `=== true`
behind the value-neutral compare latch, the menu's boolean flip), the
`pf:diag` echo (the value is NEVER read — the delivery itself is the
one-shot trigger, exactly the sweep-#10 "no read ever re-acts"
contract, and `dumpFrameState` stringifies own-realm data only: realm
label, `getDomainKey` of the platform hostname, `fullscreenElement`'s
tag name, `=== true` booting compare), and entry's first-run chain
(`meta.firstRun` truthiness for the welcome pending plus the two legacy
names each swept once, one `false` write, the hint flow bounded by the
1.2s cap + the interaction abort — the feature-timer class). Every sink
is a truthiness or strict-compare read; the configs getter's
`isSafeKeySegment` read-path guard (sweep #10) covers the descent;
manager-parsed docs carry no getters/Symbols; so a hostile truthy value
flips debug on (bounded by the disabled-logger cost record) or shows
one welcome hint — nothing crosses into numeric math, object descent,
or a throw surface. **The DOM plane** (discovery.js, detection.js)
delivers platform-computed numbers only: rects under the two
witness-absence belts (`meetsMinSize` fails CLOSED — catch returns
false, no boot; `isOnScreen` fails OPEN — catch defers to the
screening gate's optimism, the recorded census class), ResizeObserver
entry boxes, unsigned-long `videoWidth/videoHeight` with log-only
consumers, and `matches()` over the constant ANCHOR_PROBE list — the
C++ selector engine. No page-authored string/number crosses as data
anywhere in the plane. **The machine surfaces** (MenuCommands click
call sites, the frozen `AdoptionHome` identity, the derived
`GESTURE_EVENTS` handles the menu resets dispatch) carry no foreign
intake. The negative direction closed too: every catch in the four
modules is a recorded lifecycle/witness class (boot-failure
log-then-continue, the entry bridge install belt, the two rect belts,
the URL skip-probe guard, native dispatch isolation) — none guards a
hostile-data sink, so there is no admission-gate gap hiding under a
belt. No adoption and no row: the eviction classes here are
already covered by standing coverage (the gm case's foreign-write
debug-flip mirror and the diagnostics-reach rows), and the shapes are
statically total.

**Ledger batch 5 — the shell plane's top modules (Nov 2026, directed
batch; one adoption — the filter seed clamp; proven on 3 consecutive
all-green runs, ~86–89s each).** The family read at its intakes:
shell.js, media.js, resume.js, filter.js. **The adoption** — the
seed-bypass class (batch 2's) regROWN one grain over: `FilterSession`
carried the same shape `SubtitleSyncState`/`SubtitlePlacementState` had
— commit intakes bounded (the panel Stepper's clamp-at-every-write-path
`roundTo(clamp(parsed, lo, hi))`, consuming the `FILTER_SCHEMA` row's
own min/max) but the STORAGE SEED bypassing the same bound: `#load()`
accepted any finite stored value, so a hostile `pf:configs
filter.brightness = 1e9` applied `brightness(1000000000%)` straight off
the video at boot (paint-bounded damage, but the bound the schema row
already declares was not applied at every intake). The adoption is the
one native `clamp(num, FILTER_SCHEMA[key].min, FILTER_SCHEMA[key].max)`
at the seed — no new machinery, legit storage (steppers write in-range)
byte-unchanged. **Per-file verdicts.** shell.js: the one non-DOM read
is `getSetting(edgeToEdge) !== false` (boolean semantics; the
cssVarSyncer's map-diff write-on-flip guard is the measured substrate
record); the boot/watcher lists and the frozen `AdoptionHome` carry no
foreign intake. media.js: zero storage reads — the entire module rides
the media element and the gesture/API callers (scrub/seek targets are
the batch-3 sinks); the metadata build is the recorded native-total
pair (`document.title` trimmed into `MediaMetadata` — platform data,
no throw surface — and the `URL.parse`-null-guarded poster artwork).
resume.js: the restore chain is bound-complete — the whitelist entry
projection + the `Number.isFinite` stamp gates (29906fb) + the
`subsUrl` string admission (b8e53c9), the tracked `subOffset` read
served unclamped to exactly one render consumer that carries the
batch-2 clamp, and a hostile huge `position` restore value clamps at
the media sink (`#clampTarget`'s duration clamp); `updateSubOffset`'s
write is caller-bounded (the sync grain clamps at commit). The one
intake beyond these is the metadata Witness observers reading
`document.title`/`video.poster` — platform strings at fingerprint-compare
rate, R4/R6-proven total. No roster moves needed: census unchanged.

**Ledger batch 6 — the chrome family (Nov 2026, directed batch; three
adoption sites landed in resume.js — the History render's unadmitted
feed; proven on 3 consecutive all-green runs, ~86.5s each).** The
family read at its intakes. **config.js: total, stays clean** — the
SETTINGS_SCHEMA is all bool/options rows, so `coerceSetting`'s two arms
(`typeof value === "boolean"`, strict `options.includes`) annihilate
every wrong-type stored value including the zoom row's `[0.9, 1, 1.15,
1.3]` (the batch-2-era "no numeric rows" note still holds verbatim:
`panelScale` landed as an options row, not a number row); the cache is
seeded/refreshed/set through that one coercion, so every
`getSetting()` consumer (the gesture toggles' truthiness read, the
`stepSeek` options member × the streak clock, `style.zoom` = a
coerced member) trusts it as recorded. The SettingsSection stepper
branch is dead for the current schema — a future number row must add
its coerce arm in the same commit as the row (the schema's own
docstring demands the single edit; recorded so the passthrough
fallthrough is never taken as a number admission). **panel.js: total**
— every text surface is `textContent`/`replaceChildren` (no markup
vocab anywhere; `formatTime`'s `!(seconds > 0)` gate is a total numeric
intake — NaN/strings/negatives all read "0:00" — and a 1e308 duration
truncates through the bitwise ops in place); the zoom read is coerced;
the `#rollbackTo`/build-rollback belt is the recorded release-tail
class; the CloseWatcher lattice is armed-state-rechecked inside its own
listeners. **ui.js / toast.js / inject.js: no foreign intake beyond
their recorded surfaces** — the DOMParser-not-innerHTML belt and the
document-keyed icon cache, the pooled toast payload refills,
`ensureViewportFitCover`'s beltless totality (regex test + literal
replacement + `setAttribute` — the C2 census's zero-dynamic-replacement
record is exactly why no hostile meta content can throw any of the
three ops), and the monotonic `@resource` upgrade with its bad-
`replaceSync` keep. **The one real gap — adopted (3 sites,
resume.js).** The History card's render is the family's downstream
consumer of the resume doc, and the store's two foreign arrival seams
(`toFixedShape` for a fresh adoption, the LWW update walk for a known
entry — inside the one `#mergeRaw`) admitted `domain`/`title` as-is:
a hostile `pf:resume` doc with `domain: 5` rode straight into
`formatDomain`'s `.charAt(0)` — a TypeError inside the panel render
(the Fan isolation contains it, but the history row is broken and an
uncaught error sentence is on the page surface). The adoption is the
`subsUrl` admission shape (b8e53c9: refuse outright, never
String()-coerce into "[object Object]" garbage) applied at BOTH seams —
string-field admission for `domain`/`title` — plus the R3-class stamp
gate extended to the LWW branch: the copy loop ran BEFORE any
reshaping, so a hostile non-finite `updatedAt` won the compare and
rode into the known entry, the immortal shape the R3 floor probe
measured; `stampOf` (awaiting the projection's epoch-0 degradation)
now anchors the second seam too, and the comment records the honest
posture — a finite beyond-horizon stamp stays the R3 posture, not
re-decided. Our own writers are untouched: `createEntry` routes through
`toFixedShape`, and the bridge context is type-gated upstream
(`mapContextPayload`). Census unchanged. *(Revision, Dec 2026: the
`ui.panelScale`/`ui.compact` rows this batch audited have since retired with
the stage-automatic panel scale/compact adoption (§4); the coercion verdict
holds for every row that remains, and no numeric row exists today.)*

**Ledger batch 7 — the shared planes (Nov 2026, directed batch;
record-only, audit-clean, no rows, no src; one green battery run
(~86.6s) as the receipt).** The last family without a dedicated law
pass, read at its intakes. **core.js: no intake** — the zero-import
leaf is pure functions: `clamp` (the batch-2/5 admissions' own op),
TUNING constants (own tables), `formatTime` (`!(seconds > 0)` is its
total numeric intake — the batch-6 record), the two-name media-error
classification. **runtime.js: no intake** — scheduling/scope/Fan
control planes take no external data; the timer/deadline classes ride
named constants and the batch-3-recorded engine commitment (N2's
computed-delay totality note stands for any future caller).
**dom.js: DOM-shaped observations only** — the shared mutation feed
delivers platform records to its recorded four subscribers, DomPool
recycles feature-owned elements, ReferenceBox's one read is
platform-computed geometry, FsGate reads only the fullscreen API —
nothing the host page can author as a VALUE crosses (the C2b fragment
record and the E-axis filter-locality premise already pin the feed's
shape). **page.js: the context plane — measured and gate-carved.**
`getDomainKey` reads the platform hostname; the bridge context carries
its three field admissions (`looksLikeContextResponse`'s domain gate +
`mapContextPayload`'s path/title in-map strings, slice-capped 2048/512
— the R5 adoption); `ownPageContext` reads platform strings; hostile
window `postMessage` spoofing the bridge vocabulary is structurally
narrowed — every route source-checks (`window.parent` for ready/relay,
`iframeRegistry.child(event.source)` for context requests plus the
string-typed nonce, origin/`isOwnFrame` for the tie-break arm), and
the context REQUESTER narrows more than that: it listens on its own
dedicated MessageChannel port, a channel the page cannot hold, so the
answer surface is channel-structural; `hashEntry`/`stripNonAscii`/
Levenshtein ride the truncated/band-bounded shapes the audits
measured (the length-diff early exit + rowMin band prune + the
`domainsMatch` ordering gate mean hostile-scale operands exit before
the DP runs; only our own capped path/title strings ever hash).
**store.js: the sweep-#10 record re-derived live** — `loadJsonObject`
is the truthiness-object read (arrays pass `typeof "object"`, and each
consumer gates: `isValidStore`'s `Array.isArray` refuses an array
resume root, the configs walkers make array segments inert, and
JSON-parsed docs cannot carry prototype-traversal getters — the
`isSafeKeySegment` guards hold both read and write descents);
`gmSetValue` passthrough serves only tree-shaped values; the echo/
`randomNonce`/grant-guard rows are the recorded surfaces. No adoption:
every shared-plane intake either rides a landed gate or is native-total
in the recorded shape.

**Law-ledger close-out (Nov 2026, user direction "close ledger";
closes at family depth — every src module family has carried its
dedicated pass).** Seven batches, the tally: **batch 1** the whole-tree
audit-clean certification + the census's `RegExp.escape build sites`
row; **batch 2** the subtitles family — two seed-clamp adoptions
(`SubtitleSyncState`'s field seed + `#resolve()`, `readPlacement()`)
plus the CSS hostile-value IACVT/no-fetch receipt as a battery row and
the node-verified astral truncation note; **batch 3** the inputs
family — the event-stream IDL conversion pinned as the engine's native
admission gate (gestures row: the four rejectable init members + the
unrestricted `movementX` witness) with the intake map audit-clean;
**batch 4** the kernel/discovery plane — the intake map exhaustively
total (storage truthiness/strict-compare sinks, platform-shaped DOM
numbers, machine surfaces) and every catch reconciled as a non-data
belt; **batch 5** the shell plane's top modules — the filter seed
clamp (the seed-bypass class's third catch) with resume/media
bound-complete; **batch 6** the chrome family — config/panel/ui/toast/
inject total, three `pf:resume`-doc admission sites adopted (string
fields at both `#mergeRaw` arrival seams + the LWW stamp gate); and
**batch 7** the shared planes — core/runtime intake-free, dom
platform-only, page gate-carved (the channel-structural requester
narrowing recorded), store per sweep #10. Net adoption ledger:
**six src adoption sites over five landing classes** (the seed clamp
×3 catches, the string-field admission ×2 seams, the merge-stamp gate
×1 seam, the trust-gated `randomNonce` totalization, the three earlier
robustness-wave gates) — all one-native-op, no machinery, legit flows
byte-unchanged. **Protocol going forward:** per batch 1's shape,
future src work appends as per-commit delta classification at its law
surface instead of tree walks — and anything on this tree violates
the bar only if a live intake grows, so *every new external-data
intake must land with its admission gate in the same commit, and its
_consumer-side sink_ naming why manual reads are total.* **Reopen
rule mirrors the redesign-verdict ledger:** reopening (a new audit
series, a batch against the whole tree again, or re-litigating a
recorded decline) needs explicit user direction AND fresh code-level
evidence; recorded declines stand.

**The Firefox 160 release floor probe (Nov 10 2026, release-day batch;
user direction "read the 160 release notes and explore a batch";
post-`e8f3570`, record-only + one docstring correction; audit-clean).**
The fleet engine moved: the machine's Firefox is 160.0, so the battery
gate itself now runs the shipped bundle on 160. Artifacts:
`check/.tmp/firefox160-floor-probe.mjs` (10 axes — G0 grain, OP
operator ledger, CSS template check, TYPESETS types-slice shape, LIFE
Page-Lifecycle vocabulary, MQ fullscreen media queries, IDL admission
gates, ENGINE substrate facts, NEW160 platform deltas, OPRAW/DRIFT/
MOVEMENT raw-witness axes for the suspect readings) and `firefox160-
floor-report.json`, uncommitted per sweep convention. The 160 delta
review first: SpeechRecognition (on-device, desktop) shipped —
presence/shape recorded (`SpeechRecognition` + `webkitSpeechRecognition`
both functions, constructor works with defaults `lang: ""`,
`continuous/interimResults: false`, start/stop + the four event
props), no tree scope direction carries it; the
`::-webkit-input-placeholder` alias works (its computed
`::placeholder` color reads the alias row) — the HUD sheet spells
`::placeholder` nowhere, zero vocabulary surface; the
`MozScrolledAreaChanged` removal — zero matches in src (grep); the
experimental surfaces (`<video loading="lazy">`, render-blocking,
Typed-OM arithmetic) are off by default and out of floor scope.
Premise re-witness, one per axis: **G0** both clocks quantize to
exactly 1ms (unchanged); **OP** the R7 operator-floor ledger is fully
present on 160 (RegExp.escape/URL.parse+canParse/Promise.withResolvers
+try/Set algebra/iterator helpers/array copy verbs/findLast/hasOwn/
both groupBys/iso methods/structuredClone/randomUUID/checkVisibility/
postTask+yield/vv) — RegExp.escape's escape phase now witnessed by raw
value (`"a+b.c"` → `"\x61\\+b\\.c"`, the spec's `\x61` leading-
alphanumeric prefix; the adoption sites compare nothing by hand, so
nothing there is touched); hostile groupBy keys still land on a null
prototype (R2 holds). **CSS** the closed redesign ledger's NOT-SHIPPED set is
still NOT SHIPPED on 160 (`corner-shape`, `interpolate-size`,
`text-wrap-style: pretty` all false — the reopen trigger did not
fire), and every adopted/shipped surface stands (balance, trim+edge,
zoom, view transitions, allow-discrete, scrollbar pair, snap pair,
content-visibility, contain, scroll-timeline, anchor trio, color-mix +
relative color, `:has()`, calc infix). **TYPESETS** the panel-motion
premise holds byte-true: `{ types: [...] }` drives `vt.types` as a live
`ViewTransitionTypeSet` (Set-like, not an Array, size 2, constructor
name read). **LIFE** the Page-Lifecycle retirement premise holds:
`freeze`/`resume` exposed nowhere in the page realm, `wasDiscarded`
undefined. **MQ** the FsGate premises hold: `(fullscreen)` and
`(display-mode: fullscreen)` both false, `(pointer: fine)` true. **IDL**
the batch-3 admission gates hold (clientX NaN/Infinity + clientY NaN +
deltaY NaN all TypeError, finite control ACCEPTED) — with the batch's
one genuine 160 delta: **`movementX: NaN` init no longer rides NaN —
it delivers 0** (finite init honored verbatim: 7/−2; default 0), the
measure-false sentence corrected in the gestures case comment (both
floors' readings recorded in that comment; the intake's inertness is
by NON-CONSUMPTION, not NaN passage — zero src consumption either
way). **ENGINE**: apply-args boundary still exactly 500,000 (fast path
green at 65536 = 13% margin unchanged); `moveBefore` cross-parent
still FLIPPED (no structural change toward the TypeError the prose was
warned not to harden); postTask delay-100 drift median 0ms max 1ms
(F holds); one MO callback across 5000 per-turn appends (E holds);
listener-throw containment in raw EventTarget delivery (D holds);
200-user-visible-before-background burst consistent (the precise
priority-choreography row remains the F-batch record). **Receipt:**
the battery's own three documented runs on 160 are the behavioral
floor proof — before any record landed, the 2.0.0 bundle shipped and
the FULL battery proved itself on the new engine (239 rows, ~86–89s),
then two more after the docstring correction (3 consecutive all-green:
88.6/86.3/86.6s). Probe lessons: the serialized-body law is enforced
at the page-realm stringifier (the first draft rode a node-side `body`
closure and every axis answered "body is not defined" — each axis body
is now fully self-contained); a CSS.supports declaration must carry a
property (color-mix read false until `color:` was prefixed); the
`RegExp.escape` verifier string ignored the `\x61` phase (verify by
raw value, not a recomputed literal); the drift axis's first shape
measured its own `setTimeout` cadence, not postTask (read inside the
task). Historical sweep records stay as date-stamped truth as
measured on 159; the gate's own floor moves with the fleet engine it
launches.

**The C++ budget small-run on Firefox 160 (Nov 10 2026, release day;
user direction "open the C++ budget small-run"; post-`4952c7c`,
record-only, no src change, audit-guard resolved).** The recorded
budget rows were all priced on 159 — the census-premise axes (C1
clock prices, C3 belt unit, C4 table units), the delegation declines
(D1 packed sort, D2 alternation, D3 Intl, D4 structuredClone), and the
wave-2 re-prices (T1 callback tax, T2 scanner twin). This small-run
re-priced each on the new fleet engine and re-asserted the parity
behind the two LIVE adoption sites (`sortCues`' packed-key sort,
`isAdHost`'s alternation) — an adoption's semantics must hold on the
engine that now ships it. Artifact: `check/.tmp/
cpp-budget-160-smallrun.mjs` + its report JSON, uncommitted per sweep
convention. The draft round consumed six probe-bug classes before any
recording — each now a harness lesson worth holding: (a) the
serialized-body law again (the first draft rode module helpers and
would have died "body is not defined"); (b) a `r & mask` indexing
off-by-one (4095 mask over a 4000-row corpus reads `undefined` — use
`r % rows.length`); (c) a "miss" arm that inherits the thrower's
condition (`thrower(i + 1)` goes even half the time — hit≈miss
hero-shape readings must assert the miss arm NEVER throws, e.g. odd
arguments only); (d) fresh `new RangeError` per throw is object+stack
construction (~290ns), not belt cost — preallocate the throw value;
(e) a parity comparator that checked the wrong record index
(`[0]` vs `[7]`) reported `parity: false` against correct engines —
line-check the comparator against the asserted rows; (f) sub-grain
raws (D2 re-arm 11ms, D1 packed 6ms, T2 8/15ms drafts) and a 50/50
junk-mixed corpus (dilutes the priced unit) fail the sizing/corpus
rules — bump passes to ≥20ms per arm and time the unit the budget
names; plus arm-order cold-pass bias (report the pass-2 pair, both
arms warm). Final values, one per axis:

- **(G0quick) grain unchanged**: `performance.now()` steps 1ms on 160
  (both clocks, re-derived live).
- **(C1) the deadline class's clock holds**: `Date.now()` 39ns,
  `performance.now()` 374–381ns (159: ~36/~425) — the zero-timer
  deadline class still rides the 10×-cheaper clock, unchanged in shape.
- **(C3) the belt unit holds**: preallocated-value throw-into-catch
  60–73ns/cycle; miss path ~1ns (159: ~52/~1.9) — the miss is even
  engine-freer on 160 and hits stay the rare-edge class; the ratio
  widened (recorded 28×, now ~60×).
- **(C4) table units**: `new Set(11 words)` 73–81ns (159: ~54, 1.4×);
  4-key hasOwn walk 16ns (159: ~20, holds); `Map.groupBy` over 10k
  rows/50 buckets 325–353µs (159: ~83µs — ~4× the 159 row). Linear
  scaling puts the store's real bound (the RESUME_MERGE at ≤2000
  entries) at ≤ ~70µs/merge, and the robust row (400 remote-adoption
  merges < 800ms) then carries ~30× headroom — the boot/interaction-
  rate classification is unchanged.
- **(D1) the packed-key adoption HOLDS and got cheaper**: parity 0
  mismatches, tie-stability true (50ms-wide bands exercised);
  packed 1ns/rec (150×190k = 26ms raw) vs comparator 24ns (23ms raw)
  — 25× (159: 4× at 8.4 vs 34). `sortCues` stands on the new engine.
- **(D2) the alternation adoption HOLDS and got cheaper**: zero
  disagreements over the hostile corpus incl. all trap anchors
  (trailing-suffix, apex, `adoubleclick.net`, sub-suffix); alternation
  10–11ns vs loop 51ns — 4.6× (159: 3.6× at 24.5 vs 90.5).
  `isAdHost` stands on the new engine.
- **(D3) the Intl decline holds**: concat 27–29ns vs
  DateTimeFormat 248–253ns (9×; 159: 23×) and DurationFormat
  633–706ns still shaping "1 hr, 23 min, 47 sec", not h:mm:ss.
  Declined on both price and shape, as recorded.
- **(D4) the structuredClone decline holds**: spread 29–35ns / JSON
  148–165ns / clone 628–695ns per flat record (159: 19/281/594) —
  clone still ~20× the spread (159: 31×), JSON ~5× (159: 15×); the
  gap narrowed but adoption stays far behind the walkers. Parity
  green after the comparator fix ended the draft's false negative.
- **(T1) the callback-tax premise holds**: numeric all-miss 20M ×8
  passes — manual 0.45ns/elem (73ms raw), the same predicate through
  a closure ~1.8ns, the verb ~0.4ns; parity miss + one-match control
  both true. Tax ≤ ~1.4ns on the JIT's best case on 160 — the manual
  walks still win on shape, not cost.
- **(T2) the scanner-twin decline HOLDS on rate, but the A/B's
  DIRECTION FLIPPED on this replica** — the one divergence recorded,
  flagged for any future re-open. The manual arm replicates the
  shipped `timecodeToSeconds` + `parseTimingLine` verbatim
  (slices/trimEnd/closure fielders included); 0 parity mismatches
  over timing and junk corpora; both-warm pass-2 numbers: manual
  188–204ns per TIMING line vs the 8-capture regex twin 132–136ns,
  stable across runs and arm order — the twin is the FASTER unit on
  160's replica, while the recorded 159 decline had the manual arm
  ahead (13.2 vs 27.2). Reconciliation is not possible: the wave-2
  probe files were consumed (uncommitted convention) and its per-line
  metric can't be re-derived — these numbers stand as measured, with
  the corpus-metric difference unresolved. The mixed reality (real
  tracks interleave ~50% text lines: 10ns manual / 30ns twin per
  junk line) narrows the twin's lead to ~19ns/line averaged, and the
  absolute saving is ~0.4–1.1ms against the ~11ms/1.1MB whole-parse
  ingest tripwire — single-digit-percent on the recorded rate axis.
  **The decline stands** (the walk-into-adoption threshold the series
  used was a measured win on the tree's real axes, not a direction
  flip at sub-decision scale), and the flip is now measured evidence
  on file for the reopen rule if the user directs a real adoption
  probe against the hotpaths tripwire.

Sweep disposition: record-only, no src change earned adoption — both
live adoptions hold with widened margins (D1 25×, D2 4.6×), every
decline's rate classification survives (C4's 4× groupBy bounded by
store-scale math; D3/D4 ratios narrowed but unchanged in direction;
T2's twin saving still single-digit-percent of the ingest tripwire),
and the two budget classes the probes priced (the cheap epoch clock,
the belt cost model) hold within shape on 160. Battery receipt: src
untouched; the batch rides one green full-battery run per the
record-only rule.

**The T2 reopen adoption (Nov 11 2026, user-directed reopen of the
small-run's flagged divergence; adoption landed).** The probe the
flagged row asked for: the real engine, both arms pinned to HEAD source
(ship = the pre-adoption charCode scanner verbatim, twin = that source
with `parseTimingLine` swapped for one single-exec regex twin), real
corpora plus the exact hotpaths tripwire corpus mirrored line-for-line
(`check/.tmp/t2-reopen.mjs` + report, uncommitted per sweep convention).
**Parity is exact on every collection**: cue-output JSON equality on
all four corpora + the 0.25-offset rebuild, and a hostile column
covering the manual scanner's every grammar asymmetry (the start-side
gap general `\s` vs the end-side `[ \t]`-only; the end fraction's
3-digit cap whose overflow becomes settings text — reproduced by the
twin's greedy `\d{1,3}` + free-tail backtracking; `000-->` traps,
NBSP/CRLF/FEFF shapes, leading junk, multi-arrow lines). **Measured
savings per parse, five alternating collections, bulk 40-parse
readings at ~0.2% resolution**: the tripwire shape itself
(19,349 cues / 1.07MB) **8.2ms manual → 7.2ms twin (12-15%)**, real SRT
(19k cues, two long text lines) 9.6-10.7%, prose-heavy 7.0-8.5%,
VTT-with-settings-tails 9.8-11.3%. The wave-2 direction flip was real,
not replica luck — but the honest instrument lesson surfaced first:
per-parse quantized readings at the 1ms page clock could not resolve
the 0.3-1.5ms delta (spread 0-14% across runs); bulk totals firmed it.
The wave-2 harness lesson also transferred: its "averaged ~19ns/line"
steer predicted ~1.8ms on the mixed corpus; measured ~1.0-1.2ms — same
ballpark. **Adopted in src** (`forgevtt.js`): `parseTimingLine` is the
single-exec twin with the `indexOf` pre-guard kept as the intake
admission gate (no regex runs on an arrow-less line — the same guard
the manual scanner opened with); `timecodeToSeconds`, `isDigitCode`,
and the code-point const table died with the verdict (−~90 lines, the
bundle −1KB). The 4-assembler `RegExp.escape` census row is untouched —
the twin is a module-constant literal, not a table-derived build.
Historical records above stay date-stamped truth as measured on their
floors. Battery receipt: 3 consecutive all-green full-battery runs
(86.8/86.5/86.5s, 239 rows).

**The detection native-walk batch (Nov 11 2026, user direction "make the
SDK registration more native and dynamic"; src — detection.js + check rows;
scope chosen: mechanism + new records).** The kernel A→Z audit had priced
the engine's probe shape (`ANCHOR_PROBE` joined list, one `matches()` per
hop); this batch moved the walk itself into the engine and grew the
registry on vendor receipts. **Mechanism (2 arms, one law).** The primary
arm is `closest(ANCHOR_PROBE)` — ONE C++ fewest-hops call answering the
nearest matching ancestor-or-self, covering light DOM AND shadow-internal
trees; the answer is the fewest-hops answer by construction (any
boundary-crossing match is strictly more hops), and the hop count
re-derives by the native parent walk over an in-tree ancestor-or-self (the
walk cannot overrun). The composed `parentNode`/`.host` walk stays as the
shadow-boundary arm for exactly the shapes `closest()` cannot answer — an
anchor above the video's shadow host, and detached videos — hop-ascending,
one `matches()` per hop, the fewest-hops law intact. Identity at the
matched element comes from `RECORD_PROBES` (each record's anchors joined
into one list; one C++ `matches()` call per record answering "any of this
record's anchors match"), registry order remaining the tie law, anchor
order internal to the join; the drift-guard null stands in both arms. The
join constraint is now written where the probes derive: an anchor must
carry no top-level comma (a separator spelled into an anchor would
silently become two arms under the record's name; a comma inside a quoted
attribute value is one selector to the engine and fine). **Two new
records, vendor-verified.** Shaka Player (`[data-shaka-player-container]`
leading `.shaka-video-container` — the Overlay constructor stamps the
dataset on EVERY programmatic use, ui/ui.js; the auto-setup div carries
the class, ui/less/containers.less) and OpenPlayerJS (`.op-player` — the
wrapper `createUI` injects on both the audio and video paths,
packages/player/src/ui.ts; the media's own `.op-player__media` stays off
the list, the 0-hop law). **THEOplayer verified and DECLINED**: v5
through v11 (the OptiView-era latest) all document the container as
`<div class="video-js theoplayer-skin">` (npm README + ui.css, both
releases read) — THEOplayer is Video.js-based at every release, the
existing Video.js record already covers the topology, and a
`.theoplayer-skin` record would be dead on real pages (the video.js
wrapper resolves nearer). **Check rows.** The sdk case gains the two stub
builders plus a shadow-boundary row: a video inside a custom element's
shadow tree under a `.jwplayer` div resolves Vidstack at the in-tree host
(hop 1), not JW at the boundary-crossing hop 2 — the composed arm
provable, and the fewest-hops law riding across arms. The hotpaths
adoption-identity budgets re-pinned to the new engine: **~1µs per
first-resolve** (1000/1000 in 1.0ms; was ~2µs under the hand composed
walk, ~5µs under the per-anchor loop) and **~60ns/hit** steady state
(6.0ms/100k). Battery receipt: consecutive all-green full-battery runs
with all 17 registry rows, no-fallback, Clappr, Laravel, and the
shadow-boundary row green.

**The registry-coverage batch 2 (Nov 11 2026, user direction "explore
next batch" → "adopt all 3"; src — detection.js + sdk case).** The
registry-verification method from the detection native-walk batch was
run over the next candidate ring: six majors not yet in the registry,
each verified from vendor source. **Three records added.** Bitmovin
Player (`.bmpui-ui-uicontainer` — `UIManager.ts` appends the UI
container into `player.getContainer()` beside the video, the sibling
relationship proven by the vendor's own display:none comment, the class
shipping 95× in the built CSS), Kaltura PlayKit (`.playkit-container` —
`_createPlayerContainer` stamps it, the README's
`playerContainer.appendChild(player.getView())` is the mount contract,
and the video's `.playkit-engine` stays off under the 0-hop law), and
NPlayer (`.nplayer` — `player.ts` line 75, the video appended directly
into the player el). **Three declines recorded.** dash.js (no container
vocabulary; `[data-dashjs-player]` rides the video itself — the 0-hop
law — and `_dashjs_player` is a JS expando), hls.js (zero DOM
vocabulary over the full dist), and Pillarbox (Video.js-based, covered
by the Video.js record — the THEOplayer verdict shape). Registry is
now 20 records; the sdk case carries a stub builder for each. Battery
receipt: consecutive all-green full-battery runs with the three new
stub rows green.

## 5. Conventions (the change bar)

1. **Native-first implementation bar.** Every new or rewritten behavior asks
   one question first: is there a Chromium engine operation or platform
   API that owns it natively? When there is, the implementation IS that call
   — no JS hand-off machinery may grow around it, and a manual engine that
   duplicates it is a defect, not a style (the operator-floor records name
   the vocabulary: `RegExp.escape`, `URL.parse`/`canParse`,
   `Map.groupBy`/`Object.groupBy`/`structuredClone`, the abort-composition
   family, `replaceChildren`, the C++ selector/CSS engines the probes
   priced; the substrate series is the receipts, re-read on V8 where the
   measurement is engine-dependent). Only where no direct
   native approach has been named may a manual engine be built — and THAT
   build must then be uBO-graded: every intake where hostile or over-large
   data can arrive carries ONE total admission gate (a typeof/length/shape
   read, itself a native op), so unbounded work, boot-reaching throws, and
   whole-value downstream consumers are unreachable from the outside. A
   manual engine is warranted native-side only through the audit series
   (saturation, C++-ops, callback tax, loop-body walk); the recorded declines
   stand until reopened with evidence, so the law cannot silently regress
   into hand-rolled work.
2. **Comments explain WHY with reasoning** — the rejected alternatives and
   the measured/probed finding. No restating code, no TODOs, no status
   adjectives.
3. **One owner per behavior.** A duplicate is either absorbed or, if both
   are real users, promoted into the shared plane. There is one registry,
   one response gate, one close path, one timer backend, one mutation feed,
   one storage watch contract.
4. **Everything machine-facing is derived from a source table** (§3 lists
   them). Adding an SDK = one record + check rows (the registry-coverage case
   demands a stub builder for every record, so the fixture promise is
   machine-enforced). Adding a gesture = one
   table row; the schema, bindings, and events derive.
5. **Stateful ownership = private classes.** If state is mutated in more
   than one public flow, it belongs to one object with `#`-fields, not to
   module-level lets. Given a choice between a stateful factory (closure
   machine) and a class, choose the class; keep the factory as a plain
   enclosing function only when one thin wrapper name must not change.
6. **Signal-scoped teardown.** Every listener accepts `{ signal: scope }`;
   teardown paths call `scope.dispose()` and nothing else; the single
   abort-fire tears everything down. Never build removal-list pairs. The
   deliberate-machines census holds this byte-true: every hand-rolled
   release/teardown machine now rides native abort compositions (an internal
   release controller per machine — `postTask`'s owner bridge (task signal +
   release), `DomSettleWait`, `DomWatch` (its subscribe release and its defer
   machine), the pinch wheel, Fan's own subscribe handle, the page.js pipe
   family (per-request settle signals, per-pipe entries, the bridge install
   mount), the panel's per-open dismissal scope, the layout-gate reveal and
   media-tap scopes, the entry hint's composite source, and the per-scope
   roots —
   its `{ once: true }`+`{ signal: release.signal }` composition detaches the
   owner listener natively on whichever path ends first), and the census of
   `removeEventListener` across src comes back empty: zero live manual
   removals remain, Fan's handle included — its handle now tears down by
   abort like every other machine's. The steady-state listener & observer
   census (sweep): 124 static registration sites (the count survives the
   shell-mount adoption byte-identical at the site level — the shell host
   module's one
   container childList observe swapped for the PfShellHost detached-window
   armed observe, a transient that never arms in steady state, so the
   steady-state observer count is one LOWER while the raw site count holds),
   28 at document/window
   level, zero manual removals — and every unscoped-looking site verified
   either `{ signal }` on a continuation line, an options-var binding,
   the panel's per-open dismissal scope, or a deliberate page-lifetime
   plane — three exist, all load-bearing: the bridge's ONE window `message`
   listener (`installContextBridge`; its returned teardown is consumed
   nowhere, the same page-lifetime arrangement as the kernel's shell-ready
   handle — sibling routes are isolated inside the single handler, and the
   two other page.js `message` listeners ride per-request settle signals),
   the FsGate singleton's three listeners (document `fullscreenchange` +
   the pagehide/pageshow pair on the document's *view* — those lifecycle
   events fire at the Window and never traverse the tree — with the `#doc`
   latch making a double script eval re-seed without stacking), and
   DomWatch's one page-level MutationObserver (the shared mutation feed IS
   the page plane). Everything else is scope-settled or element-owned —
   listeners on nodes the feature DOM discards ride natural GC teardown; a
   signal there would be ceremony, not scope. Per-state live table:
   pre-boot = bridge 1 + DomWatch MO + 1 visibilitychange + discovery's 3
   document media taps + the kernel's pageshow/pagehide pair (the resume
   arm retired - its reconcile duplicated the pageshow one, a product
   decision that holds where the events exist) +
   the entry hint trio (armed only in the first-run hint window) + the 4
   `watchStorageKey` consumers (the GM echo channel, not DOM events);
   live shell = resume's 6-event drive cluster + its IO + media's
   loadedmetadata listener + 2 witness MOs + subtitles' rVFC crank (an
   arm, not a listener) with its video RO/IO + 4 video events + 2 host
   gesture relays + ReferenceBox's RO/orientation/scroll + forge's
   machine-owned streams + the shell's document-level wires; panel open
   adds exactly the dismissal trio + the CloseWatcher close listener on a
   per-open scope; scrubbing adds zero listeners (the rAF commit chain is
   one callback swap, not a socket).
7. **Imports:** one per realm-form, combined; `shared` below package imports;
   module files import only downward across planes (kernel → contract,
   shell → shared/kernel-contract), never sideways into a sibling's consumer
   (the import graph is enforced by the flaws gate's isolated import
   smoke).
8. **No comments in check/ code beyond the why-docstrings it already
   carries; `installGMRealm` must stay a single self-contained function**
   (it ships as an executeScript payload — no closure references).
9. **ES target floor: Chromium 158.** `?.` chains, top-level field syntax,
   `data-transfer` file APIs, View Transitions, CloseWatcher — all in scope;
   nothing below the floor, no polyfill arms. `esbuild.config.mjs`'s
   `target: ["chrome158"]` is the build-side half of the same number, and
   the browser gate runs that artifact on the installed Google Chrome
   (the Chromium reference engine used as the validation baseline).
10. **Version is derived** (esbuild reads package.json). Header updates are
   interventions, not edits.

## 6. HUD design law (binds any visual change)

Still in force from the design process — rewritten ink-style by user direction
(the glass era's audit, budget, and contrast machinery are history below);
`src/shell/chrome/styles.css` is the only surface, scales/tokens
`@property`-typed, gradients banned in the HUD:

- **R1 Ink budget: zero `backdrop-filter` surfaces, anywhere.** Every sheet —
  panel, toast, and every in-panel control — paints opaque ink or a flat
  surfacing on top of it; the compositor never blurs video under HUD geometry
  (the glass era paid a per-frame `blur(16/24px) saturate(1.7/1.8)` on its two
  sheets plus a masked band; that cost is why ink won the resource audit). A
  `backdrop-filter` returning is a redesign decision with its own justification.
- **R3 One resting ink (`--pf-sheet: #0e0e10`), unchanged by focus** — opaque,
  content-independent; text legibility is a fixed material property (white on
  the ink ≈ 18.9:1, the 64% secondary ≈ 9.9:1 — both past WCAG AAA at 7:1 over
  any video). The `ui.glassTint` setting (Clear/Medium/Opaque alphas on
  `--pf-tint-alpha`, GLASS_TINTS) is *retired*: translucency was the only thing
  it could parameterize, and the glass era's two-state focus split was already
  retired before it. Stale stored `ui.glassTint` keys stay harmlessly unread
  (the schema coerce ignores unknown keys).
- **R4 Every scrollable sheet keeps its scroll edge** — the pinned panel
  header rides the one sanctioned gradient: solid ink at the rail fading down
  a 24px tail, engaged by the scroll timeline at `--pf-scroll-edge` only while
  content actually passes under it (0% at rest — the band paints nothing).
  No blur, no mask: with the sheet opaque the gradient alone carries the fade,
  and the weaker-era "one notch darker" derivation died with the transparency
  it arbitrated. The header box itself carries the sheet ink as an
  unconditional backing — the same value the sheet paints, so it is not a
  second surface and rest is byte-identical, while the band's visible work is
  the TAIL that dissolves content under the bar (the ramp alone left the bar
  transparent through the first 24px, so body text read through the tab
  labels). The band paints **no hairline**: the fade's ink tail is the whole
  edge treatment (the 1px bottom border it briefly carried is retired by
  direction — the bar stays clean under the tabs at rest and mid-scroll).
  The panel hides its own scrollbar (`scrollbar-width: none`), which
  makes the band the panel's whole scroll affordance; the bounded
  `.pf-history-list` nested scroller keeps its visible `thin` bar on purpose —
  it has no band, so the bar is its only affordance.
- **R5 Nested radii are concentric and derived:** container radius R with
  inset padding P → inset elements use R − P (panel 16 → strip/close 8 →
  tab 5). Derived, not chosen, so container changes stay correct.
- **R6 The panel (sheet) has the largest radius in the HUD (16px).**
- **R7 Section headers are title case** (no uppercase transform).
- **R9 Every HUD change needs a measured contrast assertion**, not a
  screenshot. The opaque ink makes the assertion content-independent (spectral
  ratios above); geometry (resting radii, control positions) may not move as a
  side effect of appearance work.
- **Automatic panel layout, no size setting.** The sheet's compact layout and
  scale resolve in the style pipeline, never from a stored preference: a stage
  container query lights the compact bus on small touch stages and steps
  `zoom` up the ladder (1 → 1.15 at ≥1400px → 1.3 at ≥2400px) on large
  players. `zoom` is a uniform geometry lane, so the R5 concentricity identity
  holds under it (visual radius / visual box = authored radius / layout box)
  and R9 ink is unchanged across the ladder; the panel's own density query
  keeps reading the unzoomed layout box, so density never re-flips because the
  sheet scaled (see §4's automatic panel layout batch). The toast pill, the
  other floating surface, rides the same stage ladder with a `pf-toast { zoom }`
  twin, so both keep their authored proportions together; on small stages the
  pill's containment is a base `box-sizing: border-box` (the 92% safe cap must
  hold on the rendered box, not content + padding) and the ≤480px band adds a
  *density* tier (13px / `4px 12px`) — the opposite semantic to the panel's
  compact reader, because the pill is never a touch target (see §4's automatic
  toast layout batch).
- The current set is **opaque ink + hairline border, nothing else**
  (separation from video is the `--pf-sheet-border` hairline alone — the rim
  era and the soft drop shadow died by direction, the shadow's glass-era
  48px ancestry with them), **zero linear-gradients with one sanctioned
  exception**: the R4 scroll-edge band is the single solid-to-faded
  linear-gradient — the only gradient permitted in the HUD. **No inset white
  highlights anywhere** — the rim era (`--pf-header-rim`, `--pf-sheet-inner`'s
  rim insets) retired by direction. Zero blur layers, zero shadow layers.
- **Quiet Glass geometry, motion and figures (see §4's redesign batch).**
  The panel sheet carries `corner-shape: squircle` at its authored R6 16px
  radius — the one surface whose size makes the superellipse read as a
  material choice; the derived R5 controls (8/5px) stay round and the toast
  is a stadium radius where squircle is degenerate. Panel motion is the
  sheet's own directional CSS: enter on the dedicated `--pf-ease-spring`
  sampled spring, exit on Material's emphasized-accelerate; the toast and
  cue lanes keep the micro lane, and the capsule/checkbox keep
  `--pf-ease-bounce`. Numeric readouts (`.pf-history-meta`) ride
  `tabular-nums`. None of the three touches R1 ink, R4's single gradient,
  R5/R6 radii, or R9's contrast — R9's geometry assertion now extends to the
  reshaped corners.

The HUD token sweep (census) re-derived the token plane from both sheets
(styles.css + inject.js's compact band), comment-stripped: **zero orphaned
tokens** — every declared `--pf-*` has a reader, with one census-relevant
shape: `--pf-compact` is read through a **container style query**
(`@container pf-compact-bus style(--pf-compact: 1)`) rather than `var()`,
so a var()-only counter would misreport it dead. Six tokens read without a
sheet declaration, all legitimate: the five `@property`-registered ones
(`--pf-cue-top/left/x`, `--pf-media-paused` — registration provides the
initial value, e.g. the paused-opacity dampener is correct before any JS
write arms) and the vv pair (`--pf-vv-height`/`--pf-vv-inset-bottom`),
whose only writer is the coarse-pointer-gated vv mirror (shell.js) whose
readers exist only inside the `(pointer: coarse)` bottom-sheet block, with
the var() fallbacks being exactly the spec-spelled `100vh`/`0px` neutrals
the pinch-guard defers to. Ink law re-census: exactly one `linear-gradient`
in the sheet (the R4 scroll-edge band), zero `backdrop-filter`/`box-shadow`
(the two other grep hits are R1's own tombstone comments). The z doctrine
tokens hold their declared order (`--pf-z-hud` 2 < `--pf-z-toast` 3 <
`--pf-z-panel` 4) and the R5 radii chain its derived values (pill 999,
lg 16 → md 12 → sm 8 → xs 5).

## 7. check/ — the testing tool

`check/run.mjs` is the repo's one testing interface. Gates run in order and
stop at the first failure:

1. **syntax** — parse-only V8 check of every src module (parallel children).
2. **flaws** — repo eslint + isolated module-import smoke per module.
3. **census** — the executable census: the recorded AGENTS.md counts
   (ten Fans, eleven Scope roots, the zero-timer pipeline, zero manual
   teardowns, the empty-catch belt, the wall-clock reads, the network
   egress floor) re-derived statically as literal occurrence counts over **comment-stripped** source —
   prose that names a pattern (`runtime.js` mentions `catch {}` in a
   docstring, `kernel.js` names `removeEventListener` in a comment) must not
   count, so a naive grep would misreport the record. Each row carries its
   why-docstring: a red row is answered by updating the gate's expect **and**
   the AGENTS.md census in the same commit, with the change's why — never by
   bumping the number alone. The error-path A→Z sweep classified every
   throw/catch under comment-stripped src (5 throws, 34 catches) into
   eight named classes, each with its why: **throw-through** (media's
   PiP rethrow non-benign after the AbortError/NotAllowedError filter —
   its one caller presents the failure; media.play's non-benign arm moved
   to a debug log once no caller owned a surface, the §3 media bullet's
   measured record), **release-tail bare
   catches** (panel-section destroy loop, MediaSession destroy belt,
   forge's two pointer-lift races — teardown must complete, not report),
   the **Scope isolation site** (`#runDisposer`: catch-log-never-rethrow,
   the only machine given that verb), **witness-absence fallbacks**
   (discovery's rect try/returns, page.js's cross-origin contentDocument
   subtree-end — the skip probe's old belt-owns-the-contract left this
   class when its unwitnessable top read became a plain return),
   **port-lifecycle races** (the bridge's five postMessage/port sites —
   re-establish the pipe, not an error path), **log-then-continue
   persistence** (resume/store persist, inject's monotonic resource
   upgrade, panel's build rollback+toast, subtitles' three-stage #fail
   toasts, entry's bridge-install isolation with the probe still
   running), **feature-degrade** (CloseWatcher null with the keydown
   path still dismissing, DOMParser belt, session-metadata skip until
   the next key change), and **fan-out isolation** (dom-watch's
   per-subscriber belt; the bridge dispatch's `reportError` rehome —
   the platform's own out-of-band report verb keeps deliberate error
   sentences on the page error surface the audit ledger reads, while
   sibling routes inside the dispatch stay isolated). Tool-facing
   metric this feeds: the browser cases fail on any page error, so a
   rethrow or reportError sentence must always be deliberate by
   construction — the classes are the map behind that ceremony.
4. **bundle** — real esbuild build (version derivation) +
   artifact shape validation (header fields, IIFE shape, css companion) and
   the manager-contract pins: the exclusion list only ever rides the strict
   `@exclude-match` surface, `@downloadURL` stays present for the updater,
   exactly the 2 `@connect` lines ship with the `*` umbrella among them (the
   census's network block's header half — a dropped umbrella kills every
   user-supplied subtitle URL against CORS with no error a user could act
   on), exactly 1 `@resource` ships (pfStyle; a second resource is new
   manager-lifecycle egress), and the HUD class-vocabulary agreement scan — every `pf-*` class the
   source JS spells must have a reader on `styles.css` (the one sheet; the
   retired inject-side pocket carrier is gone and the corpus follows it) (a class no CSS consumes is a dead vocabulary token, the same
   audit shape as the grant-coverage check; `pf-debug` is the
   `DEBUG_HASH_TAG` vocabulary, never a class, and trailing-hyphen tokens
   are template id prefixes); plus the sheet-fidelity row — the shipped
   sheet must contain no grammar-token glue (`)and(`/`) or`-family after a
   `)`, `)[+-]` for the calc infix), the signature of a minifier regression
   that shipped the two compound coarse-pointer media rows inert — the
   mobile coarse bottom-sheet block and the landscape coarse compact-panel
   block never applied, and the two calc infix glues inside the bottom-sheet
   block died double-covered, dead rows owning the glued declarations.
5. **browser** — real browser + real bundle in a GM realm: real Brave
   (Chromium 159 stable engine)** headless, driven by chromedriver (this branch's
   floor is Chromium 158; the battery validates on the reference engine's
   latest stable). Proves: boot, gesture contract, media semantics,
   resume, menus, GM env, frame scenarios, subtitle picture anchoring, edge
   robustness. ~2 min.

### Browser gate mechanics
- **Row statuses are binary: only an explicit `"pass"` passes.** A case file
  returning a boolean or shorthand status reads as fail (a real failure this
  once shipped as a false row the aggregator skipped past, and four
  all-green runs stood behind it).
- Launch ladder: **major-matched chromedriver** from the disk
  (`~/.cache/selenium/chromedriver/<plat>/…`, selecting the driver whose
  major equals the installed Google Chrome's) → Selenium Manager behind it,
  always (chromedriver is major-locked, so a mismatched binary refuses the
  session outright; the selector skips `/opt/homebrew/bin/chromedriver` when
  its major does not match). The `ensureChromiumDriver()` probe prints the
  resolved driver and the browser version, and a real-session sentinel
  (`window.__checkReady === true` via `return`-ing script — expression-only
  bodies return `undefined`, the historical bug) proves the session before a
  case runs. Headless Chrome rides `--headless=new` with
  `--window-size=1440,900`, and the window rect is re-asserted with the
  native `setRect` command at session start and per case. Headless Chrome
  reports a `HeadlessChrome` UA and a populated `navigator.userAgentData` —
  probes read `navigator.userAgent` / read-only feature probes either way;
  startup-tab hygiene closes any session-restore
  extras; `navigate()` verifies the landing (origin+path, one retry) because a
  `get()` that resolves before navigation can eat a whole case.
- **Stale-process hygiene** is part of the contract on this harness: a killed
  run can leave Brave/chromedriver alive holding the user-data dir, so run
  one browser consumer at a time (the battery, a probe) and clear orphans
  before relaunching.
- **Ceremony per case:** `navigate(page?boot=<ts>)` (query-bust, same-URL
  reload would eat the bundle) → GM realm → bundle (everything after
  `==/UserScript==` in the dist IIFE) → `wakeVideos` (dispatch `loadeddata`
  so the probe sees present videos) → `.pf-shell` up to 9s.
- **GM realm** (`check/lib/gm-realm.mjs`): a faithful per-`@grant` surface —
  exactly the shipped grants, no more; a synchronous `__pfBacking` store;
  `__gmTest` audit surface (`remoteWrite`, `usage()`, `aliveMenuIds`); timeout
  + cold-cache wiring; forensics hooks (`__pfErrors`, `__pfConsole`, capped
  `__pfConsoleLog` capturing console chatter incl. `Shell registered: <sdk>`);
  `installGMRealm` is one self-contained function by design (§5.8).
- **Fixture server** (`driver.mjs`): dual-loopback listener — the same
  handler and port on `127.0.0.1` **and** `::1`, so `http://localhost:P` is
  a genuinely cross-origin route versus `http://127.0.0.1:P` with zero second
  server. Range-request support (206) is load-bearing for seeks (a
  non-rangeable stream silently discards `currentTime`). The video fixture
  (12s, `-movflags +faststart`, h264+aacs) is built once with the machine's
  ffmpeg.
- **Frame scenarios** (`cases/frames.mjs`): `injectGMRealmFrame`,
  `evalInFrame(path, fn)`, `waitForFrame` (poll re-enters the frame chain —
  a swapped document resets the script target anyway), `snapshotFrameState`
  forensics. Fixtures: `embedHostPage` (deliberately **no**
  `allowfullscreen` — the kernel must add it), SDK anchor stub pages
  (registry CSS classes only, no vendor lib), and the `switchboard` host
  whose placeholder iframe swaps between three SDK stubs playing the same
  video. Proven rows: only-innermost-boot, cross-origin bridge context in
  the resume entry (`domain=127-0-0-1` proves the TOP answered; a fallback would
  write `localhost`), fullscreen provisioning on every ancestor, per-variant
  single-shell, a 6s attach-latency budget row, and the VM echo reach: a
  foreign settings write live-reloads the running frame's kernel and the
  event-time hotkeys gate sees it (blocked mid-flight, then re-armed), and
  the diagnostics reach: the top's menu tap answers top (own write
  echo-filtered), and the frame realm's responder answers an IN-FRAME
  foreign `pf:diag` write through the audit surface — cross-realm delivery
  itself stays manager-truth (every harness realm is an echo island;
  the same premise the settings live-reload row rides).
- **Cases (14):** `boot` (install contract, positive/negative discovery),
  `discovery` (min size, no-anchor, tiny-video — the negative rows assert
  the FULL unbooted contract: no shell AND `window.PlayerForge` undefined,
  the probe's identity ask keeping anchor-less and sub-floor pages
  kernel-less),
  `fan` (the fan-out owner unit, imported into the page realm: positional
  fan, callable handle, native signal teardown, aborted-signal no-op,
  Symbol.dispose presence+use, `using` release (a live and a dead handle),
  mid-dispatch batch join, 10k-emit budget, and the dispatch-isolation
  witness: a throwing subscriber strands neither followers nor `emit`, its
  throw reports to the page error surface by design, and the deliberate
  error sentences itself out of the uncaught-error ledger),
  `sdk` (the registry-coverage gate, imported into the page realm through the
  served working-tree module: every registry record resolves against a real
  anchor-satisfying stub — name, container element, and one hop — the bare
  video keeps its null answer, the Clappr compound beats the Core on fewest
  hops, a record without a stub builder fails its row, and the
  shadow-boundary row proves the composed arm still reaches across the
  ShadowRoot — a video inside a custom element's shadow tree under a
  `.jwplayer` div resolves Vidstack at the in-tree host (hop 1), not JW at
  the boundary-crossing hop 2),
  `frames` (§ above),
  `gestures` (skip/mute/volume/panel/PiP/scrub with real driver input,
  plus the non-finite intake row: the four rejectable init members —
  clientX NaN/Infinity, clientY NaN, WheelEvent deltaY NaN — throw
  TypeError at the IDL dictionary conversion against a finite control
  ACCEPTED, the native admission gate behind the engine's event-stream
  intakes, with the unrestricted movementX rider as a measured
  non-gated witness),
  `hotpaths` (the hot-path budgets: the per-frame/echo loops the tree rides,
  benchmarked in the REAL engine as regression tripwires — fan dispatch at
  100k emissions (10-subscriber echo-audience shape and the zero-subscriber
  warm read; the fresh-CustomEvent ~2.9µs/emit re-measured and the pooling
  decline re-recorded), the ingest chain's live shape at ~1.1MB / ~19k cues
  (`srtToVtt` + the cooperative `parseSubtitlesAsync`, then one offset
  reparse; double-digit ms), 250k HUD formatter calls, and the
  zero-alloc allocation probes — the fresh-vs-pooled measurement pairs that
  answer every zero-alloc rewrite candidate: the per-render picture-derive
  box (fresh object at rVFC cadence vs one-retained-picture + one-scratch
  ping-pong; PARITY at 1M renders, ~5ms harness-precision floor both) and
  the sync-offset cue-list rebuild (#applyBase's fresh Array + object per
  cue per stepper commit vs list+object reuse with a module comparator;
  PARITY at the pathological 19k-cue scale x 15 commits) — both poolings
  DECLINED as noise, the same verdict the fresh-CustomEvent pooling
  decline recorded, and every budget a multi-x multiplier over the
  measured baseline, so the tripwire catches shape regressions (an
  accidental allocation loop, a megamorphic rewrite) and never CI jitter;
  nothing earned an adoption — the loops are already engine-tight and the
  measured verdicts are the batch's record). **The adoption identity
  plane rides the same gate** (the kernel's uBO-grade path pinned as
  budgets): 1000 first-resolve resolves over the REAL served
  registry resolve whole at the measured ~1µs/resolve (the primary arm is
  ONE native `closest()` call over the registry-wide selector list — the
  C++ fewest-hops walk — plus the per-record tie loop; the hand composed
  walk measured ~2µs, the per-anchor `matches()` loop ~5µs; a walker
  regression shows at ~10x), and 100k
  repeat resolves ride the descriptor cache's steady state at the measured
  ~17ns/hit on the Chrome floor (one WeakMap read + one parentNode
  compare + the record alloc — the ~40x hit/miss ratio IS the cache's
  value measured; the
  hit row is the tripwire for "the walk leaked into the steady state").
  **The native-helper ledger rides the same case** (six rows pinning the
  callback-tax boundary, the iterator-helper decline, the suffix alternation's
  parity/lead, the attr-walk shape, the hostile-`groupBy` receipt, and the
  packed cue sort's parity/lead — each a recorded verdict made executable, so
  a floor change or src regression needs a reasoning commit, not a silent
  default). The measured audit behind the budgets: the plane's remaining
  candidates (cached-home identity, early occupied-guard refuse,
  shared gate rect) were explored and DECLINED as noise-scale, each
  recorded with its rate axis in the exploration record. The end-to-end allocation
  sweep inventoried every spread/map/split/slice/pool site across the 24
  modules against the frequency axes and found no unmeasured hot
  allocator: the per-event axis rides pooled scratch end to end (forge's
  per-name pooled gesture event + detail, the pooled toast payload,
  scrubToLatched = clamp + `currentTime` write with no object on the
  path, the setPositionState scratch against the 4Hz clock), the
  per-render axis is preallocated-or-scalar (the walk's count-mutated
  active-pool array, per-slot scratch, dirty-check-gated string builds)
  plus the measured-declined picture box, the per-tick echo axis stays
  fresh by the re-entry rule; everything fresh-and-allocating left on the
  tree is human-rate (menu/reset dispatches, wheel-pinch session options,
  subtitle drop spreads, module-init derived tables, per-save stringify at
  the 0.1Hz checkpoint), so pools own every real-frequency axis and the
  audited population is complete. The shared/reusable pass then asked which
  sites could pool beyond themselves; most already pool at the strongest
  scope: the per-name detail payloads and the pinch-pair scratch are
  module-level singles shared by every engine and shell in the realm (each
  src file evaluates once per realm, and objects cannot cross a realm
  boundary - the same fact the pool's realm-safe lazy CustomEvent
  resolution rides), so the only per-instance machinery left is the
  gesture event pool whose per-engine scope is the safety contract itself
  (one gesture per name in flight per engine; multi-touch can drive two
  engines over the same name at once, so cross-engine sharing would
  corrupt an in-flight read), the hold machines are durable one-per-table-
  row rather than rebuilt per press (autorepeat arms the existing machine),
  and panel rows build once and sync by assignment. The two fresh-but-
  shareable survivors are declined as human-rate: the kernel menu/reset
  dispatch details ({ method: "menu" } per menu tap) and a formatter
  memoization, which would trade a measured-bounded HUD loop for an
  unbounded-by-duration cache.
  `gm` (info mirror, own-echo exactly-once shape, remote-write cross-tab
  adoption surviving a seeked-flush save, the debug mirror: a foreign
  configs write flips the running kernel mid-flight (mirror line + real
  debug chatter), the reverse flip is proven silent, and a value-neutral
  rewrite never re-mirrors, xhr shape + `ontimeout` on a
  held route, pfStyle resource warmth, menu-handle census (four live
  commands: debug toggle, the frame-state dump, the two resets), the
  diagnostics dump row (one menu tap prints the realm's own state line
  through the warn plane — identity, live registry, per-video attribution
  parsed whole), harvest-seeded
  reboot), `media` (stream, gesture events, kernel re-anchoring onto a
  replacement video, the containment re-wrap (a second SDK container — the
  destroy-readopt seam, one shell ends in the new home), the panel
  flip-race row (the panel's close flips synchronously inside the Escape
  keydown — `pf-open` is gone when the dispatch returns, no UA-scheduled
  callback — and a shell destroy immediately after leaves the old host
  disconnected while the video re-adopts at the new home through the
  re-parent seam), the R4 rows (rest unmarked with the header already
  backing itself in sheet ink, then the band engaging over real passing
  content with no blur/mask), the occlusion row (computed
  `scrollbar-width: none` on the panel with the header's ink identical at
  rest and mid-ramp), the capsule-seat row (the JS-seated tab capsule's
  header-relative rect identical across the scroll), the one-main
  refusal row (a second Plyr wrapper with a second video appended while the
  main is live → still exactly one shell, the second video unstamped — a
  refusal is an absence, so the row samples to a stable no-adoption), the
  refusal-recovery row (the refusal leaves the candidate unpinned — no
  seen-pin, no gate — so once the live shell's owner is really removed and
  the registry-empty edge fires, the re-armed full tap's seed walk adopts
  the surviving candidate, whichever video the doc-order pick left
  unshelled; the strand shape, a refusal surviving its refusal with no
  recovery path, is the row's fail), and the
  state-preserving move: a `moveBefore` reorder
  in place and a cross-parent re-home of the running shell, both
  floor-real), `menus` (menu command → panel effect; the targeted
  reset row seeds a non-default color filter and proves the bare command
  restores it — no panel involved, and the directional-motion row: the
  panel's two lanes are asserted as computed transition specs on
  `.pf-panel` itself — enter (while `.pf-open` holds) carries the bounce
  curve on the enter duration while the closed base rule carries the
  plain ease-out on the exit duration, both lanes naming all four motion
  properties (opacity/translate/scale/display), the sheet carrying the
  `@starting-style` from-below start, and the R9 ink pin riding the row
  (the panel's computed surface/border identical before-open vs
  after-close — motion-lane-only, asserted at full depth; the view-
  transition surface this once spied was inert on Chromium 158 — see §4's
  re-expression record);
  the trim row: a seeded section label's computed
  `text-box-trim: trim-both` / `text-box-edge: cap alphabetic` serializations
  plus a zoom-immune height ratio band (`h/fs` bounds hold across the zoom
  variants); the automatic-scale row: the panel measured open on the fixture
  stage (1x, no inline write) then the SDK box widened inline through the
  ladder — computed `zoom` steps 1.15 at 1500px and 1.3 at 2500px, the box
  grows, computed radii/font-size stay unzoomed authored px (the R5
  identity), resting ink unchanged, and the widen restores in the same task
  before the typed row keeps later rows undisturbed); the toast rows: the pill
  driven by a real `pf:gesture-skip` command event reads computed `zoom` 1 at
  the fixture stage then 1.15/1.3 through the widened ladder with the box
  growing and no inline write, and a 320px stage with a filename-length message
  proves border-box containment inside 92%, the 13px/`4px 12px` density tier,
  and engaged ellipsis (a 700px stage replays the authored 14px/`6px 16px`),
  `persist` (storage seeding, resume restore across reboot, the sync-grain
  row: one nudge gesture lands `subOffset` in the tracker's entry, the
  Start-over row proving the explicit boundary writes past the drift
  epsilon, and the foreign-omission row proving a removal adoption with no
  write-back resurrection, plus the scroll-snap pin riding the open-panel
  pool stages: the History list's computed snap-type (`y` — Firefox 159
  elides the default proximity strictness in the computed form) and a
  card's `snap-align: start`),
  `subtitles` (the picture-anchor case: a letterbox stage — square element
  in a taller stage — proves percent cue fields land on the displayed
  picture rect, not the layer box, with the panel drop as the real ingest
  path; a motion-lane row proving a visible slot's computed
  `transition-property` is exactly opacity/translate/display, the anchor
  lane absent; a resize row (video element + stage widening) proving the box
  ticks re-anchor the running slots without any cue change; the own
  scheduler's boundary rows — one seek into a second cue's window lights
  the enter, the window passing drops the exit — plus the V-stepper
  placement row (typing "90" into the panel stepper's live-commit field
  re-anchors the running slot the same frame) and the scale row, a
  >512KiB drop through the real panel path proving the cooperative
  parse (the arm the retired Worker offloader left as sole backend)
  drains and lands its overloaded cue, the over-cap refusal row (an
  18 MiB synthetic "subtitle" through the same real drop path refuses at
  the admission ceiling with the fail toast and renders no bomb cue), the
  hostile-style-value row (the CSS intake receipt: url()/selector-shape/
  overflowing-unit token streams through the exact `setProperty` call the
  style state uses carry no fetch surface on the resource-entries census
  and degrade IACVT to the sheet defaults), and
  the balance pin: the visible
  cue's computed `text-wrap-style` is exactly `balance` (vocabulary
  presence — the pixel-top rows are the geometry guard balance must not
  move), `robust`
  (the robustness case, both planes on one file — merged Nov 12 2026 from the
  former `robust` + `robust2` pair, every row preserved byte-identically, the
  two normal-install planes sharing one boot; four boots: **Boot 1** the
  storage floor + the interruption plane on one normal install — the
  hidden flush without a user pause (a real second tab sets the document
  hidden and the native visibilitychange flush must land the position; the
  freeze surface the row once dispatched synthetically is Chromium vocabulary
  Firefox 159 has no realm for, probed), the checkpoint cadence on the native
  timeupdate media clock at 4x, the completion reset persisting the zero with
  a bumped doc stamp (parked on a real sub-ratio baseline first so a
  zero-to-zero no-op write cannot read as an eaten write), then the
  session-end plane live — a window blur mid-hold releases the 2x boost with
  the stray keyup a no-op (the forge blur belt), panel churn x10 ends closed
  with the toggle still live (per-open dismissal scopes under overlapping
  view transitions), a scrub storm x30 ends every stroke with playback state
  untouched, pointercancel mid-drag/mid-swipe/mid-pinch-session each ends the
  stroke cleanly with no stranded transform or latch and the recognizer
  working for the next stroke (the pinch row pins the exact close contract:
  after the live pair's recognition, the one-finger cancel plus the trailing
  orphan release ADD nothing to the semantic event stream and a fresh pair
  recognizes exactly once), a fullscreen exit mid-fill releases the fill with
  the box handed back (the staged embed-owned inline object-fit is the
  released value, not an empty-vs-empty coincidence; the stage shape must be
  an explicit mismatched wrapper box — the fixture video's
  width/height:100% CSS auto-heights the wrapper to the video's own aspect at
  any width, an aspect-matched box whose cover scale is exactly 1), a
  destroy-readopt thrash x20 converges to exactly one shell at the last
  home, and the echo/merge budgets close boot 1 (1000-echo < 400ms, 400
  remote-adoption merges < 800ms — last, so the earlier playback sweeps have
  loaded the tracker and every write pays the real LWW merge); **Boot 2**
  seeds a hostile pf:configs (brightness 1e9 clamps at the FILTER_SCHEMA
  bound the steppers commit with — the seed-bypass class the ledger adopted —
  contrast/hue non-numeric values degrade to the defaults, saturate -50
  clamps at 0); **Boot 3** seeds a hostile pf:resume doc (a 1e9 saved
  position restores clamped at the media sink, and an entry with a
  non-string domain/title rides the string-field admission into a clean
  History render with no [object Object]); **Boot 4** seeds non-object docs
  ("garbage"/42) which degrade to filter defaults (buildFilterString's
  all-defaults string is the literal "none") and no restore artifact, with
  playback parked first so the witness cannot read drift as a restore;
  uncaught errors from any row fail the case through the stage's audit net),
  `scheduler` (the postTask façade unit, imported into the page realm:
  firing order and delay honors, dead-handle/release/rejection-swallow
  choreography, the two-controller shape surviving an abort inside the
  task body, and `yield_()` recovering what raw `scheduler.yield()`
  rejects).
- **One `sleep` helper** (check/lib/driver.mjs): every node-side wait
  between driver commands and case steps buys the one promise shape; the
  three local twins it absorbed (a `settle` in two case files plus ~40
  inline one-liners) went with it. In-page probe sleeps stay self-contained
  on purpose — the evaluated bodies serialize into the page realm and can
  never close over a check-module import.
- **Per-case audit rows** follow every case file: uncaught page errors
  become fails, `console.error` becomes informational rows, a GM-usage
  census row; failing cases get a screenshot + page-state dump into
  `check/.tmp/`.

### The working cycle (this is the workflow law)
1. Implement: all gates run; **≥2–3 consecutive all-green runs** before any
   summary or commit.
2. Rows are honest: a red row reveals a real gap — only then touch kernel
   source, never to make a row green.
3. Summarize results and **wait for an explicit "commit and push"** — never
   commit proactively; never amend a failed commit, create a new one.
4. Development environment facts ride with the tool: Helium auto-updates
   mid-flight (155→156 happened); do **not** adopt Chromium's IndexedDB→
   SQLite backend backing for userscript storage; Chromium failed-module
   retry policies are irrelevant (single-file bundle).

## 8. Quick diagnostics

- **Gate fails at syntax/flaws:** run the concatenation of the isolated
  import child output; if a module brings a consumer it doesn't use, that's
  the import-graph smoke catching it.
- **Gate fails at census:** a recorded count moved — the red row names it and
  prints the why it guarded. The fix is a reasoning commit: update the gate's
  `expect` in `check/stages/census.mjs` and the AGENTS.md census together,
  with the change's why in the message. Bumping the number alone is what the
  gate exists to make visible, never the fix.
- **Browser gate launch refused:** `driver probe` prints the resolved
  chromedriver path, its major, and the installed Google Chrome/Chromium
  version. A mismatch reads as `chromedriver/browser major mismatch` — the fix
  is a major-matched driver on the ladder's cache (Selenium Manager resolves
  one when the disk has none); "cannot find Chrome binary" means the Chrome
  path probe missed (set `CHROME_PATH`). A hung session usually means a stale
  Chrome/chromedriver from
  an aborted run owns the profile — kill it and relaunch.
- **A case's shell never attaches:** the boot ceremony dumps
  `{readyState, shell, video, pf, lastInjectError}` before throwing; the
  `.tmp/last-failure.png/json` capture adds `frame[0]`,
  `frame[0][0]` state via `snapshotFrameState`.

---

*AGENTS.md replaces DESIGN.md (the HUD guide it restates in §6). Committed
story: see `git log` — the pass era is `8c560e6..a044fe1`, the tool era
`b226fe8.."1dbf397"`, the input pass `3971636`/`1637549`, the stateful-class
turn `cff0ab0` + `c95db6a`, the layer unifications `4737f84`-`6a9411d`, the
redesign `3d0a772`-`c439fec`, and the tool hardening `b226fe8`..`98b17fa`; and
then the review-sweep series — twenty-one A→Z/census
passes, each recorded in place above: kernel layer (`7ffd3eb`), rVFC/rAF
floor probes (`3177185`), fs-ui branch closure (`dfaceee`), allocations
end-to-end (`2369e3f`), media plane (`90c8a62`), listener/observer census
(`28a408a`), error-path census + header↔runtime cross-check (`49e1f80`),
settings key occupancy (`d7d82b0`), HUD token sweep (`b61ec2c`), resume
plane (`980d6d1`), build pipeline — the minifier fix (`ecc36a8`),
bfcache/freeze-recovery plane (`4f2ea18`), exclusion-vs-registry
non-overlap (`f8149cf`), network egress census (`1b95cc2`), manager floor
at premise level (`b52821c`), shell lifecycle (`b89b8bd`), chrome modules
(`b92c7a0`), and store.js proper (`a68f076`), closing with the allocation
drift re-audit (Nov 2026, record-only — see §4's drift block), the inputs
plane (`2d67422`), the shared geometry/context planes — dom.js + page.js
(`4893b78`), and core + runtime — closing the sweep
map with every src module family carrying a dedicated record — plus the
adoption identity plane (`0f06dbd`, the measured hotpath budgets) and the
two post-close record-only audits: the allocation drift re-audit and the
native-operator saturation audit (post-`75437f2`, the probe batch), then
the substrate series (C++ `20b07da`, kernel-plane `ea5a8f1`, shell-plane
`5479871`) and the native-replacement wave-2 probe (post-`5479871`,
record-only), then the census-premise substrate audit (post-`ef8393e`,
record-only), the C++-internals delegation probe (post-`d5c2b81`,
record-only), the native-robustness series and the Native-first law
ledger (batches 1–7), the Firefox 160 release floor probe (`4952c7c`)
and the C++ budget small-run on 160 (record-only), then the T2 reopen
adoption (Nov 2026, src — the scanner twin landed on its measured
verdict), the VM v2.50.0 floor re-audit addendum (record-only — the
five manager premises re-derived from the released source), and the
detection native-walk batch (Nov 2026, src — `closest()` primary arm,
per-record probes, Shaka + OpenPlayerJS records), and the
registry-coverage batch 2 (Nov 2026, src — Bitmovin, Kaltura PlayKit,
NPlayer records; dash.js/hls.js/Pillarbox verified declines), and the
quality-and-robustness batch (Nov 2026, check-only — the new `robust2`
browser case, 14 rows over four boots, no src change; the battery grew
to 15 cases / 260 rows / ~107s), and the registry-coverage batch 3
(Nov 2026, src — OvenPlayer + AblePlayer records, the tie law's first
cross-record split; Amazon IVS/Brightcove/TCPlayer/Bunny verified
declines; the battery grew to 263 rows). The batch pinned the Native-first
ledger's admission adoptions live on the floor (the filter seed clamp,
the resume string-field admission + media-sink restore clamp, the store
truthiness-object read) and drove the engine's recorded session-end
paths (blur, pointercancel, destroy-readopt, fs-exit-mid-fill) as
interrupted-state rows. Two honest instrument findings worth holding:
the pinch close contract needed the row to snapshot the live
recognition as the baseline — the array is not re-seeded between the
strokes, so the "phantom dispatch" the first draft counted was its own
live recognition event, and the correct contract (cancel + orphan
release ADD nothing) needed the per-step count compare; and the
mismatched-fill stage must be an explicit wrapper box — the fixture
video's width/height:100% CSS auto-heights the wrapper to the video's
own aspect at any width, an aspect-matched box whose cover scale is
exactly 1 (media.mjs's mismatch came from a fresh video that did not
carry that CSS). Battery receipt: 4 consecutive all-green full-battery
runs (107.0/106.9/107.1/106.8s), the shell-mount adoption (Nov 2026, src —
`PfShellHost` custom element replaces the hand-rolled `watchShellHost`
watchdog; `inject.js` renamed `mount.js`), the robustness-case merge
(Nov 2026, check-only — robust + robust2 folded onto one boot, every row
preserved, battery 266→265 rows), the lean boot pipeline batch (Nov
2026, src — the probe resolves SDK identity together with presence and
hands the kernel the frozen `AdoptionHome`; `findSdk` descriptor face,
kernel boots adopted, recovery-only seed walk), and the all-pipelines
lean sweep (Nov 2026, src — the destroy-readopt identity hand-off and
the resume duration-proof ownership; every other pipeline traced to the
one-proof shape), and the same-task double-proof housekeeping (Nov 2026,
src — the probe's one-presence-ask consider and `#onVideoFound`'s
dead shell re-checks deleted; the deliberate multi-path asks recorded),
and the progress-drive review (Nov 2026, src — the volumechange dead arm
left the MediaSession sync set; the read-direction impossibility and the
deliberate boundary asks recorded).

**The progress-drive review + the volumechange dead arm (Nov 12 2026, user
direction "review how we currently track the video progress to have leaner
pipeline relying on firefox' native media session API"; src — media.js +
shell.js comments; one adoption).** The review walked the resume tracker's
progress drive (the read plane) and the MediaSession bridge (the write
plane) end to end. **The verdict on the API direction:** the Media Session
API cannot carry the READ half — `setPositionState()` has no getter
counterpart anywhere in the spec or in either engine, so the element's own clock
(`timeupdate` + `currentTime`) is the only progress read that exists, and
that is exactly what the drive rides; the WRITE half is already maximal
(1s-epsilon-deduped ~1 IPC/s, pooled scratch, boundary events bypassing
the quantum). Riding the tracker's cadence on the bridge's sync clock was
declined on both grounds: the bridge is a lifecycle-displaced surface
(newest-claim-wins), and the saving is ~3 no-op compares/second. The
one-main-video/one-shell law's existing collections recorded: the claim
registry's displacement machinery is a backstop (the adoption guard's
displaced-destroy class, not a live path), and the drive's 6-listener
boundary set is complete — every flush earns its keep (pause = the most
common user stop; seeked = the explicit position choice; ended =
terminal; visibilitychange hidden = the tab-hide throttle belt; pagehide
= the bfcache leg), and the off-screen IO gate stops GM storage churn for
unseen autoplay embeds. **The one adoption — `volumechange` left
`MEDIA_SESSION_SYNC_EVENTS` (10 → 9 events):** both consumers it fed
were verified — `sync()` writes playbackState + position state and reads
volume in neither, and the shared handler's css sync writes only
`--pf-media-paused`, which volume cannot flip — so every volume-drag
step paid two provably no-op closures (a dedup return + a same-value
var skip). One fewer video listener, zero behavior lost; the two stale
comments that justified it (shell.js's "three hottest state events",
predating the css sync's narrowing to the paused var) rewritten to the
live shape. Kept deliberately: `play` + `playing` both live in the set
(`play` fires at the paused-flip even when start stalls, `playing`
covers stall-end/buffering resumption — both directions real, the dedup
makes the redundant one a ~free read-batch); the per-tick span hoist
candidate (recompute → per-entry scalar) declined at ~25ns/tick × 4Hz —
the same noise scale the tree's measured declines record. No counted
census vocabulary moved. Battery receipt: three consecutive all-green
full-battery runs (265 rows each; 106.0/105.9/105.8s).

**The shell-mount adoption (Nov 12 2026, user direction "which is more
native efficient and reliable and lean approach to adopt shell into sdk
inject or mount"; src — inject.js + shell.js + styles.css; adoption
landed).** The question: should the shell host keep riding the hand-rolled
`watchShellHost` watchdog (inject-side observation machinery around the
attachment) or mount as a custom element whose own lifecycle owns the
defense? **The floor probe first**
(`check/.tmp/shell-mount-probe.mjs` + `shell-mount-report.json`,
uncommitted per sweep convention; real Firefox 160): it overturned two
analysis premises — (a) a connected re-homing DOES fire
`disconnectedCallback`/`connectedCallback` (any remove+insert delivers
callbacks), and (b) `moveBefore` (same-parent and cross-parent) also
delivers the pair — so the lifecycle covers eviction, container
detach/reattach, connected re-home and `moveBefore` moves with ZERO
observers; M3's six-shape coverage matrix showed MutationObserver misses
the container-detach shape entirely (woke 0) — which is what justified the
feed arm in the watchdog — while catching evict-while-detached + connected
re-home; M4's churn census measured the lifecycle at **0 wakes over 200
churn batches vs the feed's 1** (per-checkpoint coalescing); M5 pinned the
hostile pre-define shape (`NotSupportedError` at define, the
alien-upgrade hazard real — a page-authored element of our tag upgrades
and runs `connectedCallback` with `isConnected` true, hence the
`#dead`/`#container` no-op guards); M6 proved re-append is
state-preserving (shadow root + adopted sheets + text survive; cross-parent
`moveBefore` carries the shadow intact); M7 pinned callback-time
`parentElement` as the detach-vs-eviction discriminator (`d:still-child`
vs `d:parentless`). The lifecycle's ONLY gap — **evict-while-detached**
fires nothing on the host, and the container's re-insertion cannot recover
a host that is no longer its child — is covered by a container childList
observer armed ONLY inside that detached window, whose immediate re-append
into the detached container lets the container's own re-insertion announce
recovery through `connectedCallback` (end-to-end in probe axis M7).
**Landed:** `PfShellHost` (lazy-built class — the isolated import smoke
evaluates inject.js in Node where `HTMLElement` does not exist;
`shellHostClass()` constructs on first tag resolution only) with
`adopt(container)` (must precede insertion — `connectedCallback` reads
`#container`), `dispose()` (dead-latch → drop armed watch → remove; the
old watchdog's separate cleanup defer merged into one verb in shell.js's
`#injectDom`), and the two callbacks armed by parent-equality signatures;
`shellHostTag()` defines once per realm and walks counter names
`pf-shell-host-1..` past a taken primary (the hostile-define belt —
unreachable in the shipped document-start eval, live for managers and
later-injected ceremonies). The sheet spells `display: block` on
`.pf-shell` explicitly (custom elements default inline; layout never rides
blockification). The class-census and import-smoke gates absorbed the new
surface with a `customElements` eslint global; no counted census row
moved (no MutationObserver/queueMicrotask/feed-subscriber rows exist —
the feed subscriber count is prose-recorded 4→3 above). Battery rows: the
media case gained three — plain eviction re-attach, evict-while-detached
recovery through the armed watch (whole detour ~20ms, inside the kernel's
500ms removal grace), and the hostile pre-define ladder row (via a new
`pre` hook in the browser stage's boot ceremony). Battery receipt: four
consecutive all-green full-battery runs (266 rows each; 107.6–107.9s).
Same-day follow-up (user direction): the file renamed to its primary verb —
`inject.js` → `mount.js`, `injectShell()` → `mountShell()`, `#injectDom` →
`#mountDom`, the logger channel `inject` → `mount` — pure rename, import
paths and comment references only (styles.css/dom.js/bundle-gate corpus
path/media case comment); dated audit records keep the old filename as
date-stamped truth, and the bundle gate's class-vocabulary corpus follows
the renamed file.

**The robustness-case merge (Nov 12 2026, user direction "merge robust and
robust2 in one well-optimized module"; check-only — `robust2.mjs` retired,
every row preserved byte-identically, no src change).** The two robustness
cases shared the same fixture and the same normal-install ceremony but
booted separately (the former `robust`'s storage-floor plane and
`robust2`'s Boot 1 interruption plane), so the merge folds both normal
planes onto ONE boot and keeps the three hostile boots unchanged:
storage-floor rows first (hidden flush → cadence → completion reset, before
any fs stub is installed so no row can interfere with another's backing
reads), then the interruption plane (blur → panel churn → fs stub + pointer
driver → scrub storm → cancel drag/swipe/pinch → fill release → stage
restore → thrash), then the echo/merge budget rows last (the earlier
playback sweeps have loaded the tracker by then, so every write pays the
real LWW merge), then hostile boots 2/3/4 verbatim. Shared helpers deduped:
one page-side pointer driver `window.__pfFire(id, type, dx, dy, buttons,
isPrimary)` replaces the four per-row `fire` closures (deltas relative to
the video center read per call; `isPrimary` passed per call so the pinch
pair's second pointer keeps its original non-primary semantics), plus
node-side `status`/`waitDuration`/`settle`/`storeResume`/`fireKeys`/
`wireGestureRecorder`/`armFsStub`/`restoreStage`. Row interplay verified
during the merge design: the completion-reset row tolerates the cadence
row's stale baseline by design (its own sub-ratio re-arm parking), the
gesture recorder's page-lifetime listeners survive every row of boot 1 (the
array is re-seeded per row), and after the thrash the video is re-homed
with the `#check-video` id and store reads intact. The battery count moves
266 → 265 (one fewer GM-usage-audit row: two cases became one). Battery
receipt: three consecutive all-green full-battery runs (265 rows each;
105.7–107.3s).

**The lean boot pipeline batch (Nov 12 2026, user direction "explore leaner
cycle with same allocation — probe the video and its sdk together, adopt
them, create shell and mount it in lean pipeline"; src — detection.js +
discovery.js + kernel.js + entry.js, check — discovery case; adoption
landed).** The cycle used to prove the same facts three times: the probe
qualified a candidate by size+screen, booted the kernel, and the kernel's
init re-walked the document (seed walk), re-detected the same video, and
re-measured size+screen before settling — a bare video even booted a kernel
whose detection then refused every candidate. The lean pipeline collapses
those passes into one proof at the probe. `findSdk` is detection's new
descriptor face (the cached matcher answer, no record wrap): the probe's
`#consider` runs per surfacing event and its repeat path must stay
allocation-free — the descriptor cache's own contract, now actually
consumed without the per-call `AdoptionHome` wrap. The probe fires
`onCandidate(home)` exactly once, for a candidate proven identity+size+
screen together (identity re-asked at `#finish` so the deferred
scroll-in fires hand a fresh answer; a null there falls back to the
watching posture, not a stranded candidate), and the kernel boots adopted:
`init(home)` → `#adoptVideo(video, home)` skips the detection re-scan and
both presence re-proofs (all proven in the same synchronous boot task —
probe finish → entry boot → init, no intervening task), the seed walk
becomes recovery-only (`#armDiscoveryTap` now runs at the registry-empty
edge; init-without-home keeps the discovery-first posture), and the
boot-time full tap is never built-and-dropped — the handed adoption
downgrades straight to the media-event tap. Net per boot: one
`AdoptionHome` instead of two, one tap build instead of two, zero
redundant rect reads, and pages whose videos carry no SDK anchor (the
bare-page shape the discovery case rows pin) never boot the kernel at all.
Row updates: the two negative discovery rows now assert the FULL unbooted
contract (`window.PlayerForge` undefined alongside no shell) — the row
names document the stronger fact. The settle → create → ready → register
tail is untouched (the settle is the measured mid-build protection, and
`#watchVideoRemoval` stays pre-settle: the abandon path's seen-pin release
rides its watch). Battery receipt: three consecutive all-green full-battery
runs (265 rows each; 106.1/105.8/105.7s).

**The all-pipelines lean sweep (Nov 12 2026, user direction "boot pipeline
is lean now explore same approach for all pipelines"; src — kernel.js +
resume.js; adoption landed).** The boot batch's lens — each fact proven
once, at the earliest owner, handed forward frozen — walked every other
pipeline in the tree. Two same-task double-proofs found and adopted:
**the destroy-readopt pipeline** — `#onRewrap` resolved the adoption home
for its container compare, then `#adoptVideo(video)` re-resolved the SAME
home in the same synchronous task (destroy() reaps the HUD host without
touching the SDK anchor ancestry, so the answer cannot change) — two
detection passes and two `AdoptionHome` wraps per rewrap; now the
compare's resolution rides into the readopt as its identity proof, while
presence stays re-proved (a live re-home can move the box — the
`presenceProven` flag separates the boot probe's full proof from the
rewrap's identity-only hand-off, and the deferral gates stay live for the
off-screen re-home shape); and **the resume restore pipeline** —
`#adoptEntry` re-checked the duration that `#waitForDuration` had just
guaranteed (its only caller, no await between), the dead belt deleted
with the proof-ownership named in the docstring. Every other pipeline
traced and already in the one-proof shape, recorded so the walk stands
somewhere: resume restore (context + store warm eager in the constructor,
parallel to shell construction; the event-driven duration wait; the
native `timeupdate` cadence; boundary flushes — the eager-parallel shape
the boot batch's probe → kernel hand-off mirrors), subtitle ingest/
restore (the content-hash parse memo, the `#restoreAttemptedUrl` latch;
the restore path's cross-realm re-fetch is inherent — no text cache by
design, and the immediate `#tryRestore()` at session init is an
audited-and-kept ordering belt: the tracker's announce always lands after
the session's subscription by microtask ordering — the announce follows
an await the subscription does not — but the belt costs one early return
and covers a future ordering drift), subtitle render (pooled slots +
dead floor + dirty-check), filter (boot-apply at bind, seed clamps), panel
(lazy section builder + rollback), media session (epsilon-deduped position
state), bridge context (one eager caller, event-driven announce-down),
toast (pooled pill + fingerprint skip), teardown/recovery (the pagehide
runSteps and the bfcache orphan reconcile — whose re-derivation is
NECESSARY, not redundant: facts can change across a hide, unlike the
same-task shapes the lens deletes). The `#adoptEntry` false return path
dies with the belt; `#init`'s `!(await …) || !this.#adoptEntry(context)`
shape is untouched. No counted census vocabulary moved. Battery receipt:
three consecutive all-green full-battery runs (265 rows each;
105.7/105.7/105.7s).

**The same-task double-proof housekeeping (Nov 12 2026, user direction "a
housekeeping batch to ensure no same-task double-proofs leftover"; src —
discovery.js + kernel.js).** The tree walked with the one lens — the same
fact asked twice with no await/observer gap between the asks (facts
cannot change, so one ask is dead) — over every fact-verb call site:
`resolveAdoptionHome`/`findSdk`, `meetsMinSize`/`isOnScreen`/
`hasPresentBox`, `getByVideo`/`#seenVideos`, the media verbs' readiness
gates, the `#scope.disposed` checks, the panel open/close idempotence
guards, `#armLoop`'s re-arm guard, the toast fingerprint, FsGate's `#doc`
latch, Scope's abort-flip. **Three dead re-proofs deleted, two adopted as
src changes:** (1) **the probe's double presence ask** — `#consider`
read the painted-box fact twice in one task (inside `meetsMinSize`, then
again for the escalate branch), so a hidden candidate's media-event
repeat path — the common repeat path — paid two `checkVisibility`
computations per event (three reads on the present-but-small shape);
`boxAtLeast` is now the size-only compare, `meetsMinSize` = presence +
`boxAtLeast`, and `#consider` hoists ONE `hasPresentBox` ask that answers
both decisions — one read per consider on every shape; and (2)
**`#onVideoFound`'s entry + post-settle shell re-checks** — the entry
`getByVideo`/`#booting === video` checks re-asked facts `#adoptVideo`
established one call-frame earlier in the same task (the occupied guard
refuses every arrival while a shell is live or booting, so both answers
were provably false), and the post-settle `getByVideo` re-asked a fact
the seen-pin holds across the whole settle window (the pin is added
before the call and released only by paths that cannot run mid-boot:
`#onRewrap` needs a registered shell, `#abandonBoot` fires from the
boot's own exits, pagehide disposal is caught by the disposed check);
the deleted checks cannot affect the refusal-recovery or one-main-refusal
rows (they pin `#adoptVideo`'s guards, not these). The provider-null
check stays — it is the framework-invariant belt, not a re-proof (no
earlier ask in the task carries it), and the two await-gap-separated
re-reads (kernel disposed, video/container disconnected) stay — the
settle gap is exactly where those facts can change. **The deliberate
multi-path asks recorded so the next walk does not re-litigate them:**
`#finish`'s `findSdk` re-ask (one site serving the direct path — same
task, descriptor-cache hit — and the deferred gate path, where the gap
is real), the probe's fallback-branch `hasPresentBox` re-ask (same
multi-path shape), the media/action `canSeek` double-ask (two owners —
the feedback surface and the command verb — each owning its ask), the
subtitles session's immediate `#tryRestore()` (the ordering belt),
`boot()`'s `window.PlayerForge` guard (the module-boundary belt), and
ScrubSession's clamp + media's `#clampTarget` (idempotent normalization
at two ownership boundaries, not a proof). Every other audited site is
gap-separated (necessary) or single-asked (clean). No counted census
vocabulary moved (the one try/catch moved with `boxAtLeast` — count
unchanged). Battery receipt: three consecutive all-green full-battery
runs (265 rows each; 105.9/106.0/106.1s).

**The native-helper loop batch (Nov 26 2026, user direction "explore a batch
to replace all js loops with firefox' native helpers"; post-`8d82fee`,
record-only, audit-clean).** The prior catalogs priced the tree's loops from
the JS side (saturation, C++-operators-first, loop-body walk, wave-2 callback
tax, delegation); this batch reopened the question on the current fleet engine
with a fresh whole-tree inventory and a live floor probe. The Firefox 161
release notes carry **no JavaScript changes** — the floor's operator ledger is
the same one the 159/160 records priced — so the probe re-witnessed the ledger
instead of chasing a new surface. Artifacts:
`check/.tmp/native-loops-inventory.mjs` + `native-loops-inventory.json` (a
comment-stripped per-module census: **127 explicit loops, 50 callback-helper
sites, zero generators** across 23 modules; `scheduler.yield()` is the native
scheduler call, not a generator) and `check/.tmp/native-loops-floor-probe.mjs`
+ `native-loops-floor-report.json` (seven axes, all green), both uncommitted
per sweep convention.

The inventory reconciled every site against its standing record: **already
native** — `entry.js`'s one `AD_HOST_RE` alternation (`RegExp.escape`-derived
from the two source tables), `detection.js`'s `closest(ANCHOR_PROBE)` primary
walk plus per-record `matches()` tie loop, `forgevtt.js`'s single-exec timing
twin and packed-key comparator-free sort, module-init derived tables, the
DOM-query and observer feeds; **recorded declines** — the Levenshtein/`hashEntry`
walks (no in-realm native), the attr-walk `for...in` + `Object.hasOwn` shape,
the pooled render/pool teardown loops, the early-exit scans whose callback form
adds a closure without removing work, the `runSteps`/`Scope.dispose` order
engines, and the two remaining comparator sorts. The one new axis the earlier
catalogs never measured directly — **iterator helpers** — came back negative:
on 500k rows over 20 passes, the index loop reads ~1ns/element, `for...of`
~2ns (quantized), `filter().map().reduce()` ~5ns (51ms raw), and
`Iterator.from().filter().map().reduce()` ~15ns (146ms raw), all parity-true;
the helper chain is a wrapper-and-allocation engine, not a replacement for the
tree's scalar walks. The other floor readings re-derived the standing verdicts:
numeric all-miss `findLastIndex` ~0–1ns/element against a ~1ns manual walk
(the callback tax is zero, so the decline rests on shape, not cost); the
suffix alternation ~10ns/host against the 83ns/host `some()` loop (parity true
over the anchor traps — already adopted in `entry.js`); `for...in` +
`Object.hasOwn` 22ns/row against `Object.entries` 73ns/row (the measured attr
shape stands); `Object.groupBy` hostile keys stay own data properties on a
null-prototype result; and the packed `Float64Array` sort stays parity-exact at
38ns/record against 57ns for the comparator form. The two comparator sorts
still in `src` are not the adopted shape: `subtitles.js`'s `#applyBase` ties by
`end`, which the input-index pack cannot express without a second key past the
float64 integer budget, and `resume.js`'s `#enforceBounds` runs at 0.1Hz on
epoch-millisecond stamps where a packed key overflows float64 precision and a
copy verb buys nothing. No counted census vocabulary moved and no source change
earned adoption; the Native-first bar is audit-clean at this HEAD.

Battery receipt: one green full-battery run (265 rows, 0 skipped, 106.2s).

**Gate adoption (same batch, user direction "start implementing worth it
audits"; check-only).** Six permanent rows in `check/browser/cases/hotpaths.mjs`
now carry the batch's decisions as tripwires: the callback-tax parity/boundary,
the iterator-helper decline (scalar walks stay ahead of both the array-verb and
`Iterator.from()` chains, with exact result parity), the suffix alternation's
parity and boot-scan lead, the attribute walk's lead over `Object.entries`, the
hostile-`groupBy` null-prototype receipt, and the packed cue sort's parity and
comparator-free lead. The budgets are shape margins, not knife-edges: a floor
change or an accidental rewrite makes a row red and forces a reasoning commit
rather than a silent verdict drift. Three pre-existing lint nits in the case
(an unused `baseUrl`, a `void` expression, and a `let` that never reassigns)
left with the edit; no source vocabulary or census row moved. Battery receipt:
three consecutive all-green full-battery runs (271 rows each, 0 skipped;
108.0/111.7/107.9s).

The series'
record-only commits changed
AGENTS.md alone; every src-touching pass proved
itself on the full gate battery before its commit.*

**The Firefox 161 adaptation batch (Nov 26 2026, user direction "explore
firefox 161 release improvements and new web standards adaptation";
record-only, no src/check change).** Primary-source research over MDN's
Firefox 161 developer notes, the consumer release notes, and the linked
BCD/bug receipts found **no JavaScript changes** and no new web-platform
operation that owns an existing PlayerForge behavior. The only shipped
CSS/API deltas with a plausible surface were CSS `random()`, nested
functions in the first parameter of `var()`/`attr()`/`env()`, and the
partial CSS Typed OM API. Everything else was a fixed-only engine change
(MutationObserver detached-node cycle-collector pause, shadow reslotting,
disconnected-iframe custom-element registries, Navigation API iframe
paths, WebDriver BiDi harness fixes), a pref-gated/Nightly surface
(cross-document view transitions, `margin-trim`, `blocking="render"`,
`quotes: match-parent`, `text-autospace-size`, meta color-scheme), or
no-surface for this tree (Compression Dictionary Transport, WebTransport,
WebRTC encoder options, SVG referrerpolicy, Clipboard custom formats,
`NavigationTransition.to`). Artifacts: `check/.tmp/ff161-adaptation-probe.mjs`
+ `ff161-adaptation-report.json`, uncommitted per sweep convention.

- **JavaScript floor unchanged.** MDN states “JavaScript: No notable
  changes.” The native-helper ledger, the two live adoptions (packed cue
  sort, compiled ad-host alternation), the T2 timing twin, and every
  recorded decline stand; no census row or gate row moved.
- **CSS `random()` shipped, no consumer.** The real realm computed the
  fixed/stepped probe at `15px` and all three grammar forms were
  supported. The HUD's opaque, fixed ink and asserted geometry (R3/R9)
  have no stochastic value, and `randomNonce()` is a protocol-freshness
  mint, not a CSS-value problem. Rejected without a redesign direction.
- **Nested substitution shipped, no simplification earned.** The probe
  resolved `var(attr(data-pick type(<custom-ident>)))` to `17px` and
  parsed `env(var(--pf-env))` (desktop neutral `0px`). The compact bus is
  a registered container style query with a load-bearing real-style
  pocket/source-order tie rule, and the vv mirror is coarse-pointer-gated
  and pinch-guarded; moving either vocabulary into a nested substitution
  would disturb a recorded witness plane without removing work.
- **CSS Typed OM is partial and mixed on the exact tree shapes.** The
  floor exposes `CSSStyleValue.parse`, `CSSNumericValue`,
  `Element.computedStyleMap`, `HTMLElement.attributeStyleMap`, and
  `CSS.number`, but no `CSSColorValue`. A 200k-write probe of the tree's
  own filter/custom-property shapes read string same/alternating at
  390/465 ns for `filter` against typed 465/590 ns, and custom property
  at 645/740 ns against typed 505/610 ns — no uniform win, both writer
  classes already dirty-check same-value writes, the WAAPI/keyword
  consumers want strings, and the API is still partial on the 161 floor
  (`CSSStyleValue.parse` present, `CSSColorValue` absent). No
  adoption; the earlier report's 235/290 string and 280/340 typed row
  stays as its own date-stamped probe shape.
- **Closed ledger and pref gates stay closed.** `corner-shape`,
  `interpolate-size`, and `text-wrap-style: pretty` still compute false;
  cross-document view transitions are unavailable on stable 161; and
  the Nightly-default properties were unavailable in the shipped realm.
  Nothing reopened the redesign ledger or the Navigation-API retirement.
- **Reinforced, not changed, surfaces.** The disconnected-iframe
  custom-element registry fix was re-witnessed live (a tag defined before
  detach still resolves after reattach), reinforcing `PfShellHost`'s
  lifecycle posture. Clipboard custom formats, WebTransport, SVG
  referrerpolicy, and `NavigationTransition.to` exist but have no current
  consumer; adopting any of them would add a grant, an egress family, or
  a retired route-follow plane rather than replace a live path. The
  WebDriver BiDi fixes are harness-only and this gate rides geckodriver's
  Classic surface, so no harness edit was earned.

Verdict: no source or check change earned adoption; the Native-first law
ledger and hotpath tripwires are untouched. One green full-battery run
(271 rows, 0 skipped, 107.8s) on the unchanged tree is the receipt;
record-only batches follow the standing one-run convention.

**Firefox 161 adaptation gate adoption (Nov 26 2026, user direction "use
the record and implement Firefox 161 adaptation audit"; check-only).** The
record's no-adoption verdicts became executable on the real floor: the
`hotpaths` browser case gains three floor rows proving the shipped CSS
surfaces stay witnessable (random basic/fixed/stepped plus both nested
substitutions, with computed `17px` / `15px` values), Typed OM stays partial
(parse, numeric, computed/attribute maps and `CSS.number` present;
`CSSColorValue` absent), and the closed/pref-gated column stays closed
(`corner-shape`, `interpolate-size`, `text-wrap-style: pretty`, `margin-trim`,
`quotes: match-parent`, `text-autospace-size`, cross-document view
transitions, and link `blocking` all false). The initially drafted
zero-consumer census rows were reverted by user direction; the floor witness
rows carry the verdicts instead. No `src` vocabulary moved; the battery
grows 271 → 274 rows. Battery receipt: three consecutive all-green
full-battery runs (274 rows, 0 skipped; 108.0/107.1/107.5s).

**Performance batch 0 — measurement-first baseline (Nov 26 2026, user direction
"all batches in recommended order, each in a commit"; check-only).** Before any
runtime source is touched, `check/perf-trace.mjs` (`npm run check:perf`) drives
the real bundle in real Firefox through the flows the hotpath budgets sample
only in isolation: boot→shell attach, 40 semantic scrub strokes, panel open
with 300 seeded History entries, a 1000-write foreign-config echo storm, a
1.1MB ingest through the shipped parser, three seconds of Media Session
playback, and cross-origin frame boot + destroy-readopt into a second SDK
container. It writes `check/.tmp/perf-report.json` and is a measurement
surface, not a gate — the battery remains the one pass/fail interface, and
the trace reuses `BrowserSession`/fixture/GM helpers instead of growing a
second harness. First baseline on Firefox 161: inject 5–6ms, shell attach
85–88ms, 40 scrub dispatches ~1ms (position moved), 301 History cards in
23ms, 1000 echoes in 3–4ms, 1.1MB/21.6k-cue parse in 13–15ms, 2 steady
Media Session writes over 3s, cross-origin boot 56ms and readopt 97ms with
exactly one shell. Those numbers are the before-picture for the later batches;
no src vocabulary or census row moved. Battery receipt: one green full run
on the unchanged tree (274 rows, 0 skipped) plus a working `check:perf`
trace.

**Performance batch 1 — cache the subtitle picture derive (Nov 26 2026,
user-directed batch order; src — subtitles.js + the subtitles browser case).**
The baseline's ingest/render costs were already budgeted; the per-render
geometry path was the one steady frame cost still paying two
`getBoundingClientRect()` reads and one `getComputedStyle()` for every
presented frame. `ForgeTrack#currentPicture` now caches the derived answer —
including a cached `null`, distinguished from "never derived" — and the
existing invalidation arms (ReferenceBox tick, video RO, `resize`,
`loadedmetadata`) only flip a dirty bit; the next render reads once and
steady frames reuse it. The applied-picture compare now bumps its sequence on
a truthy→null transition too, so unreadable geometry returns the slot to the
layer-relative resolution instead of leaving stale anchored px. A compositor
transform in flight has no inline-style signal, so the owner's
`will-change: transform` latch forces per-render derives while active and one
final static derive on release; inline `transform`/`object-fit` shape reads
catch page or shell fills the observer set cannot witness, without growing a
manual observer. Three subtitles rows pin the contract: zero GBCR reads over
~18 presented frames, one invalidate-then-reuse window across a stage widen
and restore, and a live `object-fit`/transform fill cycle whose derived width
changes and returns. No counted census vocabulary moved. Battery receipt:
three consecutive all-green full-battery runs (277 rows, 0 skipped;
111.1/110.7/110.5s).

**Performance batch 2 — host-page mutation tax (Nov 26 2026, user-directed
batch order; record-only).** The candidate was the two metadata witnesses in
media.js: fold the document-title observer and the video `poster` observer
into the shared `onDomMutations` feed and drop two per-claim observers. The
feed is deliberately narrow — one document-level MutationObserver with
`childList`/`subtree` only — because it serves discovery and the iframe
registry on every host page. Title changes arrive as `characterData` on a
`<title>` text node (sometimes as a childList swap), and poster changes arrive
as an `attributeFilter: ["poster"]` record on the video; joining the feed
therefore means widening the ONE shared observer to `characterData` and
attributes for every subscriber, turning a previously silent host-churn
class into a coalesced batch that all feed consumers re-walk. It also moves
the OS-metadata refresh behind the feed's `yield_` boundary and its hidden-tab
park, where a now-playing title/poster update would wait for visibility
instead of refreshing when the OS surface is shown. The two narrowly filtered
observers cost nothing on unrelated host churn (the shell-plane substrate's
filter-locality axis measured zero wakes over 400k unrelated writes) and are
disposed with the MediaSession claim's signal; the fingerprint compare keeps
the actual IPC at one per real change. No source change earned adoption.
Battery receipt: one green full-battery run (277 rows, 0 skipped; 110.9s).

**Performance batch 3 — candidate observer pressure (Nov 26 2026, user-directed
batch order; record-only).** The candidate was the observer surface around
pre-shell videos: the boot probe's mutation tap, the layout/on-screen deferral
gates, and the kernel's removal watch. The shipped shape already keeps the
pressure at the minimum the behavior allows. The probe opens with capture-phase
media events and a one-shot parsed-DOM walk; it escalates to the shared document
feed only for a rendered video, so a video-less or hidden-only page never opens
the subtree observer. Both deferral gates are one instance per watcher keyed by
WeakMap, dedupe repeat watches, unobserve natively at qualification, and prune
detached targets through the existing feed only after the first watch. The
kernel's one-main guard sits after SDK identity but before either gate, so a
refused candidate never pins observers; caching that refusal would break the
registry-empty recovery the refusal-recovery row pins. Once a shell is adopted
the full discovery tap is downgraded to the cheap media-event tap, and it is
re-armed only on the registry-empty edge; the removal watch is one per live
shell, not per candidate seen. No source change earned adoption.
Battery receipt: one green full-battery run (277 rows, 0 skipped; 111.0s).

**Performance batch 4 — echo/merge storm (Nov 26 2026, user-directed batch
order; record-only).** The candidate was coalescing the GM storage echo planes:
debounce the config live-reload fan-out and batch the resume tracker's foreign
doc merges. Both would change semantics where the product depends on the echo
being immediate. `watchStorageKey` already filters own writes in one place, and
the settings cache re-reads the schema and emits only when a coerced value
actually changed; a debounce would delay the live hotkey/debug reach the frames
and gm cases pin and could land a stale final value. Resume's four-field disk
echo fingerprint skips only the provably-identical own write with an
allocation-free numeric scan; every other doc takes the full merge because LWW
updates AND foreign removals are both carried by the doc, so a newest-doc-only
shortcut would resurrect a history entry deleted in another tab. The merge
itself mutates in place, rebuilds entries only on structural changes, and keeps
lookup/sorted caches keyed to the change class. The standing robustness rows
already price the real floor: 1000 echo cycles inside 400ms and 400 remote
adoption merges inside 800ms. No source change earned adoption.
Battery receipt: one green full-battery run (277 rows, 0 skipped; 110.9s).

**Performance batch 5 — History render scalability (Nov 26 2026, user-directed
batch order; record-only).** The candidate was a virtualized or incremental
History list for large watch histories. The shipped render is already bounded
and pooled at the scale the product permits: `TUNING.resume.maxEntries` caps the
doc at 1000 entries, cards come from one `DomPool` with captured refs (no
per-render `querySelector` walk), the active list is reconciled positionally so
unchanged cards keep their nodes and listeners, `#render()` runs only on the
store's structural signal, and `content-visibility: auto` with
`contain-intrinsic-size: auto 56px` keeps off-screen cards out of layout. The
baseline trace's 301-card open cost 23ms on the real bundle; that is a bounded
one-off at panel-open rate, not a steady-frame path. The duplicate
`formatDomain(entry.domain)` per card is two short string reads at the same
rate — below the noise scale the allocation series declines — and folding it
would add a render-local cache for no measurable gain. No source change earned
adoption. Battery receipt: one green full-battery run (277 rows, 0 skipped;
111.1s).

**Performance batch 6 — Media Session IPC wake audit (Nov 26 2026,
user-directed batch order; check-only, one gate row added).** The candidate was
cutting the steady `setPositionState` stream further by writing only on state
changes and letting the OS surface interpolate. The Media Session API has no
position getter and no native contract that follows the media element's clock,
so dropping the periodic re-derive would trade a bounded ~1 IPC/s for unbounded
drift after buffer stalls and engine rounding — the same read-direction
impossibility the progress-drive review recorded. The bridge already ships the
cheap shape: nine boundary/clock events share one `sync()`, a 1s quantum folds
the 4Hz `timeupdate` stream to one browser-process write per second, duration,
rate, seek, and pause bypass the quantum immediately, and the position object is
pooled scratch; `volumechange` was already retired because neither consumer
reads volume. The baseline trace measured two calls over three seconds, but a
trace is not a gate, so the media case now arms a page-realm spy BEFORE bundle
injection and asserts both halves: 2 steady position writes over a 3s play,
one more immediately after a seek, and `playing`/`paused` playback-state writes
at the boundaries. The row uses a generous upper bound (≤6 steady writes)
against the 4Hz regression shape, so it trips a real wake regression without
flaking on scheduler jitter. No source change earned adoption. Battery receipt:
three consecutive all-green full-battery runs (278 rows, 0 skipped;
115.3/115.7/115.5s).

**The ranked intake-drift batch (Nov 27 2026, user direction "do it like your
suggested order"; src + check + docs).** The audit ranked four real intake
gaps that the earlier no-gap conclusion missed, and each landed with the
admission at its intake and the reason at its sink. **Gesture details** —
`CustomEvent.detail` is page-writable, so the action layer now admits only its
producer vocabulary: native `Set` membership for hold methods, tap zones, and
skip/volume/swipe/pinch directions, plus `Number.isFinite` through `finiteOr`
for scrub `dx`/`velocity`/`timestamp` and swipe `distance`; invalid values
no-op instead of coercing into the boost set, seek math, or skip direction.
The last media sink (`scrubToLatched`) repeats one finite read before its
`currentTime` write because `clamp(NaN, …)` is NaN. No private `EventTarget`
was adopted: the battery observes `pf:gesture-*` on the shell host, and a JS
token would be page-capturable too. **Resume stamps** — a foreign doc's
`updatedAt: Infinity` could win every LWW comparison and block removal
adoption forever (the R3 immortal shape), and a null entry member could throw
inside `#diskEchoMatches`, abandoning the next checkpoint. Every compare now
rides `stampOf`, and the disk echo refuses null/non-object members and
non-finite stamps wholesale. **Cue settings** — track-authored `line` and
`position` percentages now pass one `Number.isFinite` read plus the same
0–100 `clamp` the persisted placement grain owns; the frozen defaults stay
85/50. **Housekeeping** — logger's dead `group`/`groupEnd`/`enable`/`disable`
APIs retired, the stale charCode/Worker docstrings corrected, `GESTURE_ACTIONS`
became one derived frozen handle table consumed by the reset commands while
`GESTURE_EVENTS` is imported directly from the kernel contract, the GM realm
header parser escapes its needle through `RegExp.escape`, the CSS minifier
throws on anything but one stylesheet, and the last "plugin" vocabulary in
comments/banner/docs became "shell layer"/"shell surface". No counted census
vocabulary moved. The check side added reachable rows for forged gesture
details, the hostile resume merge, and hostile cue placement; repaired two
boolean rows in `frames.mjs` (a missing panel read as present, and a swallowed
shell-ready promise), and made `hotpaths.mjs` derive its suffix/prefix corpus
from `entry.js` instead of re-spelling a stale copy. Battery receipt: three
consecutive all-green full-battery runs (281 rows, 0 skipped;
115.3/115.0/115.2s).

**The History polish batch (Dec 4 2026, user direction "History polish
batch"; src — panel.js, check — persist case; adoption landed).** The History
card carried the domain and the video's total duration; the saved position
was stored, resumed from, and never shown. The meta line is now
`domain · position · N%` — `formatTime(entry.resume)` then
`Math.round(resume / duration * 100)`, capped at 100 because a stored duration
can shrink under a saved position (media's restore clamps for exactly that
reason), with the old duration-only arm kept for an entry whose progress is
zero. Deliberately NO relative-age text: a `Date.now()` read in src would move
the census's wall-clock row, and the readout's value is the position, not the
staleness. The intake gate is one `Number.isFinite` + positive read per member
(the resume doc is foreign-writable; `formatTime(Infinity)` rides the modulo
into "0:00:NaN").

Freshness is the batch's structural half. Progress checkpoints are
NON-structural persists — `onChange(false)` at the tracker's drive rate — and
re-rendering per checkpoint would rebuild every pooled card's text for a
section nobody can see, while structural writes already re-render live. So
`HistorySection` marks `#dirty` on the non-structural arm and the panel gained
`onSectionActivate(section, callback)`: a per-section hook that fires on tab
activation AND inside every open flip's view-transition update callback. The
reopen arm is the load-bearing one — `#activateSection` early-returns when the
previous section IS the target, so a reopened History tab never re-enters the
tab-activate path, and the card order rides the `getEntries()` sorted
snapshot, which those same writes invalidate (a stale ORDER, not just a stale
row). Registrations are deleted with their section in the rollback path and
the map cleared in `destroy()`.

The persist case proves both halves in one row: the pooled rows leave the
panel open on the History tab at `127-0-0-1 · 0:12`; the row closes it with
KeyS, pauses the live video and seeks it to 6s (the real tracker flush, not a
store call the product never makes), then reopens and polls the card — the
closed-state meta still reads `0:12` (a shut panel did not re-render), the
reopened meta reads `0:06 · 50%`. The row's waits ride the shared `sleep` and
in-page polls only. No counted census vocabulary moved (no `Date.now()` in
src, no new listener/observer/timer). Battery receipt: three consecutive
all-green full-battery runs (282 rows, 0 skipped; ~116s each).

**The floor raise to Firefox 161 (Dec 4 2026, user direction "replace firefox
159 with firefox 161+ everywhere cuz it's our floor"; docs + build target +
floor-indexed comments).** The support floor moves from 159 to 161, which is
also the latest stable the fleet ships — the policy surfaces now say one
number instead of a floor-plus-recommendation pair:

- **Metadata**: `package.json`'s `description` and its `@description` twin in
  `esbuild.config.mjs`'s banner read `native Firefox 161+ (desktop and
  Android)`; `esbuild.config.mjs`'s `target: ["firefox159"]` →
  `["firefox161"]`; README's Requirements and battery note name 161 as the
  floor and 161.0.1 as the validated engine; §1's platform-floor line, §5.9's
  ES target floor (now naming the build-side target), and §7's browser-gate
  line ("real native Firefox 161 headless") follow.
- **A real floor probe first** (`check/.tmp/floor161-probe{,2..5}.mjs`,
  uncommitted per sweep convention; real Firefox 161.0.1 through geckodriver,
  the first two drafts on `about:blank` and the final one on a real http
  fixture page — `about:blank`'s reduced interface hides the whole pointer
  method pair, forge.js's own recorded caveat, so the pointer rows had to
  move to a real page). Re-witnessed on 161: LoAF
  (`long-animation-frame`) absent in page AND worker realms, Page Lifecycle
  `freeze`/`resume` + `document.wasDiscarded` absent, `(fullscreen)` and
  `(display-mode: fullscreen)` both false, `checkVisibility`/`scrollend`/
  `moveBefore` (Element + Document)/`requestVideoFrameCallback`/
  `getCoalescedEvents`/`getPredictedEvents`/`pointerrawupdate` all present,
  `text-wrap-style: balance` + `text-box-trim`/`text-box-edge` +
  `scroll-snap` supported, view transitions + `CloseWatcher` present, Typed OM
  partial (`CSSStyleValue.parse` present, `CSSColorValue` absent), and
  `corner-shape`/`interpolate-size`/`text-wrap-style: pretty` still not
  shipped.
- **One prose claim was floor-indexed and became FALSE on 161**:
  `subtitles.js`'s cue-custody paragraph justified the no-native-track law by
  "`oncuechange` is absent from TextTrack.prototype on the 159 floor" — it is
  PRESENT on 161 (probed). The paragraph now states the measured pair
  (absent 159, present 161) and keeps the law on its real reason: no
  TextTrack of ours ever enters the video's list, so the native observer has
  nothing to observe. Everything else the raise touched was vocabulary, not
  behavior: the remaining `159 floor` / `shipping floor` / `this branch's
  floor` sentences (runtime, resume, kernel, discovery, dom, forge,
  subtitles, styles.css) now index to 161 after the probe re-witnessed each
  capability; `132 <= 159` floor-relative expressions became `132 <= 161`.
  Dated measurement/probe attributions ("measured on 159", "probed 159.0.1",
  "re-probed live (Firefox 159, Oct 2026)") stay as date-stamped truth by the
  standing convention — the floor policy moved, the records of what was
  measured on which engine did not. The Typed OM decline paragraph was the
  one exception worth rewording: its "absent on the 159 floor" rationale is
  replaced by the measured 161 state (partial, no uniform win), which is what
  keeps that decline standing.
- No counted census vocabulary moved (no new listener/observer/timer, no
  `Date.now()` in src, no regex build site). The esbuild target bump produces
  no byte change on this floor (161's JS feature table adds nothing the
  bundle relies on). Battery receipt: three consecutive all-green
  full-battery runs on 161.0.1.

**The Android cutout edge-to-edge batch (Dec 4 2026, user direction "understand
the concept that making it fit the yt's sdk well in fullscreen and apply the
same thing but in our way"; src — styles.css, mount.js, shell.js + the stale
cutout comments; one adoption).** A supplied Android userscript forced
YouTube's fullscreen geometry through the display cutout; the concept was
absorbed, not copied: PlayerForge already owned the frame-level lever
(`ensureViewportFitCover`, the SDK document's `viewport-fit=cover`), so the
batch closed the two remaining halves — the fullscreen BOX and the ENTRY
re-assertion — without touching fill/`ViewershipTransform`/object-fit
ownership (the userscript's blanket `:fullscreen video { width/height:100%;
object-fit:contain }` is exactly the ownership PlayerForge must not adopt).

- **The measurement first** (`check/.tmp/safe-area-probe.mjs` +
  `safe-area-probe.log`, uncommitted per sweep convention; real Chromium 158
  engine through chromedriver, `Emulation.setSafeAreaInsetsOverride` as the
  cutout emulator). With insets 96/24/48/88 applied: `env(safe-area-inset-*)`
  reads them in windowed and fullscreen, while the `--safe-area-inset-*`
  custom-property spellings stay `0` (inert unless a page declares them);
  windowed layout is untouched; the fullscreen element lands at 0,0 with the
  viewport box, `margin/padding: 0`, `transform: none`, identical for
  viewport-fit none/cover/contain; `::backdrop` already computes
  `rgb(0,0,0)` / `position: fixed` / `inset: 0px` on the UA default. **The
  honest limit**: desktop Chromium derives no cutout mode, so the Android
  letterbox defect itself is not desktop-witnessable — the probe prices the
  surfaces, and the defect is reasoning plus Chromium's own premise
  (`DisplayCutoutController` reads the active fullscreen frame's
  viewport-fit).
- **Adopted — fullscreen box normalization** (`styles.css`,
  `[data-pf-shell]:fullscreen`): the existing position/inset/width/height
  pair gained `margin/padding: 0 !important`, `max-width/max-height: none
  !important`, and the eight `--safe-area-inset-*` /
  `--safe-area-max-inset-*` spellings pinned to `0px !important`. This is
  for the host/SDK CSS that shrinks or pads the fullscreen box (a
  fixed-size wrapper, an env()-derived padding, a custom-property inset
  convention); `env()` itself is engine-owned and not overridable, which is
  what the frame-level cover assertion is for. `::backdrop` stays
  undeclared — the probe measured the UA default already black, so a
  declaration would be dead CSS; the fact is recorded here instead.
- **Adopted — entry re-assertion** (`shell.js#mountDom`): inside the same
  `fullscreen.edgeToEdge` gate, the shell subscribes to the existing
  `subscribeFullscreen` Fan on its own scope signal and re-runs
  `ensureViewportFitCover()` on each entry. Chromium resolves the cutout
  mode at fullscreen entry, and an SDK/host re-render can rewrite the meta
  between mount and the press; the assertion rides the gate's one native
  `fullscreenchange` with zero new listeners and zero polling. Fs-gate
  subscriber census 4 → 5 (prose; Fan instances stay ten).
- **No change to the geometry consumers**: `ReferenceBox` already
  invalidates on the fs flip, and with the box normalized its container
  rect IS the display box; `computeCoverScale`'s reference is that same
  rect; the cue layer keeps `inset: 0` because it is the picture-mapped
  coordinate space (an env() inset there would shrink the space, not just
  the paint) — the four stale "fullscreen presents no cutout shape" notes
  (styles.css cue layer, panel.js slot, subtitles.js derive,
  actions.js computeCoverScale) were rewritten to that premise. No new
  observer, timer, or `Date.now()` read.
- **Battery proof** (`media` case): CDP insets applied, a hostile
  host stylesheet caps/pads the fullscreen box and seeds the custom-property
  insets, the viewport meta is rewritten to `viewport-fit=contain`, then a
  trusted WebDriver click enters REAL fullscreen on the shell container. The
  row asserts the meta returned to `cover` (the entry leg, not the mount
  leg), the fullscreened container rect equals the viewport at 0,0, its
  computed margin/padding are `0px`, max sizes are `none`, the pinned
  `--safe-area-inset-top` reads `0px` while an env() probe still reports the
  emulated inset (non-vacuous), then exits, clears the override, and
  restores the window rect.

**The V8 micro-shape rewrite batch (Dec 5 2026, user direction "V8
optimizations and rewriting batch"; src — ui.js, dom.js, store.js, runtime.js;
check — hotpaths ledger row; one adoption + three re-pins).** Four
Firefox-era micro-shapes still quoted Gecko numbers in their comments; this
batch re-measured each on the gate's real engine (Google Chrome
158.0.8127.108 / V8) with parity asserted before any cost row and every
arm sized far above the 0.1ms page-clock grain (the page `performance.now()`
quantizes to 0.1ms on this floor). Artifact:
`check/.tmp/v8-rewrite-probe.mjs` + `v8-rewrite-report.json`, uncommitted per
sweep convention (the dated Firefox numbers stay as date-stamped truth).

- **Adopted — attr walk rides `Object.entries`** (the one rewrite). The
  `for-in` + `Object.hasOwn` walk in `el()` (ui.js), `DOMManager.createElement`
  (dom.js), and `ConfigStore.setFields` (store.js) carried the Firefox-era
  "entries allocates a pair array, for-in wins (~78 vs ~20 ns/op)" reading.
  On V8 the native pair iterator is FASTER on exactly these tiny maps:
  prebuilt 3-key ~13.6 vs ~19.1 ns/op (1.41×) and fresh-from-literal ~28.3 vs
  ~33.9 ns/op (1.20×), with parity exact (own-enumerable string keys are the
  same domain for-in + hasOwn enumerates). The per-call pair array is noise at
  the boot/human rate these three sites run at, and the iterator drops the
  manual own-key guard. The `hotpaths` native-helper row flipped direction to
  pin the adoption (`entries.ms <= forIn.ms * 1.35`, live ~175 vs ~190ms over
  200k×4-key rows) so a floor or src regression that restores the for-in lead
  turns the row red.
- **Re-pinned (shipped shape still wins) — mutation-feed append.** `push.apply`
  is still the right fast path on V8 for every sub-cap batch the feed sees:
  ~0.87/0.95/0.80 ns/record at 100/1,000/10,000 vs ~1.24/1.64/1.50 for the
  index walk; at the 65,536 cap the ratio inverts and the walk wins (and is
  the safe arm) at ~1.2 vs ~3.0 ns/record. The `PUSH_APPLY_LIMIT` docstring now
  carries these V8 numbers, so both arms are pinned right-shaped on their side
  of the guard.
- **Re-pinned (declined) — Fan emit pooling.** A reused `CustomEvent` whose
  pooled payload is mutated in place runs ~1458 vs ~1660 ns/emit (a ~12%
  saving on V8; the Firefox-159 defineProperty-rewrite shape was a wider
  ~680 vs ~1690). It still declines on the same structural ground — a listener
  that synchronously re-emits mid-dispatch throws `InvalidStateError` on a
  pooled instance while a fresh event re-enters cleanly, and the settings bus
  is exactly that re-entrant shape — and the sub-microsecond/emit saved is
  noise against delivery-dominated audiences. Docstring re-worded to the V8
  pair with the Firefox reading kept as history.
- **Re-pinned (declined) — whole-doc clone.** `structuredClone` per resume-shaped
  record measures ~780ns on V8 against ~10ns for the spread copy the
  copy-on-write descent rides (~78×), JSON round-trip ~310ns (~31×) — the
  copy-on-write discipline is re-affirmed, now with the V8 receipt in the
  `setFields` docstring.

No counted census vocabulary moved (no new listener/observer/timer, no
`Date.now()` read, no regex build site). Battery receipt: three consecutive
all-green full-battery runs (108.3/108.2/108.1s, 284 PASS, 0 FAIL, 0 skipped).

**The Chromium ingest re-price batch (Dec 5 2026, user direction "chromify
batch"; src — forgevtt.js, shell.js; one reversal + two re-pins).** The
remaining Firefox-era engine claims in the ingest path and the CSS-var
mirror were re-measured on the gate's real engine (Google Chrome
158.0.8127.108 / V8), parity asserted before every cost row and every arm
sized well above the page-clock grain (0.1ms on this floor). Artifact:
`check/.tmp/chromium-ingest-reprice-probe.mjs` + `-report.json`,
uncommitted per sweep convention (the dated Firefox numbers stay as
date-stamped truth).

- **Adopted — the manual charCode scanner is restored; the regex twin is
  reversed on V8 evidence.** The T2 reopen probe had landed the single-exec
  regex `parseTimingLine` on Gecko's measured 12-15% tripwire win. On V8
  the direction inverts: over the hotpaths corpus mirror plus real
  SRT/prose/VTT corpora, exact cue-output and offset parity on every
  collection and a 22-case hostile column with 0 mismatches, the manual
  scanner reads 4.94/6.97/2.49/8.68ms against the twin's
  6.80/8.68/3.06/10.62 (dense/real/prose/VTT) — the twin pays 22-38% per
  parse on the engine that now ships. `timecodeToSeconds`/`isDigitCode`/
  `parseTimingLine` came back from `0e1e4a3^` with the `indexOf` pre-guard
  kept as the admission gate; `TWIN_RE` and its capture-array/`Number()`
  shape are gone (-1KB bundle).
- **Re-pinned — `sortCues` packed-key sort.** Still the winner on V8:
  15.76 vs the comparator's 31.96 ns/record at the 19k ingest scale (2.03×),
  order parity exact including 13,819 equal-start ties. The docstring now
  carries the V8 pair; the delegation probe's Gecko 8.4-vs-34 reading stays
  as history.
- **Re-pinned — `cssVarSyncer` same-value skip.** The engine's same-value
  optimisation holds in direction on V8: ~267ns same-value write against a
  ~200ns clean read on the 4200-node tree, while a changed custom property
  walks the inheriting tree at ~241ns/node (~1.01ms) and a changed
  class/attribute stays element-local at ~1.53µs. Guard shape untouched;
  the docstring's numbers are now the V8 pair with the Firefox reading kept
  as history.

No counted census vocabulary moved (no new listener/observer/timer, no
`Date.now()` read, no regex build site — the `RegExp.escape` build-site
census is untouched by a literal-pattern removal). Battery receipt: three
consecutive all-green full-battery runs (108.1/107.8/107.9s, 284 PASS,
0 FAIL, 0 skipped).

**The harness-comment cleanup batch (Dec 5 2026, user direction "chromify
batch", the docs half; comment-only — no src or check behavior changed).**
The leftover audit's one genuine non-historical Firefox-era class was the
three harness-mechanism comments still describing Firefox/Marionette
semantics, re-measured on the gate's real driver (chromedriver +
Selenium WebDriver) and reworded to the measured Chromium facts.

- **`dom.js` — the fs-row rationale.** The "a Marionette click carries user
  activation" parenthetical became "a trusted chromedriver click carries
  user activation", and the reason the synthetic-flip rows remain (a real
  entry resizes the headless window out from under the viewport coordinate
  frame) now names the measured resize: 1440x900 -> 800x600 on entry,
  restored on exit (`check/.tmp/chromify-fsframe-probe.mjs`).
- **`gestures.mjs` — the same arc's header comment.** Reworded to the
  trusted-chromedriver-click availability and the measured 1440x900 ->
  800x600 entry resize that keeps the synthetic-API-datum arc. The
  `movementX` Chromium reading and every dated probe attribution in the
  file stay untouched.
- **`fan.mjs` — the page-stack witness rationale (two sites).** The
  "Marionette eval stack / sandbox realm reports nowhere" mechanism was
  measurably wrong on chromedriver: an `executeScript` sync throw surfaces
  only to the driver call, and a task-scheduled throw DOES reach the page
  `error` surface — but cross-origin-masked to a bare "Script error." with
  no attributable message (`check/.tmp/chromify-harness-probe.mjs` H1,
  `check/.tmp/chromify-realm-probe.mjs`). The row's real need is unchanged:
  an attributable page-stack module-script witness, because the eval-stack
  throw can never name itself on the surface the audit reads. Both the case
  header and the row comment now state the measured pair.

No counted census vocabulary moved (no listener/observer/timer, no
`Date.now()` read, no regex build site). Every remaining `Firefox`/`Gecko`/
`159`/`160`/`161` mention in `src`/`check`/README is a date-stamped
measurement record or an explanatory comparison and stays by the standing
convention. The edited comments are stripped in the minified dist, so the
bundle is byte-stable (CSS fingerprint `8d53fced55a74961…`, 158.1kb).
Battery receipt: five consecutive all-green full-battery runs across the
comment reflow (111.6/111.3/111.1/111.4/111.3s, 284 PASS, 0 FAIL,
0 skipped).

**The HUD layout + icon-vocabulary audit batch (Dec 5 2026, user direction
"chromify batch", the HUD half; src — `ui.js` markup + icon tables,
`panel.js` CloseWatcher wording).** The layout/icon plane read front-to-back:
`styles.css` (1728 lines), `ui.js` (construction helpers + icon factory +
template cache), `toast.js`, `mount.js`, and `panel.js`'s stale-shape scan
(CloseWatcher lattice, view-transition zoom, `#moveCapsule` translate,
`#rollbackTo` slice, stepper/options slider). The sheet is clean: 51 `pf-*`
classes all carry a JS producer (the bundle gate's class-vocabulary row is
green), zero `@supports` blocks (the single occurrence is a comment sentence
naming why the `@scope`/`@property` layers need no fallback on the 158
baseline, so no dead fallback arms exist to retire), and the 134 comment
blocks name live behavior or measured records. Suspects were probed on the
gate's real engine rather than reasoned about:

- **`--pf-media-paused`'s nested `@property` is registered** — the one
  registration that lives inside `@layer { @scope }` (the sheet's layered
  tail), exactly the shape the mount adoption's pocket retirement recorded.
  A doc-adopted sheet registers both the plain and the layer+scope-nested
  rule (`inherits:false; initial-value` reads `42` against an invalid `5px`
  write), while a shadow-only adoption registers neither (`5px`) — so the
  shipped `warmStyles()` document adoption is the load-bearing path, as the
  mount record already claims. No change.
- **Scoped `@container` size queries evaluate in an adopted sheet** from both
  a document and a shadow-root adoption: a 200px container suppresses the
  `(min-width: 330px)` arm and lights `(max-width: 260px)`. The mount
  record's retirement of the `<style>` pocket carrier stands.
- **`overflow: clip auto` is x=clip / y=auto, verified by scrollability** —
  `scrollLeft = 40` does not take on the clip axis and does take on the auto
  axis; the `auto` / `clip` / `hidden auto` controls pin the mapping. The
  first probe's `auto/auto` read was its own instrument bug (a stray
  `style.overflowX = ""` longhand rewrite clears the shorthand), recorded in
  the artifact and re-probed through a real stylesheet declaration.
- **`focusable="false"` on our icon SVG is inert on Blink 158** — it is not
  an IDL property (`"focusable" in SVGElement.prototype` is false), it does
  not move `tabIndex` (both spellings read `-1`), scripted `svg.focus()`
  leaves `document.activeElement` on `BODY`, and a real driver Tab from a
  preceding button lands on the following button. It is the SVG 1.1
  Tiny/legacy-Edge spelling; `aria-hidden="true"` was already carrying the
  icon's a11y contract.
- **The vendor prefixes are imperative, kept as written** —
  `-webkit-text-stroke` (no unprefixed shipping surface), the two
  `::-webkit-slider-runnable-track`/`::-webkit-slider-thumb`
  pseudo-elements (no unprefixed equivalent exists), and `appearance: none`
  (the standard spelling, not a prefix).

Adoptions: the inert `focusable="false"` left `svgIcon`; and the icon
vocabulary shrank to its live set — canonical `play`, `pause`, `fullscreen`,
`copy`, `download` had zero producers anywhere in src (there is no video
transport bar; every panel action is an icon+label row) and 24 aliases had
zero callers, so the tables are now **22 canonical + 4 aliases**
(`fs-exit`→`exit-fullscreen`, `fs-exiting`→`down-arrow`, `fs-block`→`lock`,
`pip`→`picture-in-picture`). Every live producer was re-verified to resolve
through `canonicalName` (the volume family, arrows, down-arrow, resume,
exit-fullscreen, picture-in-picture, fill-aspect, captions, color, reload,
settings, trash, upload, link, chevrons, lock, alert; the four section
icons; the toast producers across resume/subtitles/filter/actions/shell).
The panel's two CloseWatcher comments also disagreed on the API's age
("131+" vs "116"): browser-compat-data pins Chrome 126 / Firefox 149, so
both now read default-enabled since Chromium 126, floor-guaranteed on 158.
No counted census vocabulary moved (no listener/observer/timer, no
`Date.now()` read, no regex build site). The bundle is `161937` →
`160736` bytes (−1201); the CSS fingerprint is unchanged
(`8d53fced55a74961…`) and `dist/playerforge.css` is byte-identical.
Artifacts: `check/.tmp/css-layout-probe.mjs`, `property-nest-probe.mjs`,
`doc-adopt-probe.mjs`, `overflow-probe.mjs`, `svg-focusable-probe.mjs` +
their report JSONs, uncommitted per sweep convention. Battery receipt:
three consecutive all-green full-battery runs (111.2/111.4/111.3s, 284
PASS, 0 FAIL, 0 skipped).

**The HUD safe-area batch (Dec 5 2026, user direction "make the HUD chrome
safe-area aware", the HUD half of the Android-cutout story whose frame half
landed in `8ede873`; src — `styles.css`, check — the `media` case; one
adoption, four battery rows).** The frame lever (`viewport-fit=cover` +
the fullscreen box normalization) already made the fullscreen element reach
the display; what it could not do is keep the floating chrome out from under
the cutout, and the earlier supplied patch's blanket
`:fullscreen video { object-fit: contain }` answer belongs to the
letterbox-the-video family the tree refuses (the fill plane owns object-fit).
So the batch closes the other half as a token bridge: the video stays
edge-to-edge, the HUD insets itself.

- **The bridge, and why it must name the host.** `--pf-safe-top/right/
  bottom/left` are declared `0px` on `.pf-shell` (the host) as the
  windowed/embedded base, and re-seeded from `env(safe-area-inset-*, 0px)` by
  ONE fullscreen-gated rule with both arms — `:fullscreen .pf-shell` (the
  measured product shape: the SDK's container or the SDK's own fullscreen
  wrapper is the fullscreen element and our host sits inside it) and
  `.pf-shell:fullscreen` (our host being the fullscreen element). The base
  lives on the host because that is what makes the tokens inherit into the
  open shadow root, and it is also why inheritance cannot carry the cutout:
  a declaration on the host shadows anything it would inherit from the
  fullscreen ancestor. Measured on real Chromium 158 with CDP-emulated
  insets 96/24/48/88: the container-fullscreen shape read `0px` while the
  fullscreen container itself carried the real insets, and the tokens only
  flipped once the re-seed selector matched the host directly. A
  video-element fullscreen needs no arm (the host is not in that subtree, so
  the HUD is not in the top layer either).
- **Two inset vocabularies, deliberately disjoint.** `[data-pf-shell]:
  fullscreen` keeps its eight `--safe-area-inset-*`/`--safe-area-max-inset-*`
  `0px !important` pins — a host-CSS belt that zeroes the common
  page-author custom-property convention so host padding cannot letterbox
  the box. The re-seed reads `env()`, which is engine-owned and still
  reports the real cutout through those pins; the box row records the pair
  live (`insetVar: "0px"`, `envTop: 96`), which is what keeps the new HUD
  row non-vacuous.
- **Consumers (every floating surface, one token set).** Toast
  `top: calc(12px + var(--pf-safe-top))` and
  `max-width: min(calc(92% - var(--pf-safe-left) - var(--pf-safe-right)),
  440px)`; the panel's base `inset` becomes the four tokens with `width`
  `min(380px, calc(100% - 24px - L - R))` and `max-height`
  `calc(100% - 24px - T - B)`, so the auto-margin centering centers inside
  the visible display; the ≤520px arm adds the tokens to its offset chain;
  the coarse bottom sheet stacks `safe-bottom` on top of the existing
  `--pf-vv-inset-bottom` mirror and subtracts both vertical tokens from its
  height; the landscape-coarse block and the compact bottom-sheet override
  follow the same shape. Cue slots stay `inset: 0` on purpose — that layer
  is the picture-mapped coordinate space, and an env() inset there would
  shrink the mapping rather than the paint. `::backdrop` stays undeclared
  (the frame probe measured the UA default already black).
- **Toast centering moved to the safe box, and the minifier decided the
  arithmetic.** Centering on the raw layer leaves the pill visibly off-center
  under an asymmetric cutout (88/24 horizontal insets move the safe midpoint
  32px). The half-difference therefore rides a FLAT sum chain —
  `left: calc(50% + var(--pf-safe-left) / 2 - var(--pf-safe-right) / 2)` —
  rather than a parenthesized `(a - b) / 2`: the minifier's whitespace rules
  (§1) would strip the run before `(` after the `+` infix and emit `+(`,
  which calc rejects, while `/` needs no surrounding whitespace, so the flat
  form survives with every operand a bare token (the built sheet reads
  `var(--pf-safe-left)/ 2 - var(--pf-safe-right)/ 2` and the glue scan stays
  empty). The row pins the result at `toastLeft: 432px` on the 800px-wide
  fullscreen viewport — exactly `400 + (88 - 24) / 2`.
- **Battery proof (four rows, `media` case).** Windowed gating: CDP already
  publishes the cutout to `env()`, but the chrome keeps its base offsets
  (tokens `0px`, toast `12px`, panel inset `0`, with `envTop: 96` proving the
  insets are real and ignored). Container fullscreen: box at 0,0/800×544
  with `viewport-fit=cover` re-asserted on entry, tokens `96/24/48/88`, toast
  `108px`/`432px`, panel inset `96/24/48/88`. Host-self fullscreen through a
  trusted-driver click on a temporary trigger + `host.requestFullscreen()`:
  `document.fullscreenElement === host`, the same token set and toast offset,
  so the second selector arm is witnessed rather than assumed. Leave
  fullscreen: everything returns to the base offsets (the bridge is
  fullscreen state, not a persisted write).
- No counted census vocabulary moved: the bridge adds no listener, observer,
  timer, `Date.now()` read, or regex build site, and the four tokens are
  CSS-only with live readers (the token plane was never machine-counted).
  Bundle `160736` → `161922` bytes, CSS fingerprint
  `8d53fced55a74961…` → `41f21328675b7183…`. Artifact:
  `check/.tmp/hud-safe-area-probe.mjs` (the inheritance/env/CDP emulation
  probe), uncommitted per sweep convention. Battery receipt: three
  consecutive all-green full-battery runs (288 rows, 0 skipped;
  108.6/108.6/108.8s).

**The media-plane native-operator audit (Dec 5 2026, user direction "resume
the media.js native-operator audit"; src — media.js; one adoption + three
re-pins).** The audit re-priced the media plane's remaining JS guards on the
gate's real engine (Google Chrome 158.0.8127.108 / V8), with probe artifacts
under `check/.tmp/` uncommitted per sweep convention. The measured engine
facts first: `volume` does NOT clamp — an out-of-range finite write throws
`IndexSizeError` and a non-finite write throws `TypeError` (so
`nudgeVolume`'s `clamp(…, 0, 1)` is load-bearing, re-pinned); `currentTime`
DOES clamp an out-of-range finite write (past-end → duration, negative → 0)
but throws `TypeError` on `NaN` (so `#clampTarget`'s `Number.isFinite` is
load-bearing, re-pinned); the element's `playbackRate` setter refuses
negatives, sub-minimum and above-range values with `NotSupportedError` and
non-finite with `TypeError`, accepting only 0 or a positive supported rate —
yet `setPositionState` throws `TypeError` on `playbackRate: 0` while
accepting a negative rate.

**Adopted — the `sync()` zero-rate guard.** `ratechange` is in
`MEDIA_SESSION_SYNC_EVENTS`, and a host that freezes the element with
`playbackRate = 0` (accepted by the element) fires `ratechange` into
`sync()`, whose unguarded `setPositionState({ playbackRate, … })` then threw
`TypeError` as an uncaught cross-origin-masked "Script error." on the page
surface (the attribution probe wrapped the call; the shipped bundle
reproduced it). The guard returns after the `duration` check when
`playbackRate === 0`, so the `playbackState` write still lands but the
position write is skipped — `0` is the one throwable read the element can
produce, and a frozen playhead has no position to extrapolate.

**Re-pinned / corrected (no engine change).** `nudgeVolume` and
`#clampTarget` carry the measured why (engine throws vs clamps);
`metadataKeyOf` lost its dead `try/catch` — its "harness without a global
document" premise died with the jsdom host, and both reads are DOMStrings on
a live document realm (the multiline catch was not a census `catch {}` row);
`#refreshMetadata`'s "~4 Hz sync clock" comment corrected to the real
cadence (the two mutation witnesses + `loadedmetadata`, fingerprint-gated).

**Battery proof.** The `media` case gains one row: a real host
`video.playbackRate = 0` (accepted, readback 0) produces zero position IPCs
and zero uncaught errors; a rate-2 flip then writes `playbackRate: 2`
(positive control that the skip is the rate gate, not a dead handler), and a
rate-1 restore writes again, error count unmoved (`frozen.calls = 0`,
`rateTwoCalls = 1`, `rateOneCalls = 1`, `errors = 0`). No counted census
vocabulary moved. Bundle `161922` → `161909` bytes; CSS fingerprint unchanged
(`41f21328675b7183…`). Battery receipt: three consecutive all-green
full-battery runs (289 rows, 0 skipped; 109.2/109.1/109.1s).

**The resume-plane chromify audit (Dec 5 2026, user direction "chromify module
by module"; post-`1882b6e`, record-only, audit-clean).** The media batch's
successor walks `src/shell/resume.js` (921 lines, `ResumeStore` +
`ResumeTracker`) end to end and re-prices every remaining Firefox-era
micro-shape on the gate's engine (Google Chrome 158.0.8127.108 / V8) before
touching anything. Artifacts: `check/.tmp/resume-review-probe.mjs` +
`resume-review-report.json`, uncommitted per sweep convention (page-clock grain
re-derived at 0.1 ms, parity asserted before every cost row). Six drift
candidates measured; **no adoption earned, zero stale engine claims, zero
intake gaps.** The verdicts, one per axis:

- **(R1) the id index build — shipped loop wins.** `#entriesById()`'s manual
  `new Map()` + `set` walk reads 8,789 ns per 1,000 entries against 15,967 for
  `new Map(pairs)` and 42,236 for `Object.fromEntries` (1.8×/4.8×). `Map.groupBy`
  is not a drop-in here — it yields `id → [entry]` and the lookup consumers
  (`createEntry`/`updateResume`/`updateSubOffset`/`setSubsUrl`) want the entry
  itself. The file already rides `Map.groupBy` at the ONE site whose shape it
  answers, `#buildByPath()` (path → entry bucket), so the native operator is
  used exactly where it fits and nowhere else.
- **(R2) the max-stamp scan — shipped loop wins 6–10×.**
  `#diskEchoMatches`' allocation-free numeric walk reads 781 ns against
  `reduce`'s 4,822 and `Math.max(...)`'s 8,228.
- **(R3) the bounds pass — declined on rate.** `#enforceBounds()` is `filter`
  + in-place `sort` on the freshly filtered array + `slice`. The under-cap arms
  are not fairly comparable (the adaptive harness sized the two arms at
  different `n`; both are sub-µs on a ~0.1 Hz cleanup path), and the one
  equal-`n` pair — the over-cap arm at 7,153 ns `toSorted` vs 12,634 shipped
  (1.77×, ~5.5 µs) — fires only when a foreign doc arrives above the
  1,000-entry cap, once per overflow. The shipped in-place sort is also correct
  as written: `kept` is a fresh `filter` result, so no defensive copy exists to
  remove.
- **(R4) the known-entry copy — the guard is semantic, not waste.**
  `#mergeRaw`'s `if (key in incoming)` reads identical to `Object.hasOwn` over
  the 10-key whitelist (133.1 ns each, 524k passes); the unguarded loop is
  98.4 ns (3.5 ns/key) but dropping it would clobber a known entry's optional
  fields with `undefined` whenever the foreign writer omits them. No
  prototype-carried name exists among `RESUME_ENTRY_FIELDS` and `JSON.parse`
  yields own properties only, so `in` carries no inheritance hazard either.
- **(R5) the sorted snapshot — already the fastest native copy-sort.**
  `sortByUpdatedAt`'s `toSorted` reads 5,469 ns against `slice().sort()`'s
  6,445 and spread-sort's 6,506.
- **(R6) the stamp gate — free.** `stampOf` in the comparator reads 4,993 ns
  against a raw compare's 5,102 (inlined); it stays as the R3
  Infinity-immortality defense and the comparator's one intake gate.

Re-verified without change: the admission plane is complete (`isValidStore`'s
root shape, `toFixedShape`'s stamp + string-field gates over the whitelist
projection, `#diskEchoMatches`' null/non-object/non-finite member refusal, the
`subsUrl`/`subOffset` getter gates — ledger batch 6 intact); the `Date.now()`
plane is 6 call sites / 7 reads, all epoch-clock (the measured ~10× cheaper
read), with the entry cap and duration-scaled checkpoint spans making the 1 ms
resolution irrelevant; the pagehide belt's prose already carries the Chromium
floor truth (freeze/resume exposed, `visibilitychange` hidden guaranteed to
precede every freeze, so the freeze flush stays retired); ownership holds one
`Fan` + one `Scope`, zero manual removals. No counted census vocabulary moved
(no listener/observer/timer, no `Date.now()` read, no regex build site); no src
or check change landed, the batch's deliverable is this record.

Battery receipt: three consecutive all-green full-battery runs (289 rows, 0
skipped; 107.8/107.8/107.9s).

**The subtitle-ingest V8 performance batch (Dec 5 2026, user direction
"V8-performance pass on the subtitle ingest"; src — `forgevtt.js` +
`subtitles.js` prose, check — `hotpaths.mjs` + `perf-trace.mjs`; six arms
adopted, the dead sync face retired).** The ingest pipeline read at its hot
path on the gate's engine (Google Chrome 158.0.8127.108 / V8) with the
replica two-arm interleaved A/B method — the multi-arm `new Function`
min-of-N shape measured ~23% skew on identical arms, so the only trustworthy
reading is two arms alternated per pass. The authoritative run
(`check/.tmp/v8-final2.mjs`) asserts exact parity before any cost row —
cue output, conversion bytes and header bytes — across a dense 1.1MB corpus,
a 1.1MB real-text corpus, an LF-only corpus, a hostile index-line corpus
(every `\s` code point plus near-misses), and a real VTT, each at offsets
0/500/−0.25/0.125.

The six arms, each one native shape at its own site:

- **`idx` — the cue-index gate is a code-point scan, not a regex match.**
  `isCueIndexLine` walks the exact `\s` code-point set through
  `isSpaceCode`, so an SRT index line is admitted with one `charCodeAt` pass
  and never builds a regex state machine; `srtToVtt`'s call site consumes it.
- **`dec` — `decodeCueText` opens with an `indexOf` pre-guard** (`"<"` and
  `"&"` both absent → return the line untouched), so plain text runs no
  regex+callback+replace dispatch at all (the decode work only exists where
  markup or an entity can).
- **`tsl` — the timing-line leading-whitespace test was tautological**:
  `left = before.trimEnd()`, so `before.slice(left.length)` is all-whitespace
  by definition; the test and its `SPACES_RE` died with it.
- **`tcf` — the timecode field walk is one charCode pass accumulating through
  `digitsToInt`**, with separator indices `c1`/`c2` locating hours/minutes/
  seconds/fraction and the per-field closure removed (no capture array, no
  per-field call). Rejection semantics preserved exactly: the hours group is
  `\d+` and non-empty (so `c1 === 0` rejects), minutes are 1–2 digits,
  seconds exactly 2, the fraction 1–3 digits.
- **`pcb` — `parseCueBlock` finds its timing line by scanning the block in
  place** instead of splitting it into a line array; the payload read is the
  equivalence `block.slice(lineEnd + 1).trim()` ≡
  `lines.slice(i + 1).join("\n").trim()`, with the zero-payload case `""`
  on both sides.
- **`nonorm` — the second `normalizeText` left `parseSubtitlesAsync`.** The
  converters own normalization; a re-normalize there was a same-task re-proof
  of what `srtToVtt`/`ensureVttHeader` had just established, and dropping it
  measured ~10% of a parse. The docstring now states the
  caller-owns-normalization contract.

Measured pairs (exact-parity arms, interleaved): `srtToVtt` **10.020 →
9.374ms** (−6.5%, the `idx` arm); the async parse **4.886 → 2.959ms**
(−39.5%); the full live chain **15.286 → 13.381ms** (−12.5%, ratio 0.8754);
a real VTT's full chain **2.495 → 1.786ms** (−28.4%); `nonorm` alone on the
async parse **4.915 → 4.429ms** (−10%). The wins are superadditive (per-arm
savings each measured in isolation), which is why the chain pair is larger
than any single arm; run-to-run noise is ±3%.

**The gate retarget and the dead face.** The `hotpaths` ingest arm and
`check/perf-trace.mjs` now time the LIVE chain (`srtToVtt` + awaited
`parseSubtitlesAsync`, then one offset reparse) instead of the retired sync
parse, so the budget guards the path the product ships; the chain rows are
based at **400ms** (≈16–22× the measured ~18–25ms chain in battery
conditions, a tripwire for shape regressions, never CI jitter) and assert
`c1.length === c2.length === out.cueCount` across the reparse. Battery rows
read chain=17.9/18.8/25.1ms (convert 10.5–17.4, parse 7.4–7.8), reparse
5.1–5.3ms; the absolute scale differs from the probe's because the battery
corpus and cold-JIT path differ, which is why the budget is a multiplier.
The dead sync `parseSubtitles` export retired with the batch — the
cooperative async arm is the one live path — and `subtitles.js`'s stale "the
same shape `parseSubtitles` yields" prose was corrected to
`parseSubtitlesAsync`.

No counted census vocabulary moved (no listener/observer/timer, no
`Date.now()` read, no `RegExp.escape` build site — `isCueIndexLine` removes a
regex rather than building one). Declines kept, not re-litigated: the
`normalizeText` ASCII fast path (neutral), wholesale async block-split
removal, `noindex` (parity false), and the sync-path `scan`/`norm` arms.
Battery receipt: three consecutive all-green full-battery runs (290 rows, 0
skipped; 108.7/109.2/107.6s).

**The entry-plane native audit (Dec 5 2026, user direction "review entry.js
with the kernel context for Chromium-native improvements"; src — entry.js,
check — frames case + census, one adoption + one added row).** `src/entry.js`
was read front-to-back against the measured Chromium 158 floor with a
probe-first rule: no candidate adopted or declined on reasoning alone. The
candidate inventory triaged to nothing first, each on its recorded shape —
`AD_HOST_RE` is already the adopted `RegExp.escape` alternation (D2), the
`about:blank`/`data:` gate is deliberately exact (`about:srcdoc` must NOT
skip), `location.hash.includes(DEBUG_HASH_TAG)` is one property read, the
coarse-pointer query is one `matchMedia`, the first-run chain's inner
`getConfigValue` is short-circuited by `?:` on the modern-install path and
`deleteField` no-ops without persisting when absent (so the chain is one
root-doc spread + two cache reads per boot, no echo storm), and the hint
trio's `AbortSignal.timeout`/`AbortSignal.any` + signal-less `pagehide`
listener are the recorded feature-timer and page-lifetime shapes.

The adoption is the **skip probe's top-host leg**, and it closes a real
fail-open. `shouldSkipUrl()` read the TOP document's host through
`window.top.location.hostname` inside a `try/catch`. A cross-origin top
exposes the `Location` object but throws `SecurityError` on every member —
which is exactly the topology an ad/captcha top produces when it embeds its
players cross-origin — so the belt swallowed the throw and the frame booted
under an ad host. The document's OWN host leg already worked in a
cross-origin frame; the gap was precisely the top. The replacement is
`location.ancestorOrigins`: the engine's precomputed ancestry (a
`DOMStringList` on `Location`, nearest-first with the TOP entry last), so
the leg is one native property read with no throw surface. **Measured, five
probes under `check/.tmp/` (uncommitted per sweep convention):
`entry-native-probe.mjs` (shape/ordering/parity/cost),
`entry-anchor-docstart.mjs` (document-start read via an inline
parser-start `<script>`), `entry-anchor-opaque.mjs` + `entry-anchor-sandboxctl.mjs`
(the opaque-origin pair).** Shape: present in all five frame shapes (top
empty, same-origin/cross-origin child, cross-origin mid, nested deep all
populated, last entry = top). The retired arm threw in both cross-origin
shapes while the new arm named the true top host; same-origin and top-frame
shapes agree byte-for-byte. Document-start parity is exact on every
reachable shape (the ancestry is populated before the bundle evaluates —
all reads byte-equal to a late read), and a `sandbox="allow-scripts"` frame
whose `self.origin` reads `"null"` still names the real parent origin (the
sandbox-effectiveness control proves the frame is genuinely opaque).
Extraction: raw origin strings never match the tables (`https://host:port`),
`URL.parse(origin)?.hostname` is load-bearing — it strips scheme/port,
punycodes IDN, keeps `[::1]`, and an opaque `"null"`/empty entry extracts
`""` (no ad host spells it, so the leg abstains rather than refuses). Cost
(64k interleaved, warm): the retired throw+catch arm ~2.3µs/read against the
ancestry arm ~0.45µs in the cross-origin shape (the same shape the ban
exists for); a same-origin readable top makes the old arm cheaper (~0.19µs
vs ~0.40µs), an absolute difference invisible at one call per frame eval.
Semantics pinned TOP-only, not any-ancestor: the skip is about whose page
this is, and a mid-frame's host is already answered by its own realm's
own-host leg; the empty-list top frame skips the leg.

The adoption makes `shouldSkipUrl()` throw-free, so the census's
**`catch {}` count moves 8 → 7** — a deliberate reasoning commit, not a
bump: `check/stages/census.mjs`'s `bare catch blocks` row takes the new
expect and rewrites its why (the entry skip probe leaves the belt because
its only throw source was the cross-origin `window.top.location` read, so
the skip abstains by a plain return instead of by an empty catch), and
AGENTS.md follows in the same commit — §1's runtime-skip sentence now names
the two hosts and the ancestry read, §3's ui.js bullet drops its stale
ordinal ("the census's 7th bare catch" → "one of the census's bare
catches"; the walk order had already made the ordinal wrong), and §7's
error-path paragraph records 33 catches and moves `shouldSkipUrl` out of the
witness-absence class. The battery gains one row: `frames.mjs` pins the
engine premise the adoption rides inside the real cross-origin scenario —
the frame's own host differs from the top's, `location.ancestorOrigins`'
last entry parses to the real top host, and the retired
`window.top.location` read really throws in that shape with an empty
readback, so the row cannot pass vacuously (`own=localhost top=127.0.0.1
expected=127.0.0.1 legacyThrows=true`). No listener/observer/timer,
`Date.now()` read, or `RegExp.escape` build site moved. Battery receipt:
three consecutive all-green full-battery runs (291 rows, 0 skipped;
108.3/110.3/108.0s).

**The shared-plane Chromium re-price (Dec 5 2026, user direction "review
`src/shared` for Chromium-native improvement candidates"; post-`e55a469`,
record-only, audit-clean).** The five shared planes (`core`/`runtime`/`dom`/
`page`/`store`) were already audit-clean on the Firefox series (sweeps #10,
#12, #13); this batch re-prices their remaining JS micro-shapes on the gate's
engine (Google Chrome `158.0.8127.108` / V8) with parity asserted before every
cost row and every arm sized above the 0.1 ms page-clock grain (two-arm
interleaved A/B). Artifact: `check/.tmp/shared-native-probe.mjs` +
`shared-native-report.txt`, uncommitted per sweep convention. Three candidate
axes measured, all three declined on the rate axis; no src change earned
adoption.

- **(T) `TitleSanitizer.sanitize`'s trailing `.trim()` is provably redundant
  — and removing it saves nothing at its real rate.** `LEAD_PUNCT_RE`
  (`^[\s…]+`) and `TRAIL_PUNCT_RE` (`[\s…]+$`) both include `\s` and are
  anchored, so after both replaces the string already has no leading or
  trailing whitespace; the `.trim()` that follows is a dead second scan. The
  probe proves it byte-exactly: over a 6,025-input corpus (25 handpicked edge
  shapes — whitespace-only, code-only, brackets-only, non-Latin, em/en-dash
  salad, BOM/NBSP — plus 6,000 seeded-fuzz strings) the with-trim and
  without-trim forms agree on every output (0 mismatches) and the intermediate
  never violates the premise (0 `s.trim() !== s`). But the sanitizer memoizes
  on the raw input (`#input`/`#output`), so the chain runs only on a
  memo-MISS — one distinct title per shell, and the top-frame responder's hot
  shape (an unchanged title re-sanitized per request) is a hit. At 51,200
  memo-miss calls the with-trim/without-trim pair reads 24.3 vs 24.1 ms
  (pass-2), a ~4 ns/call delta inside run-to-run noise — below the noise scale
  the series declines (25 ns/tick, ~1 µs/emit, 15 ns/boot). Declined as a
  boot-rate zero; the redundancy is recorded, not adopted.
- **(B) `boundaryContains`'s allocation-free twin is 2.2× faster — and it is
  boot-rate noise.** The shipped form builds up to four template strings
  (`${b}.` / `.${b}` / `${a}.` / `.${a}`); an allocation-free
  `startsWith`/`endsWith` + `charCodeAt(.)`-check form is byte-identical over
  18,024 pairs (0 mismatches, 6,000 seeded sub/super-domain fuzz included)
  and consistently ~2.2× faster (7.0 → 3.2 ms per 256,000 calls, ~27 → ~12.5
  ns/call, all four passes). But `boundaryContains` rides only
  `domainsMatch`/`domainScore`, which the resume tracker calls once per shell
  boot over a 1–2-candidate path bucket (`findMatch`), so the saving is
  ~15 ns/boot — noise. The shipped form is also already native
  (`startsWith`/`endsWith` are the engine ops; the twin only drops template
  allocations), so the native-first bar is neutral. Declined on rate.
- **(M) `DOMManager.markAttribute`/`markStyle`'s array `.find` is the right
  shape at the real size.** Against a `WeakMap<el, Set>` dedupe: at the
  realistic size-2 rollback (the shell marks video + container) the array
  `.find` is equal-or-faster (~1.5 vs ~1.8 ms per 512k), and it only loses at
  size 4 (3.2 vs 2.1) and 8 (6.1 vs 2.1) — sizes no manager reaches, on a
  mount-rate path (once per shell). Both arms record exactly once (parity).
  Declined; shipped shape kept.

Re-verified, no candidate: `hashEntry`'s djb2 charCode loop and
`DomainMatcher.#boundedLevenshtein`'s two reused `Int32Array` scratch rows have
no in-realm native equivalent (the delegation probe already declined
`structuredClone` and confirmed `Map.groupBy` only fits resume's
`#buildByPath`), both band-bounded and checkpoint/ranking-rate; `store.js`'s
`Object.entries` + `.at(-1)` copy-on-write walkers and `dom.js`'s
`push.apply`/`Object.entries` feed are the V8-rewrite batch's shipped shapes;
`core.js` carries no intake or loop; `runtime.js`'s boot/teardown
`runSteps`/`Scope` walks and Fan's fresh-`CustomEvent` emit ride their recorded
(re-entrancy) declines. The `catch {}` / `Date.now()` / Fan / Scope / egress /
`RegExp.escape` census counts are unmoved (no src change). Battery receipt: one
green full-battery run (291 rows, 0 skipped) on the unchanged tree.

**The panel tab-stability + box-clamp batch (Dec 5 2026, user direction "use
only Chromium 158 surfaces to improve the in-player panel"; src —
`styles.css`, check — two `menus` rows; one adoption, three clamp sites).
Measured on the gate's engine (Google Chrome 158.0.8127.108 / V8); probe
artifacts under `check/.tmp/` (`panel-fix-probe.mjs` + `.json` variant pricing,
`panel-fix-verify.mjs` + `.json` + `-shots/` cross-config proof,
`panel-geom-probe.mjs` the content-box explainer, `panel-gate-probe{,2}.mjs`
the mid-case CDP feasibility), uncommitted per sweep convention.**

- **The tab jitter — adopted (one rule), the active cue is capsule + accent
  only.** The active tab carried `font-weight: 600`; the tabs are
  content-sized inside a `justify-content: space-evenly` flex row, so the
  bold activation widened the active label, re-sized its tab, and
  re-distributed every sibling — measured **2.4–4.3px per-tab width jitter**
  across the four activations (desktop-1440 and phone-390; phone-320 read
  2.6–3.7). Dropping the weight bump (the sliding capsule seat + the accent
  color at weight 400 are the whole cue, and both are width-stable) measured
  **Δ 0 across every labelled config**. Two alternatives priced and rejected:
  a width-neutral `-webkit-text-stroke` twin measured 0 jitter but is
  unnecessary once the weight is gone, and a width-locked grid is wrong on its
  face — the 320px four-column grid gives 61.64px per track against the
  Subtitles label's 67.72px, so the widest label would ellipsize.
- **The box clamp — adopted (three sites), `100%` is the load-bearing term.**
  The portrait coarse bottom-sheet (62vh arm), the landscape-coarse compact
  sheet (70vh arm), and the compact portrait bottom-sheet tail (56vh arm) each
  capped `max-height` from viewport units alone. But the panel slot is the
  **player box** (an embedded SDK container is the media's aspect box, not the
  viewport), so vh terms over-grow the sheet: a 390-wide phone read a 384.8px
  sheet inside a **219.4px** slot, and a 320-wide phone a 384.8px sheet inside
  **180px**. Each `max-height` gained the `calc(100% - 16px - safe-top -
  safe-bottom)` min() term — `100%` resolves against the slot, so the sheet
  can never grow past the box it lives, while the vh term keeps it from
  covering the whole video and the vv term keeps it inside the
  keyboard-shrunken visible area.
- **Gate rows (two, `menus` case).** The strip row pins the fix: per-tab width
  drift **≤ 0.6px** across all four activations (the measured bug was
  2.4–4.3px) plus every active label's computed weight `400`; the settled
  capsule transition (`translate`+`width` `transitionend`, 620ms cap) is the
  measure point. The coarse-containment row flips CDP
  `setDeviceMetricsOverride` 390×844 mobile + touch **mid-case** (no separate
  ceremony; a real 390×844 layout needs the viewport meta the `RESPONSIVE_PAGE`
  fixture carries, and the split-second flip survives `boot`'s window-rect
  normalization), then asserts `(pointer: coarse)` true, computed `max-height`
  serializing as `min(...)` containing `100%`, and the panel rect **inside the
  slot, the hud, and the viewport** (±1px), restoring metrics/touch in
  `finally`. Containment is asserted against the slot/hud rects, never
  `max-height` equality — the shadow tree reads `content-box` and the panel
  rect sits 1–2px above the serialized `max-height`.
- **Battery.** 291 → **293 rows**; CSS fingerprint `f50de9a4…`. Receipt: three
  consecutive all-green full-battery runs (293 rows, 0 skipped;
  110.1/110.1/109.7s). Row readings: strip drift
  `{"Color":0,"History":0,"Settings":0,"Subtitles":0}` weights all `400`;
  coarse `maxHeight=min(523.28px, 100% - 16px, 828px)` panel 204.38 inside
  slot/hud 219.38, scrollable. No counted census vocabulary moved (no
  listener/observer/timer, no `Date.now()` read, no regex build site).

**The motion-token retune batch (Dec 5 2026, user direction "adopt faster,
smoother motion values"; src — `styles.css` token block + comment prose,
check — the `menus` directional-motion pins; one adoption).** The four
`--pf-ease-*` tokens were the last hand-tuned motion surface, and their names
no longer matched their curves: the exit token (`--pf-ease-out: 0.2s
cubic-bezier(0.4, 0, 1, 1)`) is a slow-start ACCELERATE wearing an ease-out
name, and the enter lane's back curve (`0.25s cubic-bezier(0.34, 1.56, 0.64,
1)`) overshot 9.7%. A real-engine probe (`check/.tmp/ease-token-probe.mjs` +
report, uncommitted per sweep convention — the shipped bundle, GM realm and
real adopted sheet, sampling computed styles per frame and reading the exact
serialized transition specs; host inline custom-property overrides gave a
same-session current-vs-proposed A/B) priced the current and proposed sets:

- **Micro lane (`--pf-ease-duration`/`--pf-ease-curve`) 0.18s
  `cubic-bezier(0.22,1,0.36,1)` → 0.15s `cubic-bezier(0.16,1,0.3,1)`.** The
  new curve IS the JS side's `EASE_SNAPPY_CURVE` (core.js), so a cue/toast/
  checkbox flip and the video-transform snap share one curve vocabulary. The
  old curve reached 95% at 47% of its duration (84ms of 180ms), spending the
  other 53% in a sub-5% tail nobody sees; the new one moves the whole visible
  travel into 0.15s. Measured cue enter half-opacity 24.1 → 6.5ms, cue exit
  half-opacity 32.4 → 16.8ms with `display` still held until the flip
  (166.8ms, allow-discrete intact).
- **Enter lane (`--pf-ease-bounce`) 0.25s `cubic-bezier(0.34,1.56,0.64,1)` →
  0.22s `cubic-bezier(0.3,1.35,0.5,1)`.** Measured peak overshoot on the
  panel's 12px travel dropped 9.7%/1.16px → 4.0%/0.48px — the bounce reads as
  a settle, not a rubber-band, on a full sheet.
- **Exit lane (`--pf-ease-out`) 0.2s `cubic-bezier(0.4,0,1,1)` → 0.16s
  `cubic-bezier(0.4,0,0.2,1)`.** Measured half-opacity 133 → 66ms and 95%
  194 → 116ms; the exit now leaves on a decelerate instead of dawdling through
  an accelerate. The token name stays `--pf-ease-out` (it names the lane's
  role, not the timing class; a rename is pure churn, declined).

`lanesDiffer` (enter vs exit differ in duration AND curve) still holds — 0.22s
vs 0.16s, distinct curves — and the `menus` row's two curve pins moved to the
new serializations (`cubic-bezier(0.3,1.35,0.5,1)` / `cubic-bezier(0.4,0,0.2,1)`)
with the note reading `enter 0.22s bounce / exit 0.16s ease-out`. The panel
consumer comments were already role-based (`ease-out`, `bounce curve`) and
stayed accurate; the token block's own comment was rewritten to the measured
numbers. `core.js`'s `EASE_SNAPPY_CURVE` is untouched (the CSS now merely
shares its literal). No counted census vocabulary moved (no
listener/observer/timer, no `Date.now()` read, no regex build site); the
minified sheet's tokens serialize verbatim (`--pf-ease-bounce:0.22s
cubic-bezier(0.3,1.35,0.5,1)`, etc.) with no glue. Battery receipt: three
consecutive all-green full-battery runs (293 rows, 0 skipped;
109.7/110.4/110.2s).

**The automatic panel layout batch (Dec 5 2026, user direction "retire the
panel size settings, make it automatic"; src — `styles.css`, `panel.js`,
`config.js`, check — `menus` + `media` cases; two settings retired, one
surface reused).** The panel carried two layout settings — `ui.compact` (a
manual compact-mode override) and `ui.panelScale` (a 90/100/115/130% uniform
zoom). Both retired: the shape now resolves entirely in the style pipeline from
the player region (the `pf-stage` container query on the hud, whose inline
size IS the SDK box) and the device pointer form. **Scale is a stage ladder
that only grows on large players.** Two `@container pf-stage` rules on
`.pf-panel` step `zoom` — `min-width: 1400px` → 1.15, `min-width: 2400px` →
1.3, same specificity so the later rule wins at the wider stage, and the
authored 1x is the unresolved default. The 1280px fixture stage stays at 1x, so
every other geometry row reads its stable form. `zoom` is deliberately absent
from the compact/density shared-token ties: it scales the whole resolved sheet,
so it composes with every tier instead of competing for a declaration, and the
panel's own container query keeps reading the **unzoomed** layout box (probed:
the density trigger held under a 0.5 zoom write), so density never re-flips
because the sheet scaled. **Compact is auto-only.** The explicit override is
gone: the setting write, the slot's `&:has(.pf-panel[data-compact="on"])` arm,
and the stage band's `:not(:has(.pf-panel[data-compact="off"]))` off-veto all
retired, along with the orphaned `--pf-compact-explicit` `@property`. The slot
merge is now one product — `--pf-compact: calc(var(--pf-compact-auto, 0) *
var(--pf-is-coarse, 0))` — so a `@container pf-stage (max-width: 480px)` band
lights the auto half and the coarse-pointer media query gates it: a narrow fine
-pointer desktop stage reads band 1 but a closed bus, falling to the 330px
density rule rather than a thumb-sized bottom sheet. Stale stored
`ui.compact`/`ui.panelScale` keys stay harmlessly unread via the existing
unknown-key coerce (the ledger-batch-6 revision notes the rows' retirement;
the coercion verdict holds for every row that remains, and no numeric row
exists today). The empty "Interface" settings group is acceptable — the
renderer walks schema groups, so nothing renders for a group with no rows.

**Probe first** (`check/.tmp/auto-panel-probe.mjs` + `auto-panel-report.json`,
uncommitted per sweep convention; real Chromium 158 through the shipped
adopted `styles.css`): the `@container pf-stage` zoom ladder resolves from an
adopted sheet — 1280px stage → zoom 1 / box 382, 1400px → 1.15 / 439, 2400px →
1.3 / 496 — the scaled sheet stays auto-centered, and the panel density
trigger does NOT move under the scale (the container-type reads the unzoomed
layout box, the recorded reason the ladder composes with the tiers).

**Check rows.** The `menus` case's zoom row is rewritten from the seeded-inline
-pin to the automatic ladder: the panel is measured open on the 1280px fixture
stage at `1x` (inline write empty), then the SDK box is widened inline through
the ladder (`.plyr` 1500px → computed `zoom: 1.15`, 2500px → `1.3`), the box
grows at each step, computed radii/font-size stay the unzoomed authored px (the
R5 ratio identity), resting ink is `rgb(14,14,16)` unchanged, `panel.style.zoom
=== ""` throughout, and the widen restores in the same task so later rows are
undisturbed (the fixture stage alone can only witness zoom 1, hence driving the
band by hand). The `media` case's compact block drops the forced (`data-compact
=on`) and veto (`data-compact=off`) rows and the trailing attribute cleanup —
the surviving rows are the dashboard (bus 0 / 380px), the narrow-stage band
(stage 400 → band 1 but merged bus 0 with pointer fine, no attribute), the
assumed-coarse row (bus 1 / 300px), and the density-plus-compact row (busy 1 /
264px via narrow stage + coarse only, the automatic bus completing the same
way the retired veto used to interrupt). `grep` confirms no `panelScale`,
`ui.compact`, or `data-compact` remains in `src`/`check`/`README` (outside
`check/.tmp`). Battery: 293 → **291 rows** (two retired rows, zero added); CSS
fingerprint `2a1f55b6451d1110…`; bundle 156.9 KB. No counted census vocabulary
moved (no listener/observer/timer, no `Date.now()` read, no regex build site;
Fan/Scope/`catch {}` counts unchanged). Battery receipt: three consecutive
all-green full-battery runs (291 rows, 0 skipped; 111.3/111.0/~111s).

**The automatic toast layout batch (Dec 5 2026, user direction "apply the
same automatic responsive layout to the toast"; src — `styles.css`, check —
`menus` case; one surface, three rules).** The panel's automatic layout
(`34a0b33`) moved to the toast pill, the HUD's other floating surface, so both
keep their authored proportions in every player shape. The pill is a direct
child of the hud layer's `pf-stage` container, so the same two
`@container pf-stage` ladder rules now carry a `pf-toast { zoom }` twin —
1.15 at ≥1400px, 1.3 at ≥2400px, authored 1x below — one rule pair, source
order the only tie-break. The 1280px fixture stage stays at 1x, so every
existing toast geometry row reads its stable form, and `zoom` is again the
uniform geometry lane: the rendered box grows (probe, long message
349.20 → 401.27 → 453.16px; the actions row 435.23 → 500.14 → 564.97px) while
R9 ink stays `rgb(14,14,16)` and nothing writes `style.zoom` from JS.

**Small-stage containment: `box-sizing: border-box` is the base fix.** The
shipped pill was content-box, so its "92% safe cap" computed on the content
box and the rendered box was `92% + 34px` (16px padding + 1px border per
side) — a 402px pill on a 400px stage and a 328.4px pill on a 320px stage,
i.e. the cap did not hold on the shapes it exists for. With border-box the
cap applies to the rendered box: the probe reads 321.92px at a 400px stage
(under the 368px cap, its own text still fitting) and 294.39px at 320
(exactly 92%), with the pill's existing `white-space: nowrap` + `overflow:
hidden` + `text-overflow: ellipsis` absorbing the overflow the box no longer
has (both edges inside the stage, probed). **The ≤480px band adds a density
tier, not the panel's compact reader:** `font-size: var(--pf-font-md)`
(13px) and `padding: var(--pf-space-xs) 12px` (`4px 12px`) let a long
message keep more of itself before the ellipsis; the pill is never a touch
target, so it shrinks where the panel's compact reader enlarges thumb
targets — the opposite semantic, deliberately named density. It is a band,
not a state: the probe's 700px leg replays the authored `14px` /
`6px 16px` un-clipped.

**One accepted drift, recorded as zoom-inherent.** With asymmetric safe-area
insets (L 88 / R 24) at 1.3x the pill's center reads 9.59px off the safe
midpoint (`centerErrX` 41.59 against the 32px the safe-box math asks for);
the probe's zoom-safe twin — `inset-inline: L R`, `margin-inline: auto`,
`width: fit-content` — drifts identically (9.59 at 1.3x, −0.01 at 1x), so the
drift is the zoom lane itself, not the shipped calc form, and switching forms
buys nothing. The ladder only turns on at ≥1400px stages, where a sub-10px
offset on a 453px pill is imperceptible; the safe direction (more inset,
never less) holds because zoom scales the `top` offset and the tokens it
mixes. The base `pf-toast` rule's comment carries the border-box story and
the ladder comment carries the drift.

**Check rows (two, `menus` case).** The automatic-scale row drives the real
command plane — a synchronous `pf:gesture-skip` CustomEvent on the shell host
(`#skip` → `shell.toastFlash(..., "skip")`; `show()` flips `.pf-visible`
before returning) — then reads computed `zoom` at the 1280px fixture stage
(1), widens the SDK box to 1500px (1.15) and 2500px (1.3) in the same task,
asserts the rendered box grows at each step, `toast.style.zoom === ""`
throughout, ink unchanged, and restores the stage width before the next row.
The containment row drives a 320px stage with a real filename-length message
(the pill's longest real producer class: a subtitle filename from an
arbitrary URL or file has no length bound), asserting border-box, box ≤ 92%
of 320 with both edges inside the stage, `13px` / `4px 12px`, `nowrap` +
`overflow: hidden` + `text-overflow: ellipsis`, and the ellipsis actually
engaged (`scrollWidth > clientWidth`), then a 700px stage + a fresh short
toast proving the density tier is a band (`14px` / `6px 16px`, not
ellipsized), stage width restored in-task.

Battery: 291 → **293 rows** (two added); CSS fingerprint
`7390988068c171dd…`; bundle 157.0 KB (160,811 bytes). No counted census
vocabulary moved (no listener/observer/timer, no `Date.now()` read, no regex
build site; Fan/Scope/`catch {}` counts unchanged). Battery receipt: three
consecutive all-green full-battery runs (0 skipped;
111.4/111.3/111.3s).

**The panel scrollbar + pinned-bar occlusion batch (Dec 5 2026, user
direction "hide the panel scrollbar and make the pinned tab bar occlude
scrolling content smoothly"; src — `styles.css`, check — `media` case; two
coupled surfaces, one adoption each).** The panel carried a UA scrollbar
(`scrollbar-width: thin` + `scrollbar-color`) over its one opaque ink, and
its sticky header was *transparent* between the top of the scroll and the R4
ramp's arrival, so body text read straight through the tab labels and the
close button. The two halves are one surface story: once the bar is hidden
the R4 band is the panel's only scroll affordance, so the bar must be opaque
at the instant content passes under it.

- **Probe first, shipped-vs-candidate in one boot**
  (`check/.tmp/tabbar-scroll-probe.mjs` + `tabbar-scroll-report.json` +
  `tabbar-shots/`, uncommitted per sweep convention; real Chromium 158
  through the shipped bundle, the candidate injected as an extra adopted
  sheet so both configurations sample the same shell). Shipped: header
  `rgba(0, 0, 0, 0)` at every sample, band alpha 0.2537 at 6px and 0.5074 at
  12px of the 24px range — a quarter to a half of the ink over the bar's own
  box — with body text visible through the tabs until 24px. Candidate:
  header `rgb(14, 14, 16)` at every scroll position, band ramp byte-identical
  (same alphas), capsule translate/width identical across samples,
  `pinnedDelta` 1 throughout (the header was already correctly pinned — the
  defect was occlusion, not stickiness).
- **Gutter probe** (`check/.tmp/gutter-probe.mjs` +
  `gutter-report.json`): with the bar hidden, `scrollbar-width: none` +
  `scrollbar-gutter: stable` reserves no extra layout width on this floor
  (`offsetWidth - clientWidth` = 2px hairline at every variant), so dropping
  the gutter is pure cleanup of a story that no longer has a bar to reserve
  for. The retired comment's classic-platform rationale is recorded in the
  new one: the reservation existed only so a classic `thin` bar materializing
  on a Settings → History flip could not shift every row by one gutter, and
  that shift cannot happen when no bar ever lays out.
- **Adopted — `scrollbar-width: none`** on `.pf-panel` (retiring
  `scrollbar-color` and `scrollbar-gutter: stable`): one native property
  covers classic and overlay bars, and on overlay platforms it also removes
  the bar's fade in/out as a moving artefact over the ink.
- **Adopted — the header's unconditional sheet backing**
  (`background-color: var(--pf-sheet)` on `.pf-panel-header`). The backing is
  the SAME value the sheet paints, so it is not a second painted surface and
  rest is byte-identical — R1's zero `backdrop-filter`, R6/R5 geometry and
  R9's ink pin are untouched. The `::before` band keeps `z-index: -1` inside
  the header's stacking context, so it composes over the backing and below
  the header's text without darkening (same ink), and its visible work is now
  the 24px TAIL: the gradient dissolves content under the bar instead of
  slicing it at a hard edge.
- **Kept deliberately — the `.pf-history-list` nested scroller's visible
  `thin` bar.** It is a bounded region with no R4 band, so its bar is its
  only "more rows exist" affordance; hiding it would leave a scroller with no
  visible hint. The sheet comment records the split.
- **Check rows (`media` case).** The two R4 pins survive with their meaning
  sharpened (rest: band `--pf-scroll-edge` 0 / alpha 0; scrolled: edge > 0 /
  alpha > 0 with the gradient present and blur/mask absent), plus two new
  rows: the occlusion row (computed `scrollbar-width: none`, header ink
  `rgb(14, 14, 16)` at rest AND mid-ramp) and the capsule-seat row (the
  JS-seated capsule's rect identical across the scroll).
- **Instrument finding worth holding.** The capsule row's first run failed
  with an absolute-rect delta of 66px while `translate`/`width` were
  identical — the harness forces the panel's height (`140px`) to create a
  scroll range, and the panel is centered with `margin: auto`, so the forced
  height re-centered the whole box between samples. The rect must be read
  relative to the sticky header (rest and scrolled both `x 23 / y 8`), never
  the viewport; a viewport read measures the harness, not the scroll.

Battery receipt: three consecutive all-green full-battery runs (295 rows,
0 skipped; 111.4/110.9/110.7s); CSS fingerprint
`1e512748d736229e…`; bundle 157.0 KB (160,773 bytes). No counted census
vocabulary moved (no listener/observer/timer, no `Date.now()` read, no regex
build site; Fan/Scope/`catch {}` counts unchanged).

**The Quiet Glass redesign batch (Dec 6 2026, user direction "implement the
immersive HUD redesign from the chromium skill's design-languages reference";
src — `styles.css`, check — `hotpaths` + `menus` + `persist`; three
adoptions, two declines, one token).** The reference's Liquid Glass + Material
3 Expressive vocabulary was reconciled against the HUD law before anything
moved: the glass material itself is R1-incompatible by definition (its blur
IS the look), so the redesign takes the geometry, motion and typography lanes
and declines the material. Scope decided as A + B + C, achromatic:

- **A — `corner-shape: squircle` on the panel sheet only** (the HUD's largest
  surface, R6): the authored `border-radius: 16px` is unchanged and
  `corner-shape` only reshapes it, so R6's number still reads in computed
  style; the derived R5 chain (8/5px controls) stays round on purpose — at
  those radii the round-vs-squircle delta is sub-pixel, and forcing it would
  be a second geometry source for no visible gain. The toast is `999px` (a
  stadium), where squircle is a degenerate no-op. Floor-probed: it computes
  to `superellipse(2)`, and the redesign ledger's earlier decline of the word
  was a product decision, reopened here by the redesign direction.
- **B — the panel's two motion lanes, one token added.** Enter rides a
  dedicated `--pf-ease-spring: 0.22s linear(...)`: Chromium 158 ships no
  native CSS spring, so it is a sampled spring (zeta 0.7, 5 tau window, 26
  stops at 4% intervals) whose peak stop is 1.0457 (~4.6% overshoot — 0.55px
  on the 12px travel), matching the old back-curve's felt energy while
  settling instead of rubber-banding. It is a SEPARATE token so
  `--pf-ease-bounce` keeps its bezier for the capsule seat and checkbox knob.
  Exit retunes `--pf-ease-out` to `0.14s cubic-bezier(0.3, 0, 0.8, 0.15)` —
  Material's emphasized-accelerate: a departing surface picks up speed and
  leaves, where the old decelerate crawled to 95% at 116ms. Both lanes keep
  all four motion properties (opacity/translate/scale/display) and the
  `@starting-style` from-below start; the endpoint pose is identical, so R9
  ink is untouched. The minifier's `value percent` preservation keeps the
  multi-stop `linear()` intact in `dist/playerforge.css` (verified), and the
  spring token carries no calc glue.
- **C — `font-variant-numeric: tabular-nums` on `.pf-history-meta`.** The
  meta line is numeric prose (`domain - 0:12 - 50%`) and the percent steps
  under live progress while a card is visible; tabular figures stop the
  digits re-shaping the width (the stepper input already rides them). The
  card title above stays proportional — it is words, not a readout. The
  width-neutral `-webkit-text-stroke` active-tab emphasis was measured and
  declined: at 11px an outline reads muddy rather than emphatic, and the
  sliding capsule already carries the active state without a second ink
  source (recorded in the active-tab comment).
- **Declined — the accent color.** The reference's expressive palette wants
  a tonal accent; the HUD is opaque achromatic ink by design (§6 R3), so a
  color token would fork the ink story for one surface. Reopening it is a
  separate future batch with its own R9 assertions. **Declined — Liquid
  Glass blur** as a law tension, not a capability gap: R1 bans
  `backdrop-filter` outright and the opaque ink is the resource decision, so
  no probe was needed.

**Check rows (three, one per adoption).** The `hotpaths` Chromium-floor law
row is rewritten from "declined surfaces stay out" to "adopted surfaces
ship, declined surfaces stay out, ink law intact": it reads the LIVE adopted
sheet and asserts `corner-shape: squircle`, the `--pf-ease-spring` 0.22s
`linear(` head, the emphasized-accelerate token, and `tabular-nums` present,
while `interpolate-size` / `text-wrap-style: pretty` stay absent, exactly one
`linear-gradient`, and zero `backdrop-filter` (the capability probe still
reads all three as supported, so absence is a decision, not a floor gap).
The `menus` directional-motion row pins the computed lanes at full depth:
enter's timing function contains `linear(`, exit's contains
`cubic-bezier(0.3, 0, 0.8, 0.15)`, the lanes differ in duration AND curve,
both name all four properties, the sheet carries `@starting-style`, and the
panel's computed surface/border ink is identical before-open vs after-close.
The `persist` row pins computed `tabular-nums` on the rendered History meta
plus a bonus width witness: two equal-length digit strings (`0:00 · 50%` vs
`8:48 · 99%`) hold the same box width (279.64 vs 279.64px measured) and the
original text is restored in-task so later rows read a byte-identical card.

Battery receipt: 295 → 296 rows, three consecutive all-green full-battery
runs (0 skipped; 113.3/113.2/113.2s); CSS fingerprint
`4e3e40862cd5bc62…`; bundle 157.3 KB (161,121 bytes). No counted census
vocabulary moved (no listener/observer/timer, no `Date.now()` read, no regex
build site; Fan/Scope/`catch {}` counts unchanged).

**The R4 hairline retirement (Dec 6 2026, user direction "remove it"; src —
`styles.css` R4 band + header docblock; one subtraction).** The redesigned
header band briefly carried `border-bottom: 1px solid var(--pf-border-soft)`
under the fade — a hard line at the bar's lower edge. By direction it is gone
entirely: the band now paints the gradient ink tail alone as its whole edge
treatment, at rest (edge 0 → invisible) and mid-scroll (the 24px tail
dissolving content under the bar), so the bar stays clean under the tabs in
both states. The `::before` rule and the header docblock records the removal
and its reason (the fade's ink tail is the edge; a hairline is a second
painted surface the flat-resolution law does not ask for). The unrelated
numeric-stepper arrow splitter (`.pf-stepper-btn:first-child`) stays — it is
a control divider, not HUD chrome. AGENTS §6 R4 reworded to state "The band
paints no hairline". No gate rows moved: the `media` R4 rows (rest unmarked /
band engagement over passing content / occlusion / capsule seat) read the
gradient and the header ink, neither of which the border touched. Battery
receipt: three consecutive all-green full-battery runs (296 rows, 0 skipped;
113.1/109.8/110.0s); CSS fingerprint `4441db9108f33dcb…`; bundle 157.3 KB.
No counted census vocabulary moved. All changes uncommitted pending the
explicit commit direction.

**The hidden-loops audit (Dec 6 2026, user direction "audit hidden loops the
explicit-loop censuses miss"; record-only, audit-clean).** The prior loop
catalogs (saturation, C++-operators-first, loop-body walk, wave-2 callback
tax, native-helper loop batch) all counted EXPLICIT loop statements and a
named callback-helper set. This batch asked the complementary question: what
iteration rides syntax those counters never inspect — native array verbs the
helper census skipped, spread, `split`/`join`/`replace`, `new Map`/`new Set`
construction, recursion, and the implicit walks inside the DOM/`Object`
vocabulary — and does any such site still do work a named native operator
could take? Artifacts: `check/.tmp/hidden-loops-inventory.mjs` (a
comment-stripped per-module census importing `stripComments` from
`check/stages/census.mjs`) plus its `.json` output and
`hidden-loops-verdicts.md` (the per-family verdict record), all uncommitted
per sweep convention.

**The census re-derived the baseline and added the implicit plane.** Explicit:
c-for 56, for-of 67, while 12 (zero for-in / do-while / for-await — the
`for...in` sites the earlier records name had already ridden `Object.entries`
under the V8-rewrite batch). Callback helpers: map 13, filter 7, find 5, sort
4, flatMap 3, groupBy 2, some 1 (zero forEach / reduce / every / Array.from —
`reduce` was never adopted and the fail-fast scans read as `some`/manual
walks). Implicit: spread 28, replace 19, new Map 15, new Set 15, join 10,
split 8, Object.entries 5, replaceChildren 5, Object.keys 3, Object.assign 3
(zero Object.values / matchAll / `push(...spread)`). Recursion: exactly one
recursive function in `src` — `page.js` `isOwnFrame`'s inner `scan`.

**Every hidden walk landed in an already-adjudicated class; no adoption was
earned.** The families, one verdict each:

- **Already the native operator** — the hidden loop IS the engine call.
  `entry.js` `AD_HOST_SUFFIXES/PREFIXES.map(RegExp.escape).join` builds ONE
  compiled `AD_HOST_RE` alternation (the D2 adoption; the `.map` is
  module-init, the scan it replaces is the compiled regex). `detection.js`
  `REGISTRY.flatMap(...).join` produces `ANCHOR_PROBE`/`RECORD_PROBES`
  feeding ONE `closest()` C++ walk plus the per-record `matches()` tie loop.
  The `Object.entries` attr walks (ui.js `el`, dom.js
  `DOMManager.createElement`, store.js `setFields`) are the V8-rewrite
  batch's measured adoption. `Map.groupBy` at resume `#buildByPath`,
  `#applyBase`/`#enforceBounds`'s `sort`/`toSorted`/`filter`, and
  `sortCues`' comparator-free packed `Float64Array` default sort are the
  recorded forms.
- **Module-init derived tables** (one pass per realm eval, then frozen):
  contract.js's `GESTURE_IDS`/`GESTURES`/`GESTURE_ACTIONS` + `kebab`
  replace; config.js's schema `map`/`Object.fromEntries` + `GESTURE_TOGGLES`;
  filter.js's `ALL_KEYS`/`DEFAULTS`/`PRESET_ENTRIES`;
  actions.js's `POINTER_INTENTS`/`KEY_BINDINGS` `flatMap`/`filter` and the
  six `new Set` vocabularies; detection.js's probe tables; media.js's
  sync-event Set; page.js's TLD Set pair; shell.js's `PANEL_SECTIONS.map`;
  panel.js's `TAB_NAV_KEYS` Set.
- **Pooled / interaction-rate allocation contracts**: `replaceChildren()` at
  every pooled clear (panel text rows, toast icon/action rows, history
  list); panel `#sections`/`#controls` Maps; the stepper
  `while (remainder >= 1)`/`<= -1` remainder walk; the positional History
  reconcile `while (cards.length > entries.length)`; dom's `.find` rollback
  dedupe (measured right shape at the real size-2 mount rollback — the
  `WeakMap<el, Set>` twin only wins at sizes no manager reaches);
  toast's per-show action `for-of`; filter's `presetMatches` index loop over
  literal `Object.entries`/`.every` (the in-file ban: neither may allocate
  on the preset select); store's `split(".")` walkers + `Object.entries`
  copy-on-write; page's `DomainKeyCache` eviction; mount's two
  viewport-fit `replace` regexes.
- **Measured ingest / render path**: `forgevtt.js`'s `normalizeText().split`,
  the block split, the settings-token `split(/\s+/)`, and the
  `decodeCueText` replace chain (the V8 ingest re-price kept the manual
  scanners and the `indexOf` pre-guard; the split/replace forms are the
  parse's own line/text structure, not a replaceable operator);
  `subtitles.js`'s render crank is the dirty-checked pooled slot walk with
  no per-slot allocation, `#applyBase` is the recorded tie-by-end comparator
  decline (the packed key cannot express a second sort key), and
  `#nameFromUrl`'s `pathname.split("/")` is per-load.
- **Engine-owned hot planes**: forge's per-instance `Map`/`Set`
  (pointer/key-session/pool state at press rate), page's `#pipes`/`#pending`
  pipe-state Maps (bridge message rate), runtime's rest-param /
  `fn(...pendingArgs)` / AbortSignal spreads and the `runSteps`/`Scope`
  boot-teardown walks, kernel's registry Map + the debug log's truthiness
  `filter`/`join` (one string at boot).
- **Recursion**: `page.js` `isOwnFrame`'s inner `scan(doc, depth)` is
  depth-capped at 4 and only descends while layers stay same-origin-readable
  (a cross-origin `contentDocument` catch ends the subtree), fronted by the
  O(1) `iframeRegistry.read(source)` short-circuit — the recorded
  vouch-posture shape, boot/message-rate, no native replacement exists for a
  bounded cross-realm walk.

Disposition: no src change earned adoption — every hidden walk is already a
native operator, a landed adoption, a module-init derived table, a pooled
allocation contract, or a recorded rate-bounded decline; the Native-first
bar is audit-clean at this HEAD, and the `isOwnFrame` recursion is the one
hidden-loop site the earlier catalogs never named. Battery receipt: one green
full-battery run (296 rows, 0 skipped) on the unchanged tree per the
record-only convention.

**The `getOrInsertComputed` operator audit (Dec 6 2026, user direction
"explore a batch of the newer V8 native operators for adoption"; record-only,
audit-clean).** The prior operator catalogs priced the standing floor
(`RegExp.escape`, `Map.groupBy`, the sort/`toSorted` verbs, the callback-tax
axis); this batch re-entered at the newest V8 additions and asked the one
Native-first question of each: does a named operator own a job the tree
still spells by hand? The fresh-operator triage found **one** genuine live
fit — `Map.prototype.getOrInsertComputed` (a memo get-or-create) — and
declined the rest on consumer-absence or non-fit (see the ledger below). The
one live fit was measured on the gate's real engine (Google Chrome
158.0.8127.108 / V8) with the trusted two-arm interleaved A/B method (both
arms warm, sized above the 0.1 ms page-clock grain, exact parity asserted
before any cost row). Artifacts under `check/.tmp/`: `map-getorinsert-probe.mjs`
(the semantics + 465-input parity + interleaved cost probe),
`map-getorinsert-report.json` and its rerun `.txt`, and
`map-getorinsert-verdict.md` (the per-site verdict record), uncommitted per
sweep convention.

- **The operator is real and total.** `Map.prototype.getOrInsertComputed` is
  present on 158 (and so is `WeakMap.prototype.getOrInsertComputed`), the
  callback fires only on a miss (it receives the key), an existing value —
  **including a stored `undefined`** — is returned with no re-insert, and a
  miss inserts the callback's return value verbatim. Parity over the domain
  corpus was exact: 0 mismatches, identical cache dumps across the two forms
  (size 206/206, cap respected) — a candidate `DomainKeyCache` built on the
  operator is behavior-identical to the shipped form.
- **The hit path loses, so the memo declines.** The operator hides a lookup
  from the fast path only to re-call a callback stub on a miss; against a
  memo whose hits dominate by design, that costs the common path. Measured
  ratio (candidate / shipped): `map.hit` **2.20×** (2.38 → 5.25 ns/op),
  `domain.hit` **1.39×** (4.63 → 6.44), `domain.mixed` **1.43×** (4.24 →
  6.06); the miss paths win only on noise-to-modest margins
  (`map.miss+insert` 0.94×, `domain.miss+evict` 0.81× with passes spanning
  0.43–1.06 — no stable lead). `DomainKeyCache`'s live consumers are
  boot/menu-rate only (`kernel.js` `dumpFrameState`, `page.js`'s responder /
  skip probe), so there is no hot path to buy and the shipped single-`get()`
  "never stores undefined" shape is the cheaper, clearer memo. **DECLINE.**
- **The other get-or-create sites decline on shape + the same hit tax.**
  `ui.js parsedIcon`'s inner `Map` is the identical memo shape (the measured
  `map.hit` 2.2× applies), and its parse path deliberately does not store on
  a failed parse (retry next call) while `getOrInsertComputed` inserts the
  callback's `undefined` — adoption would need a sentinel merely to preserve
  the retry semantics of a dead-by-construction belt. `page.js #pipes` is a
  connection registry, not a memo: its "miss" branch wires listeners, calls
  `port.start()`, and mints an entry-owned `AbortController`, and the hit
  branch is followed by mutation (`#touchPipe`) and post/`catch` — no pure
  get-or-insert to collapse, at bridge message rate. **Both DECLINE.**
- **The fresh-operator ledger came back empty of consumers.**
  `Promise.try` (no throw-flat call site whose body isn't already a task /
  settle boundary), the `Set` algebra family (no pure membership op — the one
  candidate, resume's foreign-removal `foreignIds`, bounds on `updatedAt`, a
  predicate no `difference` can express), iterator helpers (scalar walks win
  on shape; the helper chain allocates), `Array.fromAsync` (no async
  iterable), `Error.isError` (errors are name-classified, never
  identity-tested), `Math.sumPrecise` (no float-sum fold), `Float16Array` (no
  16-bit buffer consumer), base64/hex codecs (no binary wire format),
  `AbortSignal.throwIfAborted` (`{ signal }` options + `Scope` own the
  teardown; no manual rethrow site), and `.with` / `toSpliced` (the tree
  mutates in place or uses `toSorted` where a copy is already required).
  Each declines on no-consumer or non-fit, none on cost.

Disposition: no src change earned adoption — the one operator with a live
shape regresses the hit path a memo runs by definition, and the rest have no
consumer. The Native-first bar is audit-clean at this HEAD. Battery receipt:
one green full-battery run on the unchanged tree per the record-only
convention.

**The native-delegation surface audit (Dec 6 2026, user-directed delegation
audit of the remaining manual JS implementations; post-`90d3b81`, record-only,
audit-clean).** The operator catalogs had closed the question from the loop
side; this batch asked it from the DELEGATION side — which still-manual JS
implementation is a job a named native V8/Chromium 158 operator could take
WHOLE — and priced the two survivors on the gate's real engine (Google Chrome
`158.0.8127.108` / V8, headless chromedriver, page-clock grain 0.1 ms) with
the two-arm interleaved A/B method, both arms warm, exact parity asserted
before every cost row. Artifacts: `check/.tmp/normalize-text-probe.mjs` (the
`normalizeText` pre-guard arms, the `getDomainKey` replaceAll-vs-regex axis,
and the operator-ledger re-witness) + `normalize-text-report.json` (clean copy
`.clean.json` after stripping the harness's two header lines) and
`check/.tmp/delegation-inventory.mjs` + `.json` (the comment-stripped surface
census importing the census stage's `stripComments`), all uncommitted per sweep
convention.

- **(N1) the `normalizeText` pre-guards — declined, noise-scale on a
  once-per-ingest call.** The shipped chain is
  `raw.normalize("NFC").replace(BOM_RE, "").replace(CRLF_RE, "\n")`
  (`forgevtt.js:57`). The priced candidate opened with an `indexOf` pre-guard
  on the CR (and a BOM twin) so a pure-LF track skips the two replace scans.
  Parity was exact (0 mismatches over the edge column — LF, CRLF, mixed, BOM
  at head, empty, NBSP/FEFF shapes — every arm's `sinkEqual` true), and the
  hand-built corpus read 1.1 MB per normalize call. But the deltas are
  unstable at the measured scale: over 64 LF calls the guard saved
  ~0–9 µs/call, over 32 CRLF calls ~0–62 µs, and the mixed arm flipped sign
  between runs (`bothGuard` +12.5 µs then −50 µs) while the CRLF arm read
  FASTER than shipped *while doing strictly more work* (an added `indexOf`
  plus the same `replace`) — the noise tell that says the reading is
  scheduling, not work. Against a ~550 µs normalize call the best honest
  reading is ~1.6%, and `normalizeText` runs once per ingest (the parse memo
  means an offset rebuild never reparses), so the ceiling is well under 1% of
  the ~11 ms/1.1 MB parse — the noise scale the series declines. **Decline.**
- **(N2) `getDomainKey`'s `replaceAll(".", "-")` vs a regex twin — declined,
  memoized boot-rate.** `page.js:80`'s dotted-host → dash-key write measured
  31.6–32.5 ms per 512,000 calls shipped against 28.3–29.1 ms for the
  `/[.]/g` twin (~8%, ~5–6 ns/call), parity exact over the 7-host corpus. But
  the compute runs once per distinct hostname per realm inside
  `DomainKeyCache` (the `get()` hit path is the one consumers actually pay),
  and the consumer set is boot/menu rate (`dumpFrameState`, the context
  responder, the skip probe); at that rate the native, readable `replaceAll`
  form wins over a regex twin that saves nanoseconds behind a memo.
  **Decline.**
- **The operator ledger re-witnessed on the floor, and the census pinned the
  surface.** Every priced operator is present (`Map.getOrInsertComputed`,
  `Float16Array`, `Math.sumPrecise`, `Error.isError`, the TypedArray
  base64/hex pair, `URLPattern`, `Intl.DurationFormat`, `CloseWatcher`, the
  Set algebra, the string well-formed verbs) except **`Array.zip`, which is
  absent** — recorded so a future "zip two arrays" idea knows the operator
  the other engines ship is not on this floor. The inventory (23 modules; 74
  comment-stripped occurrences over 27 families) closed the delegation
  question with counts rather than assertion: **zero** `Intl.*`,
  `TextEncoder`/`TextDecoder`, `Blob`, `FileReader`, `URLSearchParams`,
  `elementFromPoint`, `structuredClone`, and `scrollTo/scrollIntoView`; 2
  `matchMedia` (the two coarse-pointer gates — `entry.js`'s skip probe and
  `shell.js`'s vv mirror, both boot-rate); 3 `padStart` calls on 2 lines
  (the `srtToVtt` timecode formatter at ingest-scanner rate, and
  `randomNonce`'s hex fallback — already the native op); 2 `.at(-1)` (the
  store copy-on-write walkers, the V8-rewrite shape); 2 `normalize`, 1
  `replaceAll`, 4 global `replace` (contract's `kebab` derive, `page`'s
  `stripNonAscii`, `mount`'s viewport-fit pair, forgevtt's timing-arrow
  escape — each module-init or per-load); 2 `Map.groupBy`/`getOrInsertComputed`
  sites (the adopted `#buildByPath` + `POINTER_INTENTS`); 4 `RegExp.escape`
  build sites (the census row's adopted totality); 4 `URL.parse`, 5
  `Promise.withResolvers`, 4 `AbortSignal.any`/`timeout`; and the DOM reads
  (8 `getBoundingClientRect`, 5 `getComputedStyle`, 8 `closest`/`matches`) all
  on their recorded claimed paths. Every family either IS the native operator
  already or sits at a rate where no native op has work left to claim.

Disposition: no src change earned adoption. The delegation surface is
saturated the same way the operator surface was: the one candidate with a
numerical edge (`replaceAll` → regex) hides behind a memo at boot rate, and
the one on the ingest path (`normalizeText` guards) is noise-scale on a
once-per-load call whose whole parse is already ~11 ms. The Native-first bar
is audit-clean at this HEAD. Battery receipt: one green full-battery run on
the unchanged tree per the record-only convention.
