# Userscripts in Firefox (Violentmonkey, Tampermonkey, Greasemonkey)

Userscripts are not a Firefox platform API. Firefox provides WebExtensions;
a **userscript manager** is an extension that injects script text into pages
and exposes `GM_*`/`GM.*` APIs across the extension/page boundary. Every
semantic below therefore comes from the *manager*, and managers disagree. When
a userscript question is version- or manager-sensitive, leaky abstractions are
the bug: state the manager and version.

Verified against primary sources on **2026-12-09**: Violentmonkey (VM) docs
and released source, Tampermonkey (TM) documentation, Greasemonkey (GM) repo
and wiki, MDN's Xray-vision/cross-compartment pages, and local Firefox
**162.0**. The repo's own floor is **Violentmonkey 2.50+ (MV2)**.

## Manager landscape on Firefox

| Manager | Current shape | Firefox install | Notes |
| --- | --- | --- | --- |
| **Violentmonkey** | stable **v2.50.0** (2026-10-26); betas to **v2.50.5** (2026-12-09) | AMO, listed **Manifest V2**, Firefox 57+, Android 121.0a1+ | Supports both `GM_*` (sync-style) and `GM.*` (async) APIs. Source-auditable; the repo's floor. |
| **Tampermonkey** | classic on AMO (Firefox 78+); **BETA** shipped as a direct XPI | AMO or tampermonkey.net | Classic `GM_*` documented; `GM.*` aliases exist for GM4 compatibility but are **not in the official docs** — feature-test before relying on them. Honors `@connect` as a request whitelist. |
| **Greasemonkey** | 4.x; repo active, tag **4.14** (commit `6080f91`, 2026-06-02); tags are the release channel, no GitHub "releases" | AMO | Promise-only `GM.*` surface; `GM_*` names are gone, `GM_addStyle` removed in 4.0. Smaller API set; no `@unwrap`. |

Managers are MV2 extensions. Mozilla's March 2024 add-ons policy states
Firefox has **no plans to deprecate MV2** and will support it "for the
foreseeable future"; any re-evaluation promises ≥12 months' notice. A
userscript manager therefore keeps its background-page request relay and
`document_start` injection guarantees on Firefox for the current horizon,
while Chromium-based managers have already been forced into MV3 service
workers.

## Metadata block grammar

```js
// ==UserScript==
// @name        Example
// @namespace   https://example.com/
// @version     1.4.0
// @match       *://*.example.com/*
// @grant       GM_getValue
// @grant       GM_setValue
// @run-at      document-start
// @connect     api.example.com
// @downloadURL https://example.com/example.user.js
// ==/UserScript==
```

- First and last lines are exactly `// ==UserScript==` and
  `// ==/UserScript==`; every line inside starts with `//` and one space.
- **`@name` is the only required key.** Identity is `@namespace` + `@name`
  (`@namespace` defaults to the empty string), *not* the file URL: installing
  the same namespace+name replaces the existing script. Changing `@name`
  without a `@namespace` makes a second script.
- **No `@version` ⇒ no update checks.** `@downloadURL`/`@updateURL` only
  matter when a version exists; VM's updater fetches `@downloadURL` when the
  manager's update interval fires.
- Keys can be localized with a locale suffix (`@name:zh-CN`, `@description:ja`);
  the locale code is case-insensitive and a space is allowed after the colon.
- `@require` loads external script text at install (and update). **Local
  `file:` requires are disallowed** in VM.
- `@resource <name> <url>` downloads an asset at install and exposes it by
  name to `GM_getResourceText`/`GM_getResourceURL`. The URL may be relative
  to the script's install URL. It is fetched by the *manager*, so it bypasses
  page CORS.
- Value-less directives exist: `@noframes`, `@unwrap`, `@top-level-await`.
- `@tag` (VM 2.35.2) is inert metadata for filtering/search; it grants
  nothing.

## `@run-at` and the injection race

| Value | Runs at | DOM state |
| --- | --- | --- |
| `document-start` | as early as the manager can inject | `documentElement` may exist; `<head>`/`<body>` may not |
| `document-body` (VM 2.12.10) | when `<body>` appears | body present, rest still loading |
| `document-end` (default) | DOMContentLoaded | DOM parsed, subresources may still load |
| `document-idle` | after load | window `load` fired |

