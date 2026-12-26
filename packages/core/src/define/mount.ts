import { installPlan, type FeaturePlan, type OnCleanup } from "../features/plan.js";
import type { Settlement, SubmissionEngine, SubmissionHooks } from "../submission/engine.js";
import type { ResolveArgs, ResolvedDefinition } from "./definition.js";

/** Starts and cancels one instance's submissions. */
export interface Submission<Intent, Result> {
  /**
   * Settles as cancelled, without running anything, once the instance is
   * disposed. While an attempt is pending, the engine decides what this does.
   */
  readonly submit: (intent: Intent) => Promise<Settlement<Intent, Result>>;
  readonly cancel: () => void;
}

type EngineHooks<Input, Output, Result, Intent, Errors, Placed> = SubmissionHooks<Input, Output, Intent, Errors, Result, Placed>;

/**
 * The engine's hooks except `execute`, which is the definition's `onSubmit`.
 * With `place`, `onSubmit`'s context also has the attempt's `intent` and `reject`.
 */
export interface MountHooks<Input, Output, Result, Intent, Errors, Placed>
  extends Omit<EngineHooks<Input, Output, Result, Intent, Errors, Placed>, "execute" | "prepare"> {
  /** Validates the input and makes the output. Not a method, so its intent is checked strictly. */
  readonly prepare: (
    ...args: Parameters<EngineHooks<Input, Output, Result, Intent, Errors, Placed>["prepare"]>
  ) => ReturnType<EngineHooks<Input, Output, Result, Intent, Errors, Placed>["prepare"]>;
  /** Gets the attempt's input just before `onSubmit` does. Must not throw. */
  readonly sending?: (input: Input) => void;
}

/** A definition whose `resolve` type is kept whole, so its custom config options reach `createStore`. */
interface MountDefinition<Input, Output, Props, Result, Resolved> {
  // Infer the raw handler return here. The definition metadata already unwraps promises.
  readonly resolve: (...args: ResolveArgs<Props>) => Resolved & ResolvedDefinition<Input, Output, Props, Result>;
}

/** What one instance's features and form have to release. `createCleanups` makes it. */
export interface Cleanups {
  /** Throws once `dispose` was called. */
  readonly add: OnCleanup;
  /** Calls `cancel` and then every cleanup, last registered first. A throw doesn't stop the rest. Once all have run, the first error is thrown. */
  readonly dispose: (this: void, cancel: () => void) => void;
}

/** Makes the `cleanups` of one instance. It is apart so that a form that can't have features doesn't ship it. */
export function createCleanups(): Cleanups {
  let disposed = false;
  // Made by the first registration, so features without cleanups cost no array.
  let cleanups: (() => void)[] | undefined;
  return {
    add(cleanup) {
      if (disposed) throw new Error("A feature can't register a cleanup after its form is disposed.");
      (cleanups ??= []).push(cleanup);
    },
    dispose(cancel) {
      disposed = true;
      const errors: unknown[] = [];
      const attempt = (fn: () => void) => {
        try {
          fn();
        } catch (caught) {
          errors.push(caught);
        }
      };
      // Before the cleanups, so features still work when the cancellation is published.
      attempt(cancel);
      for (let cleanup = cleanups?.pop(); cleanup; cleanup = cleanups?.pop()) attempt(cleanup);
      if (errors.length > 0) throw errors[0];
    },
  };
}

/** What `mountInstance` takes. */
export interface InstanceOptions<
  Input,
  Output,
  Props,
  Result,
  Form extends object,
  Store,
  Intent,
  Errors,
  Placed,
  Resolved extends ResolvedDefinition<Input, Output, Props, Result> = ResolvedDefinition<Input, Output, Props, Result>,
