/**
 * Page runtime.
 *
 * One module for the machinery every engine composes:
 *   1. Scheduling     - postTask/yield_, delay, debounce (time backend)
 *   2. Step lists     - runSteps/runStepsAsync (ordered sequences)
 *   3. Scopes         - Scope (the one teardown primitive)
 *   4. Debug runtime  - logger chatter
 *
 * The scheduler façade is single-backend: it composes the platform's own
 * primitives (scheduler.postTask / scheduler.yield, part of the Chromium
 * floor - probed live on Brave 158) and adds nothing else - no fallback
 * arm, no capability ladder. Behavioral parity is proven end-to-end via the
 * check harness (check/), not here.
 *
 * Retirement audit, re-probed live on the Chromium 158 floor (Nov 2026):
 * nothing upstream is sunsetting - the surface is still a WICG draft and
 * Chrome's deprecation ledger records no move against it; the engine honors
 * the priority tiers natively, and the probe measured `delay` drift within
 * ~1ms of the requested wait. The façade itself cannot retire into nothing
 * either: it is the one owner of the dead-handle guard, the owner-signal
 * release, the swallowed task rejection and the abort() contract that
 * delay/debounce and every boot deadline share. Even its two-controller
 * shape is measured, not chosen: on Chromium 158 a signal abort landing
 * inside the task body rejects the COMPLETED task's promise (the probe's
 * self-abort row rejects AbortError; aborting a still-pending task
 * prevents it from running at all), so one controller driving the task
 * signal directly would bucket every successful fire into the AbortError
 * rejection the façade only exists to swallow - the cancel signal and the
 * release signal stay separate for that measured reason.
 *
 * Hot-path exports stay plain functions at module scope (every engine's
 * optimizing tier inlines them without shape-change penalties); only
 * stateful runtime behavior lives in
 * classes/examples below.
 */
/* - 1. Scheduling - */
/**
 * Native task scheduler facade.
 *
 * One façade over the platform's scheduling primitives so consumers never
 * duplicate the owner-signal abort choreography across the tree:
 *
 *   postTask(fn, { priority, delay, signal }) → { abort() }
 *     scheduler.postTask (shipped on every engine at the Chromium 158 floor)
 *
 *   yield_() → Promise
 *     scheduler.yield (same surface; the one engine divergence is guarded
 *     inside it - an inherited-abort rejection the facade swallows)
 *
 * Every export is a plain function so the engine's optimizing tier can keep
 * the fast path inline (monomorphic, shape-stable per call).
 */

/**
 * Schedule `fn` to run after `delay` ms at the given priority.
 *
 * Returns a `{ abort() }` handle that cancels the pending task. Abort is real,
 * not cosmetic: the handle owns an AbortController and also follows `signal`
 * when one is passed, so pagehide/kernel teardown lands the task immediately
 * instead of letting it fire (or leak) later. The abort rejection of the
 * underlying postTask promise is swallowed - callers never await it.
 *
 * @param {Function} fn
 * @param {{ priority?: string, delay?: number, signal?: AbortSignal }} opts
 * @returns {{ abort(): void }}
 */
export function postTask(fn, { priority = "user-visible", delay: ms = 0, signal } = {}) {
  // An owner signal that is already aborted means the caller is torn down. A
  // listener attached to an aborted signal never fires, so without this the
  // task would still schedule (and run post-teardown); hand back a dead handle.
  if (signal?.aborted) {
    return { abort() {} };
  }
  const ac = new AbortController();
  // The owner-signal release runs on every end of the task - firing, handle
  // abort, owner abort. A page-lifetime owner scope (the kernel's) must never
  // pin a finished task's controller, so the release signal is the native
  // detach: the platform drops the owner listener when it aborts, whichever
  // path drove it. AbortSignal.any would compose the signals instead, but a
  // source subscription in the any() composite lives until the owner aborts -
  // the exact leak this bridge avoids - so the release stays one controller.
  const release = new AbortController();
  const end = () => {
    release.abort();
    ac.abort();
  };
  signal?.addEventListener("abort", end, { signal: release.signal });
  const task = globalThis.scheduler.postTask(() => {
    release.abort();
    fn();
  }, { priority, delay: ms, signal: ac.signal });
  // Aborting the task rejects its promise; nobody awaits it, so keep the
  // rejection off the unhandled-rejection path.
  task.catch(() => {});
  return {
    abort: end
  };
}

