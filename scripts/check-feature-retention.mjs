// Run after build. Until the 0.3 barrel lands, import the built ESM directly.
import assert from "node:assert/strict";
import { join } from "node:path";
import { build } from "vite";

const input = join(import.meta.dir, "feature-consumer.js");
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
  for (const candidate of ["original", "replacement"]) {
    assert.equal(code.includes(`${candidate}Provider`), candidate === selected, `${selected} build, ${candidate} provider`);
  }
}
