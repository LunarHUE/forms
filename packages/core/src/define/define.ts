import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import { type Definition, defineForm, type DefinitionInstance } from "./definition.js";
import { mountForm } from "./headless.js";

/** Mounts `definition` with an engine that `disconnect` turns off and `connect` turns on again. */
function mountInstance<V extends object, Props, Result>(
  { resolve }: Definition<V, V, Props, Result>,
  props: Parameters<typeof resolve>,
): DefinitionInstance {
  let connected = true;
  let cancel: (() => void) | undefined;
  const engine: SubmissionEngine = (hooks) => {
    const inner = createSubmissionEngine(hooks);
    cancel = inner.cancel;
    return {
      submit: (intent) => (connected ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })),
      cancel,
    };
  };
  const mounted = mountForm({ definition: { resolve }, engine }, ...props);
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

/**
 * `defineForm` for the package roots. Its definitions also know how to mount,
 * so `useForm` and `createForm` don't import the 0.3 form and an app that only
 * uses `createForms` doesn't ship it.
 */
export const define: typeof defineForm = (config) => {
  const definition = defineForm(config);
  return {
    ...definition,
    // The adapters' types check the values and the props.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    "~mount": (...props) => mountInstance(definition as never, props as never),
  };
};