/**
 * Yield control to the browser so pending paint/input can interleave before
 * non-urgent work (mutation fan-out, large parses). Resolves on the next
 * scheduler slot.
 *
 * The facade is the single guard for the inherited-abort shape: a
 * `scheduler.yield()` continuation that resumes inside a postTask task
 * whose signal was aborted mid-flight (DomSettleWait's done() aborts its
 * own settle handle by design; the wake-up continuation therefore runs
 * inside an already-aborted task) may reject with AbortError instead of
 * resuming - which would strand every shell boot whose settle window
 * closed via its own handle. Re-probed on the Chromium 158 floor (Nov
 * 2026): a yield issued before a self-abort rejects AbortError, and so
 * does a yield parked before the same task's signal is aborted; a yield
 * PARKED before an external abort of a pending task resolves. So the
 * guard is load-bearing on this floor exactly as it was on the Firefox
 * one, and an engine that resolves internally still lands here unchanged
 * (the catch never runs). The rejected alternatives: rethrowing treats
 * internal bookkeeping as teardown and kills the boot; threading owner
 * signals through every yield_() call site forks the one cooperative
 * backend three ways. The contract is: yield always lands on the next
 * scheduler slot. A non-AbortError rejection is a real scheduler complaint
 * and propagates.
 *
 * @returns {Promise<void>}
 */
export function yield_() {
  return globalThis.scheduler.yield().catch((err) => {
    if (err?.name !== "AbortError") {
      throw err;
    }
    return new Promise((res) => {
      // A fresh controller: the aborted task's signal is not inherited, so the
      // slot lands regardless of what the wake-up task did to its own signal.
      globalThis.scheduler.postTask(() => res(), {});
    });
  });
}

/** Cancellable delay: runs `fn` after `ms`, returned fn cancels the pending run.
 *  Routed through postTask so the scheduler façade owns the timer (the
 *  platform task scheduler; same cancel contract). */
export function delay(fn, ms) {
  const handle = postTask(fn, { delay: ms });
  return () => handle.abort();
}

/**
 * Trailing-edge debounce. Re-calling within the window reschedules. The
 * returned function carries `.flush()` (run a pending call now) and
 * `.cancel()` (drop a pending call) for teardown paths - a trailing write
 * must land before e.g. a filter section dies.
 */
export function debounce(fn, ms) {
  let cancel = null;
  let pendingArgs = null;
  const debounced = (...args) => {
    pendingArgs = args;
    cancel?.();
    cancel = delay(() => {
      cancel = null;
      fn(...pendingArgs);
      pendingArgs = null;
    }, ms);
  };
  debounced.flush = () => {
    if (!cancel) {
      return;
    }
    cancel();
    cancel = null;
    fn(...pendingArgs);
    pendingArgs = null;
  };
  debounced.cancel = () => {
    cancel?.();
    cancel = null;
    pendingArgs = null;
  };
  return debounced;
}

/* - 2. Step lists - */
/**
 * Ordered lifecycle step lists.
 *
 * Every boot and teardown sequence in the tree is the same shape - "run these
 * steps, in this order". These helpers are the one place that shape lives, so
 * the order stays visible as a data list instead of being implied by the
 * statement order of a long method body. Each step is a thunk that closes over
 * its own context.
 *
 * `runSteps` is synchronous: teardown must finish in the same turn (the owner
 * may be detached by the time it returns), so it never yields. `runStepsAsync`
 * awaits its steps in order and, with `yieldBetween`, hands control to the
 * event loop between them (past the first) - used where a first-call
 * construction burst would otherwise wedge input. Its resolved value is the
 * per-step results, so a caller can collect handles to tear down later.
 */


/**
 * @param {Array<() => void>} steps
 */
export function runSteps(steps) {
  for (let i = 0; i < steps.length; i++) {
    steps[i]();
  }
}

