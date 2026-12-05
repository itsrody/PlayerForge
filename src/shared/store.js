/* - 1. Manager API - */
/**
 * Storage data plane.
 *
 * One module for everything that persists or crosses script instances:
 *   1. Manager API    - the GM wrappers (menu, value listeners, requests)
 *   2. Configs doc    - the whole pf:configs doc, cached once
 *   3. Cross-instance watch - watchStorageKey (the owned echo contract)
 *
 * Manager-API policy: a manager API is used only where it uniquely supplies
 * a page-impossible capability (multi-tab storage + change notification,
 * CORS-bypassing XHR, menu, GM_info) - see the policy block inside.
 */
import { logger } from "./runtime.js";

/** The whole GM storage namespace: every root key lives here. */
export const KEYS = {
  configs: "pf:configs",
  resume: "pf:resume",
  // The frame-diagnostics trigger - NOT a persisted state. A menu command
  // writes it; every realm's echo listener answers with its own one-line
  // state dump and that is the whole protocol. Values are fresh
  // randomNonce mints per tap (a wall-clock stamp would add a Date.now read
  // the census would have to carry for a value nothing ever reads), so a
  // no-value-read key accrues no cleanup deadline - a reboot finds nothing
  // to act on by construction and stale residue is inert.
  diag: "pf:diag"
};

function gmGetValue(key, fallback) {
  return GM_getValue(key, fallback);
}

export function gmSetValue(key, value) {
  GM_setValue(key, value);
}

/** Returns a handle for gmUnregisterMenu, or null when unavailable. */
export function gmRegisterMenu(title, onClick, options) {
  if (typeof GM_registerMenuCommand !== "function") {
    return null;
  }
  return GM_registerMenuCommand(title, onClick, options);
}

/** Takes the handle returned by gmRegisterMenu. */
export function gmUnregisterMenu(handle) {
  if (handle == null || typeof GM_unregisterMenuCommand !== "function") {
    return;
  }
  GM_unregisterMenuCommand(handle);
}

function gmAddValueChangeListener(key, callback) {
  if (typeof GM_addValueChangeListener !== "function") {
    return null;
  }
  return GM_addValueChangeListener(key, callback);
}

function gmRemoveValueChangeListener(handle) {
  if (handle == null || typeof GM_removeValueChangeListener !== "function") {
    return;
  }
  GM_removeValueChangeListener(handle);
}

/**
 * Subscribe to foreign-instance writes of one storage key (owned here so
 * both cache consumers share one explanation of the echo contract instead
 * of each restating it). GM change listeners fire for OUR OWN writes too,
 * flagged `remote === false`: the writing instance's in-memory state is by
 * definition already that value, so reacting would be a duplicate parse
 * per save - own echoes are filtered. Under Violentmonkey (read from its
 * released GM-values source) every foreign instance hears a `remote=true`
 * delivery - another TAB, and another FRAME of this tab - so the filter
 * keeps the contract this module documents: own instance silent,
 * everything else delivered. Implementations that omit the 4th listener
 * arg behave as external writes (as before). Returns `{ stop() }`, safe
 * to call on a failed install or twice.
 */
export function watchStorageKey(key, handler) {
  const id = gmAddValueChangeListener(key, (...args) => {
    if (args[3] === false) {
      return;
    }
    handler(...args);
  });
  return { stop: () => gmRemoveValueChangeListener(id) };
}

export function gmGetResourceText(name) {
  if (typeof GM_getResourceText !== "function") {
    return null;
  }
  return GM_getResourceText(name);
}

