import { createSubmissionEngine } from "../submission/engine.js";
import { defineForm } from "./definition.js";
import { withEngine } from "./with-engine.js";

/**
 * `defineForm` for the package roots, whose definitions mount with
 * `createSubmissionEngine`. For another engine, make a define function with
 * `withEngine` instead. A step on this one would keep the default engine in the bundle.
 */
// The steps run in the call, so a bundler drops all of this when nothing uses it.
export const define: typeof defineForm = (config) => withEngine(createSubmissionEngine)(defineForm)(config);
