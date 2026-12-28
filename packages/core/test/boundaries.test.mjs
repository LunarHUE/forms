// Run after build with `bun test ./packages/core/test/boundaries.test.mjs`.
// Checks what each module loads at runtime. The built JS has no type-only
// imports left, so types may still come from anywhere.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

const packageRoot = resolve(import.meta.dir, "..");
const dirs = ["define", "features", "fields", "internal", "submission", "validation"];

// Matched against paths inside dist/esm or dist/cjs.
const entry = /^index\.js$/;
const forbids = (dir) => (dir === "internal" ? [entry, /^features\//] : [entry]);

const transpiler = new Bun.Transpiler({ loader: "js" });

/**
 * Follows every import, export-from, dynamic import and require from each file
 * that `pattern` matches in `root`, and returns those files and the chains that
 * break a rule.
 */
function check(root, pattern, rules) {
  const files = [...new Bun.Glob(pattern).scanSync(root)].map((file) => join(root, file)).toSorted((a, b) => a.localeCompare(b));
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
        // covers frameworks, schema libraries and core's own entry.
        if (!local || !existsSync(target) || rules.some((rule) => rule.test(name(target)))) {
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

test("the package has no dependencies, and schema libraries only as optional peers", () => {
  const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
  expect(Object.keys(manifest.exports)).toEqual([".", "./adapter", "./native", "./valibot", "./zod", "./package.json"]);
  expect(manifest).not.toHaveProperty("dependencies");
  expect(Object.keys(manifest.peerDependencies)).toEqual(["valibot", "zod"]);
  expect(manifest.peerDependenciesMeta).toEqual({ valibot: { optional: true }, zod: { optional: true } });
});

for (const format of ["esm", "cjs"]) {
  const root = join(packageRoot, "dist", format);

  test(`${format} has only the folders checked here`, () => {
    const built = readdirSync(root, { withFileTypes: true }).filter((item) => item.isDirectory());
    expect(built.map((item) => item.name).toSorted()).toEqual(dirs);
  });

  test(`${format} entry loads no package`, () => {
    expect(check(root, "index.js", [])).toEqual({ files: ["index.js"], violations: [] });
  });

  // The schema entries read a schema's own members, so only their types come from the library.
  test.each(["adapter.js", "native.js", "valibot.js", "zod.js"])(`${format} %s loads neither the root entry nor a package`, (file) => {
    expect(check(root, file, [entry])).toEqual({ files: [file], violations: [] });
  });

  test.each(dirs)(`${format} %s modules load neither the entry nor a package`, (dir) => {
    const { files, violations } = check(root, `${dir}/**/*.js`, forbids(dir));
    expect(files).not.toEqual([]);
    expect(violations).toEqual([]);
  });
}

const temp = mkdtempSync(join(tmpdir(), "forms-boundaries-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

let builds = 0;
/** Writes a fake build with one module, `<dir>/a.js`, and checks it. */
function checkFixture(dir, code) {
  const root = join(temp, String(builds++));
  const files = {
    [`${dir}/a.js`]: code,
    "helper.js": `export { x } from "./index.js";`,
    "path.js": "export const x = 1;",
    "features/history.js": "export const x = 1;",
    "index.js": "export const x = 1;",
  };
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return check(root, `${dir}/a.js`, forbids(dir));
}

test.each(dirs)("allows a %s module that loads only a shared helper", (dir) => {
  expect(checkFixture(dir, `import { x } from "../path.js"; export const y = x;`)).toEqual({ files: [`${dir}/a.js`], violations: [] });
});

test.each([
  ["import", `import { x } from "../index.js"; x();`],
  ["side-effect import", `import "../index.js";`],
  ["export from", `export * from "../index.js";`],
  ["dynamic import", `export const load = () => import("../index.js");`],
  ["require", `const core = require("../index.js"); exports.x = core.x;`],
])("catches the entry loaded by %s", (_, code) => {
  expect(checkFixture("define", code).violations).toEqual(["define/a.js -> index.js"]);
});

test("reports the chain to the entry loaded through a helper", () => {
  expect(checkFixture("define", `import { x } from "../helper.js"; x();`).violations).toEqual(["define/a.js -> helper.js -> index.js"]);
});

test("keeps internal off features, which define may load", () => {
  const code = `import "../features/history.js";`;
  expect(checkFixture("internal", code).violations).toEqual(["internal/a.js -> features/history.js"]);
  expect(checkFixture("define", code).violations).toEqual([]);
});

test.each(dirs)("keeps %s off packages and missing files", (dir) => {
  const packages = ["react", "solid-js", "preact", "valibot", "zod", "@lunarhue/forms-react", "schema-adapter/zod", "@lunarhue/forms-core"];
  const paths = ["../missing.js", ...packages];
  const actual = checkFixture(dir, paths.map((path) => `import "${path}";`).join("\n")).violations;
  const expected = ["missing.js", ...packages].map((path) => `${dir}/a.js -> ${path}`);
  expect(actual).toHaveLength(expected.length);
  expect(actual).toEqual(expect.arrayContaining(expected));
});
