import { build, context } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import process from "node:process";

// The banner's @version is interpolated from package.json rather than typed
// here. It was a literal next to a second copy in package.json under a comment
// calling itself "the single version source" - which was not true, and which
// had already drifted once in the harness (a hardcoded '0.7.1-test' beside a
// project on 0.7.2, invisible because the assertions compared against that
// same string). Deriving it here removes the class of bug; the harness keeps
// its own derivation of the same source. Runtime reads the installed script's
// real version through GM_info.script.version, so bumping package.json is all
// a release takes. Read as JSON rather than imported so the value stays a
// plain string and the build cannot pull in module caching or an accidental
// code path from it.
const PACKAGE_VERSION = JSON.parse(readFileSync("./package.json", "utf8")).version;

// Semver-ish guard. Managers order @version numerically to decide whether to
// offer an upgrade, so a malformed value is not cosmetic: it can make a release
// unpublishable, or make an existing install silently un-upgradable. Throwing
// at build time keeps a bad bump from ever reaching dist/.
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(PACKAGE_VERSION)) {
  throw new Error(
    `package.json version "${PACKAGE_VERSION}" is not MAJOR.MINOR.PATCH; ` +
      `managers order @version numerically to decide upgrades`
  );
}

// Minified is the only output. Minification is
// V8/TurboFan-aware by construction: esbuild only does the safe transforms
// (whitespace, local-identifier mangling, syntax compression) that keep
// functions Maglev/TurboFan-compilable - it never introduces eval/with, never
// mangles property names, and its bytecode cost per op is unchanged, so V8's
// hidden-class/IC-driven optimization is untouched. The embedded stylesheet is
// minified separately (esbuild's JS minifier would not shrink a text-loaded
// string); the CSS pass below is deliberately conservative so calc()/content
// and selector whitespace survive intact.