VM's **`document-start` before page scripts** guarantee is conditional, not
absolute: it requires the default `page` injection mode (not `content`), VM's
Synchronous page mode setting (Firefox default **on**), cookies not blocked
for the site, not private browsing, and — Firefox-only — the site's CSP not
blocking injected `<script>` elements. A CSP that forbids inline script can
still push a `page`-mode userscript behind page script.

Consequence for any boot probe: never assume `document.head`/`body` exist at
`document-start`, and never assume you beat page script unless you verified
the four conditions above.

## `@grant`, sandbox, and injected context

This is the most misquoted surface in userscript advice. In VM:

- **No `@grant` at all ⇒ a sandboxed minimal API** (`GM_info`, `GM.info`,
  `unsafeWindow`) since **VM 2.32.0**. Before that, no `@grant` implied
  `@grant none`. This changed to match Tampermonkey; scripts written for the
  old behavior can silently lose page globals.
- **`@grant none` disables the sandbox**: the script runs against the page
  window directly, no `unsafeWindow` needed, but no privileged API.
- Every special API must be granted individually, in either vocabulary:
  `@grant GM_getValue` or `@grant GM.getValue` (and likewise `GM.setValue`).
  Granting one does not grant its twin on managers that only implement one.
- Extra privileges are separate grants: `window.close` (VM 2.6.2) and
  `window.focus` (VM 2.12.10, allows focusing without user interaction).

`@inject-into` (**VM 2.10.0**) picks the realm:

| Value | Meaning |
| --- | --- |
| `page` | inject into the page's own context; `unsafeWindow === window`; page JS objects are direct |
| `content` | content-script realm; DOM access works, page JS *objects* need `wrappedJSObject` |
| `auto` (default) | manager default (Firefox: `page`) |

`@unwrap` (**VM 2.13.1**) injects into the raw global scope of the target
context, **ignores `@grant` entirely** (no GM APIs at all), still honors
`@inject-into`, and is incompatible with `@top-level-await` (VM 2.19.2).

Frames: the manager injects into **every frame** by default (`all_frames` in
its own manifest). `@noframes` restricts to top-level. Each frame is a
separate script instance with separate page globals but **shared GM value
storage** — the basis of the cross-frame echo semantics below.

## Matching: `@match` is stricter than people think

`@match`/`@exclude-match` use Chrome-style match patterns: `<scheme>://<host><path>`.

- **Query string and hash are ignored.** `@match https://x.com/watch?v=*`
  never matches; the pattern is tested against `scheme://host/path` only.
  Match the path, then inspect `location.search` at runtime.
- `*` scheme = http + https. VM extras (**2.10.4**): scheme `http*` (http or
  https), host wildcards anywhere (`www.google.*`), and a literal `.tld` in
  the host matching any public suffix (`https://www.google.tld/` matches both
  `google.com` and `google.co.jp`).
- VM's matcher treats `*://*.example.com/*` as covering the apex
  `example.com` too (its host regex includes an empty subdomain alternative).
  Do not depend on that portability-wise; list apex and wildcard separately.
- `@include`/`@exclude` are looser: a plain string where `*` matches any run
  of characters (no wildcard ⇒ exact full-URL comparison, query included), or
  `/regex/` tested against the full URL.
- Decision order: **any `@exclude`/`@exclude-match` wins** → else `@match` if
  present → else `@include` if present → else the script matches everything
  only if neither family is declared.

Prefer `@match`/`@exclude-match`: they cannot be tricked by a hostile path
that merely contains a legit hostname, which is why exclusion lists belong
there rather than in `@exclude` globs.

## Navigation model

Userscripts run on **hard navigations only**. `history.pushState`,
`replaceState`, and hash changes do not restart the script, and no manager
fires a navigation event for you. On single-page apps, watch:

- VM's `vm-url` event (VM-specific; the manager's own SPA recipe), or
- the Navigation API's `navigation.navigatesuccess` (same-document navigations
  included), or
- a `MutationObserver`/URL poll as the portable fallback.

A tab restored from bfcache keeps the live script instance; nothing re-runs.

## GM storage and the echo contract

| API | Shape |
| --- | --- |
| `GM_getValue(key, default)` / `GM.getValue` | read; async twin returns a Promise |
| `GM_setValue(key, value)` / `GM.setValue` | write; async twin returns a Promise |
| `GM_deleteValue` / `GM.deleteValue` | delete |
| `GM_listValues()` / `GM.listValues()` | all keys for **this script** |
| `GM_addValueChangeListener(key, cb)` / `GM.addValueChangeListener` | cross-instance change feed |

