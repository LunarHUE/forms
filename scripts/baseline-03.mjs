// Prints the current workspace inventory as JSON: each published package with its
// version, public subpaths and test files, plus the Playwright specs.
// From a clean checkout at the revision under review, run from the repository root
//
//   git ls-files | bun scripts/baseline-03.mjs
//
// Reading tracked paths keeps untracked experiments out of the inventory.
//
// Manifests are read from the working tree, so uncommitted edits to them
// count. Tracked files deleted from the working tree are left out. The output
// has no timestamp or commit, so the same tree always prints the same bytes.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

// The default sort compares code units, so the order doesn't depend on locale.
const files = [...new Set(readFileSync(0, "utf8").split(/\r?\n/))]
  .filter((file) => file !== "" && existsSync(join(root, file)))
  .toSorted();

// Only direct children of packages/ are released. The manifests nested deeper
// are subpath stubs and compatibility fixtures.
const packages = files
  .filter((file) => /^packages\/[^/]+\/package\.json$/.test(file))
  .map((file) => ({ dir: dirname(file), manifest: JSON.parse(readFileSync(join(root, file), "utf8")) }))
  .filter(({ manifest }) => manifest.private !== true)
  .map(({ dir, manifest }) => {
    const own = files.filter((file) => file.startsWith(`${dir}/`));
    return {
      name: manifest.name,
      version: manifest.version,
      dir,
      subpaths: Object.keys(manifest.exports ?? {}).toSorted(),
      runtimeTests: own.filter((file) => /\.test\.tsx?$/.test(file)),
      typeTests: own.filter((file) => /\.test-d\.tsx?$/.test(file)),
    };
  });

if (packages.length === 0) {
  throw new Error("No published packages on stdin. Pipe in `git ls-files`, run from the repo root.");
}

// Every Playwright suite: e2e/, the docs site and the comparison example.
const e2eSpecs = files.filter((file) => /\.spec\.tsx?$/.test(file));

console.log(JSON.stringify({ packages, e2eSpecs }, null, 2));
