// Measures the unexported form state alone, then whole forms made from the
// public entry without a framework. Vite bundles the built ESM, minified, and
// the table gives each bundle's brotli size. Each minified bundle is then run,
// so a size never counts code that lost an operation. From the repo root:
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

const formModules = [
  ...stateModules,
  "define/definition.js",
  "define/headless.js",
  "define/mount.js",
  "define/with-engine.js",
  "internal/field-handle.js",
  "internal/memo.js",
  "internal/write.js",
  "submission/engine.js",
];
/** `define` itself, which picks the default engine. */
const defaultForm = [...formModules, "define/define.js"];

const checkedModules = [
  "define/extension.js",
  "define/pipe.js",
  "define/with-fields.js",
  "define/with-output.js",
  "define/with-validation.js",
  "fields/field.js",
  "fields/fieldset.js",
  "fields/keyed-rows.js", // Finds the row of an issue, also for a form without rows.
  "fields/schema.js",
  "internal/find-row.js",
  "internal/issues.js",
  "validation/check.js",
  "validation/fieldset-issues.js",
  "validation/fieldset.js",
  "validation/follow-rows.js",
];

const rowModules = ["define/with-rows.js", "fields/each.js", "fields/rows.js"];

// What a definition with a submission step or a feature connects to.
const stepModules = ["internal/reset-hooks.js", "internal/save-hooks.js"];

const submissionModules = [...stepModules, "define/extension.js", "define/with-submission.js", "submission/arguments.js", "submission/place.js", "submission/rejected.js"];

const rowErrorModules = ["define/with-row-errors.js", "submission/place-rows.js"];