/**
 * @param {Array<() => any>} steps
 * @param {{ yieldBetween?: boolean }} [opts]
 * @returns {Promise<any[]>}
 */
export async function runStepsAsync(steps, { yieldBetween = false } = {}) {
  const results = [];
  for (let i = 0; i < steps.length; i++) {
    if (yieldBetween && i > 0) {
      await yield_();
    }
    results.push(steps[i]());
  }
  return results;
}
/* - 3. Scopes - */
/**
 * Lifecycle scope: one AbortController with an idempotent dispose and
 * reverse-order cleanup registration.
 *
 * This is the single teardown primitive classes compose instead of
 * hand-rolling a `#destroyed` boolean + a pile of `?.disconnect()` sweeps:
 *
 *   - `signal`  — hand straight to `addEventListener`/`postTask`/observers
 *                 that accept `{ signal }`; abort tears them down natively.
 *   - `defer(fn)` — reverse-registration-order cleanup for everything that
 *                 has no signal form (elements, rollbacks, stores). Runs
 *                 immediately if the scope is already disposed. The name is
 *                 the platform's own - DisposableStack ships this exact
 *                 shape on this floor - but the queue is ours and not the
 *                 platform's, for two contract mismatches its APIs carry:
 *                 a disposed stack REFUSES late registration
 *                 (DisposableStack.defer throws ReferenceError) where the
 *                 contract runs the disposer at once - a late registration
 *                 can neither outlive its owner nor strand its registrant's
 *                 flow - and the platform RETHROWS disposer errors
 *                 (SuppressedError chains on dispose) where this teardown
 *                 treaty isolates AND logs every throw so a teardown-throw
 *                 never vanishes (the check forensics see it) and dispose()
 *                 never fails its destroy flow.
 *   - `dispose()` — idempotent: the abort state flip IS the disposed truth
 *                 (abort() completes its flip synchronously before any
 *                 listener runs, so a re-entrant call no-ops from the flip
 *                 onward and the two-state `#disposed` flag this once kept
 *                 is gone), aborts the signal, then runs disposers
 *                 reversed.
 *
 * Disposer errors are isolated AND logged - one throw never strands the
 * rest, and the throw surfaces rather than vanishing (the dispose loop's
 * silent `catch {}` was the dom-watch policy's isolation without its
 * breadcrumb; a teardown-throw was equally invisible to the debug flip and
 * the check forensics). Sub-lifetimes needing no disposer registry stay
 * bare native AbortControllers - the child() composition facility died in
 * the consumer census: every sub-lifecycle (defer signals, hint caps) was
 * already a bare one; the MediaSessionBridge flag-root retired on the same
 * principle - a Scope whose listeners ride a caller's signal and whose
 * registry never fills is a disposal boolean, not an abort story (12 roots
 * → 11, the roots census row reads the survivors). Public class APIs keep
 * their `destroy()` name and simply delegate here.
 *
 * The [Symbol.dispose] protocol this once considered stayed un-adopted:
 * Scope roots outlive any `using` block they could ride (a feature root's
 * lifetime IS the feature's lifetime), so the alias would be dead surface.
 * Fan's subscribe handle carries the protocol because a subscription is
 * exactly the short-lived shape; a feature root is not.
 */
export class Scope {
  #controller = new AbortController();
  /** Lazily allocated; null after dispose. */
  #disposers = null;

  /** AbortSignal for `{ signal }` registration on any abortable API. */
  get signal() {
    return this.#controller.signal;
  }

  /** True once dispose() has begun - the abort state itself. */
  get disposed() {
    return this.#controller.signal.aborted;
  }

  /**
   * Register a cleanup callback. Runs at dispose() in reverse registration
   * order; if the scope is already disposed it runs synchronously now -
   * carrying the loop's isolated-error handling, so a late registration
   * can neither outlive its owner nor strand its registrant's flow.
   */
  defer(fn) {
    if (this.disposed) {
      this.#runDisposer(fn);
      return;
    }
    (this.#disposers ??= []).push(fn);
  }

  /** The one isolation site: catch, log, never rethrow. */
  #runDisposer(fn) {
    try {
      fn();
    } catch (err) {
      error("scope", "A disposer threw during teardown", err);
    }
  }

