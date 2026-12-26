import { installFeatures, type FeaturePlan } from "../features/plan.js";
import type { Settlement, SubmissionEngine, SubmissionHooks } from "../submission/engine.js";
import type { Definition, ResolveArgs, ResolvedDefinition } from "./definition.js";

/** Starts and cancels one instance's submissions. */
export interface Submission<Intent, Result> {
  /** Settles as cancelled, without running anything, once the instance is disposed. */
  readonly submit: (intent: Intent) => Promise<Settlement<Intent, Result>>;
  readonly cancel: () => void;
}

type EngineHooks<Input, Output, Result, Intent, Errors, Placed> = SubmissionHooks<Input, Output, Intent, Errors, Result, Placed>;

/** The engine's hooks except `execute`, which is the definition's `onSubmit`. */
export interface MountHooks<Input, Output, Result, Intent, Errors, Placed>
  extends Omit<EngineHooks<Input, Output, Result, Intent, Errors, Placed>, "execute" | "prepare"> {
  /** Validates the input and makes the output. Not a method, so its intent is checked strictly. */
  readonly prepare: (
    ...args: Parameters<EngineHooks<Input, Output, Result, Intent, Errors, Placed>["prepare"]>
  ) => ReturnType<EngineHooks<Input, Output, Result, Intent, Errors, Placed>["prepare"]>;
}

/** A definition whose `resolve` type is kept whole, so its custom config options reach `createStore`. */
interface MountDefinition<Input, Output, Props, Result, Resolved> extends Definition<Input, Output, Props, Result> {
  // `Result` is inferred from the base type. `Resolved` alone wouldn't give it.
  readonly resolve: (...args: ResolveArgs<Props>) => Resolved & ResolvedDefinition<Input, Output, Props, Result>;
}

export interface MountOptions<
  Input,
  Output,
  Props,
  Result,
  Form extends object,
  Features extends object,
  Store,
  Intent,
  Errors,
  Placed,
  Resolved extends ResolvedDefinition<Input, Output, Props, Result> = ResolvedDefinition<Input, Output, Props, Result>,
> {
  readonly definition: MountDefinition<Input, Output, Props, Result, Resolved>;
  readonly features: FeaturePlan<Form, Features>;
  /** Required, so this module never imports an engine the caller didn't pick. */
  readonly engine: SubmissionEngine;
  /**
   * Makes one instance's store and engine hooks from its resolved config.
   * Write it before `createForm`, which gets its types from what this returns.
   */
  readonly createStore: (resolved: NoInfer<Resolved>) => {
    readonly store: Store;
    readonly hooks: MountHooks<Input, Output, Awaited<Result>, Intent, Errors, Placed>;
  };
  /** Makes the form the plan was started for. Return a new object each time, since features are installed on it. */
  readonly createForm: (store: Store, submission: Submission<Intent, Awaited<Result>>) => NoInfer<Form>;
}

/** One mounted instance. */
export interface Mounted<Form, Intent, Result> {
  readonly form: Form;
  readonly submission: Submission<Intent, Result>;
  /** Cancels the pending submission and refuses later ones. Safe to call again. */
  dispose(this: void): void;
}

/**
 * Makes one form instance. It resolves the definition with `props`, starts the
 * given engine and installs the features. Instances share only what the
 * definition and the options share by reference. If a feature's setup throws,
 * the instance is disposed and the error reaches the caller.
 */
export function mount<
  Input,
  Output,
  Props,
  Result,
  Form extends object,
  Features extends object,
  Store,
  Intent,
  Errors,
  Placed,
  Resolved extends ResolvedDefinition<Input, Output, Props, Result> = ResolvedDefinition<Input, Output, Props, Result>,
>(
  options: MountOptions<Input, Output, Props, Result, Form, Features, Store, Intent, Errors, Placed, Resolved>,
  ...props: ResolveArgs<Props>
): Mounted<Form & Features, Intent, Awaited<Result>> {
  type Settled = Awaited<Result>;
  const resolved = options.definition.resolve(...props);
  const { store, hooks } = options.createStore(resolved);
  const engine = options.engine<Input, Output, Intent, Errors, Settled, Placed>({
    ...hooks,
    execute: (output, { input }) =>
      // The engine awaits this. Without an onSubmit, `Result` is undefined.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      resolved.onSubmit?.(output, { input, props: resolved.props }) as Settled | Promise<Settled>,
  });

  let disposed = false;
  const submission: Submission<Intent, Settled> = {
    submit: (intent) => (disposed ? Promise.resolve({ status: "cancelled", intent }) : engine.submit(intent)),
    cancel: () => engine.cancel(),
  };
  const dispose = () => {
    if (disposed) return;
    // Set first, because cancelling notifies listeners and one of them may submit.
    disposed = true;
    engine.cancel();
  };

  try {
    return { form: installFeatures(options.features, options.createForm(store, submission)), submission, dispose };
  } catch (error) {
    // An earlier setup may have started a submission.
    dispose();
    throw error;
  }
}
