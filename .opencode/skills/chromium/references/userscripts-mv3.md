# MV3 userscript injection on Chromium

Two layers are in play and they are not the same API: **Chrome's**
`chrome.userScripts` extension API, and **the manager's** use of it (Violentmonkey
2.50+). PlayerForge only ever sees the manager's contract: `@grant` names,
`document-start`, every frame.

Verified 2026-12-05 against
`https://developer.chrome.com/docs/extensions/reference/api/userScripts`,
Violentmonkey's API pages (`/api/metadata-block/`, `/api/matching/`,
`/api/gm/`), and Violentmonkey 2.50.0's released source. The manager half is a
contract with the same floor discipline as the engine: VM 2.50 is what ships,
so a directive or behavior newer than 2.50 is documented here but not assumed
by `src`.

## `chrome.userScripts` (the platform)

| Surface | Availability | Notes |
| --- | --- | --- |
| `userScripts.register(scripts)` | Chrome 120+ | MV3 replacement for MV2 content-script injection |
| `userScripts.getScripts` / `unregister` / `update` | Chrome 120+ | `update` re-registers in place |
| `userScripts.configureWorld({ csp, messaging, worldId })` | Chrome 120+ | one world config per extension world |
| `userScripts.getWorldConfigurations` / `resetWorldConfiguration` | Chrome 133+ | |
| `userScripts.execute({ js, world, injectImmediately, target })` | Chrome 135+ | run code with no registered script entry |
| `worldId` on register/execute | Chrome 133+ | named worlds beyond `USER_SCRIPT`/`MAIN` |
| `runtime.onUserScriptMessage` / `onUserScriptConnect` | Chrome 120+ | messaging into extension listeners (dedicated handlers; needs `configureWorld({ messaging: true })`) |
| `world: USER_SCRIPT` \| `MAIN` | Chrome 120+ | default `USER_SCRIPT`; `MAIN` = page realm |

Behaviour worth knowing:

- **Default `runAt` is `document_idle`**, default `allFrames` is `false`. A
  manager that wants document-start, every-frame injection must say so explicitly
  (Violentmonkey does — below).
- **Scripts are cleared on extension update.** A manager must re-register from
  `runtime.onInstalled` with `reason === "update"`. This is why an updated
  Violentmonkey can look "broken" for one page load on a page already open.
- **The user-scripts toggle.** Before Chrome 138 the requirement was Developer
  Mode; from 138 it is a dedicated **"Allow User Scripts"** toggle at
  `chrome://extensions` → (extension) → Details. Without it, `chrome.userScripts`
  is inert and *nothing injects*. This is the single most common "the userscript
  does nothing on Chromium" cause and it is not visible from the page.
- **`browser.*` promise namespace** shipped in Chrome 148; MV3 extensions can use
  `browser.*` with promises, but the floor API surface is still `chrome.*`.

## What Violentmonkey 2.50 does with it

From `src/common/browser-scripts-api.js` (`registerInjector`) and the manifest
helper:

```text
configureWorld({ csp: "script-src 'self' 'unsafe-inline' 'unsafe-eval';
                      style-src * 'unsafe-inline' data: blob:",
                 messaging: true })
register({ js: [injected-web.js, injected.js],
           runAt: "document_start",
           allFrames: true,
           matches: ["<all_urls>"] })
```

- `INJECTED_API_ID = "1001"` is that document-start, all-frames bundle — the
  reason AGENTS.md §2 can say *every frame, top and cross-origin, runs the full
  bundle*.
- Per-URL script data rides `INJECTED_DATA_ID = "1000" + url` with an exact-URL
  match, so the manager ships one registration per URL it has enabled scripts for.
- The page realm gets its code through `chrome.userScripts.execute` with
  `injectImmediately` for document-start runs, so a `@grant` API call can reach
  the page world without a DOM script element.
- Manifest shape: `manifest_version: 3`, `background.service_worker: "sw.js"`,
  `host_permissions: ["<all_urls>"]`, `minimum_chrome_version: "135.0"` (the
  `execute` gate), plus `alarms`, `declarativeNetRequestWithHostAccess`,
  `identity`, `offscreen`, `userScripts`, `webNavigation`.

## The metadata block as VM 2.50 reads it