  /** Idempotent teardown: abort (the disposed flip), run disposers reversed. */
  dispose() {
    if (this.disposed) {
      return;
    }
    this.#controller.abort();
    const disposers = this.#disposers;
    this.#disposers = null;
    if (disposers) {
      for (let i = disposers.length - 1; i >= 0; i--) {
        this.#runDisposer(disposers[i]);
      }
    }
  }
}

/* - 3.5 Fan-out - */

/**
 * The ONE plain-fan-out owner: a single native EventTarget carrying one
 * event per instance, dispatching one payload to the current audience.
 * Every subscriber-set + notify-loop + manual abort-listener-pair machine
 * routes through this - the platform supplies the semantics those machines
 * hand-parsed: an already-aborted signal is a no-op subscription (the DOM
 * spec adds nothing for it; the manual "signal?.aborted" guard in three
 * files spelled this), a live signal's listener is removed at its abort
 * with no add/remove pair, and dispatch snapshots the audience so
 * mid-dispatch subscriptions join the next batch (dom-watch documents the
 * same rule as its length-hold).
 *
 *   - `emit(payload)`  — synchronous fan-out; dispatch is native, so an
 *                        uncaught subscriber throw reports to the page
 *                        error surface rather than aborting the emit call
 *                        (native dispatch isolation - the kernel's
 *                        per-listener try/catch retired on that truth) -
 *                        and the fan case sentences the deliberate throw
 *                        out of the uncaught-error ledger itself.
 *   - `subscribe(cb, { signal })` — one handle shape on every path,
 *                        including the already-aborted no-op: a callable
 *                        and a Disposable ([Symbol.dispose]; fully-shipped
 *                        Chromium 134, using/DisposableStack/`
 *                        Symbol.asyncDispose` verified live on the 158 page
 *                        realm), so `using` releases a
 *                        subscription with no Fan-side second teardown
 *                        path - every census teardown rides the owner
 *                        signal; no consumer ever called the handle.
 *
 * The event type is instance-internal - it never escapes this class, so
 * the tag is a call-site derived label (debug visibility in devtools), not
 * a hand-spelled contract.
 *
 * Why no platform primitive replaces it: the platform's multicast fan-out
 * IS EventTarget, which this class composes outright - Fan adds only the
 * per-instance event tag, the payload shape and the Disposable handle.
 * Chromium 158 also ships `Observable` (probed) and
 * `EventTarget.prototype.when()` (probed), but neither is a substitute:
 * Observable is UNICAST by spec (each subscription gets its own producer;
 * no Subject ships), so it cannot express one emit reaching every
 * subscriber, and `when()` is a one-shot event promise, not an audience.
 * The retired Mozilla-side claim (no native fan-out to adopt) is replaced
 * by this measured shape: the native operator is already the parent class.
 * Two pooling candidates were measured and declined: a reused CustomEvent
 * whose pooled payload is mutated in place runs ~1458ns/emit against
 * ~1660ns for the fresh event on the Chromium/V8 floor (a ~12% saving -
 * re-measured in check/.tmp/v8-rewrite-probe.mjs; the Firefox-159 reading
 * was ~680 vs ~1690 via defineProperty re-owning, a wider gap that still
 * declined) - but a listener that synchronously re-emits mid-dispatch
 * throws InvalidStateError on a pooled instance (an in-dispatch event
 * cannot re-dispatch) while a fresh event re-enters cleanly, and the
 * settings bus is exactly that re-entrant shape (foreign-merge journeys
 * can re-enter subscribe-listened setters). The sub-microsecond/emit
 * saved is noise against the real consumers: the reference-box
 * tick fans at most tens of times per second and the echo row budgets
 * 1000 emissions strictly within 400ms dominated by delivery, not
 * allocation. Fresh allocation stays.
 */
export class Fan extends EventTarget {
  #type;

  constructor(tag) {
    super();
    this.#type = `pf:fan-${tag}`;
  }

