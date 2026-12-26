import { createSubmissionEngine } from "../submission/engine.js";
import { defineForm, type Define } from "./definition.js";
import { withEngine } from "./with-engine.js";

// Two calls, since a bundler drops a call that nothing uses only when each one is marked.
const withDefaultEngine = /* @__PURE__ */ withEngine(createSubmissionEngine);

/**
 * `defineForm` with the default submission engine. While a submission is
 * pending, another `submit` returns its promise. For another engine, start
 * from `defineForm`. `withEngine` on `define` also replaces the engine, but
 * the default one stays in the bundle.
 */
export const define: Define = /* @__PURE__ */ withDefaultEngine(defineForm);