`@name` + `@namespace` is the unique identity (`@namespace` falls back to `''`).
Version notes are VM's own; a directive newer than 2.50 is recorded here because
the docs lead the release, not assumed by `src`.

| Directive | VM note | Contract |
| --- | --- | --- |
| `@name` | required, multilingual | unique within `@namespace`; same pair re-installs (replaces) |
| `@namespace` | | identity half; defaults to `''` |
| `@match` / `@exclude-match` | multiple | strict, recommended surface |
| `@include` / `@exclude` | multiple | legacy; wildcard string or `/regex/` |
| `@version` | | **no directive = no auto-update**; parts joined by `.`, numeric prefix |
| `@description` / `@icon` | multilingual / — | list and editor display only |
| `@homepageURL` / `@supportURL` | | link the list's home and question-mark icons |
| `@run-at` | see below | when the script runs |
| `@noframes` | flag, no value | top-level document only |
| `@grant` | multiple | one entry per API; see below |
| `@inject-into` | v2.10.0 | `page` / `content` / `auto` (default) |
| `@require` | multiple | fetched at install, runs before the script; **local files refused** |
| `@resource` | multiple | `name URL` pair, fetched at install; read by `GM_getResourceText`/`GM_getResourceURL` |
| `@connect` | parsed only | **not a documented directive and not enforced by VM** — lands in `GM_info.script.connect` (below) |
| `@downloadURL` | | documented update-fetch source; auto-added by "Install from URL" |
| `@updateURL` | parsed only | lands in `GM_info.script.updateURL`; `@downloadURL` is what the docs name for updates |
| `@unwrap` | v2.13.1 | inject as-is, no wrapper; **ignores `@grant`**, so no GM API |
| `@tag` | v2.35.2 | surfaces in `GM_info.script.options.tags` |
| `@top-level-await` | v2.19.2 | top-level `await`; **cannot combine with `@unwrap`** |

Two vocabulary facts sit outside that table. The metadata page documents neither
`@author` nor `@antifeature` nor `@license`, yet `GM_info.script`'s type carries
`author?` and `antifeature?` — so PlayerForge's header keeps `@author` and
`@license` as ordinary comment metadata and no `src` path reads either as a
structured field. And `GM.mcp` (the agent bridge) is docs-listed since
**2.50.1** — newer than the floor, so `src` never sees it.

Comment tolerance: VM 2.12.0+ ignores spaces around the metadata comments, and
2.26.1+ also ignores extraneous text around them (Tampermonkey/Firemonkey
behavior) while still reporting a broken-syntax error at install/edit time. The
docs nevertheless ask for exactly one space after `//` and no stray text,
because other managers are stricter — so a header edit keeps the canonical
shape (AGENTS.md §5.10: header updates are interventions).

`@run-at` modes, exactly as the manager documents them:

- `document-start` — as early as possible; `document.documentElement` is present
  but `document.head` and/or `document.body` may not be. On VM's **ManifestV2**
  path (not our Chromium MV3 floor) running before *other page scripts* also
  needs default `page` injection, "Synchronous page mode" enabled, cookies not
  explicitly blocked, non-incognito, and no page CSP blocking script elements.
- `document-body` (v2.12.10) — after `document.body` appears, possibly with
  child elements already inside because detection is an async one-time
  MutationObserver.
- `document-end` — **the default**; runs at `DOMContentLoaded`, synchronously.
- `document-idle` — after `DOMContentLoaded`, asynchronously after yielding to
  already-scheduled callbacks/rendering; for scripts that compile/run in more
  than a couple of milliseconds.

`@grant` semantics that decide the sandbox:

- **No `@grant` at all** = sandboxed with minimum API only (`GM_info`,
  `GM.info`, `unsafeWindow`) — but only since **VM 2.32.0**; before that it
  behaved like `@grant none`.
- **`@grant none`** disables the sandbox: page globals reachable directly, no
  `unsafeWindow`, no GM API.
- Each API must be named (`GM_getValue`, …). The promise namespace `GM.*`
  (`GM.getValue`, …) ships since **VM 2.12.0**; the `// @grant GM.<fn>`
  spelling is dated VM2.12.10 on the metadata page.
- Extra privileges ride `@grant`: `window.close` (v2.6.2) lets `window.close()`
  close the tab; `window.focus` (v2.12.10) lets `window.focus()` work without
  prior interaction.