/**
 * Manager-API policy: a manager API is used only where it uniquely supplies a
 * capability the page cannot - multi-tab manager storage + change
 * notification (configs/resume), CORS-bypassing XHR (subtitle fetch from
 * arbitrary user-supplied hosts), manager-cached resource warm-load, the
 * popup menu, GM_info. Everything DOM/media/styling-side
 * (MutationObserver, TextTrack/VTTCue, adoptedStyleSheets, fullscreen)
 * stays native; the efficient, reliable implementation wins, and for those
 * domains the native one always does. GM_setClipboard is deliberately NOT
 * granted/used: no feature calls it, so the grant is dead permission
 * surface. Any future clipboard write should go through the native
 * navigator.clipboard path, not the manager.
 *
 * Manager surface: Violentmonkey ships MV3 on Chromium (service-worker
 * relay) and MV2 on Firefox - this product's floor is the Chromium MV3
 * build, and the released-source facts below are quoted from that
 * Chrome-MV3 build, the one whose relay mechanics they describe. GM_xmlhttpRequest relays through the manager's background
 * process with declarativeNetRequest header accommodations (it backfills an
 * Origin when the caller omits one), `timeout`/`ontimeout` are honored, and
 * no @connect whitelist gates it. Our ingest is single-flight (one
 * user-triggered subtitle URL load at a time), so the request queue's
 * throughput shape has no caller. The echo contract driving
 * watchStorageKey is also VM-sourced: own-instance writes awake the
 * writer's hooks with remote=false; every foreign instance - another tab
 * or another frame of this tab - hears the UpdatedValues broadcast with
 * remote=true. Page CSP is never relaxed, and fetch-mode request handling is
 * invisible to us behind the wrapper's onload/ontimeout contract.
 */
/**
 * Cross-origin text fetch through the manager - CORS cannot block it.
 * The banner declares @connect * because subtitle URLs are user-supplied
 * from arbitrary hosts; a per-domain consent gate would be friction on the
 * hot subtitle-loading path. Request errors still surface normally, so a
 * dead link fails loudly rather than silently.
 */
export function gmRequestText(url, { timeoutMs = 30000 } = {}) {
  const { promise, resolve, reject } = Promise.withResolvers();
  GM_xmlhttpRequest({
    url,
    method: "GET",
    timeout: timeoutMs,
    onload: (res) => {
      if (res.status >= 200 && res.status < 300) {
        resolve(res);
      } else {
        reject(new Error(`HTTP ${res.status}`));
      }
    },
    onerror: () => reject(new Error("Network error")),
    ontimeout: () => reject(new Error(`Timed out after ${timeoutMs}ms`))
  });
  return promise;
}

/** Read a stored JSON object, or the fallback when missing/corrupt. */
export function loadJsonObject(key, fallback) {
  const raw = gmGetValue(key, null);
  return raw && typeof raw === "object" ? raw : fallback;
}

/** Hostile segment guard: a stored doc must never enable prototype traversal. */
function isSafeKeySegment(key) {
  return key !== "__proto__" && key !== "constructor" && key !== "prototype";
}

/**
 * The whole configs-document engine as one class: the parse-once cache, the
 * copy-on-write read-modify-write, and the deletion sweep are private fields
 * and methods on the one instance. The module singleton wires the exported
 * call surface below.
 */
class ConfigStore {
  /**
   * The whole configs document, parsed at most once and served from a module
   * cache afterwards. GM storage is a sync localStorage parse per call - the
   * hot read paths (repeated getConfigValue, the cross-tab refresh loop) were
   * re-parsing the entire doc every time. Writers refresh the cache in place;
   * external (cross-tab) writes invalidate it via invalidateConfigCache().
   */
  #cache = null;

