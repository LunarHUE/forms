import type { SubmissionEngine } from "../submission/engine.js";
import type { DefineCall, Definition, DefinitionInstance } from "./definition.js";
import type { AnyDefine } from "./extension.js";
import { mountForm } from "./headless.js";

/** Mounts `definition` with `engine`, which `disconnect` turns off and `connect` turns on again. */
function mountInstance<V extends object, Props, Result>(
  definition: Definition<V, V, Props, Result>,
  engine: SubmissionEngine,
  props: Parameters<typeof definition.resolve>,
): DefinitionInstance {
  let connected = true;
  let cancel: (() => void) | undefined;
  const gated: SubmissionEngine = (hooks) => {
    const inner = engine(hooks);
    // A wrapper, because an engine's `cancel` may need its `this`.
    cancel = () => inner.cancel();
    return {
      submit: (intent) => (connected ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })),
      cancel,
    };
  };
  const mounted = mountForm({ definition, engine: gated }, ...props);
  return {
    ...mounted,
    connect() {
      connected = true;
    },
    disconnect() {
      // Set first, because cancelling notifies listeners and one of them may submit.
      connected = false;
      cancel?.();
    },
  };
}

/** What `withEngine` returns. It has a name so that a consumer's declarations can refer to it. */
export type EngineStep = <D extends AnyDefine>(define: D) => D;

/**
 * The step that lets `useForm` and `createForm` mount a define function's
 * definitions, with `engine`. It imports no engine, so a bundle has only the
 * one given here:
 *
 * ```ts
 * const defineSaved = pipe(defineForm, withEngine(myEngine), withFields);
 * ```
 *
 * An engine is called once for each form, with that form's hooks. The step keeps
 * the define function's type and works before or after `withFields` and custom
 * options. It goes before `withRows`, which has to be last.
 */
export const withEngine =
  (engine: SubmissionEngine): EngineStep =>
  <D extends AnyDefine>(define: D): D => {
    // Only the call matters here. `D` keeps the config's and the definition's types.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const base = define as unknown as DefineCall;
    const mountable: DefineCall = (config) => {
      const definition = base(config);
      return {
        ...definition,
        // The adapters' types check the values and the props.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        "~mount": (...props) => mountInstance(definition as never, engine, props as never),
      };
    };
    // Copies the option names that an earlier step put on the function.
    return Object.assign(mountable, define);
  };
