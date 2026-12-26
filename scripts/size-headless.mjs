// Measures the unexported 0.3 internals: the form state alone, then a whole
// form without a framework. Vite bundles the built ESM, minified, and the
// table gives each bundle's brotli size. Each minified bundle is then run, so
// a size never counts code that lost an operation. From the repo root:
//
//   bun run build && bun scripts/size-headless.mjs
//
// There are no size limits here. The script fails when a bundle misbehaves or
// holds other modules than its fixture lists.
import assert from "node:assert/strict";
import { join, relative, sep } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { build, version } from "vite";

const dist = join(import.meta.dirname, "../packages/core/dist/esm");
const entry = join(import.meta.dirname, "headless-consumer.js");

const stateModules = ["internal/equality.js", "internal/form-state.js", "internal/transaction.js"];

const formModules = ["define/definition.js", "define/headless.js", "define/mount.js", "features/plan.js", ...stateModules, "internal/field-handle.js", "submission/engine.js"];

const fixtures = [
  {
    name: "State, Object.is",
    source: `
      import { createFormState } from "../packages/core/dist/esm/internal/form-state.js";
      export const create = (values) => createFormState(values, Object.is);
    `,
    modules: stateModules,
    deepEquality: false,
    check: ({ create }) => checkState(create({ name: "", tags: ["a"] }), true),
  },
  {
    name: "State, equalValues",
    source: `
      import { equalValues } from "../packages/core/dist/esm/internal/equality.js";
      import { createFormState } from "../packages/core/dist/esm/internal/form-state.js";
      export const create = (values) => createFormState(values, equalValues);
    `,
    modules: stateModules,
    deepEquality: true,
    check: ({ create }) => checkState(create({ name: "", tags: ["a"] }), undefined),
  },
  {
    name: "Headless form",
    source: `
      import { defineForm } from "../packages/core/dist/esm/define/definition.js";
      import { mountForm } from "../packages/core/dist/esm/define/headless.js";
      import { createSubmissionEngine } from "../packages/core/dist/esm/submission/engine.js";
      export const define = (config) => {
        const definition = defineForm(config);
        return (...props) => mountForm({ definition, engine: createSubmissionEngine }, ...props);
      };
    `,
    modules: formModules,
    deepEquality: true,
    check: checkHeadless,
  },
  {
    name: "Headless form, one sync rule",
    source: `
      import { defineForm } from "../packages/core/dist/esm/define/definition.js";
      import { mountForm } from "../packages/core/dist/esm/define/headless.js";
      import { field, validate } from "../packages/core/dist/esm/fields/field.js";
      import { createSubmissionEngine } from "../packages/core/dist/esm/submission/engine.js";
      import { validateFields } from "../packages/core/dist/esm/validation/run.js";
      const fields = { name: field("", validate((value) => (value ? undefined : { message: "Required" }))) };
      export const define = (config) => {
        const definition = defineForm(config);
        return (...props) => mountForm({ definition, engine: createSubmissionEngine, validate: (form) => validateFields(form, fields) }, ...props);
      };
    `,
    modules: [...formModules, "fields/field.js", "internal/issues.js", "validation/check.js", "validation/run.js"],
    deepEquality: true,
    check: checkRule,
  },
  {
    name: "Headless form, submit arguments and placed errors",
    over: "Headless form",
    source: `
      import { defineForm } from "../packages/core/dist/esm/define/definition.js";
      import { mountForm } from "../packages/core/dist/esm/define/headless.js";
      import { withSubmission } from "../packages/core/dist/esm/define/with-submission.js";
      import { createSubmissionEngine } from "../packages/core/dist/esm/submission/engine.js";
      const step = withSubmission();
      export const define = (config) => {
        const definition = step(defineForm)(config);
        return (...props) => mountForm({ definition, engine: createSubmissionEngine }, ...props);
      };
    `,
    modules: [...formModules, "define/extension.js", "define/with-submission.js", "submission/arguments.js", "submission/place.js"],
    deepEquality: true,
    check: checkSubmission,
  },
];

