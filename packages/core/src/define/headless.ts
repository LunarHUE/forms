import type { FormError } from "../errors.js";
import { featurePlanOf, type FeaturePlan, installPlan, type NoFeatures } from "../features/plan.js";
import { equalValues } from "../internal/equality.js";
import { createFieldHandles, type FieldHandles } from "../internal/field-handle.js";
import { createFormState, type FormState } from "../internal/form-state.js";
import { type ResetHook, resetHooks } from "../internal/reset-hooks.js";
import { saveHooks } from "../internal/save-hooks.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import type { FormResetOptions } from "../handle.js";
import type { Settlement, Snapshot, SubmissionEngine, SubmissionEngineFor, SubmissionHooks } from "../submission/engine.js";
import type { PlatformAbortSignal } from "../value.js";
import type { Definition, ResolveArgs, ResolvedDefinition } from "./definition.js";
import type { ConfigOption } from "./extension.js";
import { type Cleanups, createCleanups, type Mounted, mountInstance } from "./mount.js";
import type { SubmissionDefinition, SubmissionWiring } from "./with-submission.js";

/**
 * The form's current or last submission. A cancelled one is shown as idle.
 * While `submitting`, `intent` is the pending attempt's, so a page can tell
 * which button started it. An ordinary form's is undefined.
 */
export type SubmitStatus<Result, Intent = undefined> =
  | { readonly status: "idle" }
  | { readonly status: "submitting"; readonly intent: Intent }
  | Settlement<Intent, Result>;

/**
 * One form without a framework. `Intent` is one submission's arguments and
 * `Call` is what `submit` takes to make them. An ordinary form has neither.
 */
export interface HeadlessForm<V, Result, E = FormError, Intent = undefined, Call extends readonly unknown[] = []>
  extends Pick<FormState<V, E>, "get" | "subscribe" | "run" | "beforeWrite"> {
  /** Returns the handle of a top-level field, the same one on every call. */
  readonly field: FieldHandles<V, E>;
  /** It changes on its own, so subscribe to it apart from the form's state. */
  readonly status: Pick<TransactionState<SubmitStatus<Result, Intent>>, "get" | "subscribe">;
  /**
   * Passes the current values to `onSubmit`, or settles as `invalid` without
   * calling it when `validate` returned false. Throws inside `run`, whose
   * writes may still roll back.
   *
   * The engine decides what a call does while a submission is pending.
   * `createSubmissionEngine` returns the pending one's promise and ignores the
   * new arguments. Another engine may cancel that one and start a new attempt.
   */
  submit(this: void, ...call: Call): Promise<Settlement<Intent, Result>>;
  /**
   * Cancels the pending submission and resets the state, then tells the
   * listeners, so one that submits sends the new values. Throws inside `run`,
   * because a rollback can't bring the submission back.
   */
  reset(this: void, options?: FormResetOptions<V>): void;
}

/** What `validate` gets besides the form. */
export interface ValidateContext<V> {
  /**
   * The values this submission is about, from just before `validate` was
   * called. `form.get()` has newer ones once somebody edits.
   */
  readonly input: V;
  /** Aborts when a reset, disposing the form or the engine cancels the submission. `onSubmit` gets the same signal. */
  readonly signal: PlatformAbortSignal;
  /** Internal. Called before returning false when edits made every issue stale, so that the submission settles as `cancelled`. */
  readonly "~discard"?: (this: void) => void;
}

/**
 * Checks the form on every submit. False settles the submission as `invalid`.
 * A throw or a rejection settles it as `failed` with that error. A snapshot
 * says what to submit, `output` to `onSubmit` and `input` as its context's.
 *
 * Once the submission is cancelled, `update` does nothing, so a check that
 * finishes late can't leave its issues on the form. A submit or reset inside
 * its `run` throws, as in the form's own.
 */
export type ValidateForm<V, Output, Passed = never> = (
  form: Pick<FormState<V>, "get" | "run" | "update">,
  context: ValidateContext<V>,
) => Passed | false | Snapshot<V, Output> | Promise<false | Snapshot<V, Output>>;

