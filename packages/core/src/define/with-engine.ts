import type { SubmissionEngine } from "../submission/engine.js";
import type { Define } from "./define.js";
import { defineForm, type DefinitionInstance, type ResolvedDefinition } from "./definition.js";
import { type MountHeadlessOptions, mountHeadless } from "./headless.js";

/** What `withValidation` puts in a resolved config. */
export interface ValidationHooks<V extends object> {
  readonly "~validation": Required<Pick<MountHeadlessOptions<V, V, unknown, unknown, object>, "check" | "wrapState">> &
    Partial<Pick<MountHeadlessOptions<V, V, unknown, unknown, object>, "finish">>;
}

/** Mounts a resolved config with `engine`, which `disconnect` turns off and `connect` turns on again. */
function mountInstance<V extends object>(
  resolved: ResolvedDefinition<V, V, undefined, unknown> & Partial<ValidationHooks<V>>,
  engine: SubmissionEngine,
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
  // Not `mountForm`, which brings what only features and submission steps use.
  const mounted = mountHeadless({ definition: { resolve: () => resolved }, engine: gated, finish: (form) => form, ...resolved["~validation"] });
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
 * Makes a define function whose forms submit through `engine`. It works as
 * `define` does, on its own or as the start of a `pipe`:
 *
 * ```ts
 * const defineSaved = pipe(withEngine(myEngine), withFields);
 * const contact = defineSaved({ fields: { name: field("") }, onSubmit: save });
 * ```
 *
 * The engine decides what `submit` does while a submission is pending. It is
 * called once for each form, with that form's hooks. A bundle has only the
 * engine given here, not the one `define` uses.
 */
export const withEngine = (engine: SubmissionEngine): Define => {
  const mountable: typeof defineForm = (config) => {
    const definition = defineForm(config);
    return {
      ...definition,
      // The adapters' types check the values and the props.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      "~mount": (...props) => mountInstance(definition.resolve(...(props as never)) as never, engine),
    };
  };
  return Object.assign(mountable, { optionNames: [] });
};
