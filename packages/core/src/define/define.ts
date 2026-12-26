import { createSubmissionEngine } from "../submission/engine.js";
import type { Definition, DefinitionConfig } from "./definition.js";
import { withEngine } from "./with-engine.js";

/** The type of `define` and of what `withEngine` returns. It has a name so that a consumer's declarations can refer to it. */
export interface Define {
  <Input, Props = undefined, Result = undefined>(
    config:
      | DefinitionConfig<Input, Input, Props, Result>
      | ((props: Props) => DefinitionConfig<Input, Input, Props, Result>),
  ): Definition<Input, Input, Props, Result>;
  /** Empty, because no step has added an option. `pipe` tells a define function from a validator by it. */
  readonly optionNames: readonly string[];
}

/**
 * Defines a form from a config, or from a callback that makes one from an
 * instance's props. Its forms use the default submission engine, which returns
 * the pending submission's promise when `submit` is called again. For another
 * engine, use `withEngine`.
 */
export const define: Define = /* @__PURE__ */ withEngine(createSubmissionEngine);
