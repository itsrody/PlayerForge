/**
 * Gate 3 - the artifact itself.
 *
 * Builds the esb bundle the browser gate will load and validates the parts a
 * userscript environment actually relies on: the ==UserScript== header parses
 * out of the top of the file, and the bundle body is IIFE-wrapped (no import/
 * export survives esbuild's userscript transform).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "./census.mjs";

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BUNDLE = join(HERE, "dist", "playerforge.user.js");

export async function run() {
  const start = Date.now();
  const rows = [];
  try {
    execFileSync(process.execPath, [join(HERE, "esbuild.config.mjs")], { stdio: "pipe" });
    rows.push({ name: "esbuild.config.mjs", status: "pass", ms: null });
  } catch (err) {
    const text = `${err.stdout ?? ""}\n${err.stderr ?? ""}`.trim().split("\n").filter(Boolean).pop();
    return { rows: [{ name: "esbuild.config.mjs", status: "fail", note: text, ms: null }], ok: false };
  }

  const fails = [];
  if (!existsSync(BUNDLE)) {
    fails.push({ name: "dist/playerforge.user.js", note: "bundle not produced" });
  } else {
    const source = readFileSync(BUNDLE, "utf8");
    if (!source.startsWith("// ==UserScript==") || !source.includes("==/UserScript==")) {
      fails.push({ name: "userscript header", note: "==UserScript== header missing from top of bundle" });
    }
    const headerVersion = source.match(/^\/\/ @version\s+(\S+)/m)?.[1] ?? null;
    const pkgVersion = JSON.parse(readFileSync(join(HERE, "package.json"), "utf8")).version;
    if (headerVersion !== pkgVersion) {
      fails.push({ name: "header version", note: `bundle @version ${headerVersion ?? "missing"} != package.json ${pkgVersion}` });
    }
    if (/\b(export|import)\b\s*[({"']/.test(source.slice(source.indexOf("==/UserScript==")))) {
      fails.push({ name: "module syntax", note: "import/export statements leaked into the bundle body" });
    }
    // Static drift: every GM_ name the bundle body calls must appear in the
    // @grant list - at runtime an ungranted call is simply undefined (real VM
    // semantics), so only this check makes the omission audible. GM_info is
    // manager-provided, never granted.
    const granted = new Set([...source.matchAll(/^\/\/\s*@grant\s+GM_\w+$/gm)].map((m) => m[0].match(/GM_\w+/)[0]));
    const called = new Set([...source.slice(source.indexOf("==/UserScript==")).matchAll(/\bGM_[A-Za-z]+/g)].map((m) => m[0]));
    const ungranted = [...called].filter((name) => name !== "GM_info" && !granted.has(name));
    if (ungranted.length > 0) {
      fails.push({ name: "grant coverage", note: `body calls ${ungranted.join(", ")} without a matching @grant` });
    }
    // Matching surface: the exclusion list ships on VM's strict surface
    // (@exclude-match, Chrome match-pattern semantics). A loose @exclude glob
    // line returning would silently re-open the any-characters overmatch the
    // migration collapsed away.
    const looseExcludes = [...source.matchAll(/^\/\/\s*@exclude\s+\S/gm)].length;
    const matchExcludes = [...source.matchAll(/^\/\/\s*@exclude-match\s+(\S+)$/gm)].map((m) => m[1]);
    const malformed = matchExcludes.filter((rule) => !/^\*:\/\/[^/]+\/\*$/.test(rule));
    if (looseExcludes > 0 || malformed.length > 0 || matchExcludes.length === 0) {
      fails.push({
        name: "exclude surface",
        note: `@exclude lines=${looseExcludes} @exclude-match=${matchExcludes.length} malformed=${malformed.join(", ") || "none"}`
      });
    }
    // Updater surface: VM's updater compares @version against @downloadURL -
    // a header without it pins auto-update to whatever URL the user installed
    // from (a local install gets none).
    if (!/^\/\/ @downloadURL\s+https:\/\//m.test(source)) {
      fails.push({ name: "updater surface", note: "@downloadURL missing from header" });
    }
    // Connect/resource surface: the census's network block pins the src side
    // (one manager relay, one consumer); this pins the header half those rows
    // voucher. The `*` umbrella is what user-supplied subtitle URLs load
    // under - dropping it kills every URL ingest against CORS with no error
    // a user could act on. The subtitlecat line is documented-inert (it
    // predates the umbrella, has no dedicated caller) and kept as a header
    // surface; the pfStyle resource is the one manager-fetched asset - a
    // second @resource is new manager-lifecycle egress joining silently.
    const connects = [...source.matchAll(/^\/\/\s*@connect\s+(\S+)$/gm)].map((m) => m[1]);
    if (connects.length !== 2 || !connects.includes("*")) {
      fails.push({
        name: "connect surface",
        note: `@connect lines=${connects.length} (${connects.join(", ")}) - expected exactly the * umbrella + the documented-inert subtitlecat entry`
      });
    }
    const resources = [...source.matchAll(/^\/\/\s*@resource\s+(\S+)/gm)].length;
    if (resources !== 1) {
      fails.push({
        name: "resource surface",
        note: `@resource lines=${resources} - pfStyle is the one manager-fetched asset; a second resource is a network decision, not a style tweak`
      });
    }
    const sizeKb = (source.length / 1024).toFixed(1);
    rows.push({ name: `bundle emitted (${sizeKb} KB), header + IIFE shape valid`, status: "pass", ms: null });
  }

  // HUD class-vocabulary agreement: every pf-* class the source JS spells
  // must have a reader on the HUD's one styling surface (styles.css or the
  // mount-side container pocket). A JS class no CSS consumes is a dead
  // vocabulary token, the way an ungranted GM_ call is a silent undefined -
  // the same audit shape as the grant-coverage row above. Two deliberate
  // scan exclusions: "pf-debug" is the DEBUG_HASH_TAG vocabulary (the
  // contract writes that exact literal exactly once; it keys hash
  // detection, never a class), and a trailing-hyphen token is a template
  // prefix (pf-panel-tab-${n} id derivation), not a whole class name.
  let cssCorpus = "";
  try {
    cssCorpus = readFileSync(join(HERE, "src/shell/chrome/styles.css"), "utf8")
      + readFileSync(join(HERE, "src/shell/chrome/mount.js"), "utf8");
  } catch {
    // The styling surfaces always ship; an unreadable corpus fails below
    // with every class unstyled, never silently passes.
    cssCorpus = "";
  }
  const srcWalker = (dir, out = []) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) srcWalker(path, out);
      else if (name.endsWith(".js")) out.push(path);
    }
    return out;
  };
  const strippedSrc = srcWalker(join(HERE, "src")).map((p) => stripComments(readFileSync(p, "utf8"))).join("\n");
  const classTokens = new Set(
    [...strippedSrc.matchAll(/(?<=["'`\s(,=])pf-[a-z][a-z-]+/g)]
      .map((m) => m[0])
      .filter((token) => token !== "pf-debug" && !token.endsWith("-"))
  );
  const dead = [...classTokens].filter((token) => !cssCorpus.includes(token)).sort();
  if (dead.length > 0) {
    fails.push({ name: "HUD class vocabulary", note: `source spells pf-* classes with no CSS reader: ${dead.join(", ")}` });
  }

  // Sheet fidelity: the minifier's whitespace stripping must never merge two
  // grammar-required tokens. `) and (` in a media prelude glued to `)and(`
  // parses on Firefox into an and() function prelude and the whole row is
  // silently rewritten to `@media not all` — a rule that never applies (the
  // shipped coarse-pointer bottom-sheet rows were inert for releases before
  // the fix). The same glue class in calc — `)+ var(`, `)- var(` — cuts the
  // whitespace the +/- infix requires on both sides of the operator, and the
  // declaration dies at substitution time (probed on the floor: computed
  // bottom falls back to auto). The glue sites the minifier produces are
  // exact: pass 2 strips after ")" (giving `)and(` / `)+ var(`) and pass 1
  // strips before "(" (giving `) and(`); the keyword-in-the-middle shape
  // (`) and(`-led) cannot false-positive on a legitimate `:not(`.
  let sheet = "";
  try {
    sheet = readFileSync(join(HERE, "dist/playerforge.css"), "utf8");
  } catch {
    // The css companion always ships with the bundle (esbuild writes both).
  }
  const gluedTokens = [
    ...(sheet.match(/\)(and|or|not|only)\(/gi) ?? []),
    ...(sheet.match(/\)[+-]/g) ?? [])
  ];
  if (gluedTokens.length > 0) {
    fails.push({
      name: "sheet fidelity",
      note: `glued grammar tokens in shipped sheet: ${gluedTokens.slice(0, 6).join(", ")}`
    });
  }

  // HUD ink law (AGENTS.md §6) is prose the manual design sweeps used to
  // re-derive: R1 (zero backdrop-filter surfaces - the glass era's per-frame
  // blur is why ink won), the single sanctioned linear-gradient (the R4
  // scroll-edge band, and nothing else), and zero box-shadow (the rim/shadow
  // era retired). Pin them on the shipped artifact so an accidental blur
  // layer, a second gradient, or a returning shadow turns red instead of
  // awaiting a human sweep. The container pockets ship as a JS template
  // string in mount.js (not the css companion), so the corpus carries both;
  // mount.js is comment-stripped so its own docstrings cannot false-count.
  let pocket = "";
  try {
    pocket = stripComments(readFileSync(join(HERE, "src/shell/chrome/mount.js"), "utf8"));
  } catch {
    pocket = "";
  }
  const inkCorpus = sheet + "\n" + pocket;
  const backdropCount = (inkCorpus.match(/backdrop-filter/g) ?? []).length;
  const gradientCount = (inkCorpus.match(/linear-gradient\(/g) ?? []).length;
  const shadowCount = (inkCorpus.match(/box-shadow/g) ?? []).length;
  if (backdropCount !== 0) {
    fails.push({
      name: "HUD ink law R1",
      note: `backdrop-filter surfaces=${backdropCount} - the HUD paints opaque ink; a blur layer is a redesign decision with its own justification`
    });
  }
  if (gradientCount !== 1) {
    fails.push({
      name: "HUD ink law R4",
      note: `linear-gradient count=${gradientCount} - the scroll-edge band is the one sanctioned gradient; any other gradient (or none) is a redesign term`
    });
  }
  if (shadowCount !== 0) {
    fails.push({
      name: "HUD ink law",
      note: `box-shadow surfaces=${shadowCount} - the rim/shadow era retired; the HUD has zero shadow layers`
    });
  }

  // HUD token plane (AGENTS.md §6 R3/R5/R6 + the z doctrine): the resting ink
  // VALUE, the concentric radius chain and the stacking order are design law
  // the token sweep used to re-derive by hand. They are parsed off the shipped
  // sheet here, so a retuned token is a redesign decision with its own
  // justification instead of a silent value edit (the ink-law rows above pin
  // the texture budget, these pin the numbers that budget is built on).
  const decl = (name) => {
    const hit = sheet.match(new RegExp(`--pf-${name}:\\s*([^;}]+)`));
    return hit ? hit[1].trim() : null;
  };
  const sheetDeclarations = (sheet.match(/--pf-sheet:/g) ?? []).length;
  const inkValue = decl("sheet");
  if (sheetDeclarations !== 1 || inkValue !== "#0e0e10") {
    fails.push({
      name: "HUD token R3",
      note: `--pf-sheet declarations=${sheetDeclarations} value=${inkValue} - one resting ink (#0e0e10), opaque and unchanged by focus; a second declaration is the retired two-state focus split coming back`
    });
  }
  const RADIUS_SCALE = { pill: "999px", lg: "16px", md: "12px", sm: "8px", xs: "5px" };
  const radiusMisses = Object.entries(RADIUS_SCALE)
    .filter(([key, want]) => decl(`radius-${key}`) !== want)
    .map(([key, want]) => `${key}=${decl(`radius-${key}`)} (want ${want})`);
  if (radiusMisses.length > 0) {
    fails.push({
      name: "HUD token R5/R6",
      note: `radius scale drifted: ${radiusMisses.join(", ")} - panel 16 (R6: the largest rectangular radius) -> close/strip 16-8=8 -> tab 8-3=5; the chain is derived from the container's inset padding, so moving one ring is a redesign decision`
    });
  }
  const Z_DOCTRINE = { hud: 2, toast: 3, panel: 4 };
  const zMisses = Object.entries(Z_DOCTRINE)
    .filter(([key, want]) => Number(decl(`z-${key}`)) !== want)
    .map(([key, want]) => `${key}=${decl(`z-${key}`)} (want ${want})`);
  if (zMisses.length > 0) {
    fails.push({
      name: "HUD token z-order",
      note: `z ladder drifted: ${zMisses.join(", ")} - hud(2) < toast(3) < panel(4); the panel outranks the toast and both outrank the HUD, the order both top-layer migrations (dialog panel, popover toast) would invert`
    });
  }

  if (fails.length > 0) {
    return { rows: [...rows, ...fails.map((f) => ({ name: f.name, status: "fail", note: f.note, ms: null }))], ok: false };
  }
  return { rows, ok: true, bundle: BUNDLE };
}
