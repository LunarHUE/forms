// Run after build with `bun test ./packages/core/test/boundaries.test.mjs`.
// Checks what the 0.3 modules load at runtime. The built JS has no type-only
// imports left, so types may still come from anywhere.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

const packageRoot = resolve(import.meta.dir, "..");
const newDirs = ["define", "fields", "features", "submission", "validation"];

// Matched against paths inside dist/esm or dist/cjs.
const store = /^(mini\/)?store(\.js$|\/)/;
const internalForbids = [store, /^features(\.js$|\/)/];
const newForbids = [store, /^plugins?(\.js$|\/)/, /^(mini\/)?index\.js$/];

const transpiler = new Bun.Transpiler({ loader: "js" });

const scan = (root, dir) =>
  existsSync(join(root, dir)) ? [...new Bun.Glob("**/*.js").scanSync(join(root, dir))].map((file) => join(root, dir, file)).toSorted() : [];

/**
 * Follows every import, export-from, dynamic import and require from each file
 * in `dir`, and returns the files it started from and the chains that break a rule.
 */
function check(root, dir, forbids) {
  const files = scan(root, dir);
  const name = (file) => relative(root, file).split(sep).join("/");
  const violations = [];
  for (const start of files) {
    const seen = new Set([start]);
    const visit = (file, chain) => {
      for (const { path } of transpiler.scanImports(readFileSync(file, "utf8"))) {
        const target = resolve(dirname(file), path);
        const local = path.startsWith(".") && target.startsWith(root + sep);
        const next = [...chain, local ? name(target) : path];
        // Core has no dependencies, so a package import is always wrong. That
        // covers frameworks, schema libraries and core's own public entries.
        if (!local || !existsSync(target) || forbids.some((rule) => rule.test(name(target)))) {
          violations.push(next.join(" -> "));
        } else if (!seen.has(target)) {
          seen.add(target);
          visit(target, next);
        }
      }
    };
    visit(start, [name(start)]);
  }
  return { files: files.map(name), violations };
}

for (const format of ["esm", "cjs"]) {
  const root = join(packageRoot, "dist", format);

  test(`${format} internal modules load neither a store nor a feature`, () => {
    const { files, violations } = check(root, "internal", internalForbids);
    expect(files).toContain("internal/identity.js");
    expect(violations).toEqual([]);
  });

  for (const dir of newDirs) {
    // The directories land over 0.3. Each is checked once its source exists.
    test.skipIf(!existsSync(join(packageRoot, "src", dir)))(`${format} ${dir} modules stay off 0.2 and outside packages`, () => {
      const { files, violations } = check(root, dir, newForbids);
      expect(files).not.toEqual([]);
      expect(violations).toEqual([]);
    });
  }
}

const temp = mkdtempSync(join(tmpdir(), "forms-boundaries-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

let builds = 0;
/** Writes a fake build with one entry, `<dir>/a.js`, and checks it. */
function checkFixture(dir, code, forbids) {
  const root = join(temp, String(builds++));
  const files = {
    [`${dir}/a.js`]: code,
    "helper.js": `export { x } from "./store/core.js";`,
    "path.js": "export const x = 1;",
  };
  for (const file of ["store.js", "store/core.js", "mini/store.js", "mini/index.js", "plugin.js", "plugins.js", "plugins/dirty.js", "features/history.js", "index.js"]) {
    files[file] = "export const x = 1;";
  }
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return check(root, dir, forbids);
}

test("allows a module that loads only shared helpers", () => {
  const code = `import { x } from "../path.js"; export const y = x;`;
  expect(checkFixture("internal", code, internalForbids)).toEqual({ files: ["internal/a.js"], violations: [] });
  expect(checkFixture("define", code, newForbids)).toEqual({ files: ["define/a.js"], violations: [] });
});

test.each([
  ["import", `import { x } from "../store/core.js"; x();`],
  ["side-effect import", `import "../store/core.js";`],
  ["export from", `export * from "../store/core.js";`],
  ["dynamic import", `export const load = () => import("../store/core.js");`],
  ["require", `const core = require("../store/core.js"); exports.x = core.x;`],
])("catches a store loaded by %s", (_, code) => {
  expect(checkFixture("internal", code, internalForbids).violations).toEqual(["internal/a.js -> store/core.js"]);
});

test("reports the chain to a store loaded through a helper", () => {
  const code = `import { x } from "../helper.js"; x();`;
  expect(checkFixture("internal", code, internalForbids).violations).toEqual(["internal/a.js -> helper.js -> store/core.js"]);
});

test.each(["store.js", "mini/store.js", "features/history.js", "missing.js"])("keeps internal off %s", (target) => {
  expect(checkFixture("internal", `import "../${target}";`, internalForbids).violations).toEqual([`internal/a.js -> ${target}`]);
});

test.each(newDirs)("keeps %s off 0.2 modules and packages", (dir) => {
  const local = ["store.js", "store/core.js", "mini/store.js", "mini/index.js", "plugin.js", "plugins.js", "plugins/dirty.js", "index.js"];
  const packages = ["react", "solid-js", "preact", "valibot", "zod", "@lunarhue/forms-react", "@lunarhue/forms-schema/zod", "@lunarhue/forms-core"];
  const code = [...local.map((file) => `../${file}`), ...packages].map((path) => `import "${path}";`).join("\n");
  const actual = checkFixture(dir, code, newForbids).violations;
  const expected = [...local, ...packages].map((path) => `${dir}/a.js -> ${path}`);
  expect(actual).toHaveLength(expected.length);
  expect(actual).toEqual(expect.arrayContaining(expected));
});