const rows = [];
for (const { name, over, source, modules, deepEquality, check } of fixtures) {
  const bundle = await bundleOf(source);
  // The whole list, so a feature, a 0.2 store or another engine can't slip in.
  assert.deepEqual(bundle.modules, modules.toSorted(), `${name}: retained modules`);
  // `equalValues` shares its module with helpers the state always needs, so
  // look for its Date comparison.
  assert.equal(bundle.code.includes(".getTime("), deepEquality, `${name}: equalValues`);
  // `addFeature` shares its module with the plan. Nothing here adds a feature.
  assert.ok(!bundle.code.includes("is already in this form"), `${name}: addFeature`);
  // Base64, because Bun 1.4.2 doesn't run a long percent-encoded data URL.
  await check(await import(`data:text/javascript;base64,${Buffer.from(bundle.code).toString("base64")}`));
  const brotli = brotliCompressSync(bundle.code).length;
  // What it adds to the fixture it builds on, or to the one before it.
  const base = over ? rows.find((row) => row.name === over) : rows.at(-1);
  rows.push({ name, modules, minified: Buffer.byteLength(bundle.code), brotli, added: base && brotli - base.brotli });
}

const bytes = (size) => `${size.toLocaleString("en-US")} B`;
console.log(`Headless 0.3 sizes from built core, Vite ${version}. Nothing is external.

| Fixture | Minified | Brotli | Added brotli |
| --- | ---: | ---: | ---: |
${rows.map(({ name, minified, brotli, added }) =>
  `| ${name} | ${bytes(minified)} | ${bytes(brotli)} | ${added === undefined ? "" : bytes(added)} |`).join("\n")}

Retained modules
${rows.map(({ name, modules }) => `- ${name}: ${modules.join(", ")}`).join("\n")}

Included: top-level fields, dirty, touched, errors, reset, transactions and
whole-state subscriptions. The headless form adds definitions with props,
lazy field handles, field subscriptions, submission and disposal. One fixture
adds a field declaration whose check blocks an invalid submit. The last one adds
withSubmission to the headless form.
Not included: nested paths, arrays, async or blur validation, schemas, any feature and any framework or DOM code. These sizes are
not comparable with a complete 0.2 form or a native one.`);

async function bundleOf(source) {
  const { output } = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [{
      name: "headless-consumer",
      resolveId: (id) => (id === entry ? entry : null),
      load: (id) => (id === entry ? source : null),
    }],
    build: {
      write: false,
      minify: true,
      modulePreload: false,
      rolldownOptions: { input: entry, preserveEntrySignatures: "strict" },
    },
  });
  assert.equal(output.length, 1, "one chunk");
  const modules = Object.entries(output[0].modules)
    .filter(([id, { renderedLength }]) => id !== entry && renderedLength > 0)
    .map(([id]) => relative(dist, id).split(sep).join("/"));
  return { code: output[0].code, modules: modules.toSorted() };
}

/** Uses every operation of a state made from `{ name: "", tags: ["a"] }`. `copyDirty` is the flag an equal copy of `tags` gets. */
function checkState(state, copyDirty) {
  const initial = state.get();
  const seen = [];
  const stop = state.subscribe(({ values }) => seen.push(values.name));

  state.setErrors("name", ["Required"]);
  assert.deepEqual(state.get().errors, { name: ["Required"] });
  state.setValue("name", "Ada", { edited: false });
  assert.deepEqual(state.get().errors, { name: ["Required"] });
  state.setValue("name", "Grace");
  assert.deepEqual(state.get().errors, {});
  assert.deepEqual(state.get().dirty, { name: true });
  state.setTouched("name");
  assert.deepEqual(state.get().touched, { name: true });
  state.setTouched("name", false);
  assert.deepEqual(state.get().touched, {});
  assert.deepEqual(seen, ["", "Ada", "Grace", "Grace", "Grace"]);

  state.setValue("tags", ["a"]);
  assert.equal(state.get().dirty.tags, copyDirty);

  const before = state.get();
  assert.throws(() => state.run(() => {
    state.setValue("name", "lost");
    throw new Error("stop");
  }), /stop/);
  assert.equal(state.get(), before);

  state.reset({ values: { name: "Lin", tags: [] } });
  assert.deepEqual(state.get().dirty, {});
  state.setValue("name", "edited");
  state.reset();
  assert.equal(state.get().values.name, "Lin");
  state.reset({ to: "initial" });
  assert.deepEqual(state.get(), initial);

  stop();
  const calls = seen.length;
  state.setValue("name", "unheard");
  assert.equal(seen.length, calls);
}