/** The fields of the forms with rows. */
const memberFields = `
  const required = validate((value) => (value ? undefined : { message: "Required" }));
  const fields = { name: field("", required), members: each({ id: field(0), email: field("", required) }, { keyOf: (row) => row.id }) };
`;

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
    source: `export { define } from "../packages/core/dist/esm/index.js";`,
    modules: defaultForm,
    deepEquality: true,
    check: checkHeadless,
  },
  {
    name: "Headless form, one sync rule",
    source: `
      import { define as base, field, pipe, validate, withFields, withValidation } from "../packages/core/dist/esm/index.js";
      const fields = { name: field("", validate((value) => (value ? undefined : { message: "Required" }))), tags: field([]) };
      const step = pipe(base, withFields, withValidation);
      export const define = (config) => step((props) => ({ fields, ...config(props) }));
    `,
    modules: [...defaultForm, ...checkedModules],
    deepEquality: true,
    check: checkRule,
  },
  {
    name: "Headless form, submit arguments and placed errors",
    over: "Headless form",
    source: `
      import { define as base, withSubmission } from "../packages/core/dist/esm/index.js";
      export const define = withSubmission()(base);
    `,
    modules: [...defaultForm, ...submissionModules],
    deepEquality: true,
    check: checkSubmission,
  },
  {
    name: "Form with rows",
    over: "Headless form, one sync rule",
    source: `
      import { define as base, each, field, pipe, validate, withFields, withRows, withValidation } from "../packages/core/dist/esm/index.js";
      ${memberFields}
      const step = pipe(base, withFields, withRows, withValidation);
      export const define = (config) => step((props) => ({ fields, ...config(props) }));
    `,
    modules: [...defaultForm, ...checkedModules, ...rowModules],
    deepEquality: true,
    check: checkRows,
  },
  {
    name: "Form with rows, submit arguments and placed errors",
    over: "Form with rows",
    source: `
      import { define as base, each, field, pipe, validate, withFields, withRows, withSubmission, withValidation } from "../packages/core/dist/esm/index.js";
      ${memberFields}
      const step = pipe(base, withFields, withRows, withValidation, withSubmission());
      export const define = (config) => step((props) => ({ fields, ...config(props) }));
    `,
    modules: [...defaultForm, ...checkedModules, ...rowModules, ...submissionModules],
    deepEquality: true,
    check: checkRowsSubmission,
  },
  {
    name: "Form with rows, the same with row errors",
    over: "Form with rows, submit arguments and placed errors",
    source: `
      import { define as base, each, field, pipe, validate, withFields, withRowErrors, withRows, withSubmission, withValidation } from "../packages/core/dist/esm/index.js";
      ${memberFields}
      const step = pipe(base, withFields, withRows, withValidation, withSubmission(), withRowErrors);
      export const define = (config) => step((props) => ({ fields, ...config(props) }));
    `,
    modules: [...defaultForm, ...checkedModules, ...rowModules, ...submissionModules, ...rowErrorModules],
    deepEquality: true,
    check: checkRowErrors,
  },
  {
    name: "Headless form, latest submit wins",
    over: "Headless form",
    source: `
      import { createSubmissionEngine, latestWins, withEngine } from "../packages/core/dist/esm/index.js";
      export const define = withEngine(latestWins(createSubmissionEngine));
    `,
    modules: [...formModules, "submission/latest-wins.js"],
    deepEquality: true,
    check: checkLatestWins,
  },
  {
    // Every step a large editor uses. Its rows need `withRebase` to merge a server copy row by row.
    name: "Machine editor",
    over: "Form with rows, the same with row errors",
    source: `
      import {
        createSubmissionEngine, each, field, fieldTiming, latestWins, pipe, schemaField, validate, withAutosave, withBaselineOnSubmit, withEngine,
        withFeatures, withFields, withHistory, withRebase, withRowErrors, withRows, withSubmission, withTimedValidation,
      } from "../packages/core/dist/esm/index.js";
      const gigabytes = { "~standard": { version: 1, vendor: "machine-editor", validate: (value) => (Number(value) > 0 ? { value: Number(value) } : { issues: [{ message: "Enter a size" }] }) } };
      const required = validate((value) => (value.trim() ? undefined : { message: "Required" }));
      const fields = {
        name: field("", required),
        network: { hostname: field("", required), address: field("") },
        disks: each({ id: field(""), label: field("", required), size: schemaField(gigabytes, "") }, { keyOf: ({ id }) => id }),
      };
      const define = pipe(withEngine(latestWins(createSubmissionEngine)), withFields, withRows, withTimedValidation(fieldTiming()), withSubmission(), withRowErrors);
      export const definition = withFeatures(
        define(({ machine }) => ({
          fields,
          defaultValues: machine,
          onSubmit: async (values, { props, intent, reject, signal }) => {
            const errors = await props.save(values, { ...intent, signal });
            if (errors) reject(errors);
          },
        })),
        withHistory(),
        withRebase(),
        withBaselineOnSubmit(),
        withAutosave({ wait: 0, args: { auto: true } }),
      );
    `,
    modules: [
      ...formModules,
      ...checkedModules,
      ...rowModules,
      ...submissionModules,
      ...rowErrorModules,
      "define/feature-steps.js",
      "define/field-timing.js",
      "define/plan-steps.js",
      "define/with-autosave.js",
      "define/with-baseline-on-submit.js",
      "define/with-feature.js",
      "features/autosave.js",
      "features/baseline-on-submit.js",
      "features/connection.js",
      "features/feature.js",
      "features/history.js",
      "features/journal.js",
      "features/plan.js",
      "features/rebase-plan.js",
      "features/rebase.js",
      "fields/baseline-rows.js",
      "internal/restore-origin.js",
      "submission/autosave-engine.js",
      "submission/latest-wins.js",
      "submission/quiet-saves.js",
      "submission/watch.js",
      "validation/dependencies.js",
      "validation/fieldset-timing.js",
      "validation/timing.js",
    ],
    features: true,
    deepEquality: true,
    check: checkMachineEditor,
  },
];