  #readDoc() {
    if (this.#cache == null) {
      this.#cache = loadJsonObject(KEYS.configs, { version: 1 });
    }
    return this.#cache;
  }

  /** Read one dotted path, or the fallback when missing/unsafe. */
  get(path, fallback) {
    let node = this.#readDoc();
    for (const segment of path.split(".")) {
      // Same segment guard as writes - a hostile stored doc must not turn a
      // read path into prototype traversal either.
      if (!isSafeKeySegment(segment)) {
        return fallback;
      }
      if (node == null || typeof node !== "object") {
        return fallback;
      }
      node = node[segment];
    }
    return node === undefined ? fallback : node;
  }

  /** Drop the cached configs doc after an external (cross-tab) write. */
  invalidate() {
    this.#cache = null;
  }

  #persist(doc) {
    try {
      gmSetValue(KEYS.configs, doc);
    } catch (err) {
      logger.error("storage", "Failed to persist config:", err);
      return false;
    }
    this.#cache = doc;
    return true;
  }

  /**
   * Apply several dotted config fields (and their values) in one read-modify-
   * write of the configs document. Preset/flush paths that touch many fields at
   * once avoid N serialized gmSetValue round trips (each of which re-reads and
   * re-serializes the whole doc).
   *
   * Clone discipline: COPY-ON-WRITE along the touched paths instead of a full
   * `structuredClone` of the document. On the Chromium/V8 floor a per-record
   * `structuredClone` measures ~780ns against ~10ns for the spread copy this
   * descent rides (check/.tmp/v8-rewrite-probe.mjs), so the whole-doc clone was
   * the dominant CPU cost of one write; a stepper persists a single short path
   * per step - so
   * only the nodes on those paths are minted fresh and every untouched branch is
   * shared with the cached doc. Sharing is safe because a shared branch is never
   * written through: each branch is replaced by its own copy before the walk
   * descends into it, and leaf writes land on those copies. A defensive
   * early-return therefore still cannot leak a partial mutation into the live
   * cache - `doc` (and every node it uniquely owns) is simply discarded.
   */
  setFields(fields) {
    const doc = { ...this.#readDoc() };
    // Object.entries over a for-in + hasOwn walk: the native pair iterator is
    // the FASTER shape on the Chromium/V8 floor even for the single-field /
    // tiny maps this batch writer receives - measured ~13.6 vs ~19.1 ns/op
    // prebuilt and ~28.3 vs ~33.9 fresh-from-literal in
    // check/.tmp/v8-rewrite-probe.mjs (the Firefox-era "entries allocates,
    // for-in wins" reading does not transfer). The per-write pair array is
    // noise at this interaction rate, and own-only semantics are identical.
    for (const [path, value] of Object.entries(fields)) {
      const segments = path.split(".");
      let node = doc;
      for (let i = 0; i < segments.length - 1; i++) {
        const segment = segments[i];
        if (!isSafeKeySegment(segment)) {
          logger.warn("storage", `Unsafe config path segment "${segment}" in "${path}" — batch dropped`);
          return;
        }
        const child = node[segment];
        if (child == null) {
          node[segment] = {};
        } else if (typeof child !== "object" || Array.isArray(child)) {
          logger.warn("storage", `Non-object intermediate at "${path}" — batch dropped`);
          return;
        } else {
          // Re-parent a fresh copy before descending, so the write below can
          // never reach the sub-object the cached doc still references.
          node[segment] = { ...child };
        }
        node = node[segment];
      }
      const last = segments.at(-1);
      if (!isSafeKeySegment(last)) {
        logger.warn("storage", `Unsafe config leaf segment "${last}" in "${path}" — batch dropped`);
        return;
      }
      node[last] = value;
    }
    this.#persist(doc);
  }

  /**
   * Remove one dotted field from the configs document (migration sweeps).
   * No-op when any intermediate segment or the leaf itself is missing.
   * The dotted-descent walk is deliberately NOT folded into setFields':
   * the two share the segment loop but diverge on purpose — setFields
   * creates missing intermediates and warns each unsafe shape ("batch
   * dropped": the write must stay visible), deleteField silently no-ops
   * every absent/unsafe shape (a sweep over already-removed keys is the
   * common case) and copy-on-writes the nodes it descends so the delete
   * below never reaches the cached sub-doc. A shared walker would carry
   * four behaviors under one mode flag — a parameterized wheel, not one.
   */
  deleteField(path) {
    const doc = { ...this.#readDoc() };
    const segments = path.split(".");
    let node = doc;
    for (let i = 0; i < segments.length - 1; i++) {
      const segment = segments[i];
      if (!isSafeKeySegment(segment)) {
        return;
      }
      const child = node == null || typeof node !== "object" ? null : node[segment];
      if (child == null || typeof child !== "object" || Array.isArray(child)) {
        return;
      }
      // Copy-on-write: the delete below must never reach the cached sub-doc.
      node[segment] = { ...child };
      node = node[segment];
    }
    const last = segments.at(-1);
    if (!isSafeKeySegment(last) || node == null || typeof node !== "object" || !Object.hasOwn(node, last)) {
      return;
    }
    delete node[last];
    this.#persist(doc);
  }
}

const configStore = new ConfigStore();

/** Drop the cached configs doc after an external (cross-tab) write. */
export function invalidateConfigCache() {
  configStore.invalidate();
}

export function getConfigValue(path, fallback) {
  return configStore.get(path, fallback);
}

export function setConfigValue(path, value) {
  configStore.setFields({ [path]: value });
}

export function setConfigFields(fields) {
  configStore.setFields(fields);
}

export function deleteConfigField(path) {
  configStore.deleteField(path);
}