interface FormSource<V extends object, Output, Props, Result> {
  readonly definition: Pick<Definition<V, Output, Props, Result>, "resolve">;
  /** Required, so a form with its own engine doesn't ship `createSubmissionEngine`. */
  readonly engine: SubmissionEngine;
  /**
   * Called once for each instance with its new state, before anything reads or
   * writes it. The form uses the state it returns, so that one sees every write.
   */
  readonly wrapState?: ((state: FormState<NoInfer<V>>) => FormState<NoInfer<V>>) | undefined;
}

/** For a definition whose `onSubmit` can take the values as they were edited. */
export interface MountFormOptions<V extends object, Props, Result> extends FormSource<V, V, Props, Result> {
  /**
   * Has no default, so a form without checks doesn't ship the code that runs
   * them. It can return true to submit the context's `input` as it is, even if
   * a check or a listener wrote to the form meanwhile. A promise can't resolve
   * to true. Resolve it to `{ input, output: input }`.
   */
  readonly validate?: ValidateForm<NoInfer<V>, NoInfer<V>, true> | undefined;
}

/** For a definition whose `onSubmit` takes something else than the form holds. */
export interface MountTransformOptions<V extends object, Output, Props, Result> extends FormSource<V, Output, Props, Result> {
  /** Required, since only it makes the output. So it can't return true, which has none. */
  readonly validate: ValidateForm<NoInfer<V>, NoInfer<Output>>;
}

/** For a definition made with `withSubmission` or `withReject`. */
export interface MountSubmissionOptions<V extends object, Props, Result, Intent, Call extends readonly unknown[]>
  extends Pick<MountFormOptions<V, Props, Result>, "validate"> {
  readonly engine: SubmissionEngineFor<NoInfer<Intent>>;
  readonly definition: Pick<SubmissionDefinition<ConfigOption, V, V, Props, Result, Intent, Call>, "resolve">;
}

/** The same for one whose `onSubmit` takes something else than the form holds. */
export interface MountSubmissionTransformOptions<V extends object, Output, Props, Result, Intent, Call extends readonly unknown[]>
  extends Pick<MountTransformOptions<V, Output, Props, Result>, "validate"> {
  readonly engine: SubmissionEngineFor<NoInfer<Intent>>;
  readonly definition: Pick<SubmissionDefinition<ConfigOption, V, Output, Props, Result, Intent, Call>, "resolve">;
}

export type MountedForm<V, Result, E = FormError, Intent = undefined, Call extends readonly unknown[] = []> = Pick<
  Mounted<HeadlessForm<V, Awaited<Result>, E, Intent, Call>, Intent, Awaited<Result>>,
  "form" | "dispose"
>;

/** `FormState`'s `update` for a mounted `Form`. */
export type UpdateOf<Form> = Form extends { get(this: void): infer S } ? (this: void, change: Partial<S>) => void : never;

/** The option that installs features on a form. `M` is what the mount function returns without it. */
export interface FeaturesOption<M extends { readonly form: object }, Features extends object> {
  /**
   * Adds features to the plan it gets. It is called once for each instance,
   * with that instance's form, so a feature can take the form as an argument.
   * Its fields, submission and rows work, but the features aren't on it yet.
   * Each feature's API is then at `form[name]`.
   *
   * `update` writes any part of the form's state at once. It is for a feature
   * such as `rebase` that writes what no form member does. Errors aren't moved
   * or cleared for it. With `fieldTiming()`, changed values are then checked.
   *
   * Has no default, so a form without features doesn't ship any.
   */
  readonly features?: ((plan: FeaturePlan<M["form"], NoFeatures>, form: M["form"], update: UpdateOf<M["form"]>) => FeaturePlan<M["form"], Features>) | undefined;
}

/** `M`, what a mount function returns, with the features' APIs on its form. Without features it is `M` itself. */
export type Featured<M extends { readonly form: object }, Features extends object> = [keyof Features] extends [never]
  ? M
  : Omit<M, "form"> & { readonly form: M["form"] & Features };

interface Wired<V extends object> {
  readonly "~submission": SubmissionWiring<V, unknown, unknown[]>;
}

type LooseForm<V, Result> = HeadlessForm<V, Awaited<Result>, FormError, unknown, unknown[]>;

/** Any `features` option. Its parameters depend on the form that the overloads give. */
export type LooseFeatures = (plan: never, form: never, update: never) => FeaturePlan<object, object>;

