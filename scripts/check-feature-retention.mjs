// Run after build. Most of 0.3 has no public export yet, so its cases import the built ESM directly.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";

for (const selected of ["original", "replacement"]) {
  // Both candidates exist in the same module. A runtime reference from
  // timeline to either factory must fail one of the two builds.
  const source = `
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { feature } from "../packages/core/dist/esm/features/feature.js";
    import { featurePlan, installFeatures } from "../packages/core/dist/esm/features/plan.js";

    const original = /* @__PURE__ */ feature({ name: "history", setup: () => globalThis.originalProvider() });
    const replacement = /* @__PURE__ */ feature({ name: "history", setup: () => globalThis.replacementProvider() });
    const timeline = feature({
      name: "timeline",
      requires: ["history"],
      setup: ({ form }) => ({ undo: () => form.history.undo() }),
    });
    const plan = pipe(featurePlan({}), ${selected}(), timeline());
    export const mount = () => installFeatures(plan, {});
  `;
  const { code } = await bundle("feature", source);
  for (const candidate of ["original", "replacement"]) {
    assert.equal(code.includes(`${candidate}Provider`), candidate === selected, `${selected} build, ${candidate} provider`);
  }
}

// `journal` is imported every time. Its consumer finds it by name, so another provider replaces it.
for (const provider of [undefined, "replacement()", "journal()"]) {
  const { code, modules } = await bundle("journal", `
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { feature } from "../packages/core/dist/esm/features/feature.js";
    import { journal } from "../packages/core/dist/esm/features/journal.js";
    import { featurePlan, installFeatures } from "../packages/core/dist/esm/features/plan.js";

    const replacement = /* @__PURE__ */ feature({ name: "journal", setup: () => globalThis.replacementJournal() });
    const history = /* @__PURE__ */ feature({
      name: "history",
      requires: ["journal"],
      setup: ({ form }) => form.journal.subscribe(globalThis.record),
    });
    const plan = pipe(featurePlan({})${provider ? `, ${provider}, history()` : ""});
    export const install = (form, onCleanup) => installFeatures(plan, form, onCleanup);
  `);
  assert.equal(modules.some(id => id.endsWith("/features/journal.js")), provider === "journal()", `${provider} build, journal`);
  assert.equal(code.includes("replacementJournal"), provider === "replacement()", `${provider} build, replacement journal`);
}

// The real `history` imports only the journal's types, so another journal keeps `journal` out of the bundle. The same goes for the rows.
for (const provider of [undefined, "replacement()", "journal()"]) {
  const { modules } = await bundle("history", `
    import { defineForm } from "../packages/core/dist/esm/define/definition.js";
    import { mountForm } from "../packages/core/dist/esm/define/headless.js";
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { feature } from "../packages/core/dist/esm/features/feature.js";
    import { history } from "../packages/core/dist/esm/features/history.js";
    import { journal } from "../packages/core/dist/esm/features/journal.js";
    import { createSubmissionEngine } from "../packages/core/dist/esm/submission/engine.js";

    const replacement = /* @__PURE__ */ feature({ name: "journal", setup: () => globalThis.replacementJournal() });
    const definition = defineForm({ defaultValues: { name: "" }, onSubmit: globalThis.save });
    export const mount = () => mountForm({
      definition,
      engine: createSubmissionEngine,
      ${provider ? `features: (plan, form) => pipe(plan, ${provider}, history(form)),` : ""}
    });
  `);
  const has = (name) => modules.some((id) => id.endsWith(`/features/${name}.js`));
  assert.equal(has("history"), provider !== undefined, `${provider} build, history`);
  assert.equal(has("journal"), provider === "journal()", `${provider} build, journal of history`);
  assert.ok(!has("persist"), `${provider} build, persist of history`);
  assert.ok(!modules.some((id) => /\/(field|array)-rows\.js$/.test(id)), "history brings no rows");
}