- Keys are scoped **per script** (namespace+name identity), not per site and
  not global. Two scripts cannot read each other's values.
- Values must be structured-cloneable; the manager persists them in its own
  extension storage (MV2 background page), not in page storage — a site
  clearing site data does not delete them.
- Listener signature: `(key, oldValue, newValue, remote)`. **`remote === false`
  means the change came from this same script instance; `true` means another
  instance** — another tab *or another frame of the same tab*.
- VM's own writes do not echo back to the writer (`remote=false` is the only
  self-delivery, and its broadcast re-read is deduped structurally). So a
  value-change listener is a *foreign-write* feed; do not use it as a
  local confirmation channel.
- On create, `oldValue` is `undefined`; on delete, `newValue` is `undefined`.
- `GM.` versions: `setValue`/`getValue`/`deleteValue` async since 2.12.0;
  `xmlHttpRequest`/`download` awaitable since 2.18.3;
  `setValues`/`getValues`/`deleteValues` since 2.19.1.

For multi-tab consistency, storage + echo is the whole mechanism: no
BroadcastChannel is provided, and a manager cannot share a `MessageChannel`
across tabs.

## Requests, downloads, and network grants

`GM_xmlhttpRequest` (note lowercase `h`) is the extension-relayed request:

- **Not same-origin restricted** — that is the point. The extension performs
  the fetch, so page CORS does not apply.
- Special headers allowed by the manager: `Cookie`, `Host`, `Origin`,
  `Referer`, `User-Agent`.
- Options: `timeout` (VM 2.9.5, fires `ontimeout`), `anonymous` (2.10.1),
  `responseType` = `text`/`json`/`blob`/`arraybuffer`/`document`, `binary`
  (2.12.2), `upload` (2.32.0). `synchronous` is unsupported.
- Returns a handle with `abort()`; `GM.xmlHttpRequest` returns an awaitable
  Promise (VM 2.18.3+).
- `@connect` is **metadata, not a gate, in VM**: the relay does not read it
  (audited against released source; only an opt-in user "net blacklist" can
  refuse a host). Tampermonkey documents `@connect` as a whitelist, so declare
  every host you fetch — it costs nothing on VM and is required on TM.
  `@connect *` allows any host; keep it only where URLs are inherently
  user-supplied.

`GM_download` (VM 2.9.5): `{url, name, headers, saveAs, conflictAction,
onload, onerror, ontimeout, onprogress}`, returns `{abort}`. `saveAs`/
`conflictAction` only apply when `GM_info.downloadMode === "browser"`; in
`"native"` mode the manager hands the URL to the browser's downloader instead.

## DOM and resource helpers

- `GM_addElement(tagName, attrs)` (VM 2.13.1) appends and returns an element,
  primarily to inject `script`/`link`/`style` past a strict CSP. Attribute
  keys are HTML **attributes** (string values) except `textContent`, which
  sets the property. An invalid tag/attribute throws synchronously (catchable).
- `GM_addStyle(css)` injects a stylesheet and returns the element (VM returns
  a thenable for GM3 compatibility before 2.12.0). Removed in Greasemonkey 4.
- `GM_getResourceText(name)` returns the `@resource` text;
  `GM_getResourceURL(name, isBlobUrl = true)` returns a `blob:` URL (or a
  `data:` URL when the second argument is `false`). A site CSP can still block
  `blob:`/`data:` loads; prefer text + `GM_addStyle`/`GM_addElement` on
  CSP-heavy hosts.
- `unsafeWindow` is the page window under `content`/sandboxed injection; under
  `@inject-into page` it *is* `window`.

## Menus, notifications, tabs, clipboard, cookies

- `GM_registerMenuCommand(caption, onClick, options?)` — returns an id
  (a numeric handle pre-2.15.9, a string id after). Options (VM 2.15.9):
  `{id, title, icon (2.31.1), autoClose}`; `id` defaults to the caption, and
  re-registering the same id replaces in place. `onClick` receives the DOM
  event since 2.13.1. Unregister with either the id or the caption.
  Menu commands live in the manager's toolbar menu, not the page.