/** What `mountHeadless` takes. The call and its intent are unknown in it. Only the overloads tie them to the definition. */
export interface MountHeadlessOptions<V extends object, Output, Props, Result, Form extends object>
  extends Pick<FormSource<V, Output, Props, Result>, "engine" | "wrapState"> {
  readonly definition: { readonly resolve: (...props: ResolveArgs<Props>) => ResolvedDefinition<V, Output, Props, Result, never> };
  /** Checks what is about to be submitted. `checkWith` makes it from a `validate` option. */
  readonly check?: ReturnType<typeof checkWith<V, Output>>;
  /** Makes the form that the caller gets from the plain one, with the form's `update`. */
  readonly finish: (form: LooseForm<V, Result>, update: FormState<V>["update"]) => Form;
  /** `finishWith` makes it. As in `mountInstance`. */
  readonly cleanups?: Cleanups | undefined;
  /**
   * Connects what a definition and features can hook into. Only `connectSteps`
   * does. A form that can have neither leaves it out, and so doesn't ship it.
   */
  readonly connect?: typeof connectSteps | undefined;
}

/** The `check` of a form that can have a `validate` option. */
export const checkWith = <V extends object, Output>(validate: ValidateForm<V, Output, true> | undefined) =>
  validate &&
  ((state: Pick<FormState<V>, "get" | "update">, run: FormState<V>["run"], context: ValidateContext<V>) =>
    validate(
      {
        get: state.get,
        run,
        update: (change) => {
          if (!context.signal.aborted) state.update(change);
        },
      },
      context,
    ));

/**
 * The `finish` and `cleanups` of one form that can have `features`. `extend` makes the form that they
 * are installed on. Its `dispose` runs once, after the features' cleanups.
 */
export function finishWith<V extends object, Result, Form extends object>(
  features: LooseFeatures | undefined,
  extend: (form: LooseForm<V, Result>) => { readonly form: Form; dispose?(this: void): void },
): Pick<MountHeadlessOptions<V, unknown, unknown, Result, Form>, "finish" | "cleanups"> {
  const cleanups = createCleanups();
  return {
    cleanups,
    finish(plain, update) {
      const { form, dispose } = extend(plain);
      // First, since the cleanups run in reverse.
      if (dispose) cleanups.add(dispose);
      // The overloads typed the option for the form that `extend` returns.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const add = features as ((plan: FeaturePlan<Form, NoFeatures>, form: Form, write: typeof update) => FeaturePlan<Form, object>) | undefined;
      const plan = featurePlanOf(form);
      return installPlan(add ? add(plan, form, update) : plan, form, cleanups.add);
    },
  };
}

/** What `connectSteps` adds to one form. */
interface Connected<V extends object, Result> extends Partial<Pick<SubmissionWiring<V, unknown, unknown[]>, "intent">> {
  readonly state: FormState<V>;
  readonly hooks: Pick<SubmissionHooks<V, unknown, unknown, never, Result, void>, "publish" | "quiet" | "key"> & { readonly sending: (input: V) => void };
  /** Called when a submission has read the form's values, before the checks. */
  readonly reading: (baseline: object) => void;
  /** Called inside a reset's transaction. */
  readonly resetting: () => ReturnType<ResetHook> | undefined;
}

/** Connects a submission step of the definition, and the hooks that features set for the form. */
export function connectSteps<V extends object, Result>(
  { "~submission": wiring }: Partial<Wired<V>>,
  given: FormState<V>,
  status: TransactionState<SubmitStatus<Result, unknown>>,
  show: (next: SubmitStatus<Result, unknown> | Settlement<unknown, Result>) => void,
): Connected<V, Result> {
  const state = wiring ? wiring.track(given) : given;
  // What the running or last `onSubmit` got.
  let sent: V;
  let sentBaseline: object;
  const settled = (next: { readonly status: string }) => {
    if (next.status === "succeeded") saveHooks.get(state.get)?.(sent, sentBaseline);
  };
  // One transaction, so a listener that the hook wakes sees the new status, and one that submits then isn't overwritten.
  const publish = (next: Parameters<typeof show>[0]) => {
    status.run(() => {
      show(next);
      settled(next);
    });
  };
  const wired = wiring?.hooks(wiring.place, state, status, publish);
  return {
    state,
    ...(wiring && { intent: wiring.intent }),
    resetting: () => resetHooks.get(state.get)?.(),
    reading: (baseline) => { sentBaseline = baseline; },
    hooks: {
      key: state.get,
      sending: (input) => { sent = input; },
      publish,
      ...wired,
      quiet(next) {
        settled(next);
        wired?.quiet(next);
      },
    },
  };
}

