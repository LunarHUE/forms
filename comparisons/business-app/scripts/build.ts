// Builds the business app once per library and page count, then writes each full
// build and metrics.json to apps/docs/public/comparisons/business-app. Build the
// workspace packages first. Pass a folder to write somewhere else.
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { dirname, join, resolve } from "node:path";

import { LIBRARIES, type Project } from "./config.ts";
import { measureLibraries } from "./metrics.ts";

// Rolldown reports real paths, and the checks compare against them.
const root = realpathSync(resolve(import.meta.dirname, ".."));
const repo = resolve(root, "../..");
const project: Project = { app: join(root, "app"), implementations: join(root, "implementations") };

function readVersion(name: string): string {
  const path = findPackageJSON(name, import.meta.url);
  if (!path) throw new Error(name + " is not installed");
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof manifest !== "object" || manifest === null || !("version" in manifest) || typeof manifest.version !== "string") {
    throw new Error(path + " has no version");
  }
  // The 0.3 branch keeps its 0.2 manifests until release.
  return name.startsWith("@lunarhue/") && manifest.version.startsWith("0.2.") ? "0.3 preview" : manifest.version;
}

/** Stops when the built packages are missing or older than their source. */
function checkDist() {
  for (const name of ["core", "react"]) {
    const folder = join(repo, "packages", name);
    const built = statSync(join(folder, "dist/esm/index.js"), { throwIfNoEntry: false })?.mtimeMs ?? 0;
    const stale = readdirSync(join(folder, "src"), { recursive: true, encoding: "utf8" }).find(
      (file) =>
        /\.tsx?$/.test(file) &&
        !/\.(test|test-d|bench)\.tsx?$|(^|\/)(__tests__|fixtures|bench)\//.test(file) &&
        statSync(join(folder, "src", file)).mtimeMs > built,
    );
    if (stale) {
      throw new Error("packages/" + name + "/dist is older than src/" + stale + ". Run `bun run build` in the repo root.");
    }
  }
}

checkDist();
const versions = Object.fromEntries(["react", "react-dom", "valibot", "vite"].map((name) => [name, readVersion(name)]));
const { metrics, files } = await measureLibraries(
  project,
  LIBRARIES.map((library) => ({ ...library, version: readVersion(library.package) })),
  { ...versions, node: process.versions.node, zlib: process.versions.zlib, brotli: process.versions["brotli"] ?? "unknown" },
);

// Every build succeeded, so the previous output can go. Other files stay.
const destination = resolve(process.argv[2] ?? join(repo, "apps/docs/public/comparisons/business-app"));
for (const { id } of LIBRARIES) rmSync(join(destination, id), { recursive: true, force: true });
for (const [name, content] of files) {
  const path = join(destination, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

for (const { id, builds, source } of metrics.libraries) {
  if (source.unused.length > 0) console.warn(id + " has files no page imports: " + source.unused.join(", "));
  console.log("\n" + id);
  console.table(
    builds.map(({ pages, total, firstVisit }) => ({
      added: pages.at(-1) ?? "(shell)",
      "total gzip": total.gzip,
      "first visit gzip": firstVisit.gzip,
    })),
  );
}
console.log("Wrote " + destination);