- `GM_notification({text, title, image, tag, onclick, ondone,
  zombieTimeout, zombieUrl})` returns `{remove()}` since VM 2.12.8. `tag`
  (2.15.4) replaces a same-tag notification within the script; `zombieTimeout`
  (2.15.4) and `zombieUrl` (2.16.1) keep it clickable after page close.
  `silent` is Chromium-only in practice.
- `GM_openInTab(url, options)` returns `{closed, close(), onclose}`; options
  `{active, insert (2.11.0), pinned (2.12.5), container (Firefox, 2.12.5)}`.
  `container: 0` = default container, 1+ = a contextual identity id; omitting
  it reuses the caller's container. Firefox does **not** allow `data:` URLs.
- `GM_setClipboard(data, type?)` defaults to `text/plain`; clipboard writes
  are subject to Firefox's user-activation rules outside a gesture.
- `GM_cookie` (VM 2.35.1) — `list/set/delete` over the extension cookie API.
  `httpOnly` cookies are visible only when the user enabled the manager's
  HTTP-only option; otherwise the manager filters them out.

## `GM_info` (manager truth, not constants)

`GM_info` is available without a grant. Fields worth reading instead of
hard-coding: `uuid`, `scriptHandler` (`"Violentmonkey"`), `version` (manager
version), `script` (parsed metadata: name/namespace/version/grants/…),
`scriptMetaStr` (the raw block), `scriptWillUpdate`, `injectInto`,
`downloadMode` (`"native"`/`"browser"`, VM 2.45.2), `isIncognito` (2.15.4),
`platform`, `userAgent` (2.20.2), `userAgentData`.

Use it to branch behavior by manager (`scriptHandler`) or to detect an
incognito realm where storage partitions differ; never to infer Firefox's
version (read `navigator.userAgent`/UA-CH or feature-test).

## `GM_mcp` (VM 2.50.1) — agent access

`GM_mcp.register(handlers)` registers named handlers for VM's MCP surface and
resolves to a remover; `handlers` is `{name: {description, inputSchema,
handle({params, report})}}`. `GM_mcp.report(value, {error})` sends a result
back to the agent. `inputSchema` is displayed, not validated by the manager.
Reported values must be JSON-serializable and are capped (~256k chars).
Registration is document-scoped and survives bfcache; requires
`@grant GM_mcp` or `@grant GM.mcp`.

## Firefox-only cross-compartment sharing

Under sandboxed/`content` injection the script lives in an extension
compartment with **Xray vision**: page objects appear filtered. Firefox 49+
gives these tools (absent in Chrome, so guard by presence):