// `bind` and `bindRebase` are both imported. A form that binds without `rebase` doesn't bundle it, and neither brings a journal or a connection.
for (const [steps, rebased] of [[undefined, false], ["bind(form, options.store)", false], ["rebase(form, update), bindRebase(form, options.store)", true]]) {
  for (const own of steps ? [false, true] : [false]) {
    const { modules } = await bundle("bind", `
      import { mountForm } from "../packages/core/dist/esm/define/headless.js";
      import { pipe } from "../packages/core/dist/esm/define/pipe.js";
      import { bind, bindRebase } from "../packages/core/dist/esm/features/bind.js";
      import { connection } from "../packages/core/dist/esm/features/connection.js";
      import { feature } from "../packages/core/dist/esm/features/feature.js";
      import { journal } from "../packages/core/dist/esm/features/journal.js";
      import { rebase } from "../packages/core/dist/esm/features/rebase.js";

      const ownJournal = /* @__PURE__ */ feature({ name: "journal", setup: () => globalThis.ownJournal() });
      const ownConnection = /* @__PURE__ */ feature({ name: "connection", setup: () => globalThis.ownConnection() });
      export const mount = options => mountForm({
        ...options,
        ${steps ? `features: (plan, form, update) => pipe(plan, ${own ? "ownJournal(), ownConnection()" : "journal(), connection()"}, ${steps}),` : ""}
      });
    `);
    const has = (name) => modules.some((id) => id.endsWith(`/features/${name}.js`));
    assert.equal(has("bind"), steps !== undefined, `${steps} build, bind`);
    for (const name of ["rebase", "rebase-plan"]) assert.equal(has(name), rebased, `${steps} build, ${name}`);
    for (const name of ["journal", "connection"]) assert.equal(has(name), steps !== undefined && !own, `${steps} build, ${name}`);
  }
}

// `rebase` is imported every time. It finds no journal and brings none, and only it brings the planner and the baseline's rows.
for (const used of [false, true]) {
  const { modules } = await bundle("rebase", `
    import { fieldRows } from "../packages/core/dist/esm/define/field-rows.js";
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { mountFields } from "../packages/core/dist/esm/define/with-output.js";
    import { rebase } from "../packages/core/dist/esm/features/rebase.js";

    export const mount = options => mountFields({
      ...options,
      rows: fieldRows(),
      ${used ? "features: (plan, form, update) => pipe(plan, rebase(form, update))," : ""}
    });
  `);
  const has = (name) => modules.some((id) => id.endsWith(`/${name}.js`));
  for (const name of ["features/rebase", "features/rebase-plan", "fields/baseline-rows"]) assert.equal(has(name), used, `${used ? "with" : "without"} rebase, ${name}`);
  assert.ok(!has("features/journal"), "rebase brings no journal");
}

// `persist` imports only types from the journal, the connection and the 0.2 plugin, so others with those names replace both.
for (const providers of [undefined, "otherJournal(), otherConnection()", "journal(), otherConnection()", "otherJournal(), connection()", "journal(), connection()"]) {
  const { modules } = await bundle("persist", `
    import { defineForm } from "../packages/core/dist/esm/define/definition.js";
    import { mountForm } from "../packages/core/dist/esm/define/headless.js";
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { connection } from "../packages/core/dist/esm/features/connection.js";
    import { feature } from "../packages/core/dist/esm/features/feature.js";
    import { journal } from "../packages/core/dist/esm/features/journal.js";
    import { persist } from "../packages/core/dist/esm/features/persist.js";
    import { createSubmissionEngine } from "../packages/core/dist/esm/submission/engine.js";

    const otherJournal = /* @__PURE__ */ feature({ name: "journal", setup: () => globalThis.otherJournal() });
    const otherConnection = /* @__PURE__ */ feature({ name: "connection", setup: () => globalThis.otherConnection() });
    const definition = defineForm({ defaultValues: { name: "" }, onSubmit: globalThis.save });
    export const mount = () => mountForm({
      definition,
      engine: createSubmissionEngine,
      ${providers ? `features: (plan, form) => pipe(plan, ${providers}, persist(form, "draft")),` : ""}
    });
  `);
  const has = (name) => modules.some((id) => id.endsWith(`/${name}.js`));
  assert.equal(has("features/persist"), providers !== undefined, `${providers} build, persist`);
  for (const name of ["journal", "connection"]) assert.equal(has(`features/${name}`), providers?.includes(`${name}()`) ?? false, `${providers} build, ${name} of persist`);
  assert.ok(!has("features/history"), `${providers} build, history of persist`);
  assert.ok(!modules.some((id) => /\/(plugins|store)\/\w+\.js$/.test(id)), `${providers} build, 0.2 modules`);
}

