// Run after build. Check optional features in isolation and through the three package roots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { build } from "vite";

// A query parser needs no DOM constructor, other readers, or mounted form.
{
  const { code, modules } = await bundle("native-search", `
    import { parseForm, text, multiple } from "../packages/core/dist/esm/native.js";
    export const parse = parseForm({ q: text(), tags: multiple() });
  `);
  assert.deepEqual(modules.filter(id => id.includes("/dist/esm/")).map(id => id.split("/dist/esm/")[1]), ["native.js"]);
  assert.doesNotMatch(code, /new FormData|Number\.isSafeInteger|\.has\(|\.name\b/);
}

// Two custom features and the public `withHistory` all provide `history`, and `timeline` finds it by name.
// A definition bundles only the one it uses.
for (const selected of ["original", "replacement", "withHistory()"]) {
  const { code, modules } = await bundle("feature", `
    import { define, withFeature, withFeatures, withHistory } from "../packages/core/dist/esm/index.js";

    const original = /* @__PURE__ */ withFeature("history", () => globalThis.originalProvider());
    const replacement = /* @__PURE__ */ withFeature("history", () => globalThis.replacementProvider());
    const timeline = withFeature("timeline", form => ({ undo: () => form.history.undo() }));
    export const make = config => withFeatures(define(config), ${selected}, timeline);
  `);
  for (const candidate of ["original", "replacement"]) {
    assert.equal(code.includes(`${candidate}Provider`), candidate === selected, `${selected} build, ${candidate} provider`);
  }
  const kept = modules.flatMap((id) => /\/dist\/esm\/features\/(.+)\.js$/.exec(id)?.[1] ?? []).toSorted();
  // A custom feature brings the connection for its `onConnect`, but no journal.
  const own = ["connection", "feature", "plan"];
  assert.deepEqual(kept, selected === "withHistory()" ? [...own, "history", "journal"].toSorted() : own, `${selected} build, features`);
}

// `latestWins` is imported every time, so only a form that calls it bundles it.
for (const selected of ["createSubmissionEngine", "custom", "latestWins(createSubmissionEngine)", "latestWins(custom)"]) {
  const { code, modules } = await bundle("engine", `
    import { withEngine, createSubmissionEngine, latestWins } from "../packages/core/dist/esm/index.js";
    const custom = hooks => globalThis.customEngine(hooks);
    export const start = withEngine(${selected});
  `);
  const hasDefault = modules.some(id => id.endsWith("/submission/engine.js"));
  assert.equal(hasDefault, selected.includes("createSubmissionEngine"), `${selected} build, default engine`);
  assert.equal(code.includes("customEngine"), selected.includes("custom"), `${selected} build, custom engine`);
  const hasLatestWins = modules.some(id => id.endsWith("/submission/latest-wins.js"));
  assert.equal(hasLatestWins, selected.startsWith("latestWins"), `${selected} build, latest-wins`);
}

for (const step of ["validate(check)", "validateAsync(check)", "debounce(300, validateAsync(check))"]) {
  // All are imported. A form without asynchronous checks doesn't bundle their runner, nor the timer unless one waits.
  const { modules } = await bundle("async", `
    import { field, validate, debounce, validateAsync } from "../packages/core/dist/esm/index.js";
    export const declare = check => field("", ${step});
  `);
  const hasAsync = modules.some(id => id.endsWith("/validation/validate-async.js"));
  assert.equal(hasAsync, step.includes("validateAsync"), `${step} build, asynchronous checks`);
  const hasDebounce = modules.some(id => id.endsWith("/validation/debounce.js"));
  assert.equal(hasDebounce, step.includes("debounce"), `${step} build, debounce`);
}


// A definition from the public `define` knows how to mount, so it keeps the 0.3 form and its engine.
// It has no features or submission steps, so it has neither their code nor `features/plan`.
const mounting = [
  "define/define",
  "define/definition",
  "define/headless",
  "define/with-engine",
  "internal/equality",
  "internal/field-handle",
  "internal/form-state",
  "internal/memo",
  "internal/transaction",
  "internal/write",
  // The error for a wrong call, here `submit` inside `run`.
  "misuse",
  "submission/engine",
];
// What `withRows` uses. Only its own form has the first two, and any mounted form has the rest.
const rowModules = ["fields/cells", "fields/field", "fields/fieldset", "fields/keyed-rows", "fields/nesting", "fields/rows", "fields/scoped-handle", "internal/equality", "internal/find-row", "internal/form-state", "internal/memo", "internal/write", "misuse", "validation/follow-rows"];
for (const root of ["core", "react", "solid"]) {
  /** @type {[string, string[]][]} */
  const cases = [
    ["define", mounting],
    ["bindField", ["features/bind-field", "internal/equality"]],
    ["configOption", ["define/extension", "misuse"]],
    ["field", ["fields/field", "internal/equality", "misuse"]],
    ["mask", ["fields/mask"]],
    ["withFields", ["define/extension", "define/with-fields", "fields/field", "fields/fieldset", "fields/nesting", "internal/equality", "misuse"]],
    ["each", ["fields/cells", "fields/each", "fields/scoped-handle", "internal/equality", "internal/find-row", "internal/form-state", "internal/memo", "validation/follow-rows", "validation/reconcile-rows"]],
    ["withRows", ["define/with-rows", ...rowModules]],
    ["pipe", ["define/pipe"]],
    ["handleSubmit", ["submission/handle-submit"]],
  ];
  for (const [used, expected] of cases) {
    const { modules } = await bundle("root", `export { ${used} } from "../packages/${root}/dist/esm/index.js";`);
    const kept = modules.flatMap((id) => /\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []).toSorted();
    assert.deepEqual(kept, expected, `${root} ${used} build, modules`);
  }
}

/** @type {Record<string, [string, string[]][]>} */
const fieldHelpers = {
  react: [["useSubmitStatus", ["submit-status"]], ["useFieldState", ["field-state"]], ["useFieldPending", ["field-pending"]], ["useTextRef", ["text-ref"]], ["useRows", ["rows"]], ["useWebSubmit", ["core/submission/handle-submit", "core/submission/web", "web-submit"]]],
  solid: [["createFieldState", ["field-state", "reader"]], ["createFieldPending", ["field-pending", "reader"]], ["createTextRef", ["core/adapter", "text-ref"]], ["createRows", ["keep-focus", "reader", "rows"]], ["createWebSubmit", ["core/submission/handle-submit", "core/submission/web", "web-submit"]]],
};

for (const [root, hook] of [["react", "useForm"], ["solid", "createForm"]]) {
  {
    const { code, modules } = await bundle("hook", `export { define, ${hook} } from "../packages/${root}/dist/esm/index.js";`);
    const keptOf = (/** @type {string} */ name) =>
      modules.flatMap((id) => new RegExp(`/packages/${name}/dist/esm/(.+)\\.js$`).exec(id)?.[1] ?? []).toSorted();
    const core = keptOf("core");
    // Mounted Field views use errorId. Option IDs and path encoding stay optional.
    assert.deepEqual(core, [...mounting, "internal/identity"].toSorted(), `${root} define and ${hook} build, core modules`);
    assert.doesNotMatch(code, /---option-|\.codePointAt\(/, `${root} ${hook} retained option or path encoding`);
    const adapter = keptOf(root).filter((id) => !/^(form|create-form|field|mounted|hydrating|reader|problem|react18|solid2)$/.test(id));
    assert.deepEqual(adapter, [], `${root} define and ${hook} build, unexpected adapter modules`);
  }

  // Native controls use separate bindings. A text-only form must leave the checkbox branch behind.
  for (const helper of ["textProps", "checkboxProps"]) {
    const { code, modules } = await bundle("control", `export { ${helper} } from "../packages/${root}/dist/esm/index.js";`);
    assert.equal(code.includes("checkbox"), helper === "checkboxProps", `${root} ${helper} checkbox code`);
    assert.equal(modules.some((id) => id.endsWith("/define/ui.js")), false, `${root} ${helper} registry`);
    assert.equal(modules.some((id) => id.endsWith("/fields/mask.js")), false, `${root} ${helper} mask step`);
  }

  // Reading a field brings its own module, plus the reader that Solid's fields share, and no core. The text ref is apart from both.
  // Web submission brings only its shared modules of core, and no form.
  for (const [helper, expected] of fieldHelpers[root]) {
    const { modules } = await bundle("field-helper", `export { ${helper} } from "../packages/${root}/dist/esm/index.js";`);
    const kept = modules.flatMap((id) => /\/packages\/(.+)\/dist\/esm\/(.+)\.js$/.exec(id)?.slice(1).join("/") ?? [])
      .filter((id) => !/\/(problem|react18|solid2)$/.test(id)).toSorted();
    assert.deepEqual(kept, expected.map((name) => (name.startsWith("core/") ? name : `${root}/${name}`)), `${root} ${helper} build, modules`);
  }
}

// With another engine, a form in either adapter has all of that but the default engine and the `define` that picks it.
// `define` is in the root too, so this also checks that importing the root doesn't keep it. All imports are public.
const ownEngine = "withEngine((hooks) => globalThis.replacementEngine(hooks))";
const fields = ["define/extension", "define/with-fields", "fields/field", "fields/fieldset", "fields/nesting"];
const composition = ["define/pipe"];
for (const [root, hook] of [["core", undefined], ["react", "useForm"], ["solid", "createForm"]]) {
  const own = mounting.filter((id) => id !== "define/define" && id !== "submission/engine");
  if (hook) own.push("internal/identity");
  /** @type {[string, string[]][]} */
  const cases = [
    [ownEngine, own],
    [`withFields(${ownEngine})`, [...own, ...fields]],
    [`pipe(${ownEngine}, withFields)`, [...own, ...fields, ...composition]],
    [`pipe(${ownEngine}, configOption("label"), withFields, withRows)`, [...own, ...fields, ...composition, "define/with-rows", ...rowModules.filter((id) => !own.includes(id) && !fields.includes(id))]],
  ];
  for (const [made, expected] of cases) {
    const { code, modules } = await bundle("engine", `
      import { configOption, define, pipe, withEngine, withFields, withRows } from "../packages/${root}/dist/esm/index.js";
      ${hook ? `export { ${hook} } from "../packages/${root}/dist/esm/index.js";` : ""}
      export const defineOwn = ${made};
    `);
    const core = modules.flatMap((id) => /\/packages\/core\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []).toSorted();
    assert.deepEqual(core, expected.toSorted(), `${root} build of ${made}, core modules`);
    assert.ok(code.includes("replacementEngine"), `${root} build of ${made}, the engine`);
  }
}

// All of these are imported every time. Without `withValidation`, a form with rows has no validation,
// not even what follows issues. Without `withTimedValidation`, it has only what a submit needs.
for (const root of ["core", "react", "solid"]) {
  for (const [checked, timed] of [[false, false], [true, false], [true, true]]) {
    const { code, modules } = await bundle("row-validation", `
      import { fieldTiming, withTimedValidation, withValidation } from "../packages/${root}/dist/esm/index.js";
      import { define, withFields, withRows } from "../packages/${root}/dist/esm/index.js";
      export const defineRows = ${checked ? `${timed ? "withTimedValidation(fieldTiming())" : "withValidation"}(withRows(withFields(define)))` : "withRows(withFields(define))"};
    `);
    const core = modules.flatMap((id) => /\/packages\/core\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []).toSorted();
    const plain = [...new Set([...mounting, ...fields, "define/with-rows", ...rowModules])];
    const checks = ["define/with-output", "define/with-validation", "fields/schema", "internal/issues", "validation/check", "validation/fieldset", "validation/fieldset-issues"];
    const timings = ["define/field-timing", "validation/dependencies", "validation/fieldset-timing", "validation/part-checks", "validation/row-writes", "validation/timing"];
    const name = `${root}, ${timed ? "withTimedValidation" : `${checked ? "with" : "without"} withValidation`}`;
    assert.deepEqual(core, [...plain, ...(checked ? checks : []), ...(timed ? timings : [])].toSorted(), `${name}, core modules`);
    // None can have features, so none collects their cleanups.
    assert.ok(!code.includes("register a cleanup"), `${name}, cleanups`);
  }
}

// A schema can return a promise without pulling in the async field runner.
// Only `merge` takes a schema for the whole form, so `withSchema` alone ships nothing for one.
for (const root of ["core", "react", "solid"]) {
  for (const [step, merged, expected] of /** @type {[string, boolean, string[]][]} */ ([
    ["", false, []],
    ["withSchema", false, ["define/schema-fields", "define/schema-step", "define/with-schema"]],
    ["withSchema", true, ["define/merge", "define/schema-fields", "define/schema-step", "define/with-schema", "validation/whole-schema"]],
  ])) {
    const { modules } = await bundle("form-schema", `
      import { merge, withSchema, withValidation } from "../packages/${root}/dist/esm/index.js";
      import { define, withFields, withRows } from "../packages/${root}/dist/esm/index.js";
      export const defineForm = ${step ? `${step}()(withValidation(withFields(define)))` : "withValidation(withFields(define))"};
      ${merged ? "export const make = (schema) => defineForm({ fields: merge(schema) });" : ""}
    `);
    const core = modules.flatMap((id) => /\/packages\/core\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []);
    const added = core.filter((id) => /^define\/(?:merge$|.*schema)|whole-schema$/.test(id)).toSorted();
    assert.ok(!core.includes("validation/validate-async"), `${root}, validation without validateAsync`);
    assert.deepEqual(added, expected, `${root}, ${step || "no schema step"}${merged ? " with merge" : ""}`);
    assert.deepEqual(core.filter((id) => /nested-handles|with-rows|field-timing|fieldset-timing|reconcile-rows|find-row/.test(id)), [], `${root}, nested handles, rows and timings`);
    assert.deepEqual(modules.filter((id) => /packages\/schema|node_modules\/(zod|valibot)/.test(id)), [], `${root}, schema libraries`);
  }
}

// All of these are imported every time. A definition brings the features of only the steps it uses, and a
// journal or a connection only if one of those needs it. Nothing of the 0.2 plugins with similar names comes along.
/** @type {[string, string[]][]} */
const featureSteps = [
  ["", []],
  ["withHistory()", ["history", "journal"]],
  ["withAutosave()", ["autosave", "connection", "journal"]],
  ["withBaselineOnSubmit()", ["baseline-on-submit", "rebase-plan"]],
  ["withPersist('draft')", ["connection", "journal", "persist"]],
  ["withRebase()", ["rebase", "rebase-plan"]],
  ["withRebase(rebaseRows)", ["rebase", "rebase-plan", "rebase-rows"]],
  ["withStore(store)", ["bind", "connection", "journal"]],
  ["withStore(store), withHistory()", ["bind", "connection", "history", "journal"]],
  ["withStoreRebase(store)", ["bind", "connection", "journal", "rebase", "rebase-plan"]],
  ["withStoreRebase(store, { rows: rebaseRows })", ["bind", "connection", "journal", "rebase", "rebase-plan", "rebase-rows"]],
];
for (const root of ["core", "react", "solid"]) {
  for (const [steps, features] of featureSteps) {
    const { modules } = await bundle("feature-steps", `
      import { rebaseRows, withAutosave, withBaselineOnSubmit, withFeatures, withHistory, withPersist, withRebase, withStore, withStoreRebase } from "../packages/${root}/dist/esm/index.js";
      import { define } from "../packages/${root}/dist/esm/index.js";
      const plain = config => define(config);
      export const make = (config, store) => ${steps ? `withFeatures(plain(config), ${steps})` : "plain(config)"};
    `);
    const core = modules.flatMap((id) => /\/packages\/core\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []);
    const kept = core.filter((id) => id.startsWith("features/")).toSorted();
    const expected = features.length > 0 ? [...features, "feature", "plan"].map((id) => `features/${id}`).toSorted() : [];
    assert.deepEqual(kept, expected, `${root} build with "${steps}", features`);
    // Only `rebaseRows` brings row code. A rebase without it is as free of rows as any other step.
    const mergesRows = features.includes("rebase-rows");
    for (const id of ["fields/baseline-rows", "fields/merge-rows"]) assert.equal(core.includes(id), mergesRows, `${root} build with "${steps}", ${id}`);
    if (!mergesRows) assert.deepEqual(core.filter((id) => /^(fields|define)\/.*rows$/.test(id)), [], `${root} build with "${steps}", rows`);
    const saves = ["submission/autosave-engine", "submission/quiet-saves", "submission/watch"];
    assert.deepEqual(core.filter((id) => saves.includes(id)).toSorted(), steps === "withAutosave()" ? saves : [], `${root} build with "${steps}", quiet saves`);
    assert.deepEqual(core.filter((id) => /^(plugins|store)(\/|$)/.test(id)), [], `${root} build with "${steps}", 0.2 modules`);
  }
}

// Browser bundles replace NODE_ENV without providing a process global.
for (const mode of ["development", "production"]) {
  const { code } = await bundle("diagnostics", `
    import { warn } from "../packages/react/dist/esm/problem.js";
    warn("form:unstable");
  `, mode);
  const warnings = [];
  runInNewContext(code, { console: { error: (message) => warnings.push(message) } });
  assert.equal(warnings.length, mode === "development" ? 1 : 0);
  if (mode === "development") assert.match(warnings[0], /useForm got a new definition/);
  else assert.doesNotMatch(code, /useForm got a new definition/);
}

// The errors for wrong calls name the packaged guide in development only.
for (const root of ["core", "react", "solid"]) {
  for (const mode of ["development", "production"]) {
    const { code } = await bundle("guide", `
      import { define, pipe, withFields, withRebase, withRows } from "../packages/${root}/dist/esm/index.js";
      export const make = config => withRebase()(pipe(define, withFields, withRows)(config));
    `, mode);
    assert.ok(code.includes("This form has rows."), `${root} ${mode} build, message`);
    assert.equal(code.includes("SKILL.md"), mode === "development", `${root} ${mode} build, guide path`);
  }
}

// A flat form must not load the editor's row machinery through a shared chunk.
// A standalone build can hide this because unused exports disappear entirely.
{
  const flat = join(import.meta.dir, "flat-consumer.js");
  const editor = join(import.meta.dir, "editor-consumer.js");
  const core = "../packages/core/dist/esm/index.js";
  const entries = new Map([
    [flat, `import { define, withFields, withTimedValidation, fieldTiming, withSchema, pipe } from "${core}";
      export const make = pipe(define, withFields, withTimedValidation(fieldTiming()), withSchema());`],
    [editor, `import { define, withFields, withRows, withTimedValidation, fieldTiming, withSubmission, withRowErrors, pipe } from "${core}";
      export const make = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()), withSubmission(), withRowErrors);`],
  ]);
  const { output } = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [{
      name: "route-consumers",
      resolveId: (id) => entries.has(id) ? id : null,
      load: (id) => entries.get(id),
    }],
    build: { write: false, rolldownOptions: { input: [...entries.keys()], preserveEntrySignatures: "strict" } },
  });
  const chunks = output.filter((file) => file.type === "chunk");
  const entry = chunks.find((chunk) => chunk.facadeModuleId === flat);
  assert.ok(entry);
  const loaded = new Set([entry.fileName]);
  for (const name of loaded) {
    const chunk = chunks.find((file) => file.fileName === name);
    assert.ok(chunk);
    for (const dependency of chunk.imports) loaded.add(dependency);
    assert.deepEqual(chunk.moduleIds.filter((id) => /\/(keyed-rows|follow-rows|place-rows|scoped-handle)\.js$/.test(id)), [], "flat route loaded row or group code");
  }
}

