// Builds THIRD_PARTY_LICENSES.txt, which the installers carry beside the app's own LICENSE.
//
//   node scripts/third-party-licences.mjs <rust-licences.txt> <output>
//
// <rust-licences.txt> is cargo-about's output for src-tauri (about.toml and about.hbs there):
//   (cd src-tauri && cargo about generate about.hbs -o ../target-licences/rust.txt)
// This adds the npm packages bundled into the windows (production dependencies only, from
// package-lock.json and node_modules) and the two fonts' SIL Open Font License files.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RULE = "-".repeat(78);

/** Production packages from a package-lock.json v3 object: [{ name, version, license, dir }]. */
export function productionPackages(lock) {
  return Object.entries(lock.packages ?? {})
    .filter(([dir, p]) => dir.startsWith("node_modules/") && !p.dev && !p.devOptional && !p.optional)
    .map(([dir, p]) => ({ name: dir.replace(/^.*node_modules\//, ""), version: p.version, license: p.license, dir }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The licence files in a package folder (LICENSE, LICENSE-MIT, LICENCE.md and the like). */
function licenceFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^(licen[cs]e|copying)/i.test(f))
    .sort()
    .map((f) => join(dir, f));
}

export function npmSection(root) {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  const parts = [];
  for (const p of productionPackages(lock)) {
    const files = licenceFiles(join(root, p.dir));
    if (files.length === 0) throw new Error(`No licence file found for ${p.name} in ${p.dir}`);
    parts.push(
      [RULE, `${p.name} ${p.version} (${p.license}), bundled into the app's windows`, "", ...files.map((f) => readFileSync(f, "utf8").trim() + "\n")].join("\n"),
    );
  }
  return parts.join("\n");
}

export function fontSection(root) {
  const dir = join(root, "src/assets/fonts");
  return ["Inter-OFL.txt", "JetBrainsMono-OFL.txt"]
    .map((f) => [RULE, `${f.replace("-OFL.txt", "")} font (OFL-1.1), bundled into the app's windows`, "", readFileSync(join(dir, f), "utf8").trim() + "\n"].join("\n"))
    .join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [rust, out] = process.argv.slice(2);
  if (!rust || !out) {
    console.error("Usage: node scripts/third-party-licences.mjs <rust-licences.txt> <output>");
    process.exit(2);
  }
  const root = fileURLToPath(new URL("..", import.meta.url));
  const text = [
    "Claude Overview: third-party licences",
    "",
    "Claude Overview itself is under the MIT licence (LICENSE). It is built from the open-source",
    "packages and fonts below, each under its own licence, reproduced here as their licences ask.",
    "",
    "Rust crates (compiled into the app):",
    readFileSync(rust, "utf8").trim(),
    "",
    "npm packages:",
    npmSection(root),
    "Fonts:",
    fontSection(root),
  ].join("\n");
  writeFileSync(out, text);
  console.log(`Wrote ${out} (${text.length} characters)`);
}