// `latestWins` is imported every time, so only a form that calls it bundles it.
for (const selected of ["createSubmissionEngine", "custom", "latestWins(createSubmissionEngine)", "latestWins(custom)"]) {
  const { code, modules } = await bundle("engine", `
    import { mount } from "../packages/core/dist/esm/define/mount.js";
    import { createSubmissionEngine } from "../packages/core/dist/esm/submission/engine.js";
    import { latestWins } from "../packages/core/dist/esm/submission/latest-wins.js";

    const custom = hooks => globalThis.customEngine(hooks);
    export const start = options => mount({ ...options, engine: ${selected} });
  `);
  const hasDefault = modules.some(id => id.endsWith("/submission/engine.js"));
  assert.equal(hasDefault, selected.includes("createSubmissionEngine"), `${selected} build, default engine`);
  assert.equal(code.includes("customEngine"), selected.includes("custom"), `${selected} build, custom engine`);
  const hasLatestWins = modules.some(id => id.endsWith("/submission/latest-wins.js"));
  assert.equal(hasLatestWins, selected.startsWith("latestWins"), `${selected} build, latest-wins`);
}

for (const step of ["configOption", "withFields"]) {
  const { modules } = await bundle("fields", `
    import { defineForm } from "../packages/core/dist/esm/define/definition.js";
    import { configOption } from "../packages/core/dist/esm/define/extension.js";
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { withFields } from "../packages/core/dist/esm/define/with-fields.js";
    import { mountForm } from "../packages/core/dist/esm/define/headless.js";
    import { mountFields } from "../packages/core/dist/esm/define/with-output.js";
    import { withReject, withSubmission } from "../packages/core/dist/esm/define/with-submission.js";

    export const mount = mountForm;
    export const define = pipe(defineForm, ${step === "withFields" ? step : `configOption("summary")`});
  `);
  const hasFields = modules.some(id => /\/(with-fields|fields\/\w+)\.js$/.test(id));
  assert.equal(hasFields, step === "withFields", `${step} build, fields modules`);
  // `mountFields` is imported but unused, so a form that doesn't mount with it bundles no validation.
  const hasValidation = modules.some(id => /\/(with-output|issues|schema|validation\/\w+)\.js$/.test(id));
  assert.ok(!hasValidation, `${step} build, validation modules`);
  const hasSubmission = modules.some(id => /\/(with-submission|submission\/\w+)\.js$/.test(id));
  assert.ok(!hasSubmission, `${step} build, submission modules`);
}

// A form that only rejects doesn't bundle the arguments. Neither step brings an engine.
for (const step of ["withReject", "withSubmission()"]) {
  const { modules } = await bundle("submission", `
    import { defineForm } from "../packages/core/dist/esm/define/definition.js";
    import { mountForm } from "../packages/core/dist/esm/define/headless.js";
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { withReject, withSubmission } from "../packages/core/dist/esm/define/with-submission.js";

    export const mount = mountForm;
    export const define = pipe(defineForm, ${step});
  `);
  const submission = modules.flatMap(id => /\/submission\/(\w+)\.js$/.exec(id)?.[1] ?? []);
  assert.deepEqual(submission.toSorted(), step === "withReject" ? ["place", "rejected"] : ["arguments", "place", "rejected"], `${step} build, submission modules`);
}