async function bundle(name, source, mode = "production") {
  const input = join(import.meta.dir, `${name}-consumer.js`);
  const result = await build({
    configFile: false,
    define: { "process.env.NODE_ENV": JSON.stringify(mode) },
    logLevel: "silent",
    plugins: [{
      name: "feature-consumer",
      resolveId: (id) => id === input ? input : null,
      load: (id) => id === input ? source : null,
    }],
    build: { write: false, minify: true, rolldownOptions: { input, preserveEntrySignatures: "strict" } },
  });
  const code = result.output.filter((file) => file.type === "chunk").map((chunk) => chunk.code).join("\n");
  const modules = result.output.flatMap(file => file.type === "chunk" ? Object.keys(file.modules) : []);
  return { code, modules };
}

// An ordinary form pays for neither rejection placement nor argument resolution.
for (const step of ["", ", withIntent()", ", withReject", ", withSubmission()", ", withReject, withRowErrors"]) {
  const { modules } = await bundle("submission", `
    import { define, pipe, withFields, withValidation, withIntent, withReject, withRowErrors, withSubmission } from "../packages/core/dist/esm/index.js";
    export const make = pipe(define, withFields, withValidation${step});
  `);
  const includes = (name) => modules.some((id) => id.endsWith(`/submission/${name}.js`));
  assert.equal(includes("arguments"), step.includes("withSubmission") || step.includes("withIntent"), `${step} argument resolution`);
  assert.equal(includes("place"), Boolean(step) && !step.includes("withIntent"), `${step} error placement`);
  assert.equal(includes("place-rows"), step.includes("withRowErrors"), `${step} row error placement`);
  assert.equal(includes("rejected"), Boolean(step) && !step.includes("withIntent"), `${step} rejection tracking`);
  assert.equal(includes("quiet-saves"), false);
  assert.equal(includes("latest-wins"), false);
}
