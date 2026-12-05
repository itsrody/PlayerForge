#!/usr/bin/env node
/**
 * Print the current Chromium channel state (Mac and Android) next to this
 * project's floor, plus the release-note headings for every milestone from the
 * floor through the newest channel build.
 *
 * Sources: chromiumdash `fetch_releases` (Mac and Android) and chromestatus
 * `/release-notes/<n>` (server-rendered). No dependency on Chrome itself.
 *
 *   node .opencode/skills/chromium/scripts/chromium-status.mjs [--features]
 */
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const CHANNELS = ["Stable", "Beta", "Dev", "Canary"];
const PLATFORMS = [
  { name: "Mac", num: 4 },
  { name: "Android", num: 3 }
];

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

async function channel(name, platform) {
  // `Android` is the working Android query; `AndroidWebView` answers HTTP 400.
  const url = `https://chromiumdash.appspot.com/fetch_releases?channel=${name}&platform=${platform.name}&num=${platform.num}`;
  const res = await fetch(url);
  if (!res.ok) return { name, platform: platform.name, versions: [], error: `HTTP ${res.status}` };
  const rows = await res.json();
  return {
    name,
    platform: platform.name,
    versions: rows.map((r) => ({
      version: r.version,
      date: r.time ? new Date(r.time).toISOString().slice(0, 10) : null
    }))
  };
}

async function platformChannels(platform) {
  return Promise.all(CHANNELS.map((name) => channel(name, platform)));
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
const byPlatform = await Promise.all(PLATFORMS.map(platformChannels));
const [macChannels] = byPlatform;
const stableMajor = majorOf(macChannels[0].versions[0]?.version ?? 0);

console.log(`floor: chromium ${floorMajor ?? "<unknown>"}   (esbuild target)`);

for (let i = 0; i < PLATFORMS.length; i++) {
  const platform = PLATFORMS[i];
  console.log(`\n${platform.name}`);
  for (const c of byPlatform[i]) {
    const v = c.versions[0];
    console.log(
      `  ${c.name.padEnd(7)} ${v ? `${v.version}  (${v.date})` : c.error ?? "unavailable"}`
    );
  }
}

if (stableMajor && floorMajor) {
  const drift = stableMajor - floorMajor;
  console.log(
    drift > 0
      ? `\ndrift:   Mac stable is ${drift} milestone(s) above the floor — the floor does not move on its own`
      : "\ndrift:   none — Mac stable is on the floor"
  );
}

if (process.argv.includes("--features")) {
  const newest = Math.max(
    ...byPlatform.flat().flatMap((c) => c.versions.map((v) => majorOf(v.version))),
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