// Document-start note: @run-at document-start is honored by Violentmonkey 2.50+
// on Chromium (MV3 content-script registration). PF never assumes the DOM is
// ready at eval, so late injects are safe by design.
//
// Manager premise (MV3): the 8 @grant names are the same GM_* surface VM ships
// on MV3 - MV3 changes how the manager registers the content script (host
// permissions + a service-worker relay), not the userscript-facing API. The
// @connect entries become optional host permissions the manager requests at
// install; the `*` umbrella plus the subtitlecat pre-approval keep the one
// network egress family (user-supplied subtitle URLs) working. @resource
// pfStyle is fetched by the manager and served through GM_getResourceText on
// both manifest versions.
const banner = `// ==UserScript==
// @name         PlayerForge
// @namespace    https://github.com/PlayerForge
// @version      ${PACKAGE_VERSION}
// @description  userscript-exclusive HTML5 video player enhancer for Chromium 158+ browsers with userscript-manager support (Brave desktop/Android is the shipping target; Google Chrome is the battery baseline) — gestures, hotkeys, progress resume, subtitles, color filters, and an extensible shell surface
// @author       PlayerForge
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyMDAiIGhlaWdodD0iMjAwIiB2aWV3Qm94PSIwIDAgNDggNDgiPjxnIGZpbGw9Im5vbmUiPjxwYXRoIGZpbGw9InVybCgjZmx1ZW50Q29sb3JWaWRlbzQ4MCkiIGQ9Im0yMi41IDI0bDE2LjIzMy0xMS4zMjVjMi4yMjEtMS41NSA1LjI2Ny4wNCA1LjI2NyAyLjc0N3YxNy4xNTZjMCAyLjcwOC0zLjA0NiA0LjI5Ny01LjI2NyAyLjc0N3oiLz48cGF0aCBmaWxsPSJ1cmwoI2ZsdWVudENvbG9yVmlkZW80ODIpIiBmaWxsLW9wYWNpdHk9Ii43NSIgZD0ibTIyLjUgMjRsMTYuMjMzLTExLjMyNWMyLjIyMS0xLjU1IDUuMjY3LjA0IDUuMjY3IDIuNzQ3djE3LjE1NmMwIDIuNzA4LTMuMDQ2IDQuMjk3LTUuMjY3IDIuNzQ3eiIvPjxwYXRoIGZpbGw9InVybCgjZmx1ZW50Q29sb3JWaWRlbzQ4MSkiIGQ9Ik00IDE2LjI1QTYuMjUgNi4yNSAwIDAgMSAxMC4yNSAxMGgxNC41QTYuMjUgNi4yNSAwIDAgMSAzMSAxNi4yNXYxNS41QTYuMjUgNi4yNSAwIDAgMSAyNC43NSAzOGgtMTQuNUE2LjI1IDYuMjUgMCAwIDEgNCAzMS43NXoiLz48cGF0aCBmaWxsPSJ1cmwoI2ZsdWVudENvbG9yVmlkZW80ODMpIiBkPSJNOCAzMGE0IDQgMCAwIDEgNC00aDEwYTQgNCAwIDAgMSAwIDhIMTJhNCA0IDAgMCAxLTQtNCIgb3BhY2l0eT0iLjUiLz48cGF0aCBmaWxsPSIjQkFCQUZGIiBkPSJNMTIuMDI2IDI4QzEwLjkwNyAyOCAxMCAyOC45MjIgMTAgMzAuMDU5cy45MDcgMi4wNTkgMi4wMjYgMi4wNTloNC4wNTFjMS4xMTkgMCAyLjAyNi0uOTIyIDIuMDI2LTIuMDZjMC0xLjEzNi0uOTA3LTIuMDU4LTIuMDI2LTIuMDU4em05Ljk0OCA0LjExOGMxLjEyIDAgMi4wMjYtLjkyMiAyLjAyNi0yLjA2QzI0IDI4LjkyMyAyMy4wOTMgMjggMjEuOTc0IDI4cy0yLjAyNS45MjItMi4wMjUgMi4wNTlzLjkwNiAyLjA1OSAyLjAyNSAyLjA1OSIvPjxkZWZzPjxyYWRpYWxHcmFkaWVudCBpZD0iZmx1ZW50Q29sb3JWaWRlbzQ4MCIgY3g9IjAiIGN5PSIwIiByPSIxIiBncmFkaWVudFRyYW5zZm9ybT0icm90YXRlKDcxLjg1IDEwLjg3IDI3LjUyMylzY2FsZSgzMy4yNjgzIDY1LjY0MzEpIiBncmFkaWVudFVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+PHN0b3Agb2Zmc2V0PSIuMDgxIiBzdG9wLWNvbG9yPSIjRjA4QUY0Ii8+PHN0b3Agb2Zmc2V0PSIuMzk0IiBzdG9wLWNvbG9yPSIjOUM2Q0ZFIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjNEU0NERCIi8+PC9yYWRpYWxHcmFkaWVudD48cmFkaWFsR3JhZGllbnQgaWQ9ImZsdWVudENvbG9yVmlkZW80ODEiIGN4PSIwIiBjeT0iMCIgcj0iMSIgZ3JhZGllbnRUcmFuc2Zvcm09Im1hdHJpeCgzMS4wNjQ4MSAyOS42MzMzMiAtNjIuMTk2MjMgNjUuMjAwNzMgLS45MDggMTEuMTY3KSIgZ3JhZGllbnRVbml0cz0idXNlclNwYWNlT25Vc2UiPjxzdG9wIHN0b3AtY29sb3I9IiNGMDhBRjQiLz48c3RvcCBvZmZzZXQ9Ii4zNDEiIHN0b3AtY29sb3I9IiM5QzZDRkUiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiM0RTQ0REIiLz48L3JhZGlhbEdyYWRpZW50PjxsaW5lYXJHcmFkaWVudCBpZD0iZmx1ZW50Q29sb3JWaWRlbzQ4MiIgeDE9IjI3LjUzNCIgeDI9IjQzLjk3OSIgeTE9IjI0IiB5Mj0iMjMuNDE0IiBncmFkaWVudFVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+PHN0b3Agc3RvcC1jb2xvcj0iIzMxMkE5QSIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzMxMkE5QSIgc3RvcC1vcGFjaXR5PSIwIi8+PC9saW5lYXJHcmFkaWVudD48bGluZWFyR3JhZGllbnQgaWQ9ImZsdWVudENvbG9yVmlkZW80ODMiIHgxPSI3LjU5MSIgeDI9IjEwLjMwOCIgeTE9IjI2IiB5Mj0iMzYuNjg4IiBncmFkaWVudFVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+PHN0b3Agc3RvcC1jb2xvcj0iIzNCMTQ4QSIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzRCMjBBMCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjwvZz48L3N2Zz4=
// @match        *://*/*
// VM's strict matching surface (@exclude-match, match-pattern
// semantics) - the old @exclude glob treated "*" as any-characters, which is
// why every host needed a bare-domain line beside its "*." line. The released
// matcher hostMatcher() maps "*." to (?:|[^:/]*?.) - the empty alternative
// means the apex IS covered - so the pair lines are gone, as is the glob's
// over-exclusion of near-miss hosts.
// @exclude-match *://*.youtube.com/*
// @exclude-match *://youtu.be/*
// @exclude-match *://*.vimeo.com/*
// @exclude-match *://*.netflix.com/*
// @exclude-match *://*.disneyplus.com/*
// @exclude-match *://*.primevideo.com/*
// @exclude-match *://*.hulu.com/*
// @exclude-match *://*.max.com/*
// @exclude-match *://*.hbomax.com/*
// @exclude-match *://tv.apple.com/*
// @exclude-match *://*.peacocktv.com/*
// @exclude-match *://*.paramountplus.com/*
// @exclude-match *://*.crunchyroll.com/*
// @exclude-match *://*.bilibili.com/*
// @exclude-match *://*.dailymotion.com/*
// @exclude-match *://*.twitch.tv/*
// @exclude-match *://*.facebook.com/*
// @exclude-match *://fb.watch/*
// @exclude-match *://*.x.com/*
// @exclude-match *://*.twitter.com/*
// @exclude-match *://*.instagram.com/*
// @exclude-match *://*.tiktok.com/*
// @exclude-match *://*.reddit.com/*
// @exclude-match *://*.tumblr.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        GM_getResourceText
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      https://www.subtitlecat.com
// @resource     pfStyle https://raw.githubusercontent.com/itsrody/PlayerForge/chromium/dist/playerforge.css
// @run-at       document-start
// The updater surface: VM's updater polls @downloadURL and compares @version
// (install-from-URL only leaves the fallback to the install source, which a
// local install does not have). Both URLs pin the chromium branch dist - the
// branch carrying this Chromium build; master is the retired Firefox tree.
// @downloadURL  https://raw.githubusercontent.com/itsrody/PlayerForge/chromium/dist/playerforge.user.js
// @supportURL   https://github.com/itsrody/PlayerForge/issues
// @homepageURL  https://github.com/itsrody/PlayerForge
// @license      MIT
// ==/UserScript==
`;

