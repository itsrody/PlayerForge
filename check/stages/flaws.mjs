/**
 * Gate 2 - execution flaws.
 *
 * Four instruments, deliberately strangers to each other's state:
 *  1. ESLint with the repo's own rules - static analysis for the classes of
 *     flaw a parser cannot see (undefined references, dead stores, shadowing
 *     bugs).
 *  2. Isolated module imports: every src module is imported by its own fresh
 *     node -e child, so an import-time crash (top-level throw, a broken
 *     circular-contract export, a missing name) is attributed to exactly one
 *     file and cannot be masked by another module's boot order.
 *  3. Import direction: the plane DAG (shared -> kernel -> shell -> entry) is
 *     a one-way law (AGENTS.md "Imports"). The isolated import above only
 *     proves a module evaluates; it cannot see an upward edge that resolves
 *     fine. This row ranks each relative import target and fails any that
 *     points at a higher plane, so the graph is enforced structurally instead
 *     of by review.
 *  4. Config-key vocabulary: the configs doc's dotted families each have one
 *     owning source table (AGENTS.md "Everything machine-facing is derived
 *     from a source table"). Consumers take handles; a hand-spelled
 *     `filter.brightness` in a renderer is the drift this row makes visible.
 *
 * entry.js is consciously outside the smoke set: it boots the page pipeline
 * by design (its import IS a document bootstrap), so its evaluation belongs
 * to the bundle and browser gates, which run it in a real realm - but its
 * imports still ride the direction row below, and its first-run handles the
 * vocabulary row.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, dirname, relative, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { inParallel } from "../lib/pool.mjs";
import { stripComments } from "./census.mjs";

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SRC = join(HERE, "src");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}

function lint() {
  let out;
  try {
    out = execFileSync(
      process.execPath,
      [join(HERE, "node_modules", "eslint", "bin", "eslint.js"), SRC],
      { stdio: "pipe", encoding: "utf8" }
    );
    return null;
  } catch (err) {
    return (err.stdout ?? err.stderr ?? err.message).split("\n").filter(Boolean).slice(-20).join("\n");
  }
}

const importSmoke = (files) =>
  inParallel(files, 8, (file) => {
    const url = pathToFileURL(file).href;
    try {
      execFileSync(
        process.execPath,
        [join(HERE, "check", "lib", "node-realm.mjs"), url],
        { stdio: "pipe" }
      );
      return null;
    } catch (err) {
      const text = `${err.stdout ?? ""}\n${err.stderr ?? ""}`;
      const line = text.split("\n").find((l) => /^[A-Z]\w*(Error|Exception)/.test(l.trim()) || /Error:/.test(l));
      return {
        file,
        message: (line ?? text.split("\n").filter(Boolean).pop() ?? "unknown").slice(0, 200)
      };
    }
  });

/**
 * Plane rank of a src-relative path: the lower the number, the more
 * low-level the plane. An import may only target a plane at rank <= the
 * importer's - shared (0) and kernel (1) sit below shell (2), which sits
 * below entry (3). Same-rank imports (shell-internal utilities, kernel.js ->
 * detection/discovery) are the intended intra-plane edges and stay legal.
 * Unknown targets return null and are skipped, so a future non-plane file
 * never false-fails the row.
 */
function planeRank(relPath) {
  const p = relPath.split("\\").join("/");
  if (p === "entry.js") return 3;
  if (p.startsWith("shared/")) return 0;
  if (p.startsWith("kernel/")) return 1;
  if (p.startsWith("shell/")) return 2;
  return null;
}

/**
 * One static import specifier per match, comment-stripped so a docstring
 * naming an import path never counts. Covers `import x from "..."`,
 * `import {x} from "..."`, `import * as ns from "..."`, and bare
 * `import "..."`; dynamic import() is intentionally unmatched (the tree has
 * no dynamic import, and its parenthesized form has no `from`).
 */
const IMPORT_RE = /\bimport\s+(?:[\w$*{},\s]+?\s+from\s+)?["']([^"']+)["']/g;

/**
 * The configs-doc dotted families and where each may be spelled.
 *
 * The families with a schema row live in ONE table: `SETTING_KEYS` in
 * chrome/config.js (handles), whose entries plus the schema's own
 * `definition.key`s and `SETTINGS_PREFIX` derive every `settings.<row>`
 * path. kernel/contract.js owns the two families without schema rows -
 * `gestures.<id>` derived from the GESTURES registry, plus `debug.logs`;
 * filter.js owns `filter.<channel>` as a pure derivation (filter defs +
 * CONFIG_PREFIX), so it spells no literal and needs no owner entry. entry.js
 * owns the first-run handles - `meta.firstRun` plus the two legacy names its
 * boot absorbs once and sweeps.
 *
 * A literal that spells a family anywhere else is the drift AGENTS.md §5.4
 * names: a key rename would silently orphan the reader instead of failing a
 * lookup. Derivations (`gestures.${id}`, `filter.${key}`) are the sanctioned
 * shape and are excluded by the `(?!\$\{)` lookahead - only hand-spelled
 * values count.
 */