for (const [tracked, rebased] of [[false, false], [true, false], [true, true]]) {
  // All are imported every time, so only what is used decides.
  const { modules } = await bundle("rows", `
    import { fieldRows } from "../packages/core/dist/esm/define/field-rows.js";
    import { mountFields } from "../packages/core/dist/esm/define/with-output.js";
    import { createBaselineRows } from "../packages/core/dist/esm/fields/baseline-rows.js";

    export const mount = options => mountFields({ ...options${tracked ? ", rows: fieldRows()" : ""} });
    ${rebased ? "export const baseline = createBaselineRows;" : ""}
  `);
  const rowModules = ["define/field-rows", "fields/array-rows", "fields/rows"].filter((name) => modules.some((id) => id.endsWith(`/${name}.js`)));
  assert.equal(rowModules.length, tracked ? 3 : 0, `${tracked ? "with" : "without"} fieldRows, row modules: ${rowModules.join(", ")}`);
  assert.equal(modules.some((id) => id.endsWith("/fields/baseline-rows.js")), rebased, `${rebased ? "with" : "without"} createBaselineRows`);
}

// All the steps are imported, so only those in the pipe decide what a fieldset form bundles.
for (const [steps, expected] of Object.entries({
  "": [],
  ", withReject": ["place", "rejected"],
  ", withSubmission()": ["arguments", "place", "rejected"],
  ", withReject, withRowErrors": ["place", "place-rows", "rejected"],
})) {
  const { modules } = await bundle("fields-submission", `
    import { defineForm } from "../packages/core/dist/esm/define/definition.js";
    import { withRowErrors } from "../packages/core/dist/esm/define/output-submission.js";
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { withFields } from "../packages/core/dist/esm/define/with-fields.js";
    import { mountFields, withOutput } from "../packages/core/dist/esm/define/with-output.js";
    import { withReject, withSubmission } from "../packages/core/dist/esm/define/with-submission.js";

    export const mount = mountFields;
    export const define = pipe(defineForm, withFields, withOutput${steps});
  `);
  const submission = modules.flatMap(id => /\/submission\/([\w-]+)\.js$/.exec(id)?.[1] ?? []);
  assert.deepEqual(submission.toSorted(), expected, `withOutput${steps} build, submission modules`);
}

for (const timed of [false, true]) {
  // `fieldTiming` is imported either way too. Without it, a mounted form checks only on submit.
  const { modules } = await bundle("timing", `
    import { fieldTiming } from "../packages/core/dist/esm/define/field-timing.js";
    import { mountFields } from "../packages/core/dist/esm/define/with-output.js";

    export const mount = options => mountFields({ ...options${timed ? ", timing: fieldTiming()" : ""} });
  `);
  const timingModules = ["define/field-timing", "validation/fieldset-timing", "validation/timing"].filter((name) => modules.some((id) => id.endsWith(`/${name}.js`)));
  assert.equal(timingModules.length, timed ? 3 : 0, `${timed ? "with" : "without"} fieldTiming, timing modules: ${timingModules.join(", ")}`);
}

// Both features are imported and declared every time. A form bundles only those its `features` option adds,
// and without the option not even the code that adds them.
for (const mountName of ["mountForm", "mountFields"]) {
  for (const steps of ["", "original()", "replacement()"]) {
    const { code } = await bundle("mount-features", `
      import { mountForm } from "../packages/core/dist/esm/define/headless.js";
      import { pipe } from "../packages/core/dist/esm/define/pipe.js";
      import { mountFields } from "../packages/core/dist/esm/define/with-output.js";
      import { feature } from "../packages/core/dist/esm/features/feature.js";

      const original = /* @__PURE__ */ feature({ name: "history", setup: () => globalThis.originalProvider() });
      const replacement = /* @__PURE__ */ feature({ name: "history", setup: () => globalThis.replacementProvider() });
      export const mount = options => ${mountName}({ ...options${steps && `, features: plan => pipe(plan, ${steps})`} });
    `);
    for (const candidate of ["original", "replacement"]) {
      assert.equal(code.includes(`${candidate}Provider`), steps.startsWith(candidate), `${mountName} with "${steps}", ${candidate} provider`);
    }
    assert.equal(code.includes("is already in this form"), steps !== "", `${mountName} with "${steps}", addFeature`);
  }
}