`@inject-into`: `page` puts the script in the page realm (`unsafeWindow ===
window`, page JS objects reachable); `content` puts it in the content-script
realm (DOM reachable, page JS objects not); `auto` tries `page` and falls back
to `content` when CSP blocks it. PlayerForge never sets it, so it rides the
user's `auto`.

## Matching: the exact decision

Four rule types. `@match`/`@exclude-match` are the strict, recommended surface
and use Chrome match-pattern grammar; **match patterns see scheme, host and path
only — query string and hash are always ignored.** Since **VM 2.10.4** three
extensions are accepted: scheme `http*` matches `http` or `https`; the host may
carry `*` at any position (`www.google.*`); the host may end in `.tld` to match
any top-level suffix.

`@include`/`@exclude` are the legacy form: a plain string where each `*` matches
any run of characters (no `*` = the whole URL must equal the string), or a
`/regex/` when the value starts and ends with `/`; the host accepts `.tld` too.

Decision order, verbatim:

1. If any `@exclude-match` or `@exclude` matches → **no match**.
2. Else if any `@match` is defined → match **only if** some `@match` matches.
3. Else if any `@include` is defined → match only if some `@include` matches.
4. Else (neither `@match` nor `@include`) → **assumed to match**.

Our 24 `@exclude-match` patterns are portless, and VM's matcher treats a
portless pattern as matching any port (AGENTS.md §1 sweep #7 addendum).

**SPA soft navigation does not re-run the script.** Extensions inject only on
hard navigation (a `Document`/`HTML` request), never on `history.pushState` /
`replaceState` / hash changes; VM's answer is `vm-url` / a `navigation` event or
a URL-diffing MutationObserver, not re-injection. PlayerForge's `page.js` does
not route-follow (AGENTS.md §3), so this is a known blind spot, not a bug.

## Chromium 160 inject breakage: a `CustomEvent` bug, not a matcher tightening

Violentmonkey issue #2760 (opened and closed 2026-12-04) reported `Bad pattern …`
errors and mass injection failures right after a browser upgrade to Chromium 160.
The maintainer (`tophf`) closed it with the record that matters:

- The `Bad pattern` lines are **warnings that do not block matching or
  execution**. There is no Chromium-160 match-pattern rejection.
- The actual failure was an engine bug, **`crbug.com/589373187`**, "fixed just a
  week ago" (≈ 2026-11-27) — builds without the fix fail to inject; builds with
  it are fine.
- Recorded workaround: an older browser build, or Violentmonkey's options →
  **`Injection mode: content`** — which may break scripts that need the page's JS
  environment.

Consequences here:

- **Nothing in the header is wrong or fixable.** `@match *://*/*` and all 24
  `@exclude-match` patterns are already strict grammar; a header edit would be
  cargo-culting a fix for an engine regression.
- The floor (158) and Brave stable (158) / Beta and Nightly (159) do not carry
  the bug; a Brave stable reaching 160+ would.
- If a Chromium 160+ user reports "nothing injects", check the browser build for
  the `crbug.com/589373187` fix and the injection mode before touching `src` or
  the metadata block.

## GM API mapping the bundle relies on

Eight grants, each with exactly one call-site family in `src`:

| Grant | Owner | Contract detail |
| --- | --- | --- |
| `GM_setValue` / `GM_getValue` | `store.js` | synchronous; JSON values |
| `GM_addValueChangeListener` / `GM_removeValueChangeListener` | `store.js` | 4th arg `remote === false` = own write |
| `GM_registerMenuCommand` / `GM_unregisterMenuCommand` | `kernel.js` | top frame only |
| `GM_getResourceText` | `mount.js` | `pfStyle` warm |
| `GM_xmlhttpRequest` | `store.js` (`gmRequestText`) | only network egress family |
| `GM_info` | `entry.js` | no grant needed |

**The echo contract is manager truth, not a convenience.** An own write delivers
`remote === false` to the writer; every foreign realm (another tab *or* another
frame of the same tab) hears `remote === true`. `watchStorageKey` filters own
echoes in exactly one place.

**Cross-origin text rides the manager.** There is no `fetch` or
`XMLHttpRequest` in `src`. MV3 routes `GM_xmlhttpRequest` through the
extension's offscreen document with DNR session rules (`DNR_ID_XHR = 2e6` base),
and `timeout` still clamps in the injected layer
(`Math.max(0, Math.min(0x7FFF_FFFF, opts.timeout)) || 0`) with `'timeout'` in the
notify event list, so `ontimeout` propagates.

**`@connect` is not consent on VM.** It is not a documented metadata directive,
and the request layer applies no host allowlist — the one host gate is the
user's opt-in net blacklist, empty on a stock install (AGENTS.md §1 sweep #7).
The header's `@connect *` is parsed into `GM_info.script.connect` and kept as
the documented intent (and for managers that do gate, e.g. Tampermonkey), but
it is not what makes the subtitle URL ingest work on VM: the relay would fetch
any user-supplied host regardless. `@connect subtitlecat` predates the umbrella
and has no dedicated caller.

### Signature-level contract (`src` may rely on exactly this)

- **Storage.** `GM_setValue(name, value)` takes only JSON-serializable values
  (string / number / boolean / null / arrays / objects of these — no DOM nodes,
  no cycles); `GM_getValue(name, defaultValue?)` is synchronous. The change
  listener is `(name, oldValue, newValue, remote)`; `remote === false` is the
  writer's own delivery. (Batch `GM_getValues`/`GM_setValues`/
  `GM_deleteValues` exist since 2.19.1; `src` does not use them.)
