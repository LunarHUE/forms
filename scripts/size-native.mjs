// Measures native forms. The uncontrolled search forms (plain, React and Solid)
// leave their values in the DOM and use no core. The state-backed form in
// fixtures/native/form.ts binds plain controls to the unexported 0.3 internals.
// Vite bundles each fixture, minified, with the built core ESM and with React
// and Solid external, and the table gives each bundle's brotli size. Each
// minified bundle then passes its checks in jsdom. From the repo root:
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
import solid from "@solidjs/vite-plugin";
import { build, version } from "vite";
import { checks, checkSearch } from "./fixtures/native/checks.ts";

const source = join(import.meta.dirname, "../packages/core/src");
const dist = join(import.meta.dirname, "../packages/core/dist/esm");
const fixtureFiles = join(import.meta.dirname, "fixtures") + sep;
const entry = join(import.meta.dirname, "native-consumer.js");

// The release target for a native form, in brotli bytes. Reported, not enforced.
const target = 1000;
const frameworks = /^(react|react-dom|solid-js|@solidjs\/web)(\/|$)/;

const stateModules = ["internal/equality.js", "internal/form-state.js", "internal/transaction.js"];
const run = ({ createNativeForm }) => {
  for (const check of Object.values(checks)) check(createNativeForm);
};

const fixtures = [
  {
    name: "Uncontrolled FormData",
    code: `
      import { submitData } from "./fixtures/native/submit.ts";
      export function bind(form, save) {
        const submit = (event) => submitData(event, save);
        form.addEventListener("submit", submit);
        return () => form.removeEventListener("submit", submit);
      }
    `,
    modules: [],
    page: {
      code: `
        import { bind } from "measured";
        export default (host, save) => {
          host.innerHTML = \`<form>
            <input name="q" type="search" required>
            <input name="in" type="checkbox" value="docs" checked><input name="in" type="checkbox" value="issues">
            <button name="action" value="search">Search</button>
          </form>\`;
          let unbind = bind(host.firstChild, save);
          return {
            update(next) {
              unbind();
              unbind = bind(host.firstChild, next);
            },
            dispose: () => unbind(),
          };
        };
      `,
    },
  },
  {
    name: "React search form",
    code: `export { Search } from "./fixtures/react/native-search.tsx";`,
    modules: [],
    imports: ["react/jsx-runtime"],
    page: {
      // React DOM is a dependency of the adapter, not of the scripts.
      from: "../packages/react",
      code: `
        import { createElement } from "react";
        import { flushSync } from "react-dom";
        import { createRoot } from "react-dom/client";
        import { Search } from "measured";
        export default (host, save) => {
          const root = createRoot(host);
          const update = (onSearch) => flushSync(() => root.render(createElement(Search, { onSearch })));
          update(save);
          return { update, dispose: () => flushSync(() => root.unmount()) };
        };
      `,
    },
  },
  {
    name: "Solid search form",
    code: `export { Search } from "./fixtures/solid/native-search.tsx";`,
    plugins: () => [solid()],
    modules: [],
    imports: ["@solidjs/web"],
    page: {
      from: "../packages/solid",
      code: `
        import { createComponent, render } from "@solidjs/web";
        import { createSignal, flush } from "solid-js";
        import { Search } from "measured";
        export default (host, save) => {
          const [current, setCurrent] = createSignal({ save });
          const dispose = render(() => createComponent(Search, { get onSearch() { return current().save; } }), host);
          flush();
          return {
            update(next) {
              setCurrent({ save: next });
              flush();
            },
            dispose,
          };
        };
      `,
    },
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
    modules: [...stateModules, "internal/field-handle.js", "internal/memo.js", "internal/write.js"],
    check: run,
  },
];

const comparePaths = (a, b) => a.localeCompare(b);
const rows = await Promise.all(fixtures.map(async ({ name, code, plugins, modules, imports = [], page, check }) => {
  const bundle = await bundleOf(code, { plugins: plugins?.() });
  // The whole list, so handles, an engine, a feature or a 0.2 store can't slip in.
  assert.deepEqual(bundle.modules, modules.toSorted(comparePaths), `${name}: retained modules`);
  // What stays external, so the table can't hide a framework it doesn't name.
  assert.deepEqual(bundle.imports, imports, `${name}: external imports`);
  // `equalValues` shares its module with helpers the state always needs, so
  // look for its Date comparison.
  assert.ok(!bundle.code.includes(".getTime("), `${name}: equalValues`);
  if (page) checkSearch(await scriptOf(bundle.code, page));
  else check(await import(`data:text/javascript;base64,${Buffer.from(bundle.code).toString("base64")}`));
  return { name, modules, imports, minified: Buffer.byteLength(bundle.code), brotli: brotliCompressSync(bundle.code).length };
}));

