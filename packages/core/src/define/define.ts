import { createSubmissionEngine } from "../submission/engine.js";
import { defineForm, type Definition, type DefinitionConfig } from "./definition.js";
import { withEngine } from "./with-engine.js";

/** The type of `define`. It has a name so that a consumer's declarations can refer to it. */
export interface Define {
  <Input, Props = undefined, Result = undefined>(
    config:
      | DefinitionConfig<Input, Input, Props, Result>
      | ((props: Props) => DefinitionConfig<Input, Input, Props, Result>),
  ): Definition<Input, Input, Props, Result>;
  /** Empty, because no step has added an option. `pipe` tells a define function from a validator by it. */
  readonly optionNames: readonly string[];
}

// The steps run in the call, so a bundler drops all of this when nothing uses it.
const mountable: typeof defineForm = (config) => withEngine(createSubmissionEngine)(defineForm)(config);

/**
 * `defineForm` for the package roots, whose definitions mount with
 * `createSubmissionEngine`. For another engine, make a define function with
 * `withEngine` instead. A step on this one would keep the default engine in the bundle.
 */
export const define: Define = /* @__PURE__ */ Object.assign(mountable, { optionNames: [] });