/**
 * Conservative CSS minifier. Safe for this stylesheet's constructs (var(),
 * calc(), min(), content:'', @starting-style): comments are dropped, whitespace
 * runs collapse to one space, and whitespace is stripped only when adjacent to
 * a structural delimiter ({ } ; : , ( )) — guarded by two token-merge rules:
 * stripping the run between an identifier-ish character and "(" (or ":")
 * would merge two tokens into one — " and (" into the function token and(...),
 * ":is(" into a compound-pseudo colon+function — and stripping the run between
 * ")" and the calc infix ("+" or "-") cuts the whitespace the calc-sum grammar
 * requires on both sides of the operator. Both classes are grammar-invalid on
 * every engine — a glued media prelude is an unknown row (measured on Firefox
 * as a silent `@media not all` rewrite) and a glued calc infix dies at
 * substitution time — so the run is re-emitted as one space wherever either
 * class exists. Whitespace that merely separates two otherwise-unmergeable
 * tokens — calc("100% - 24px") arithmetic, descendant selectors — is left
 * collapsed to a single space, so collapsing can never merge tokens into a
 * different rule.
 */
function minifyCss(css) {
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const collapsed = noComments.replace(/\s+/g, " ");
  // Pass 1: whitespace around {} ; : , ( — the run before a delimiter is
  // preserved (as one space) when dropping it would merge the preceding
  // identifier into a function token (ident+"(") or a compound pseudo
  // (ident+":"); the run after is always strippable, since "("+"ident" and
  // ":"+"ident" stay separate tokens in that direction.
  const delimSlim = collapsed.replace(/\s*([{};:,(])\s*/g, (match, delim, offset, text) => {
    const hadRun = match[0] === " ";
    const before = offset > 0 ? text[offset - 1] : "";
    const runMerges = delim === "(" || delim === ":";
    return runMerges && hadRun && /[A-Za-z0-9_%.@#-]/.test(before) ? " " + delim : delim;
  });
  // Pass 2: whitespace after ")". Preserved for the two grammar classes that
  // require the separator: the media-query keyword ("and", "not" — a row
  // parsed without this whitespace is an unknown media row, measured on
  // Firefox as a silent `@media not all` rewrite and invalid grammar on every
  // engine), and calc's +/- infix, which must be surrounded by
  // whitespace on BOTH sides even after a closing paren (") + var").
  // A run before ")" is strippable ("%)" tokenizes as number+paren).
  const slim = delimSlim.replace(/\)\s*/g, (match, offset, text) => (
    /[A-Za-z+-]/.test(text[offset + match.length] ?? "") ? ") " : ")"
  ));
  return slim.trim();
}

/** esbuild plugin: serve .css text imports through the minifier above. */
function minifyCssPlugin() {
  const cache = new Map();
  return {
    name: "pf-minify-css",
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, async (args) => {
        let out = cache.get(args.path);
        if (out === undefined) {
          const raw = readFileSync(args.path, "utf8");
          out = minifyCss(raw);
          cache.set(args.path, out);
        }
        return { contents: out, loader: "text" };
      });
      // Report a SHA-256 fingerprint of each shipped stylesheet after the
      // build. This is a release-time paranoia check (an accidental dirty or
      // regenerated stylesheet is caught before it ships), NOT runtime SRI -
      // the live @resource stays un-pinned so CSS hot-fixes never invalidate
      // an installed script's hash.
      build.onEnd(() => {
        if (cache.size !== 1) {
          throw new Error(
            `pf-minify-css saw ${cache.size} stylesheets; the dist companion and banner @resource assume exactly one`
          );
        }
        for (const [path, css] of cache) {
          const digest = createHash("sha256").update(css).digest("hex");
          console.log(`[PlayerForge] css fingerprint ${path}: sha256=${digest.slice(0, 16)}…`);
        }
        // Write minified CSS to dist/ so the @resource pfStyle banner URL
        // can point to this file on GitHub's raw content endpoint.
        const dir = new URL("./dist/", import.meta.url);
        mkdirSync(dir, { recursive: true });
        writeFileSync(new URL("./dist/playerforge.css", import.meta.url), cache.values().next().value);
        console.log("[PlayerForge] wrote dist/playerforge.css");
      });
    }
  };
}