const idle = { status: "idle" } as const;

/**
 * Makes one form from a definition, its props and a submission engine.
 *
 * The values aren't copied. `onSubmit` gets the objects the form holds, and
 * instances of a static config start from the same defaults, so change neither.
 *
 * ```ts
 * const contact = defineForm(({ name }: { name: string }) => ({
 *   defaultValues: { name },
 *   onSubmit: (values) => save(values),
 * }));
 * const { form, dispose } = mountForm({ definition: contact, engine: createSubmissionEngine }, { name: "Ada" });
 * form.field("name").setValue("Grace");
 * await form.submit();
 * ```
 *
 * To check fields first, close over their declarations:
 *
 * ```ts
 * const fields = { name: field("", validate(required)) };
 * mountForm({ definition, engine, validate: (form) => validateFields(form, fields) });
 * ```
 *
 * `validate` can also make what `onSubmit` gets, at once or in a promise. Use
 * the context's `input` after an `await`, because the form may have changed:
 *
 * ```ts
 * mountForm({
 *   definition: booking,
 *   engine,
 *   validate: async (form, { input, signal }) =>
 *     validateFields(form, fields) && { input, output: await toBooking(input, signal) },
 * });
 * ```
 *
 * `onSubmit`'s context has the same `signal`, so a reset or `dispose` can also
 * stop its requests. See `SubmitContext`.
 *
 * A definition made with `withSubmission` adds arguments to `submit`, and
 * `intent` and `reject` to `onSubmit`'s context. Any engine works with it.
 *
 * `features` adds features made with `feature`:
 *
 * ```ts
 * const { form, dispose } = mountForm({
 *   definition,
 *   engine,
 *   features: (plan, form) => pipe(plan, history(form), shortcuts("z")),
 * });
 * form.history.undo();
 * ```
 *
 * `dispose` cancels the submission, then runs the features' cleanups. If a
 * setup throws, that also happens, and `mountForm` throws the setup's error.
 */
export function mountForm<V extends object, Props, Result, Intent, Call extends readonly unknown[], Features extends object = NoFeatures>(
  options: MountSubmissionOptions<V, Props, Result, Intent, Call> &
    FeaturesOption<MountedForm<V, Result, FormError, Intent, Call>, Features>,
  ...props: ResolveArgs<Props>
): Featured<MountedForm<V, Result, FormError, Intent, Call>, Features>;
export function mountForm<V extends object, Output, Props, Result, Intent, Call extends readonly unknown[], Features extends object = NoFeatures>(
  options: MountSubmissionTransformOptions<V, Output, Props, Result, Intent, Call> &
    FeaturesOption<MountedForm<V, Result, FormError, Intent, Call>, Features>,
  ...props: ResolveArgs<Props>
): Featured<MountedForm<V, Result, FormError, Intent, Call>, Features>;
export function mountForm<V extends object, Props, Result, Features extends object = NoFeatures>(
  options: MountFormOptions<V, Props, Result> & FeaturesOption<MountedForm<V, Result>, Features>,
  ...props: ResolveArgs<Props>
): Featured<MountedForm<V, Result>, Features>;
export function mountForm<V extends object, Output, Props, Result, Features extends object = NoFeatures>(
  options: MountTransformOptions<V, Output, Props, Result> & FeaturesOption<MountedForm<V, Result>, Features>,
  ...props: ResolveArgs<Props>
): Featured<MountedForm<V, Result>, Features>;
export function mountForm<V extends object, Output, Props, Result>(
  { features, validate, ...options }: Omit<MountHeadlessOptions<V, Output, Props, Result, never>, "finish" | "cleanups" | "connect" | "check"> & {
    readonly validate?: ValidateForm<V, Output, true> | undefined;
    readonly features?: LooseFeatures | undefined;
  },
  ...props: ResolveArgs<Props>
): MountedForm<V, Result, FormError, unknown, unknown[]> {
  return mountHeadless(
    { ...options, check: checkWith(validate), connect: connectSteps, ...finishWith(features, (form: LooseForm<V, Result>) => ({ form })) },
    ...props,
  );
}