  /** Fan one payload out synchronously. */
  emit(payload) {
    this.dispatchEvent(new CustomEvent(this.#type, { detail: payload }));
  }

  /**
   * Subscribe a callback to the payload; returns the unsubscribe handle - a
   * callable, and a Disposable ([Symbol.dispose] tears the subscription).
   * Callbacks receive the dispatched value positionally, matching the
   * notify-loop signatures this replaces.
   *
   * The handle tears down through the release-controller pattern every other
   * machine rides: one abort controller owns the listener's signal, the
   * handle aborts it (the platform drops the listener), an owner `signal`
   * rides the same release via the `once`+`signal` composition. No manual
   * `removeEventListener` anywhere in the class. One handle shape on every
   * path: an already-aborted owner signal is the no-op subscription the
   * class doc records - nothing attaches, and the returned handle is the
   * same Disposable over a release that was spent at once (the bare-closure
   * fast path this once kept was a second shape that only the callable
   * contract covered; `using` on it would have thrown instead of releasing,
   * so the aliasing this now carries was protocol luck, not a guarantee).
   */
  subscribe(cb, { signal } = {}) {
    const release = new AbortController();
    if (signal?.aborted) {
      release.abort();
    } else {
      const handler = (event) => cb(event.detail);
      this.addEventListener(this.#type, handler, { signal: release.signal });
      signal?.addEventListener("abort", release.abort.bind(release), {
        once: true,
        signal: release.signal
      });
    }
    const sig = () => release.abort();
    sig[Symbol.dispose] = sig;
    return sig;
  }
}

/* - 4. Debug runtime - */
const PREFIX = "[PlayerForge]";

const STYLES = {
  kernel: "color: #FF6B35; font-weight: bold",
  shell: "color: #4ECDC4; font-weight: bold",
  warn: "color: #F38181; font-weight: bold",
  error: "color: #AA0000; font-weight: bold"
};

/**
 * Chatter is compiled out at runtime until the debug flag flips -
 * page-facing cost of a disabled log call is one boolean check, no string
 * building, no console I/O. warn/error stay unconditional: they mark
 * exceptional paths and must surface even in silent mode.
 */

function styleFor(channel) {
  return STYLES[channel] || "";
}

function log(channel, ...args) {
  if (!debug.logsEnabled) {
    return;
  }
  console.log(`%c${PREFIX}%c[${channel}]`, "color: #FF6B35", styleFor(channel), ...args);
}

function warn(channel, ...args) {
  console.warn(`%c${PREFIX}%c[${channel}]`, "color: #FF6B35", STYLES.warn, ...args);
}

function error(channel, ...args) {
  console.error(`%c${PREFIX}%c[${channel}]`, "color: #FF6B35", STYLES.error, ...args);
}

/**
 * One owner of the debug runtime state. Previously the log flag lived in
 * logger.js and a second `enabled` flag lived beside the LoAF diagnostic,
 * synced externally by setDebugRuntime - two states that could only be
 * kept in step by a caller. Here the flag is one private field of one
 * instance and every flip converges on it.
 *
 * The LoAF jank arm was retired as dead weight, probed live on the
 * Firefox floor: Firefox exposes the entry type in neither realm -
 * page or worker. The Chromium floor DOES ship `long-animation-frame`
 * (probed on 158), so the arm's return is possible there, but it stays
 * retired by product decision: it is a debug-only diagnostic with no
 * consumer beyond console formatting, and re-arming an observer for it is
 * a feature, not a dormant gate. A return needs its own measurement.
 */
class DebugRuntime {
  #logsEnabled = false;

  get logsEnabled() {
    return this.#logsEnabled;
  }

  setLogs(on) {
    this.#logsEnabled = on;
  }

  // setRuntime collapsed onto setLogs when the LoAF arm retired - the
  // observer was the second half of the two-tier split, and there is
  // nothing left to arm separately from the console flag.
  setRuntime(on) {
    this.setLogs(on);
  }
}

const debug = new DebugRuntime();

export const logger = {
  log,
  warn,
  error,
  get enabled() {
    return debug.logsEnabled;
  }
};

/** Flip the debug runtime - the one console flag (the LoAF arm retired). */
export function setDebugRuntime(on) {
  debug.setRuntime(on);
}