- **Menus.** `GM_registerMenuCommand(caption, onClick, options?)` returns the
  command id (the caption since 2.12.5, the `id` since 2.15.9). `options` is
  `{ id = caption, icon (2.31.1), title, autoClose = true }` since 2.15.9 (the
  default id was a random string in 2.15.9–2.16.1);
  re-registering with the same `id` **updates in place and returns truthy** —
  exactly `kernel.js`'s caption flip (`#refreshDebug`). `onClick` receives the
  activating event since 2.13.1. `GM_unregisterMenuCommand` takes the caption
  (the default id).
- **XHR.** **`synchronous` is not supported.** Special request headers are
  exactly `Cookie`, `Host`, `Origin`, `Referer`, `User-Agent`. `timeout` exists
  since 2.9.5, `anonymous` since 2.10.1; `responseType` is one of
  `text`/`json`/`blob`/`arraybuffer`/`document`; the response object carries
  `finalUrl` (post-redirect) and `responseXML` (2.13.4). The call returns
  `{ abort() }`.
- **Resources.** `GM_getResourceText(name)` is synchronous (the `pfStyle` warm);
  `GM_getResourceURL(name, isBlobUrl = true)` returns a `blob:` (default) or
  `data:` URL since 2.13.1 — `src` does not use it.
- **`GM_info`.** `scriptHandler` is the literal `"Violentmonkey"`, `version` is
  the manager version, and `script.version` is the installed script's version
  (`entry.js`'s mirror). Also present: `uuid`, `injectInto`, `scriptMetaStr`,
  `scriptWillUpdate`, `isIncognito` (2.15.4), `downloadMode` (2.45.2),
  `platform` (an `{ arch, browserName, os, mobile? }` object read via extension
  APIs, so unlike `navigator.userAgent` it cannot be overridden),
  `userAgent`/`userAgentData` (2.20.2), and
  `script.options.tags` (the `@tag` surface). `GM.info` is the alias.

## What this means for change work

- A new browser API that is not in the eight grants does not exist for `src`.
  Adding a grant is a header intervention with a review.
- Anything document-level must survive `document_start`: no DOM is parsed yet, so
  presence work is observer-driven and boot is deferred (`whenDomSettled`).
- Cross-frame anything is postMessage/bridge work; there is no shared JS realm
  between a top document and a cross-origin iframe, and no cross-frame
  coordination machinery exists by design (AGENTS.md §2).
- If a user reports "nothing happens", check the **Allow User Scripts** toggle and
  whether the manager was updated while the page was open, before touching code.
  On a Chromium **160+** browser, also check the build for the
  `crbug.com/589373187` fix and try `Injection mode: content` — that failure mode
  is an engine/manager bug, not a header defect.
- Brave for Android is a **flag-gated phase 1** (`brave://flags/#brave-android-extensions`):
  tablets/foldables get the toolbar UI, phones run extensions with no entry
  point. A mobile report should state which shape the user has before anything
  else.