/** Makes the form of `mountForm`, or with another `finish` that of another mount function. */
export function mountHeadless<V extends object, Output, Props, Result, Form extends object>(
  { definition, engine, check, wrapState, connect, cleanups, finish }: MountHeadlessOptions<V, Output, Props, Result, Form>,
  ...props: ResolveArgs<Props>
): { readonly form: Form; dispose(this: void): void; readonly "~batch": (batch: <T>(fn: () => T) => T) => void } {
  type Status = SubmitStatus<Awaited<Result>, unknown>;
  let batch: ((notify: () => void) => void) | undefined;
  const { form, dispose } = mountInstance(
    {
      // `mountInstance` adds `intent` and `reject` to the handler's context when the hooks have `place`.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      definition: definition as FormSource<V, Output, Props, Result>["definition"],
      engine,
      createStore: (resolved: ResolvedDefinition<V, Output, Props, Result> & Partial<Wired<V>>) => {
        const created = createFormState(resolved.defaultValues, equalValues, (notify) => (batch ? batch(notify) : notify()));
        const wrapped = wrapState?.(created) ?? created;
        const status = createTransactionState<Status>(idle);
        const publish = (next: Status) => { status.set(next.status === "cancelled" ? idle : next); };
        const connected = connect?.(resolved, wrapped, status, publish);
        const state = connected?.state ?? wrapped;
        let stale = false;
        let depth = 0;
        const refuseInRun = (name: string) => {
          if (depth > 0) throw new Error(`Call ${name}() after run(), not inside it.`);
        };
        const run: typeof state.run = (fn) =>
          state.run(() => {
            // Counted in here, so it is over when the commit calls listeners.
            depth++;
            try {
              return fn();
            } finally {
              depth--;
            }
          });
        return {
          store: { state, status, run, refuseInRun, connected, field: createFieldHandles(state) },
          hooks: {
            prepare: (signal, _intent: unknown) => {
              // `onSubmit` takes the form's own type, which is only readonly in snapshots.
              // Read before the checks, which may write to the form.
              const { values, baseline } = state.get();
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion
              const input = values as V;
              connected?.reading(baseline);
              stale = false;
              const checked = check ? check(state, run, { input, signal, "~discard": () => { stale = true; } }) : true;
              // The overloads allow true, or no `validate`, only when the output's type is the input's.
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion
              return checked === true ? { input, output: input as unknown as Output } : checked;
            },
            stale: () => stale,
            publish,
            ...connected?.hooks,
          },
        };
      },
      createForm: ({ state, status, run, refuseInRun, connected, field }, submission) => {
        const plain: LooseForm<V, Result> = {
          field,
          get: state.get,
          subscribe: state.subscribe,
          beforeWrite: state.beforeWrite,
          run,
          status: { get: status.get, subscribe: status.subscribe },
          submit(...call) {
            refuseInRun("submit");
            // An ordinary form ignores what it is called with, such as a click event.
            return submission.submit(connected?.intent?.(...call));
          },
          reset(options) {
            refuseInRun("reset");
            let thrown: { readonly error: unknown } | undefined;
            // Everything is in place before any listener runs. That includes the
            // aborted signal's, which may submit again as soon as `cancel` is called.
            status.run(() => {
              let end: ReturnType<ResetHook> | undefined;
              let kept = false;
              try {
                state.run(() => {
                  // Its end may still write, which a `beforeWrite` hook can refuse. The outer one then has
                  // nothing left to write, so after `kept` only listeners can throw.
                  state.run(() => {
                    // First, since it may throw. The submission is then still pending, and its status stays.
                    state.reset(options);
                    // Before `cancel`, whose abort listeners may already edit the form again.
                    end = connected?.resetting();
                    status.set(idle);
                    submission.cancel();
                  });
                  kept = true;
                });
              } catch (error) {
                // A state listener threw. Leaving `status.run` by a throw would undo the status.
                thrown = { error };
              }
              try {
                end?.(kept);
              } catch (error) {
                thrown ??= { error };
              }
            });
            if (thrown) throw thrown.error;
          },
        };
        return finish(plain, state.update);
      },
      cleanups,
    },
    ...props,
  );
  return { form, dispose, "~batch": (given) => { batch = given; } };
}