> {
  readonly definition: MountDefinition<Input, Output, Props, Result, Resolved>;
  /** Required, so this module never imports an engine the caller didn't pick. */
  readonly engine: SubmissionEngine;
  /**
   * Makes one instance's store and engine hooks from its resolved config.
   * Write it before `createForm`, which gets its types from what this returns.
   * To infer `publish`'s state too, write `prepare` first and annotate its
   * intent but not its signal. TypeScript infers nothing from a fully annotated
   * `prepare` before it types `publish`, so the intent would be unknown.
   */
  readonly createStore: (resolved: NoInfer<Resolved>) => {
    readonly store: Store;
    readonly hooks: MountHooks<Input, Output, Awaited<Result>, Intent, Errors, Placed>;
  };
  /** Makes the whole form. */
  readonly createForm: (store: Store, submission: Submission<Intent, Awaited<Result>>) => Form;
  /** Runs when the instance is disposed or `createForm` throws. Make a new one for each instance. */
  readonly cleanups?: Cleanups | undefined;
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
> extends Omit<InstanceOptions<Input, Output, Props, Result, Form, Store, Intent, Errors, Placed, Resolved>, "createForm" | "cleanups"> {
  /**
   * A function makes the plan for each new form, so that features can be given
   * that form. What it registers with `onCleanup` runs after their cleanups.
   */
  readonly features: FeaturePlan<Form, Features> | ((form: Form, onCleanup: OnCleanup) => FeaturePlan<Form, Features>);
  /** Makes the form the plan was started for. Return a new object each time, since features are installed on it. */
  readonly createForm: (store: Store, submission: Submission<Intent, Awaited<Result>>) => NoInfer<Form>;
}

/** One mounted instance. */
export interface Mounted<Form, Intent, Result> {
  readonly form: Form;
  readonly submission: Submission<Intent, Result>;
  /**
   * Cancels the pending submission and refuses later ones, then runs the
   * features' cleanups, last registered first. A throw doesn't stop the rest.
   * Once all have run, the first error is thrown. Later calls do nothing.
   */
  dispose(this: void): void;
}

/**
 * Makes one form instance. It resolves the definition with `props`, starts the
 * given engine and installs the features. Instances share only what the
 * definition and the options share by reference. If making the plan or a
 * feature's setup throws, the instance is disposed and that error reaches the
 * caller, even if a cleanup throws too.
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
  { features, createForm, ...options }: MountOptions<Input, Output, Props, Result, Form, Features, Store, Intent, Errors, Placed, Resolved>,
  ...props: ResolveArgs<Props>
): Mounted<Form & Features, Intent, Awaited<Result>> {
  const cleanups = createCleanups();
  return mountInstance(
    {
      ...options,
      cleanups,
      createForm(store: Store, submission) {
        const made = createForm(store, submission);
        return installPlan(typeof features === "function" ? features(made, cleanups.add) : features, made, cleanups.add);
      },
    },
    ...props,
  );
}

/**
 * `mount` without features, for a form that can't have any. It is apart so
 * that such a form doesn't ship the code that installs them.
 */
export function mountInstance<
  Input,
  Output,
  Props,
  Result,
  Form extends object,
  Store,
  Intent,
  Errors,
  Placed,
  Resolved extends ResolvedDefinition<Input, Output, Props, Result> = ResolvedDefinition<Input, Output, Props, Result>,
>(
  options: InstanceOptions<Input, Output, Props, Result, Form, Store, Intent, Errors, Placed, Resolved>,
  ...props: ResolveArgs<Props>
): Mounted<Form, Intent, Awaited<Result>> {
  type Settled = Awaited<Result>;
  const resolved = options.definition.resolve(...props);
  const { store, hooks } = options.createStore(resolved);
  const engine = options.engine<Input, Output, Intent, Errors, Settled, Placed>({
    ...hooks,
    execute: (output, context) => {
      hooks.sending?.(context.input);
      const base = { input: context.input, props: resolved.props, signal: context.signal };
      // A wrapper, because an engine's `reject` may need its `this`.
      const ctx = hooks.place ? { ...base, intent: context.intent, reject: (errors?: Errors) => context.reject(errors) } : base;
      // The engine awaits this. Without an onSubmit, `Result` is undefined.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      return resolved.onSubmit?.(output, ctx) as Settled | Promise<Settled>;
    },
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
    if (options.cleanups) options.cleanups.dispose(submission.cancel);
    else submission.cancel();
  };

  try {
    return { form: options.createForm(store, submission), submission, dispose };
  } catch (error) {
    // An earlier setup may have started a submission or registered a cleanup.
    try {
      dispose();
    } catch {
      // The setup's error is why there is no form, so report that one.
    }
    throw error;
  }
}