const shared = {
  entryPoints: ["src/entry.js"],
  bundle: true,
  format: "iife",
  target: ["chrome158"],
  outfile: "dist/playerforge.user.js",
  banner: { js: banner },
  loader: { ".css": "text" },
  plugins: [minifyCssPlugin()],
  // Emit real UTF-8 instead of \uXXXX escapes: the three intentional UI
  // glyphs (close X, settings gear, toast separator) stay readable and the
  // bundle stops paying six bytes per code point.
  charset: "utf8",
  legalComments: "none",
  sourcemap: false,
  logLevel: "info",
};

const watch = process.argv.includes("--watch");

/**
 * Release-time verification for the minified bundle. Minification is
 * V8/TurboFan-safe by construction (esbuild never emits eval/with, never
 * mangles property names), but a broken minifier would violate exactly
 * those promises - or silently corrupt the metadata block the manager reads
 * to install the script. This gate fails the build rather than ship a bundle
 * that is unsafe to interpret or won't install.
 */
function verifyMinified(text) {
  const body = text.slice(text.indexOf("==/UserScript==") + 16);
  if (!text.startsWith("// ==UserScript==")) {
    throw new Error("min build: metadata banner displaced from file head");
  }
  for (const needle of ["@name         PlayerForge", "@version", "@grant        GM_setValue", "@resource     pfStyle https://raw.githubusercontent.com/itsrody/PlayerForge/chromium/dist/playerforge.css"]) {
    if (!text.includes(needle)) {
      throw new Error(`min build: metadata line missing: ${needle.trim().split(/\s+/)[0]}`);
    }
  }
  const forbidden = [
    [/\beval\s*\(/, "eval"],
    [/\bnew\s+Function\s*\(/, "new Function"],
    [/\bwith\s*\(/, "with"],
  ];
  for (const [re, label] of forbidden) {
    if (re.test(body)) {
      throw new Error(`min build: forbidden construct '${label}' in body`);
    }
  }
}

if (watch) {
  const ctx = await context({ ...shared, minify: true });
  await ctx.watch();
  console.log("[PlayerForge] watching (minified)...");
} else {
  const minifiedOpts = { ...shared, minify: true };

  // Minified bundle (what Violentmonkey installs).
  await build(minifiedOpts);
  console.log("[PlayerForge] built minified bundle");

  // Verify reproducibility + safety.
  const second = await build({ ...minifiedOpts, write: false });
  const onDisk = readFileSync(shared.outfile, "utf8");
  const inMemory = second.outputFiles[0].text;
  if (onDisk !== inMemory) {
    throw new Error("min build: non-deterministic output (disk vs rebuild mismatch)");
  }
  verifyMinified(inMemory);
  console.log("[PlayerForge] min build verified: header intact, no eval/with/new Function, deterministic");
}
