// Measures a native form on the unexported 0.3 internals: plain HTML controls,
// no framework. Vite bundles fixtures/native/form.ts with the built core ESM,
// minified, and the table gives each bundle's brotli size. Each minified bundle
// then passes the same checks as the source, in jsdom. From the repo root:
//
//   bun run build && node scripts/size-native.mjs
//
// Bun 1.4.2 can't run it, because jsdom needs a newer undici than Bun's own.
//
// There are no size limits here. The script fails when a bundle misbehaves or
// holds other modules than its fixture lists.
import assert from "node:assert/strict";
import { join, relative, sep } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { build, version } from "vite";
import { checks, checkUncontrolled } from "./fixtures/native/checks.ts";

const source = join(import.meta.dirname, "../packages/core/src");
const dist = join(import.meta.dirname, "../packages/core/dist/esm");
const native = join(import.meta.dirname, "fixtures/native/form.ts");
const entry = join(import.meta.dirname, "native-consumer.js");

const stateModules = ["internal/equality.js", "internal/form-state.js", "internal/transaction.js"];
const run = ({ createNativeForm }) => {
  for (const check of Object.values(checks)) check(createNativeForm);
};

const fixtures = [
  {
    name: "Uncontrolled FormData",
    code: `
      export function bind(form, save) {
        const submit = event => {
          event.preventDefault();
          save(new form.ownerDocument.defaultView.FormData(form, event.submitter));
        };
        form.addEventListener("submit", submit);
        return () => form.removeEventListener("submit", submit);
      }
    `,
    modules: [],
    check: ({ bind }) => checkUncontrolled(bind),
  },
  {
    // The same source as in size-headless.mjs, so the two tables share a row.
    name: "State, Object.is",
    code: `
      import { createFormState } from "../packages/core/dist/esm/internal/form-state.js";
      export const create = (values) => createFormState(values, Object.is);
    `,
    modules: stateModules,
    check: ({ create }) => {
      const state = create({ name: "" });
      state.setValue("name", "Ada");
      assert.deepEqual(state.get().dirty, { name: true });
    },
  },
  {
    name: "State-backed form",
    code: `export { createNativeForm } from "./fixtures/native/form.ts";`,
    modules: stateModules,
    check: run,
  },
  {
    // The same form and checks, with programmatic writes through handles.
    name: "State-backed form + field handles",
    code: `
      import { createFieldHandles } from "../packages/core/dist/esm/internal/field-handle.js";
      import { createNativeForm as create } from "./fixtures/native/form.ts";
      export const createNativeForm = (element, options) => {
        const form = create(element, options);
        const field = createFieldHandles(form);
        return {
          ...form,
          field,
          setValue: (key, value, writeOptions) => field(key).setValue(value, writeOptions),
          setErrors: (key, errors) => field(key).setErrors(errors),
        };
      };
    `,
    modules: [...stateModules, "internal/field-handle.js"],
    check: run,
  },
];

const comparePaths = (a, b) => a.localeCompare(b);
const rows = await Promise.all(fixtures.map(async ({ name, code, modules, check }) => {
  const bundle = await bundleOf(code);
  // The whole list, so handles, an engine, a feature or a 0.2 store can't slip in.
  assert.deepEqual(bundle.modules, modules.toSorted(comparePaths), `${name}: retained modules`);
  // `equalValues` shares its module with helpers the state always needs, so
  // look for its Date comparison.
  assert.ok(!bundle.code.includes(".getTime("), `${name}: equalValues`);
  check(await import(`data:text/javascript;base64,${Buffer.from(bundle.code).toString("base64")}`));
  return { name, modules, minified: Buffer.byteLength(bundle.code), brotli: brotliCompressSync(bundle.code).length };
}));

// Loading the modules does nothing. `moduleSideEffects` makes Vite look at the
// code instead of trusting `sideEffects` in package.json.
const unused = await bundleOf(`import "./fixtures/native/form.ts";`, { moduleSideEffects: true });
assert.equal(unused.code.trim(), "", "an unused import leaves no code");

const [, state] = rows;
const bytes = (size) => `${size.toLocaleString("en-US")} B`;
console.log(`Native 0.3 sizes from built core, Vite ${version}. Nothing is external.

| Fixture | Minified | Brotli | Over the state |
| --- | ---: | ---: | ---: |
${rows.map(({ name, modules, minified, brotli }) =>
  `| ${name} | ${bytes(minified)} | ${bytes(brotli)} | ${modules.length === 0 || brotli === state.brotli ? "" : bytes(brotli - state.brotli)} |`).join("\n")}

Retained modules
${rows.map(({ name, modules }) => `- ${name}: ${modules.join(", ") || "none"}`).join("\n")}

The uncontrolled fixture measures only the DOM binding. It excludes framework adapters.
The state-backed variants add synchronization with core.

State-backed controls: text inputs, textareas, checkboxes and single selects, input entered
before the form was made, dirty, touched, errors as aria-invalid, reset,
transactions, dispose, the browser's own validation and a submit callback.
Not included: definitions and mount, the submission engine and its status,
radio groups, number, file and multiple controls, nested paths, arrays, error
messages, schemas, features and frameworks. So this is not comparable with the
headless form in size-headless.mjs, which has an engine but no DOM code.`);

async function bundleOf(code, treeshake) {
  const { output } = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [{
      name: "native-consumer",
      enforce: "pre",
      resolveId(id, importer) {
        if (id === entry) return entry;
        // The fixture imports core's source for its types. Measure the build.
        const target = importer && join(importer, "..", id);
        return target?.startsWith(source + sep) ? join(dist, relative(source, target)) : null;
      },
      load: (id) => (id === entry ? code : null),
    }],
    build: {
      write: false,
      minify: true,
      modulePreload: false,
      rolldownOptions: { input: entry, preserveEntrySignatures: "strict", ...(treeshake && { treeshake }) },
    },
  });
  assert.equal(output.length, 1, "one chunk");
  const modules = Object.entries(output[0].modules)
    .filter(([id, { renderedLength }]) => id !== entry && id !== native && renderedLength > 0)
    .map(([id]) => relative(dist, id).split(sep).join("/"));
  return { code: output[0].code, modules: modules.toSorted(comparePaths) };
}