const CONFIG_KEY_RE = /(["'`])(?:controller|fullscreen|gestures|settings|filter|subtitles|ui|debug)\.(?!\$\{)/g;
const FIRST_RUN_RE = /(["'])(?:meta\.firstRun|pf:first-run|firstRun)\1/g;
const VOCABULARY_LAWS = [
  {
    re: CONFIG_KEY_RE,
    owners: new Set(["shell/chrome/config.js", "kernel/contract.js"]),
    law: "config.js's SETTING_KEYS/schema or contract.js's registry-derived tables"
  },
  {
    re: FIRST_RUN_RE,
    owners: new Set(["entry.js"]),
    law: "entry.js's one-shot first-run migration"
  }
];

function configKeyVocabulary(files) {
  const violations = [];
  const familyHits = [];
  const legacyHits = [];
  const hitTables = [familyHits, legacyHits];
  for (const file of files) {
    const rel = relative(SRC, file).split("\\").join("/");
    const stripped = stripComments(readFileSync(file, "utf8"));
    VOCABULARY_LAWS.forEach(({ re, owners, law }, index) => {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(stripped)) !== null) {
        const literal = stripped.slice(match.index, match.index + 48).split("\n")[0];
        hitTables[index].push({ rel, literal });
        if (!owners.has(rel)) {
          violations.push({
            name: `config key vocabulary ${rel}`,
            note: `${rel} hand-spells ${literal} - a dotted key belongs in ${law}; consumers take a table handle so a rename cannot orphan a reader`
          });
        }
      }
    });
  }
  return { violations, familyHits: familyHits.length, legacyHits: legacyHits.length };
}

/** Every relative specifier's target that sits at a higher plane than its importer. */
function importDirection(files) {
  const violations = [];
  for (const file of files) {
    const sourceRank = planeRank(relative(SRC, file));
    if (sourceRank === null) continue;
    const stripped = stripComments(readFileSync(file, "utf8"));
    let match;
    IMPORT_RE.lastIndex = 0;
    while ((match = IMPORT_RE.exec(stripped)) !== null) {
      const spec = match[1];
      if (!spec.startsWith(".")) continue; // package/bare specifiers have no plane
      const targetAbs = resolve(dirname(file), spec);
      // Non-JS imports (the css companion) carry no plane and are skipped.
      if (!targetAbs.endsWith(".js")) continue;
      const targetRank = planeRank(relative(SRC, targetAbs));
      if (targetRank === null) continue;
      if (targetRank > sourceRank) {
        violations.push({
          name: `import direction ${relative(SRC, file)}`,
          note: `${relative(SRC, file)} (plane ${sourceRank}) imports ${relative(SRC, targetAbs)} (plane ${targetRank}) - imports only point downward across planes`
        });
      }
    }
  }
  return violations;
}

export async function run() {
  const start = Date.now();
  const allFiles = walk(SRC);
  const files = allFiles.filter((f) => !f.endsWith(join("src", "entry.js")));
  const failures = [];

  const lintOut = lint();
  if (lintOut) {
    failures.push({ name: "eslint src/", note: lintOut.split("\n")[0].slice(0, 160) });
  }

  for (const b of (await importSmoke(files)).filter((x) => x !== null)) {
    failures.push({ name: `import ${b.file.replace(HERE + "/", "")}`, note: b.message });
  }

  const directionFails = importDirection(allFiles);
  for (const f of directionFails) failures.push(f);

  const vocabulary = configKeyVocabulary(allFiles);
  for (const f of vocabulary.violations) failures.push(f);

  if (failures.length > 0) {
    return {
      rows: failures.map((f) => ({ name: f.name, status: "fail", note: f.note, ms: null })),
      ok: false
    };
  }
  return {
    rows: [
      { name: `eslint src/ (${join("repo rules")})`, status: "pass", ms: null },
      { name: `${files.length + 1} modules import clean (isolated children)`, status: "pass", ms: Date.now() - start },
      { name: `import direction: ${allFiles.length} modules, plane DAG downward-only`, status: "pass", ms: null },
      {
        name: `config key vocabulary: ${vocabulary.familyHits} family literals + ${vocabulary.legacyHits} first-run handles in their owning tables`,
        status: "pass",
        ms: null
      }
    ],
    ok: true
  };
}