| Tool | Use |
| --- | --- |
| `window.wrappedJSObject` | unwrap a page object to its real JS object (transitive); re-wrap with `XPCNativeWrapper` to return to the filtered view |
| `exportFunction(fn, targetScope, {defineAs})` | expose a script function into a page object so page code can call it |
| `cloneInto(obj, targetScope, {cloneFunctions})` | deep-copy a script object into a page object |
| `window.structuredClone(v)` | structured clone into the **page** scope (Firefox ≤148 cloned into the caller's scope instead — do not rely on scope in old builds) |

`@inject-into page` sidesteps all of it: same realm, same objects, no Xray.
The trade-off is that page script can also see and tamper with your globals.

## Portability matrix (what to feature-test)

| Surface | VM | TM | GM 4 |
| --- | --- | --- | --- |
| `GM_getValue`/`GM_setValue` (sync-style) | yes | yes | **no** |
| `GM.getValue`/`GM.setValue` (async) | yes | undocumented alias | yes (canonical) |
| `GM_addStyle` | yes | yes | **removed** |
| `GM_addElement` | yes | yes | no |
| `GM_getResourceText/URL` | yes | yes | partial — feature-test |
| `GM_xmlhttpRequest` + `@connect` | yes, `@connect` ignored | yes, `@connect` enforced | yes |
| `@unwrap` | yes | yes | no |
| `@inject-into` | yes | no (has `@sandbox`) | no |
| `@run-at document-body` | yes (2.12.10) | yes on current builds (check yours) | no |
| `unsafeWindow` | yes | yes | yes |

Portable pattern: prefer `GM.*` promises when available, fall back to the
sync names, and never assume `GM_addStyle` exists:

```js
const getValue = (k, d) =>
  (typeof GM !== "undefined" && GM.getValue) ? GM.getValue(k, d)
  : GM_getValue(k, d);
```

## PlayerForge header mapping (this repo's contract)

`esbuild.config.mjs` ships the header; the facts below are why it looks the
way it does.

| Header element | Value | Reason |
| --- | --- | --- |
| `@match` | `*://*/*` | the product is a sitewide video enhancer |
| `@exclude-match` | 24 platform patterns | bans player platforms (YouTube, Netflix, streams, socials) through the strict matcher; `entry.js` adds a runtime ad/captcha-frame skip the header cannot express |
| `@run-at` | `document-start` | probe must see early video insertion; the page-mode + sync conditions above are assumed |
| `@noframes` | **absent** | every frame runs the bundle; per-frame kernels, one shell per document |
| `@grant` | 8 GM_* names | only the APIs actually called; `GM_info` needs no grant, `GM_setClipboard` is deliberately omitted |
| `@connect` | `*` + `subtitlecat` | one egress family: user-supplied subtitle URLs; the `subtitlecat` line is inert documentation |
| `@resource` | `pfStyle` | the HUD stylesheet, warmed via `GM_getResourceText` |
| `@downloadURL` | branch dist URL | VM updater; version derived from `package.json` |

Two userscript-level traps this repo hit and that generalize:

- **Match patterns ignore query/hash.** A `@match` that tried to key on
  `?v=` would silently never match.
- **Frames share values, not globals.** A settings write in the top frame
  must reach sibling frames through `GM_addValueChangeListener`
  (`remote === true`), which is exactly the cross-frame "menu flip reaches
  every frame" behavior.

## Debugging userscripts on Firefox

- Manager-owned consoles: VM's script editor (F12-in-a-tab per script,
  `VM` devtools panel), TM's dashboard editor, GM's `GM.*` tab.
- Browser Console (`Ctrl/Cmd+Shift+J`) shows extension/background errors,
  `GM_xmlhttpRequest` failures, and CSP refusals that never reach the page
  console.
- `about:debugging#/runtime/this-firefox` → the manager extension → Inspect
  for background-page context; a temp-loaded copy of the manager does **not**
  carry the user's scripts.
- To prove injection timing: log `document.readyState` at script start. Still
  `"loading"` + no `document.body` is a normal `document-start` read, not a
  failure.
- A `@grant none` script that suddenly cannot see page globals, or one with
  no `@grant` at all on VM ≥2.32.0, is behaving as specified — add
  `unsafeWindow` or `@inject-into page`.

## Checklist before shipping a userscript

1. `@name` + `@namespace` fixed; `@version` present; `@downloadURL`/
   `@updateURL` set if auto-update matters.
2. `@match`/`@exclude-match` only (no `@include` globs for bans); remember
   query/hash are invisible.
3. Grant exactly what you call, in one vocabulary; feature-test the async
   twins.
4. `@run-at` chosen against the DOM state you actually need; do not assume
   `head`/`body` at `document-start`.
5. `@connect` lists every fetch host (harmless on VM, required on TM).
6. SPA navigation handled explicitly if the site is an app.
7. Cross-frame/cross-tab updates ride `GM_addValueChangeListener`, filtered on
   `remote`.
8. No `GM_setClipboard`/`GM_download` without a user gesture or a documented
   manager mode.
9. Storage values are structured-cloneable; keys are per-script, so prefix
   them if a future script may share names.
10. Test on the manager you ship to: VM `GM_*` is synchronous, `GM.*` async,
    and GM4 supports only the latter.

## Primary sources

- Violentmonkey: `https://violentmonkey.github.io/api/metadata-block/`,
  `/api/matching/`, `/api/privileged-apis/`, `/guide/`, GitHub
  `violentmonkey/violentmonkey` (releases, `src/injected`, `src/background`).
- Tampermonkey: `https://www.tampermonkey.net/documentation.php`,
  `https://www.tampermonkey.net/changelog.php`.
- Greasemonkey: `https://github.com/greasemonkey/greasemonkey` (tags),
  `https://wiki.greasespot.net/`.
- Firefox side: MDN
  `/Mozilla/Add-ons/WebExtensions/Sharing_objects_with_page_scripts`,
  `/Mozilla/Firefox/Releases/49`; Mozilla Add-ons blog for MV2 policy.