for (const step of ["validate(check)", "validateAsync(check)", "validateAsync(check), debounceAsync(300)"]) {
  // All are imported. A form without asynchronous checks doesn't bundle their runner, nor the timer unless one waits.
  const { modules } = await bundle("async", `
    import { mountFields } from "../packages/core/dist/esm/define/with-output.js";
    import { field, validate } from "../packages/core/dist/esm/fields/field.js";
    import { debounceAsync } from "../packages/core/dist/esm/validation/debounce-async.js";
    import { validateAsync } from "../packages/core/dist/esm/validation/validate-async.js";

    export const mount = mountFields;
    export const declare = check => field("", ${step});
  `);
  const hasAsync = modules.some(id => id.endsWith("/validation/validate-async.js"));
  assert.equal(hasAsync, step.startsWith("validateAsync"), `${step} build, asynchronous checks`);
  const hasDebounce = modules.some(id => id.endsWith("/validation/debounce-async.js"));
  assert.equal(hasDebounce, step.includes("debounceAsync"), `${step} build, debounce`);
}

for (const [use, connected] of [["feature({ name: \"log\", setup: () => 1 })()", false], ["connection()", true]]) {
  // Imported either way, so only forms with resources to restart bundle the code that does it.
  const { modules } = await bundle("connection", `
    import { mount } from "../packages/core/dist/esm/define/mount.js";
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { connection } from "../packages/core/dist/esm/features/connection.js";
    import { feature } from "../packages/core/dist/esm/features/feature.js";
    import { featurePlan } from "../packages/core/dist/esm/features/plan.js";

    const features = pipe(featurePlan({}), ${use});
    export const start = options => mount({ ...options, features });
  `);
  assert.equal(modules.some(id => id.endsWith("/features/connection.js")), connected, `${connected ? "with" : "without"} connection()`);
}

// `autosave` finds the journal and the connection by name, and the form's owner picks the engine. It brings none of them.
for (const provider of [undefined, "ownJournal(), ownConnection()", "journal(), connection()"]) {
  const { modules } = await bundle("autosave", `
    import { mountForm } from "../packages/core/dist/esm/define/headless.js";
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { autosave } from "../packages/core/dist/esm/features/autosave.js";
    import { connection } from "../packages/core/dist/esm/features/connection.js";
    import { feature } from "../packages/core/dist/esm/features/feature.js";
    import { journal } from "../packages/core/dist/esm/features/journal.js";
    import { quietSaves } from "../packages/core/dist/esm/submission/quiet-saves.js";

    const ownJournal = /* @__PURE__ */ feature({ name: "journal", setup: () => globalThis.ownJournal() });
    const ownConnection = /* @__PURE__ */ feature({ name: "connection", setup: () => globalThis.ownConnection() });
    export const mount = options => mountForm({
      ...options,
      ${provider ? `features: (plan, form) => pipe(plan, ${provider}, autosave(form, () => form.submit())),` : ""}
    });
  `);
  const has = (name) => modules.some((id) => id.endsWith(`/${name}.js`));
  assert.equal(has("features/autosave"), provider !== undefined, `${provider} build, autosave`);
  for (const name of ["features/journal", "features/connection"]) assert.equal(has(name), provider === "journal(), connection()", `${provider} build, ${name} of autosave`);
  assert.ok(!has("submission/quiet-saves") && !has("submission/engine"), `${provider} build, engines of autosave`);
}

