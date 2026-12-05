# MV3 userscript injection on Chromium

Two layers are in play and they are not the same API: **Chrome's**
`chrome.userScripts` extension API, and **the manager's** use of it (Violentmonkey
2.50+). PlayerForge only ever sees the manager's contract: `@grant` names,
`document-start`, every frame.

Verified against
`https://developer.chrome.com/docs/extensions/reference/api/userScripts`
(2026-12-05) and Violentmonkey 2.50.0's released source.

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
notify event list, so `ontimeout` propagates. `@connect *` is what makes a
user-supplied subtitle URL work; `@connect subtitlecat` predates the umbrella and
has no dedicated caller.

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