function upperName({ name }) {
  return name.toUpperCase();
}

async function checkHeadless({ define }) {
  const saves = [];
  let respond = upperName;
  const mountForm = define(({ name }) => ({
    defaultValues: { name, tags: ["a"] },
    onSubmit: (values, { input, props }) => {
      saves.push({ values, input, props });
      return respond(values);
    },
  }));

  const { form: sample } = mountForm({ name: "" });
  checkState({
    ...sample,
    setValue: (key, value, options) => sample.field(key).setValue(value, options),
    setErrors: (key, errors) => sample.field(key).setErrors(errors),
    setTouched: (key, touched) => sample.field(key).setTouched(touched),
  }, undefined);

  const props = { name: "Ada" };
  const { form, dispose } = mountForm(props);
  const other = mountForm({ name: "Lin" }).form;
  const statuses = [];
  form.status.subscribe(({ status }) => statuses.push(status));

  const changes = [];
  const name = form.field("name");
  const stop = name.subscribe(() => changes.push(name.get().value));
  name.setValue("Grace");
  const values = form.get().values;
  assert.deepEqual(await form.submit(), { status: "succeeded", intent: undefined, result: "GRACE" });
  assert.deepEqual(saves, [{ values, input: values, props }]);
  assert.equal(form.status.get().status, "succeeded");
  assert.equal(other.get().values.name, "Lin");
  assert.equal(other.status.get().status, "idle");

  respond = () => { throw new Error("offline"); };
  assert.equal((await form.submit()).status, "failed");

  // A reset cancels the pending save, and its late result changes nothing.
  const pending = Promise.withResolvers();
  respond = () => pending.promise;
  const attempt = form.submit();
  assert.equal(form.submit(), attempt);
  await Promise.resolve();
  assert.equal(saves.length, 3, "reset while the handler is awaiting its result");
  form.reset();
  // Resolve before awaiting, so a reset that doesn't cancel fails instead of hanging.
  pending.resolve("late");
  assert.equal((await attempt).status, "cancelled");
  await new Promise((done) => { setTimeout(done); });
  assert.equal(form.status.get().status, "idle");
  assert.equal(form.get().values.name, "Ada");
  assert.deepEqual(form.get().dirty, {});
  assert.deepEqual(statuses, [
    "submitting", "succeeded", "submitting", "failed", "submitting", "idle",
  ]);

  stop();
  assert.deepEqual(changes, ["Grace", "Ada"]);
  dispose();
  assert.equal((await form.submit()).status, "cancelled");
}

async function checkRule({ define }) {
  await checkHeadless({ define });

  const saves = [];
  const { form } = define({ defaultValues: { name: "" }, onSubmit: ({ name }) => saves.push(name) })();
  const name = form.field("name");
  assert.deepEqual(await form.submit(), { status: "invalid", reason: "validation", intent: undefined });
  assert.deepEqual(name.get().errors, [{ message: "Required" }]);
  assert.deepEqual(saves, []);
  name.setValue("Ada");
  assert.equal((await form.submit()).status, "succeeded");
  assert.deepEqual(name.get().errors, []);
  assert.deepEqual(saves, ["Ada"]);
}

async function checkSubmission({ define }) {
  const seen = [];
  const mountForm = define(({ action }) => ({
    defaultValues: { name: "Ada" },
    submitDefaults: { action, notify: false },
    onSubmit: (_values, { intent, reject }) => {
      seen.push(intent, reject({ name: { message: "Taken" }, slug: { message: "Taken" } }));
    },
  }));
  const { form } = mountForm({ action: "draft" });
  const intent = { action: "draft", notify: true };
  assert.deepEqual(await form.submit({ notify: true }), { status: "rejected", intent });
  assert.deepEqual(seen, [intent, {
    applied: ["name"],
    unapplied: [{ name: "slug", reason: "unknown", errors: [{ message: "Taken" }] }],
  }]);
  assert.deepEqual(form.field("name").get().errors, [{ message: "Taken" }]);
}
