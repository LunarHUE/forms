// Run after build. Until the 0.3 barrel lands, import the built ESM directly.
import assert from "node:assert/strict";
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

for (const selected of ["createSubmissionEngine", "custom"]) {
  const { code, modules } = await bundle("engine", `
    import { mount } from "../packages/core/dist/esm/define/mount.js";
    import { createSubmissionEngine } from "../packages/core/dist/esm/submission/engine.js";

    const custom = hooks => globalThis.customEngine(hooks);
    export const start = options => mount({ ...options, engine: ${selected} });
  `);
  const hasDefault = modules.some(id => id.endsWith("/submission/engine.js"));
  assert.equal(hasDefault, selected === "createSubmissionEngine", `${selected} build, default engine`);
  assert.equal(code.includes("customEngine"), selected === "custom", `${selected} build, custom engine`);
}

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
  return { code, modules };
}