// `baselineOnSubmit` works beside history, rebase, rows and autosave but brings none of them. Another feature of its name keeps it out.
for (const selected of [undefined, "original", "replacement"]) {
  const { code, modules } = await bundle("baseline-on-submit", `
    import { mountForm } from "../packages/core/dist/esm/define/headless.js";
    import { pipe } from "../packages/core/dist/esm/define/pipe.js";
    import { autosave } from "../packages/core/dist/esm/features/autosave.js";
    import { baselineOnSubmit } from "../packages/core/dist/esm/features/baseline-on-submit.js";
    import { feature } from "../packages/core/dist/esm/features/feature.js";
    import { history } from "../packages/core/dist/esm/features/history.js";
    import { journal } from "../packages/core/dist/esm/features/journal.js";
    import { rebase } from "../packages/core/dist/esm/features/rebase.js";
    import { quietSaves } from "../packages/core/dist/esm/submission/quiet-saves.js";

    const original = baselineOnSubmit;
    const replacement = /* @__PURE__ */ feature({ name: "baselineOnSubmit", setup: () => globalThis.replacementBaseline() });
    export const mount = options => mountForm({
      ...options,
      ${selected ? `features: (plan, form, update) => pipe(plan, ${selected}(form, update)),` : ""}
    });
  `);
  assert.equal(modules.some((id) => id.endsWith("/features/baseline-on-submit.js")), selected === "original", `${selected} build, baselineOnSubmit`);
  assert.equal(code.includes("replacementBaseline"), selected === "replacement", `${selected} build, replacement baselineOnSubmit`);
  const others = /\/(features\/(autosave|connection|history|journal|persist|rebase|rebase-plan)|fields\/[\w-]*rows|submission\/[\w-]+)\.js$/;
  assert.deepEqual(modules.filter((id) => others.test(id)), [], `${selected} build, other modules`);
}

// A definition from the public `define` knows how to mount, so it keeps the 0.3 form and its engine.
// It has no features or submission steps, so it has neither their code nor `features/plan`.
const mounting = [
  "define/define",
  "define/definition",
  "define/headless",
  "define/mount",
  "define/with-engine",
  "internal/equality",
  "internal/field-handle",
  "internal/form-state",
  "internal/memo",
  "internal/transaction",
  "internal/write",
  "submission/engine",
];
// What `withRows` uses. Only its own form has the first two, and any mounted form has the rest.
const rowModules = ["fields/keyed-rows", "fields/rows", "internal/equality", "internal/form-state", "internal/memo", "internal/write"];
// The 0.2 store uses these too, so both kinds of form have them.
const shared = ["internal/equality", "internal/write"];
const mountingOnly = new RegExp(`^((define|fields)/|(${mounting.filter((id) => !shared.includes(id)).join("|")})$)`);

// The roots export `define` beside `createForms`. A bundle has only the one it uses.
for (const [root, factory] of [["core", "createFormsCore"], ["react", "createForms"], ["solid", "createForms"]]) {
  /** @type {[string, string[] | undefined][]} */
  const cases = [
    ["define", mounting],
    ["configOption", ["define/extension"]],
    ["field", ["fields/field", "internal/equality"]],
    ["withFields", ["define/extension", "define/with-fields", "fields/field", "fields/fieldset", "internal/equality"]],
    ["each", ["fields/each"]],
    ["withRows", ["define/with-rows", ...rowModules]],
    // It still chains 0.2 validators too, so it brings what those need, but no definition step and no engine.
    ["pipe", ["internal/equality", "store/validate/inputs", "validate-timing"]],
    [factory, undefined],
  ];
  for (const [used, expected] of cases) {
    const { modules } = await bundle("root", `export { ${used} } from "../packages/${root}/dist/esm/index.js";`);
    const kept = modules.flatMap((id) => /\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []).toSorted();
    if (expected) assert.deepEqual(kept, expected, `${root} ${used} build, modules`);
    else assert.deepEqual(kept.filter((id) => mountingOnly.test(id)), [], `${root} ${used} build, 0.3 modules`);
  }
}

/** @type {Record<string, [string, string[]][]>} */
const fieldHelpers = {
  react: [["useFieldState", ["field-state"]], ["useFieldPending", ["field-pending"]], ["useTextRef", ["text-ref"]], ["useRows", ["rows"]], ["useWebSubmit", ["core/submission/web", "web-submit"]]],
  solid: [["createFieldState", ["field-state", "reader"]], ["createFieldPending", ["field-pending", "reader"]], ["createTextRef", ["text-ref"]], ["createRows", ["items", "reader", "rows"]], ["createWebSubmit", ["core/submission/web", "web-submit"]]],
};