const rows = [];
for (const { name, over, source, modules, features = false, deepEquality, check } of fixtures) {
  const bundle = await bundleOf(source);
  // The whole list, so a feature, a 0.2 store or another engine can't slip in.
  assert.deepEqual(bundle.modules, [...new Set(modules)].toSorted(), `${name}: retained modules`);
  // `equalValues` shares its module with helpers the state always needs, so
  // look for its Date comparison.
  assert.equal(bundle.code.includes(".getTime("), deepEquality, `${name}: equalValues`);
  // `addFeature` shares its module with the plan. Only the machine editor adds features.
  assert.equal(bundle.code.includes("is already in this form"), features, `${name}: addFeature`);
  // Base64, because Bun 1.4.2 doesn't run a long percent-encoded data URL.
  await check(await import(`data:text/javascript;base64,${Buffer.from(bundle.code).toString("base64")}`));
  const brotli = brotliCompressSync(bundle.code).length;
  // What it adds to the fixture it builds on, or to the one before it.
  const base = over ? rows.find((row) => row.name === over) : rows.at(-1);
  rows.push({ name, modules: bundle.modules, minified: Buffer.byteLength(bundle.code), brotli, added: base && brotli - base.brotli });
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
adds a field declaration whose check blocks an invalid submit, another adds
withSubmission and another latestWins. The forms with rows add withRows, and
their checks run on submit. They add withSubmission, then withRowErrors. The
machine editor also has timed checks, a schema field written by hand,
latestWins, withHistory, withRebase, withBaselineOnSubmit and withAutosave.
Not included: withPersist, withStore, a schema library and any framework or
DOM code. These sizes are not comparable with a complete 0.2 form or a native
one.`);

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

/** Mounts a definition as the adapters do. */
function mount(definition, ...props) {
  return definition["~mount"](...props);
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
  const definition = define(({ name }) => ({
    defaultValues: { name, tags: ["a"] },
    onSubmit: (values, { input, props }) => {
      saves.push({ values, input, props });
      return respond(values);
    },
  }));

  const { form: sample } = mount(definition, { name: "" });
  checkState({
    ...sample,
    setValue: (key, value, options) => sample.field(key).setValue(value, options),
    setErrors: (key, errors) => sample.field(key).setErrors(errors),
    setTouched: (key, touched) => sample.field(key).setTouched(touched),
  }, undefined);

  const props = { name: "Ada" };
  const { form, dispose } = mount(definition, props);
  const other = mount(definition, { name: "Lin" }).form;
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
  const { form } = mount(define(() => ({ defaultValues: { name: "" }, onSubmit: ({ name }) => saves.push(name) })));
  const name = form.field("name");
  assert.deepEqual(await form.submit(), { status: "invalid", reason: "validation", intent: undefined });
  assert.deepEqual(name.get().errors, [{ message: "Required", path: ["name"] }]);
  assert.deepEqual(saves, []);
  name.setValue("Ada");
  assert.equal((await form.submit()).status, "succeeded");
  assert.deepEqual(name.get().errors, []);
  assert.deepEqual(saves, ["Ada"]);
}

async function checkSubmission({ define }) {
  const seen = [];
  const definition = define(({ action }) => ({
    defaultValues: { name: "Ada" },
    submitDefaults: { action, notify: false },
    onSubmit: (_values, { intent, reject }) => {
      seen.push(intent, reject({ name: { message: "Taken" }, slug: { message: "Taken" } }));
    },
  }));
  const { form } = mount(definition, { action: "draft" });
  const intent = { action: "draft", notify: true };
  assert.deepEqual(await form.submit({ notify: true }), { status: "rejected", intent });
  assert.deepEqual(seen, [intent, {
    applied: ["name"],
    unapplied: [{ name: "slug", reason: "unknown", errors: [{ message: "Taken" }] }],
  }]);
  assert.deepEqual(form.field("name").get().errors, [{ message: "Taken" }]);
}

function twoMembers() {
  return [{ id: 1, email: "a@b.c" }, { id: 2, email: "d@e.f" }];
}

async function checkRows({ define }) {
  const members = twoMembers();
  const saves = [];
  const { form } = mount(define(({ name }) => ({ defaultValues: { name, members }, onSubmit: (values) => { saves.push(values); } })), { name: "" });
  assert.equal((await form.submit()).status, "invalid");
  assert.deepEqual(form.get().errors, { name: [{ message: "Required", path: ["name"] }] });
  form.field("name").setValue("Ada");
  assert.equal((await form.submit()).status, "succeeded");
  assert.deepEqual(saves, [{ name: "Ada", members }]);

  // A row keeps its identity and its error when it moves.
  const memberRows = form.rows("members");
  const [first, second] = memberRows.get().rows;
  memberRows.field(second, "email").setValue("");
  assert.equal((await form.submit()).status, "invalid");
  memberRows.move(second, 0);
  assert.deepEqual(memberRows.get().rows, [second, first]);
  assert.deepEqual(form.get().errors.members, [{ message: "Required", path: ["members", 0, "email"] }]);
  assert.equal(saves.length, 1);
}

/** Submits a form with rows whose server refuses the name and the second member's email, and returns what `reject` said. */
async function rejectRows({ define }) {
  const members = twoMembers();
  const seen = [];
  const definition = define(({ action }) => ({
    defaultValues: { name: "Ada", members },
    submitDefaults: { action, notify: false },
    onSubmit: (_values, { intent, reject }) => {
      form.field("members").setValue(members.toReversed());
      seen.push(intent, reject({ name: { message: "Taken" }, "members.1.email": { message: "Taken" } }));
    },
  }));
  const { form } = mount(definition, { action: "draft" });
  const intent = { action: "draft", notify: true };
  assert.deepEqual(await form.submit({ notify: true }), { status: "rejected", intent });
  assert.deepEqual(seen[0], intent);
  assert.deepEqual(form.get().errors.name, [{ message: "Taken" }]);
  return { form, report: seen[1] };
}

async function checkRowsSubmission({ define }) {
  await checkRows({ define });
  const { form, report } = await rejectRows({ define });
  assert.deepEqual(report.unapplied, [{ name: "members.1.email", reason: "unknown", errors: [{ message: "Taken" }] }]);
  assert.equal(form.get().errors.members, undefined);
}

async function checkRowErrors({ define }) {
  await checkRows({ define });
  const { form, report } = await rejectRows({ define });
  assert.deepEqual(report.unapplied, []);
  assert.deepEqual(form.get().errors.members, [{ message: "Taken", path: ["members", 0, "email"] }]);
  form.field("members").setValue(form.get().values.members.toReversed());
  assert.deepEqual(form.get().errors.members, [{ message: "Taken", path: ["members", 1, "email"] }]);
}

async function checkLatestWins({ define }) {
  const saves = [];
  const { form } = mount(define({
    defaultValues: { name: "Ada" },
    onSubmit: ({ name }) => new Promise((resolve) => { saves.push(() => resolve(name)); }),
  }));
  const first = form.submit();
  await Promise.resolve();
  form.field("name").setValue("Grace");
  const second = form.submit();
  await Promise.resolve();
  assert.equal(saves.length, 2);
  // Oldest last, so its late result would replace the newer one.
  for (const finish of saves.toReversed()) finish();
  assert.equal((await first).status, "cancelled");
  assert.deepEqual(await second, { status: "succeeded", intent: undefined, result: "Grace" });
  assert.equal(form.status.get().result, "Grace");
}

function disk(id, size) {
  return { id, label: id, size };
}

async function checkMachineEditor({ definition }) {
  const machine = { name: "web-1", network: { hostname: "web-1.local", address: "" }, disks: [disk("a", "10"), disk("b", "20")] };
  const requests = [];
  const { form, connect, dispose } = mount(definition, {
    machine,
    save: (values, { auto, signal }) => new Promise((answer) => { requests.push({ values, auto, signal, answer }); }),
  });
  connect();
  const disks = form.rows("disks");
  const [a, b] = disks.get().rows;

  // An autosave, with an edit and a server copy that arrive during it.
  disks.set(a, disk("a", "15"));
  const flushed = form.autosave.flush();
  await Promise.resolve();
  assert.deepEqual(requests[0].values.disks, [disk("a", 15), disk("b", 20)]);
  assert.equal(requests[0].auto, true);
  assert.equal(form.history.undo(), true);
  assert.equal(form.history.redo(), true);
  const theirs = { ...machine, disks: [disk("a", "10"), disk("b", "25")] };
  assert.deepEqual(form.rebase(theirs, ({ dirty }) => (dirty ? "keep" : "take")), { taken: [["disks", b.id, "size"]], kept: [["disks", a.id, "size"]] });
  assert.deepEqual(form.get().values.disks, [disk("a", "15"), disk("b", "25")]);
  assert.equal(form.history.undo(), false);
  requests[0].answer();
  assert.equal(await flushed, true);
  assert.equal(form.autosave.unsaved(), true);
  assert.equal(form.status.get().status, "idle");

  // A visible submission with a refusal that follows its row, then one that succeeds.
  const refused = form.submit({ auto: false });
  await Promise.resolve();
  disks.move(b, 0);
  requests.at(-1).answer({ "disks.1.size": { message: "Too large" } });
  assert.equal((await refused).status, "rejected");
  assert.deepEqual(form.get().errors.disks, [{ message: "Too large", path: ["disks", 0, "size"] }]);
  disks.set(b, disk("b", "none"));
  assert.deepEqual(form.get().errors.disks, [{ message: "Enter a size", path: ["disks", 0, "size"] }]);
  disks.set(b, disk("b", "5"));
  const saved = form.submit({ auto: false });
  await Promise.resolve();
  requests.at(-1).answer();
  assert.equal((await saved).status, "succeeded");
  assert.deepEqual(form.get().dirty, {});
  assert.equal(form.autosave.unsaved(), false);

  disks.remove(a);
  const last = form.autosave.flush();
  await Promise.resolve();
  dispose();
  assert.equal(await last, false);
  assert.equal(requests.at(-1).signal.aborted, true);
}