// Loading the modules does nothing. `moduleSideEffects` makes Vite look at the
// code instead of trusting `sideEffects` in package.json.
const unused = await bundleOf(`import "./fixtures/native/form.ts";`, { treeshake: { moduleSideEffects: true } });
assert.equal(unused.code.trim(), "", "an unused import leaves no code");

const state = rows.find(({ name }) => name === "State, Object.is");
const bytes = (size) => `${size.toLocaleString("en-US")} B`;
console.log(`Native 0.3 sizes from built core, Vite ${version}. React and Solid are external.

| Fixture | Minified | Brotli | Of the 1 KB target | Over the state |
| --- | ---: | ---: | ---: | ---: |
${rows.map(({ name, modules, minified, brotli }) =>
  `| ${name} | ${bytes(minified)} | ${bytes(brotli)} | ${(brotli / target * 100).toFixed(1)}% | ${modules.length === 0 || brotli === state.brotli ? "" : bytes(brotli - state.brotli)} |`).join("\n")}

Retained modules
${rows.map(({ name, modules, imports }) =>
  `- ${name}: ${modules.join(", ") || "none"}${imports.length > 0 ? `. External: ${imports.join(", ")}` : ""}`).join("\n")}

1 KB is 1,000 B. The uncontrolled forms share one submit function and hold no
state, handles or engine. The first is only the DOM binding, without its markup.
The React and Solid forms are whole components, markup included.
The state-backed variants add synchronization with core.

State-backed controls: text inputs, textareas, checkboxes and single selects, input entered
before the form was made, dirty, touched, errors as aria-invalid, reset,
transactions, dispose, the browser's own validation and a submit callback.
Not included: definitions and mount, the submission engine and its status,
radio groups, number, file and multiple controls, nested paths, arrays, error
messages, schemas, features and frameworks. So this is not comparable with the
headless form in size-headless.mjs, which has an engine but no DOM code.`);

async function bundleOf(code, { plugins = [], treeshake } = {}) {
  const { output } = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [...plugins, {
      name: "native-consumer",
      enforce: "pre",
      resolveId(id, importer) {
        if (id === entry) return entry;
        // The fixture imports core's source for its types. Measure the build.
        const file = importer && join(importer, "..", id);
        return file?.startsWith(source + sep) ? join(dist, relative(source, file)) : null;
      },
      load: (id) => (id === entry ? code : null),
    }],
    build: {
      write: false,
      minify: true,
      modulePreload: false,
      rolldownOptions: { input: entry, external: (id) => frameworks.test(id), preserveEntrySignatures: "strict", ...(treeshake && { treeshake }) },
    },
  });
  assert.equal(output.length, 1, "one chunk");
  const modules = Object.entries(output[0].modules)
    .filter(([id, { renderedLength }]) => id !== entry && !id.startsWith(fixtureFiles) && renderedLength > 0)
    .map(([id]) => relative(dist, id).split(sep).join("/"));
  return { code: output[0].code, modules: modules.toSorted(comparePaths), imports: output[0].imports };
}

/**
 * Wraps a measured bundle, as it is, in a script for `checkSearch` that sets
 * `mountSearch`. The framework and the code that mounts the form come in here,
 * after measuring, so neither counts.
 */
async function scriptOf(measured, { from = ".", code }) {
  const root = join(import.meta.dirname, from);
  const files = { [join(root, "native-page.js")]: code, [join(root, "native-measured.js")]: measured };
  const [page, bundle] = Object.keys(files);
  const { output } = await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [{
      name: "native-page",
      enforce: "pre",
      resolveId: (id) => (id === "measured" ? bundle : id === page ? id : null),
      load: (id) => files[id] ?? null,
    }],
    build: {
      write: false,
      minify: false,
      modulePreload: false,
      rolldownOptions: { input: page, preserveEntrySignatures: "strict", output: { format: "iife", name: "mountSearch" } },
    },
  });
  assert.equal(output.length, 1, "one script");
  return output[0].code;
}