// The adapters' hooks take both kinds of definition, and a bundle has the form of only the kind it makes.
for (const [root, hook] of [["react", "useForm"], ["solid", "createForm"]]) {
  for (const factory of ["define", "createForms"]) {
    const { modules } = await bundle("hook", `export { ${factory}, ${hook} } from "../packages/${root}/dist/esm/index.js";`);
    const keptOf = (/** @type {string} */ name) =>
      modules.flatMap((id) => new RegExp(`/packages/${name}/dist/esm/(.+)\\.js$`).exec(id)?.[1] ?? []).toSorted();
    const core = keptOf("core");
    if (factory === "createForms") {
      assert.deepEqual(core.filter((id) => mountingOnly.test(id)), [], `${root} ${factory} and ${hook} build, 0.3 modules`);
      continue;
    }
    assert.deepEqual(core, mounting, `${root} ${factory} and ${hook} build, core modules`);
    const adapter = keptOf(root).filter((id) => !/^(forms|forms-runtime|problem|react18|solid2)$/.test(id));
    assert.deepEqual(adapter, [], `${root} ${factory} and ${hook} build, 0.2 adapter modules`);
  }

  // Reading a field brings its own module, plus the reader that Solid's fields share, and no core. The text ref is apart from both.
  // Web submission brings only its shared module of core, and no form.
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
const fields = ["define/extension", "define/with-fields", "fields/field", "fields/fieldset"];
const validators = ["store/validate/inputs", "validate-timing"];
for (const [root, hook] of [["core", undefined], ["react", "useForm"], ["solid", "createForm"]]) {
  const own = mounting.filter((id) => id !== "define/define" && id !== "submission/engine");
  /** @type {[string, string[]][]} */
  const cases = [
    [ownEngine, own],
    [`withFields(${ownEngine})`, [...own, ...fields]],
    [`pipe(${ownEngine}, withFields)`, [...own, ...fields, ...validators]],
    [`pipe(${ownEngine}, configOption("label"), withFields, withRows)`, [...own, ...fields, ...validators, "define/with-rows", ...rowModules.filter((id) => !own.includes(id))]],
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
// The adapters give the same modules, so their `./plugins` brings no second copy and nothing of 0.2.
for (const [root, entry] of [["core", "plugins/index"], ["react", "plugins"], ["solid", "plugins"]]) {
  for (const [checked, timed] of [[false, false], [true, false], [true, true]]) {
    const { code, modules } = await bundle("row-validation", `
      import { fieldTiming, withTimedValidation, withValidation } from "../packages/${root}/dist/esm/${entry}.js";
      import { define, withFields, withRows } from "../packages/${root}/dist/esm/index.js";
      export const defineRows = ${checked ? `${timed ? "withTimedValidation(fieldTiming())" : "withValidation"}(withRows(withFields(define)))` : "withRows(withFields(define))"};
    `);
    const core = modules.flatMap((id) => /\/packages\/core\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []).toSorted();
    const plain = [...new Set([...mounting, ...fields, "define/with-rows", ...rowModules])];
    const checks = ["define/with-output", "define/with-validation", "fields/schema", "internal/find-row", "internal/issues", "validation/check", "validation/fieldset", "validation/fieldset-issues"];
    const timings = ["define/field-timing", "validation/dependencies", "validation/fieldset-timing", "validation/timing"];
    const name = `${root}, ${timed ? "withTimedValidation" : `${checked ? "with" : "without"} withValidation`}`;
    assert.deepEqual(core, [...plain, ...(checked ? checks : []), ...(timed ? timings : [])].toSorted(), `${name}, core modules`);
    // None can have features, so none collects their cleanups.
    assert.ok(!code.includes("register a cleanup"), `${name}, cleanups`);
  }
}

// Validation without rows ships nothing that tracks them, and only `withSchema` brings what it adds.
for (const [root, entry] of [["core", "plugins/index"], ["react", "plugins"], ["solid", "plugins"]]) {
  for (const schema of [false, true]) {
    const { modules } = await bundle("form-schema", `
      import { withSchema, withValidation } from "../packages/${root}/dist/esm/${entry}.js";
      import { define, withFields, withRows } from "../packages/${root}/dist/esm/index.js";
      export const defineForm = ${schema ? "withSchema()(withValidation(withFields(define)))" : "withValidation(withFields(define))"};
    `);
    const core = modules.flatMap((id) => /\/packages\/core\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []);
    const added = ["define/with-schema", "validation/whole-schema"];
    assert.deepEqual(core.filter((id) => added.includes(id)).toSorted(), schema ? added : [], `${root}, withSchema`);
    assert.deepEqual(core.filter((id) => /with-rows|array-rows|field-timing|fieldset-timing/.test(id)), [], `${root}, rows and timings`);
    assert.deepEqual(modules.filter((id) => /packages\/schema|node_modules\/(zod|valibot)/.test(id)), [], `${root}, schema libraries`);
  }
}

// All of these are imported every time. A definition brings the features of only the steps it uses, and a
// journal or a connection only if one of those needs it. Nothing of the 0.2 plugins with similar names comes along.
/** @type {[string, string[]][]} */
const featureSteps = [
  ["", []],
  ["withHistory()", ["history", "journal"]],
  ["withPersist('draft')", ["connection", "journal", "persist"]],
  ["withRebase()", ["rebase", "rebase-plan"]],
  ["withStore(store)", ["bind", "connection", "journal"]],
  ["withStore(store), withHistory()", ["bind", "connection", "history", "journal"]],
];
for (const [root, entry] of [["core", "plugins/index"], ["react", "plugins"], ["solid", "plugins"]]) {
  for (const [steps, features] of featureSteps) {
    const { modules } = await bundle("feature-steps", `
      import { withFeatures, withHistory, withPersist, withRebase, withStore } from "../packages/${root}/dist/esm/${entry}.js";
      import { define } from "../packages/${root}/dist/esm/index.js";
      const plain = config => define(config);
      export const make = (config, store) => ${steps ? `withFeatures(plain(config), ${steps})` : "plain(config)"};
    `);
    const core = modules.flatMap((id) => /\/packages\/core\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []);
    const kept = core.filter((id) => id.startsWith("features/")).toSorted();
    const expected = features.length > 0 ? [...features, "feature", "plan"].map((id) => `features/${id}`).toSorted() : [];
    assert.deepEqual(kept, expected, `${root} build with "${steps}", features`);
    assert.deepEqual(core.filter((id) => /^(plugins|store)(\/|$)/.test(id)), [], `${root} build with "${steps}", 0.2 modules`);
  }
}

// The size limits of 0.2 import these lists, so an export that isn't in one would have no limit.
const added = ["configOption", "define", "each", "field", "withEngine", "withFields", "withRows"];
const legacyFile = (/** @type {string} */ name) => join(import.meta.dir, `fixtures/legacy/${name}.js`);
for (const root of ["core", "react", "solid", "vue"]) {
  const all = await bundle("root", `export * from "../packages/${root}/dist/esm/index.js";`);
  const legacy = await bundle("legacy", `export * from ${JSON.stringify(legacyFile(root))};`);
  const expected = [...legacy.exports, ...added, ...(fieldHelpers[root] ?? []).map(([helper]) => helper)];
  assert.equal(expected.length, all.exports.length, `${root}, export count`);
  assert.deepEqual(new Set(expected), new Set(all.exports), `${root}, 0.2 exports`);
  const kept = legacy.modules.flatMap((id) => /\/packages\/core\/dist\/esm\/(.+)\.js$/.exec(id)?.[1] ?? []);
  assert.deepEqual(kept.filter((id) => mountingOnly.test(id)), [], `${root}, 0.3 modules in the 0.2 exports`);
}
// Solid 1 isn't installed here, so its list is compared as text.
assert.equal(readFileSync(legacyFile("solid-v1"), "utf8").replace("/dist/v1/", "/dist/"), readFileSync(legacyFile("solid"), "utf8"));

async function bundle(name, source) {
  const input = join(import.meta.dir, `${name}-consumer.js`);
  const result = await build({
    configFile: false,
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
  const exports = result.output.flatMap((file) => file.type === "chunk" && file.isEntry ? file.exports : []);
  return { code, modules, exports };
}
