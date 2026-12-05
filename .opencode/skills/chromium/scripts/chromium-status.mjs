#!/usr/bin/env node
/**
 * Print the current Chromium channel state next to this project's floor, plus
 * the release-note headings for every milestone from the floor through the
 * newest channel build.
 *
 * Sources: chromiumdash `fetch_releases` (Mac) and chromestatus
 * `/release-notes/<n>` (server-rendered). No dependency on Chrome itself.
 *
 *   node .opencode/skills/chromium/scripts/chromium-status.mjs [--features]
 */
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const CHANNELS = ["Stable", "Beta", "Dev", "Canary"];

const majorOf = (v) => Number(String(v).split(".")[0]);

async function floor() {
  try {
    const cfg = await readFile(join(ROOT, "esbuild.config.mjs"), "utf8");
    const m = /target:\s*\["?chrome(\d+)/.exec(cfg);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

async function channel(name) {
  const url = `https://chromiumdash.appspot.com/fetch_releases?channel=${name}&platform=Mac&num=4`;
  const res = await fetch(url);
  if (!res.ok) return { name, versions: [], error: `HTTP ${res.status}` };
  const rows = await res.json();
  return {
    name,
    versions: rows.map((r) => ({
      version: r.version,
      date: r.time ? new Date(r.time).toISOString().slice(0, 10) : null
    }))
  };
}

async function headings(milestone) {
  const res = await fetch(`https://chromestatus.com/release-notes/${milestone}`);
  if (!res.ok) return { milestone, error: `HTTP ${res.status}`, items: [] };
  const html = await res.text();
  const items = [];
  for (const m of html.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g)) {
    const text = m[1]
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
    if (text) items.push(text);
  }
  return { milestone, items };
}

const floorMajor = await floor();
const channels = await Promise.all(CHANNELS.map(channel));
const stableMajor = majorOf(channels[0].versions[0]?.version ?? 0);

console.log(`floor: chromium ${floorMajor ?? "<unknown>"}   (esbuild target)`);
for (const c of channels) {
  const v = c.versions[0];
  console.log(`${c.name.padEnd(7)} ${v ? `${v.version}  (${v.date})` : c.error ?? "unavailable"}`);
}
if (stableMajor && floorMajor) {
  const drift = stableMajor - floorMajor;
  console.log(
    drift > 0
      ? `drift:   stable is ${drift} milestone(s) above the floor — the floor does not move on its own`
      : "drift:   none — stable is on the floor"
  );
}

if (process.argv.includes("--features")) {
  const newest = Math.max(
    ...channels.flatMap((c) => c.versions.map((v) => majorOf(v.version))),
    0
  );
  const from = floorMajor ?? stableMajor;
  const majors = [];
  for (let m = from; m <= newest; m++) majors.push(m);
  for (const m of majors) {
    const note = await headings(m);
    console.log(`\n── milestone ${m} release notes ${note.error ? `(${note.error})` : ""}`);
    for (const item of note.items) console.log(`  • ${item}`);
  }
}
