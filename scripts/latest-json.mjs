// Tidies the updater's latest.json on a draft release before it is published.
//
// tauri-action uploads to a draft, which has no public download links yet, so latest.json points
// at api.github.com asset URLs and its notes are empty. This rewrites every URL to the public
// https://github.com/<repo>/releases/download/<tag>/<asset> form and fills in the notes.
//
//   node scripts/latest-json.mjs <latest.json> <assets.json> <owner/repo> <tag>
//
// assets.json is the release's asset list from the GitHub API (id and name of each asset).
// The file is rewritten in place.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Returns a copy of `latest` with public download URLs and notes. Throws on an unknown asset. */
export function fixLatest(latest, assets, repo, tag) {
  const names = new Map(assets.map((a) => [String(a.id), a.name]));
  const publicUrl = (url) => {
    const m = /^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+\/releases\/assets\/(\d+)$/.exec(url);
    if (!m) return url;
    const name = names.get(m[1]);
    if (!name) throw new Error(`No asset with id ${m[1]} on the release`);
    return `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
  };
  const platforms = Object.fromEntries(
    Object.entries(latest.platforms ?? {}).map(([k, p]) => [k, { ...p, url: publicUrl(p.url) }]),
  );
  const notes = latest.notes?.trim()
    ? latest.notes
    : `What changed in ${tag}: https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`;
  return { ...latest, notes, platforms };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, assetsFile, repo, tag] = process.argv.slice(2);
  if (!file || !assetsFile || !repo || !tag) {
    console.error("Usage: node scripts/latest-json.mjs <latest.json> <assets.json> <owner/repo> <tag>");
    process.exit(2);
  }
  const latest = JSON.parse(readFileSync(file, "utf8"));
  const assets = JSON.parse(readFileSync(assetsFile, "utf8"));
  writeFileSync(file, JSON.stringify(fixLatest(latest, assets, repo, tag), null, 2) + "\n");
}
