/**
 * Hot-path budgets: the per-frame/hot-echo loops the tree rides, measured in
 * the REAL engine (the harness's Chrome page realm), as regression
 * tripwires.
 * This is the measurement discipline the redesign ledger enforced applied as
 * a permanent gate: micro-costs are either measured here or declined as
 * noise - and a budget row is the measured decline's living record (a red
 * row names the loop that regressed; nothing moves a budget without the
 * optimization story in the same commit).
 *
 * Benchmarks import the modules into the page realm the way the fan/sdk
 * cases do - the served working tree, mirror-structured so forgevtt's
 * relative import of shared/runtime.js resolves by the browser's own module
 * semantics (the fixture server matches pathnames, so one shared.ts-hint
 * registration serves every query-carrying subrequest).
 *
 * Budgets carry generous multipliers over measured baselines: the tripwire
 * exists to catch SHAPE regressions (an accidental allocation loop, a
 * megamorphic rewrite), not CI jitter - never a knife-edge that flakes.
 */
import { readFile } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export async function run({ session }) {
  const rows = [];
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "src");
  const entrySource = await readFile(join(root, "entry.js"), "utf8");
  const sourceTable = (name) => {
    const body = entrySource.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`))?.[1];
    if (!body) throw new Error(`entry.js is missing ${name}`);
    return [...body.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  };
  const adSuffixes = sourceTable("AD_HOST_SUFFIXES");
  const adPrefixes = sourceTable("AD_HOST_PREFIXES");
  const bust = Date.now();

  // Mirror-structured registrations: forgevtt.ts imports ../../shared/runtime.js,
  // so both tree levels are mirrored (hotpath/shell/subtitles -> hotpath/shared).
  session.registerAsset(`/check/hotpath/shared/runtime.js`, Buffer.from(await readFile(join(root, "shared", "runtime.js"), "utf8")), "text/javascript");
  session.registerAsset(`/check/hotpath/shared/core.js`, Buffer.from(await readFile(join(root, "shared", "core.js"), "utf8")), "text/javascript");
  session.registerAsset(`/check/hotpath/shell/subtitles/forgevtt.js`, Buffer.from(await readFile(join(root, "shell", "subtitles", "forgevtt.js"), "utf8")), "text/javascript");
  // The adoption plane's mirror: detection imports only its contract (a
  // zero-import leaf), so two files serve the identity engine whole.
  session.registerAsset(`/check/hotpath/kernel/contract.js`, Buffer.from(await readFile(join(root, "kernel", "contract.js"), "utf8")), "text/javascript");
  session.registerAsset(`/check/hotpath/kernel/detection.js`, Buffer.from(await readFile(join(root, "kernel", "detection.js"), "utf8")), "text/javascript");

  const stats = await session.eval(function main(bust) {
    return import(`/check/hotpath/shell/subtitles/forgevtt.js?ts=${bust}`).then(async (forgevtt) => {
      const { Fan } = await import(`/check/hotpath/shared/runtime.js?ts=${bust}`);
      const { formatTime } = await import(`/check/hotpath/shared/core.js?ts=${bust}`);
      const out = {};

      // ---- Fan emit+dispatch at scale. 10 subscribers = the settings-bus
      // shape (the echo-storm row's audience); 0 subscribers = the
      // read-and-discard warm path. One warm pass first so the tripwire
      // measures the warmed JIT shape, not tier-up noise.
      const warmFan = new Fan("hot");
      for (let i = 0; i < 10; i++) {
        warmFan.subscribe(() => {});
      }
      const payload = { k: 1 };
      for (let i = 0; i < 1000; i++) {
        warmFan.emit(payload);
      }
      const echoFan = new Fan("hot");
      for (let i = 0; i < 10; i++) {
        echoFan.subscribe(() => payload.k);
      }
      let t0 = performance.now();
      for (let i = 0; i < 100000; i++) {
        echoFan.emit(payload);
      }
      out.emit10x100k = performance.now() - t0;

      const quietFan = new Fan("hot");
      for (let i = 0; i < 1000; i++) {
        quietFan.emit(payload);
      }
      t0 = performance.now();
      for (let i = 0; i < 100000; i++) {
        quietFan.emit(payload);
      }
      out.emit0x100k = performance.now() - t0;

      // ---- The ingest chain's live shape at over-512KiB scale: the exact
      // pair subtitles.js runs on a real load - `srtToVtt` then the
      // cooperative `parseSubtitlesAsync` - over a ~1.1MB SRT (the
      // over-threshold shape the subtitles case proves lands its cue), then
      // one offset reparse (the restore path's per-entry subOffset ingest).
      // Timing the live chain, not a bare parser call, is what keeps this
      // row a tripwire for the code the product ships: the converters own
      // normalization now, so a second normalize appearing inside the async
      // parse would show up here as chain cost.
      // Distinct sequential timecodes, ~10k cues.
      let text = "";
      let i = 1;
      while (text.length < 1100000) {
        const start = i * 1.25;
        const h = String(Math.floor(start / 3600)).padStart(2, "0");
        const m = String(Math.floor(start / 60) % 60).padStart(2, "0");
        const s = String(Math.floor(start) % 60).padStart(2, "0");
        const endMs = String(Math.round(((start + 1) % 1) * 1000)).padStart(3, "0");
        const endS = String(Math.floor(start + 1) % 60).padStart(2, "0");
        text += i + "\n" + h + ":" + m + ":" + s + "," + String(Math.round((start % 1) * 1000)).padStart(3, "0")
          + " --> " + h + ":" + m + ":" + endS + "," + endMs + "\nPF hotpath cue " + i + "\n\n";
        i++;
      }
      out.cueCount = i - 1;
      out.bytes = text.length;
      t0 = performance.now();
      const vtt = forgevtt.srtToVtt(text);
      out.convertMs = performance.now() - t0;
      t0 = performance.now();
      const c1 = await forgevtt.parseSubtitlesAsync(vtt, 0);
      out.parseMs = performance.now() - t0;
      out.chainMs = out.convertMs + out.parseMs;
      t0 = performance.now();
      const c2 = await forgevtt.parseSubtitlesAsync(vtt, 500);
      out.reparseMs = performance.now() - t0;
      out.parsed = c1.length === c2.length && c1.length > 0
        && c1.length === out.cueCount;

      // ---- The formatters' warm cost (timeupdate cadence ~ 4Hz per HUD
      // element; 250k calls = ~17 hours of 4Hz updates on ONE formatter).
      // Format-string churn is the one allocation the HUD's own budget row
      // rides: strings cannot be pooled across calls with different values
      // (and a value-keyed memo would be an unbounded cache), so the row
      // measures the strings' own cost - which is the shape already adopted.
      t0 = performance.now();
      let sink = 0;
      for (let i = 0; i < 250000; i++) {
        sink += formatTime((i % 3600) + (i % 1000) / 1000).length;
      }
      out.formatMs = performance.now() - t0;
      // The sink keeps the whole loop live: dead-code elimination would be
      // a free win nobody measured.
      out.sinkAlive = sink > 0;

      // ---- Allocation-approach probes: fresh-vs-pooled shapes measured
      // side by side over the same arithmetic, so any adoption is a
      // measured win and any decline is a recorded verdict.
      // (a) The subtitle derivePicture result box at rVFC cadence: fresh
      // object per render vs a two-slot ping-pong (compare before mutate,
      // swap on move) — the shape a pooled rewrite would adopt.
      const freshBoxes = () => {
        let acc = 0;
        let shapeA = null;
        let shapeB = null;
        for (let i = 0; i < 1000000; i++) {
          const box = { x: i % 7, y: (i * 3) % 11, width: 100 + (i % 5), height: 50 + (i % 3) };
          const prev = i % 2 ? shapeA : shapeB;
          if (!prev || prev.x !== box.x || prev.y !== box.y
            || prev.width !== box.width || prev.height !== box.height) {
            if (i % 2) { shapeA = box; } else { shapeB = box; }
            acc++;
          }
        }
        return acc;
      };
      const pooledBoxes = () => {
        let acc = 0;
        // The shape a pooled rewrite would adopt: ONE retained picture and
        // ONE derive scratch - fully written before the compare, swapped by
        // reference on move - never a stale-aliased self-compare (the
        // per-side latched-slot model this probe first used aliased scratch
        // into its own latched slot, and the self-compare froze it).
        const picture = { x: -1, y: -1, width: 0, height: 0 };
        const scratch = { x: 0, y: 0, width: 0, height: 0 };
        for (let i = 0; i < 1000000; i++) {
          scratch.x = i % 7;
          scratch.y = (i * 3) % 11;
          scratch.width = 100 + (i % 5);
          scratch.height = 50 + (i % 3);
          if (picture.x !== scratch.x || picture.y !== scratch.y
            || picture.width !== scratch.width || picture.height !== scratch.height) {
            picture.x = scratch.x;
            picture.y = scratch.y;
            picture.width = scratch.width;
            picture.height = scratch.height;
            acc++;
          }
        }
        return acc;
      };
      freshBoxes();
      pooledBoxes();
      out.boxFresh = freshBoxes();
      t0 = performance.now();
      out.boxFreshCensus = freshBoxes();
      out.boxFreshMs = performance.now() - t0;
      t0 = performance.now();
      out.boxPooledCensus = pooledBoxes();
      out.boxPooledMs = performance.now() - t0;
      // Same work both variants: divergent move censuses mean the shapes
      // diverged and only the matching censuses are a like-for-like pair.
      out.boxLike = out.boxFreshCensus === out.boxPooledCensus;

      // (b) The sync-offset cue-list rebuild (#applyBase) at stepper cadence:
      // fresh Array + fresh cue object per cue per commit vs reusing the
      // list and its objects (only start/end rewritten) with a module-level
      // comparator. 15 commits over the REAL parsed cue list.
      const COMMITS = 15;
      const IMPULSE = 250;
      const comparator = (a, b) => a.start - b.start || a.end - b.end;
      const rebuildFresh = () => {
        const out2 = new Array(c1.length);
        for (let i = 0; i < c1.length; i++) {
          const src = c1[i];
          out2[i] = {
            start: src.start + IMPULSE,
            end: src.end + IMPULSE,
            text: src.text,
            line: src.line,
            position: src.position,
            align: src.align
          };
        }
        out2.sort((a, b) => a.start - b.start || a.end - b.end);
        return out2.length;
      };
      const rebuildPooled = (() => {
        // The pooled variant's state mirrors what the src rewrite would
        // hold: one list, one object per cue, rewritten in place.
        const list = new Array(c1.length);
        for (let i = 0; i < c1.length; i++) {
          const src = c1[i];
          list[i] = {
            start: 0, end: 0, text: src.text, line: src.line,
            position: src.position, align: src.align
          };
        }
        let flipped = false;
        return () => {
          for (let i = 0; i < c1.length; i++) {
            const dst = list[i];
            const src = c1[i];
            if (flipped) {
              dst.start = src.start;
              dst.end = src.end;
            } else {
              dst.start = src.start + IMPULSE;
              dst.end = src.end + IMPULSE;
            }
          }
          flipped = !flipped;
          list.sort(comparator);
          return list.length;
        };
      })();
      rebuildFresh();
      rebuildPooled();
      out.rebuildFreshCensus = 0;
      t0 = performance.now();
      for (let i = 0; i < COMMITS; i++) {
        out.rebuildFreshCensus += rebuildFresh();
      }
      out.rebuildFreshMs = performance.now() - t0;
      out.rebuildPooledCensus = 0;
      t0 = performance.now();
      for (let i = 0; i < COMMITS; i++) {
        out.rebuildPooledCensus += rebuildPooled();
      }
      out.rebuildPooledMs = performance.now() - t0;

      // ---- The adoption identity path. Detection's engine is the uBO
      // one-pass shape riding native C++ delegates: the primary arm is ONE
      // closest() call over the registry-wide selector list (the C++
      // fewest-hops walk, covering light DOM and shadow-internal trees),
      // the composed parentNode/.host walk stays as the shadow-boundary
      // arm, and the parent-stamped descriptor cache converts every repeat
      // query into one WeakMap read + one parentNode compare. Two budgets
      // pin the plane: the FIRST-RESOLVE walk (per distinct parenting
      // state - the miss path matchSdk bounds) and the REPEAT resolve (the
      // hit path every discovery re-entry and the kernel re-wrap seam
      // ride). The hit row is the regression tripwire for the one shape
      // failure this plane can suffer: a change that turns its steady
      // state back into walk-rate work.
      const { resolveAdoptionHome } = await import(`/check/hotpath/kernel/detection.js?ts=${bust}`);
      const mkStub = () => {
        const wrap = document.createElement("div");
        wrap.className = "plyr";
        const inner = document.createElement("div");
        inner.className = "plyr__video-wrapper";
        inner.setAttribute("data-plyr", "");
        const video = document.createElement("video");
        inner.appendChild(video);
        wrap.appendChild(inner);
        return video;
      };
      const missVideos = [];
      for (let i = 0; i < 1000; i++) missVideos.push(mkStub());
      resolveAdoptionHome(mkStub());
      t0 = performance.now();
      let misses0 = 0;
      for (let i = 0; i < 1000; i++) {
        misses0 += resolveAdoptionHome(missVideos[i]) ? 1 : 0;
      }
      out.adoptFirstMs = performance.now() - t0;
      out.adoptFirstHits = misses0;
      const hitVideo = mkStub();
      resolveAdoptionHome(hitVideo);
      t0 = performance.now();
      for (let i = 0; i < 100000; i++) resolveAdoptionHome(hitVideo);
      out.adoptHitMs = performance.now() - t0;

      return out;
    }, (err) => ({ importFailed: String(err) }));
  }, `${bust}`).then((v) => v, (err) => ({ importFailed: String(err) }));

  const noteOf = (k) => typeof stats[k] === "number" ? stats[k].toFixed(1) + "ms" : String(stats[k]);
  const st = (name, ok, note) => {
    rows.push({ name, status: ok ? "pass" : "fail", note: note ?? null, ms: null });
  };

  // The native-helper ledger's living tripwires. Each row pins a decision
  // already recorded in AGENTS.md - the iterator-helper decline, the suffix
  // alternation adoption, the attr-walk shape, the groupBy hostility receipt,
  // and the packed cue sort adoption - so a floor change or a src regression
  // cannot turn a recorded verdict into an unexamined default.
  const native = await session.eval(function main(suffixes, prefixes) {
    const PASSES = 20;
    const WARMUPS = 3;
    let sink = 0;
    function bench(label, run) {
      for (let i = 0; i < WARMUPS; i++) run();
      const start = performance.now();
      let got = 0;
      for (let pass = 0; pass < PASSES; pass++) got += run();
      const ms = performance.now() - start;
      sink += got;
      return { label, ms: Math.round(ms * 10) / 10, got };
    }
    const out = {};

    const taxData = new Float64Array(2000000);
    for (let i = 0; i < taxData.length; i++) taxData[i] = (i & 7) + 0.5;
    const taxPredicate = (v) => v < 0;
    const manualScan = () => {
      let hit = -1;
      for (let i = 0; i < taxData.length; i++) if (taxData[i] < 0) { hit = i; break; }
      return hit;
    };
    const closureScan = () => {
      let hit = -1;
      for (let i = 0; i < taxData.length; i++) if (taxPredicate(taxData[i])) { hit = i; break; }
      return hit;
    };
    const verbScan = () => taxData.findLastIndex(taxPredicate);
    out.callbackTax = {
      n: taxData.length,
      manual: bench("manual", manualScan),
      closure: bench("closure", closureScan),
      verb: bench("findLastIndex", verbScan),
      parity: manualScan() === -1 && verbScan() === -1
    };

    const iterData = Array.from({ length: 500000 }, (_, i) => i);
    const iterPredicate = (v) => (v & 1) === 0;
    const iterPick = (v) => v + 1;
    const iterExpected = (() => {
      let sum = 0;
      for (let i = 0; i < iterData.length; i++) if (iterPredicate(i)) sum += iterPick(i);
      return sum;
    })();
    const iterParity = (value) => value === iterExpected * PASSES;
    out.iterators = {
      n: iterData.length,
      indexLoop: bench("index-for", () => {
        let sum = 0;
        for (let i = 0; i < iterData.length; i++) if (iterPredicate(iterData[i])) sum += iterPick(iterData[i]);
        return sum;
      }),
      forOf: bench("for-of", () => {
        let sum = 0;
        for (const v of iterData) if (iterPredicate(v)) sum += iterPick(v);
        return sum;
      }),
      arrayVerbs: bench("filter-map-reduce", () => iterData.filter(iterPredicate).map(iterPick).reduce((a, b) => a + b, 0)),
      iterReduce: typeof Iterator !== "undefined" && typeof Iterator.from === "function" && typeof Iterator.prototype?.reduce === "function"
        ? bench("iterator-filter-map-reduce", () => Iterator.from(iterData).filter(iterPredicate).map(iterPick).reduce((a, b) => a + b, 0))
        : { label: "iterator-filter-map-reduce", supported: false }
    };
    out.iterators.parity = iterParity(out.iterators.indexLoop.got)
      && iterParity(out.iterators.forOf.got)
      && iterParity(out.iterators.arrayVerbs.got)
      && out.iterators.iterReduce.supported !== false
      && iterParity(out.iterators.iterReduce.got);

    const hosts = Array.from({ length: 20000 }, (_, i) => `host-${i}.example.com`);
    const suffixRe = new RegExp(`(?:^|\\.)(${suffixes.map((s) => RegExp.escape(s)).join("|")})$|^(?:${prefixes.map((s) => RegExp.escape(s)).join("|")})`);
    const suffixPredicate = (host) => prefixes.some((p) => host.startsWith(p)) || suffixes.some((s) => host === s || host.endsWith(`.${s}`));
    const suffixTraps = ["doubleclick.net", "doubleclick.net.evil.com", "adoubleclick.net", "adservice.google.com", "adservices.google.com", "x.facebook.net", "facebook.net"];
    out.suffix = {
      count: hosts.length,
      loop: bench("some-loop", () => {
        let count = 0;
        for (const host of hosts) if (suffixPredicate(host)) count++;
        return count;
      }),
      regex: bench("regexp", () => {
        let count = 0;
        for (const host of hosts) if (suffixRe.test(host)) count++;
        return count;
      }),
      parity: suffixTraps.every((host) => suffixPredicate(host) === suffixRe.test(host))
    };

    const attrRows = Array.from({ length: 200000 }, (_, i) => ({ id: i, title: `t${i}`, handler: i + 1, mode: i & 3 }));
    out.attrWalk = {
      rows: attrRows.length,
      forIn: bench("for-in + hasOwn", () => {
        let count = 0;
        for (const row of attrRows) {
          const copy = {};
          for (const key in row) if (Object.hasOwn(row, key)) copy[key] = row[key];
          count += Object.keys(copy).length;
        }
        return count;
      }),
      entries: bench("Object.entries", () => {
        let count = 0;
        for (const row of attrRows) {
          const copy = {};
          for (const [key, value] of Object.entries(row)) copy[key] = value;
          count += Object.keys(copy).length;
        }
        return count;
      })
    };

    const groupRows = Array.from({ length: 10000 }, (_, i) => ({ key: `k${i % 50}`, value: i }));
    const grouped = Object.groupBy(groupRows, (row) => row.key);
    const hostile = Object.groupBy([{ k: "__proto__" }, { k: "constructor" }, { k: "toString" }], (row) => row.k);
    out.groupBy = {
      groups: Object.keys(grouped).length,
      hostileOwnKeys: Object.getOwnPropertyNames(hostile).length,
      hostileNullProto: Object.getPrototypeOf(hostile) === null,
      hostileProtoIsGroup: Array.isArray(hostile.__proto__),
      difference: Array.from(new Set(["a", "b", "c"]).difference(new Set(["b", "d"]))).join(","),
      disjoint: new Set(["a", "b", "c"]).isDisjointFrom(new Set(["b", "d"]))
    };

    const sortRecords = Array.from({ length: 190000 }, (_, i) => ({ start: ((i * 37) % 50000) + 0.25, id: i }));
    const byComparator = (input) => input.slice().sort((a, b) => a.start - b.start || a.id - b.id);
    const packedSort = (input) => {
      const keys = new Float64Array(input.length);
      const frac = 0.25 * 4194304;
      for (let i = 0; i < input.length; i++) keys[i] = input[i].start * 4194304 + i;
      keys.sort();
      const ordered = new Array(input.length);
      for (let i = 0; i < input.length; i++) ordered[i] = input[Math.round(keys[i] % 4194304 - frac)];
      return ordered;
    };
    const comparatorOrder = byComparator(sortRecords);
    const packedOrder = packedSort(sortRecords);
    out.packedSort = {
      n: sortRecords.length,
      parity: comparatorOrder.every((record, i) => record === packedOrder[i]),
      comparator: bench("comparator", () => byComparator(sortRecords).length),
      nativeSort: bench("packed", () => packedSort(sortRecords).length)
    };

    window.__pfNativeHelpersSink = sink;
    return out;
  }, adSuffixes, adPrefixes).then((value) => value, (err) => ({ failed: String(err) }));

  if (native.failed) {
    st("native helper ledger measurements run in the page realm", false, native.failed);
  } else {
    st(
      "native helper ledger: callback-shaped verbs keep parity; the Chromium builtin pays the callback tax",
      native.callbackTax.parity
        && native.callbackTax.closure.ms <= Math.max(60, native.callbackTax.manual.ms * 3 + 20)
        && native.callbackTax.verb.ms >= native.callbackTax.manual.ms * 1.5,
      JSON.stringify(native.callbackTax)
    );
    st(
      "native helper ledger: iterator chains stay behind the tree's scalar walks",
      native.iterators.parity
        && native.iterators.indexLoop.ms < 40
        && native.iterators.arrayVerbs.ms > native.iterators.indexLoop.ms * 1.5
        && native.iterators.iterReduce.ms > native.iterators.arrayVerbs.ms * 1.25,
      JSON.stringify(native.iterators)
    );
    st(
      "native helper ledger: suffix alternation keeps parity and its boot-scan lead",
      native.suffix.parity && native.suffix.regex.ms <= native.suffix.loop.ms / 2,
      JSON.stringify(native.suffix)
    );
    st(
      "native helper ledger: Object.entries is the adopted attr-walk shape (it leads the manual for-in walk on V8)",
      native.attrWalk.entries.ms <= native.attrWalk.forIn.ms * 1.35,
      JSON.stringify(native.attrWalk)
    );
    st(
      "native helper ledger: hostile groupBy keys stay own data on a null prototype",
      native.groupBy.groups === 50
        && native.groupBy.hostileOwnKeys === 3
        && native.groupBy.hostileNullProto === true
        && native.groupBy.hostileProtoIsGroup === true
        && native.groupBy.difference === "a,c"
        && native.groupBy.disjoint === false,
      JSON.stringify(native.groupBy)
    );
    st(
      "native helper ledger: packed cue sort keeps parity and its comparator-free lead",
      native.packedSort.parity && native.packedSort.nativeSort.ms <= native.packedSort.comparator.ms * 1.25,
      JSON.stringify(native.packedSort)
    );
  }

  // The Chromium floor ledger: the surfaces the HUD sheet rides must stay
  // witnessable, the Typed OM plane must keep its partial shape, and the
  // surfaces the redesign ledger declined must stay out of the LIVE sheet.
  // This is the ported Firefox-161 ledger. The Firefox rows pinned capability
  // presence/absence (corner-shape & co. were NOT shipped there); Chromium
  // ships all three, so the row's job here is the product decision, not the
  // capability: corner-shape is now ADOPTED as part of the Quiet Glass
  // redesign (squircle on the panel sheet), while interpolate-size and
  // text-wrap pretty stay declined, and the ink law (one sanctioned gradient,
  // zero backdrop blur) holds in the adopted sheet.
  const chromium = await session.eval(function main() {
    const supports = {
      textWrapBalance: CSS.supports("text-wrap-style", "balance"),
      textWrapPretty: CSS.supports("text-wrap-style", "pretty"),
      textBoxTrim: CSS.supports("text-box-trim", "trim-both"),
      textBoxEdge: CSS.supports("text-box-edge", "cap alphabetic"),
      scrollSnapType: CSS.supports("scroll-snap-type", "y proximity"),
      zoom: CSS.supports("zoom", "1.15"),
      colorMix: CSS.supports("color", "color-mix(in srgb, red 50%, blue)"),
      allowDiscrete: CSS.supports("transition-behavior", "allow-discrete"),
      containerStyleQuery: CSS.supports("container-type", "inline-size"),
      scrollbarWidth: CSS.supports("scrollbar-width", "thin"),
      scrollbarColor: CSS.supports("scrollbar-color", "red blue"),
      contentVisibility: CSS.supports("content-visibility", "auto"),
      containIntrinsic: CSS.supports("contain-intrinsic-size", "auto 56px"),
      cornerShape: CSS.supports("corner-shape", "squircle"),
      interpolateSize: CSS.supports("interpolate-size", "allow-keywords")
    };
    const el = document.createElement("div");
    document.body.append(el);
    el.style.textWrapStyle = "balance";
    const balanceComputed = getComputedStyle(el).textWrapStyle;
    el.style.textBoxTrim = "trim-both";
    el.style.textBoxEdge = "cap alphabetic";
    const trimComputed = `${getComputedStyle(el).textBoxTrim} ${getComputedStyle(el).textBoxEdge}`;
    el.style.zoom = "1.15";
    const zoomComputed = getComputedStyle(el).zoom;
    el.remove();
    const has = (name) => typeof globalThis[name] !== "undefined";
    const typed = {
      styleValueParse: has("CSSStyleValue") && typeof CSSStyleValue.parse === "function",
      numericValue: has("CSSNumericValue"),
      computedStyleMap: typeof Element.prototype.computedStyleMap === "function",
      attributeStyleMap: typeof Object.getOwnPropertyDescriptor(HTMLElement.prototype, "attributeStyleMap")?.get === "function",
      cssNumber: has("CSS") && typeof CSS.number === "function",
      colorValueAbsent: !has("CSSColorValue")
    };
    // The live adopted sheet: the shell host's shadow root carries it.
    const sheets = document.querySelector(".pf-shell")?.shadowRoot?.adoptedStyleSheets ?? [];
    let sheetText = "";
    for (const sheet of sheets) for (const rule of sheet.cssRules) sheetText += rule.cssText + "\n";
    const sheet = {
      sheets: sheets.length,
      chars: sheetText.length,
      cornerShape: sheetText.includes("corner-shape"),
      squircle: /corner-shape:\s*squircle/.test(sheetText),
      interpolateSize: sheetText.includes("interpolate-size"),
      pretty: /text-wrap-style:\s*pretty/.test(sheetText),
      balance: /text-wrap-style:\s*balance/.test(sheetText),
      spring: /--pf-ease-spring:\s*0\.22s\s+linear\(/.test(sheetText),
      exitAccelerate: /--pf-ease-out:\s*0\.14s\s+cubic-bezier\(\s*0\.3\s*,\s*0\s*,\s*0\.8\s*,\s*0\.15\s*\)/.test(sheetText),
      tabularNums: /font-variant-numeric:\s*tabular-nums/.test(sheetText),
      gradients: (sheetText.match(/linear-gradient/g) ?? []).length,
      backdrop: sheetText.includes("backdrop-filter")
    };
    return { supports, balanceComputed, trimComputed, zoomComputed, typed, sheet };
  }, null).then((value) => value, (err) => ({ failed: String(err) }));

  if (chromium.failed) {
    st("Chromium floor ledger measurements run in the page realm", false, chromium.failed);
  } else {
    st(
      "Chromium floor: the shipped HUD CSS surfaces stay witnessable",
      chromium.supports.textWrapBalance
        && chromium.supports.textBoxTrim
        && chromium.supports.textBoxEdge
        && chromium.supports.scrollSnapType
        && chromium.supports.zoom
        && chromium.supports.colorMix
        && chromium.supports.allowDiscrete
        && chromium.supports.containerStyleQuery
        && chromium.supports.scrollbarWidth
        && chromium.supports.scrollbarColor
        && chromium.supports.contentVisibility
        && chromium.supports.containIntrinsic
        && chromium.balanceComputed === "balance"
        && chromium.trimComputed === "trim-both cap alphabetic"
        && chromium.zoomComputed === "1.15",
      JSON.stringify({ supports: chromium.supports, balanceComputed: chromium.balanceComputed, trimComputed: chromium.trimComputed, zoomComputed: chromium.zoomComputed })
    );
    st(
      "Chromium floor: CSS Typed OM stays partial (no color values)",
      chromium.typed.styleValueParse
        && chromium.typed.numericValue
        && chromium.typed.computedStyleMap
        && chromium.typed.attributeStyleMap
        && chromium.typed.cssNumber
        && chromium.typed.colorValueAbsent,
      JSON.stringify(chromium.typed)
    );
    st(
      "Chromium floor: adopted surfaces ship, declined surfaces stay out, ink law intact",
      chromium.supports.cornerShape === true
        && chromium.supports.interpolateSize === true
        && chromium.supports.textWrapPretty === true
        && chromium.sheet.sheets >= 1
        && chromium.sheet.balance === true
        && chromium.sheet.cornerShape === true
        && chromium.sheet.squircle === true
        && chromium.sheet.spring === true
        && chromium.sheet.exitAccelerate === true
        && chromium.sheet.tabularNums === true
        && chromium.sheet.interpolateSize === false
        && chromium.sheet.pretty === false
        && chromium.sheet.backdrop === false
        && chromium.sheet.gradients === 1,
      JSON.stringify(chromium.sheet)
    );
  }

  if (stats.importFailed) {
    st("hot-path unit modules import in the page realm", false, stats.importFailed);
    return rows;
  }
  st("hot-path unit modules import in the page realm", true);

  st(
    "fan dispatch: 100k emits with 10 subscribers inside the echo-audience budget",
    stats.emit10x100k < 2500,
    noteOf("emit10x100k")
  );
  st(
    "fan dispatch: 100k emits with zero subscribers inside the warm-read budget",
    stats.emit0x100k < 1000,
    noteOf("emit0x100k")
  );
  st(
    "ingest shape: the ~1.1MB SRT converts + parses through the live chain inside the over-threshold budget",
    stats.parsed === true && stats.chainMs < 400,
    `${stats.cueCount} cues / ${stats.bytes} bytes, convert=${noteOf("convertMs")} parse=${noteOf("parseMs")} chain=${noteOf("chainMs")}`
  );
  st(
    "ingest shape: the offset reparse rides the same budget",
    stats.reparseMs < 400,
    noteOf("reparseMs")
  );
  st(
    "formatters: 250k formatTime calls inside the HUD-cadence budget",
    stats.formatMs < 400,
    noteOf("formatMs")
  );
  st(
    "allocation probe: fresh picture-box churn at 1M renders inside the shape budget",
    stats.boxLike === true && stats.boxFreshMs < 800,
    `fresh=${noteOf("boxFreshMs")} pooled=${noteOf("boxPooledMs")} moves=${stats.boxFreshCensus}`
  );
  st(
    "allocation probe: pooled picture ping-pong rides the same shape budget",
    stats.boxPooledMs < 800,
    `pooled=${noteOf("boxPooledMs")} vs fresh=${noteOf("boxFreshMs")} - the delta is the pooling adoption's whole measured case`
  );
  st(
    "allocation probe: 15 fresh cue-list rebuilds at 19k cues inside the stepper-drag budget",
    stats.rebuildFreshMs < 3000,
    `fresh=${noteOf("rebuildFreshMs")} pooled=${noteOf("rebuildPooledMs")}`
  );
  st(
    "allocation probe: in-place cue rebuild rides the comparison row",
    stats.rebuildPooledMs < 3000,
    `pooled=${noteOf("rebuildPooledMs")} vs fresh=${noteOf("rebuildFreshMs")} over ${stats.cueCount} cues x 15 commits`
  );
  st(
    "adoption identity: 1000 first-resolve walks resolve (thoroughness) inside the miss-rate budget",
    stats.adoptFirstHits === 1000 && stats.adoptFirstMs < 50,
    `${stats.adoptFirstHits}/1000 resolved in ${noteOf("adoptFirstMs")} - ~1us per resolve is the measured baseline (the primary arm is ONE native closest() call over the registry-wide selector list - the C++ fewest-hops walk - plus the per-record tie loop; was ~2us under the hand composed walk, ~5us under the per-anchor JS loop); this row catches a walker regression at ~10x`
  );
  st(
    "adoption identity: 100k repeat resolves ride the hit-path budget (the descriptor cache's steady state)",
    stats.adoptHitMs < 70,
    `${noteOf("adoptHitMs")} - ~17ns per hit on the Chrome floor (one WeakMap read + one parentNode compare + the record alloc) is the measured baseline; a hit-path climb means the walk leaked into the steady state`
  );
  return rows;
}
