import type { FormError } from "../errors.js";
import { featurePlan } from "../features/plan.js";
import { equalValues } from "../internal/equality.js";
import { createFieldHandles, type FieldHandles } from "../internal/field-handle.js";
import { createFormState, type FormState } from "../internal/form-state.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import type { FormResetOptions } from "../store.js";
import type { Settlement, Snapshot, SubmissionEngine } from "../submission/engine.js";
import type { PlatformAbortSignal } from "../value.js";
import type { Definition, ResolveArgs } from "./definition.js";
import { mount, type Mounted } from "./mount.js";

/** The form's current or last submission. A cancelled one is shown as idle. */
export type SubmitStatus<Result> =
  | { readonly status: "idle" }
  | { readonly status: "submitting" }
  | Settlement<undefined, Result>;

/** One form without a framework. */
export interface HeadlessForm<V, Result, E = FormError> extends Pick<FormState<V, E>, "get" | "subscribe" | "run"> {
  /** Returns the handle of a top-level field, the same one on every call. */
  readonly field: FieldHandles<V, E>;
  /** It changes on its own, so subscribe to it apart from the form's state. */
  readonly status: Pick<TransactionState<SubmitStatus<Result>>, "get" | "subscribe">;
  /**
   * Passes the current values to `onSubmit`, or settles as `invalid` without
   * calling it when `validate` returned false. While a submission is pending,
   * returns that one's promise. Throws inside `run`, whose writes may still roll back.
   */
  submit(this: void): Promise<Settlement<undefined, Result>>;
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
  /** Aborts when the submission is cancelled, by a reset or by disposing the form. */
  readonly signal: PlatformAbortSignal;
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

export type MountedForm<V, Result, E = FormError> = Pick<Mounted<HeadlessForm<V, Awaited<Result>, E>, undefined, Awaited<Result>>, "form" | "dispose">;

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
 */
export function mountForm<V extends object, Props, Result>(
  options: MountFormOptions<V, Props, Result>,
  ...props: ResolveArgs<Props>
): MountedForm<V, Result>;
export function mountForm<V extends object, Output, Props, Result>(
  options: MountTransformOptions<V, Output, Props, Result>,
  ...props: ResolveArgs<Props>
): MountedForm<V, Result>;
export function mountForm<V extends object, Output, Props, Result>(
  { definition, engine, validate, wrapState }: FormSource<V, Output, Props, Result> & {
    readonly validate?: ValidateForm<V, Output, true> | undefined;
  },
  ...props: ResolveArgs<Props>
): MountedForm<V, Result> {
  type Form = HeadlessForm<V, Awaited<Result>>;
  const { form, dispose } = mount(
    {
      definition,
      engine,
      features: featurePlan<Form>({ field: true, get: true, subscribe: true, run: true, status: true, submit: true, reset: true }),
      createStore: ({ defaultValues }) => {
        const created = createFormState(defaultValues, equalValues);
        const state = wrapState?.(created) ?? created;
        const status = createTransactionState<SubmitStatus<Awaited<Result>>>(idle);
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
          store: { state, status, run, refuseInRun, field: createFieldHandles(state) },
          hooks: {
            prepare: (signal, _intent: undefined) => {
              // `onSubmit` takes the form's own type, which is only readonly in snapshots.
              // Read before the checks, which may write to the form.
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion
              const input = state.get().values as V;
              const checked = validate
                ? validate(
                    {
                      get: state.get,
                      run,
                      update: (change) => {
                        if (!signal.aborted) state.update(change);
                      },
                    },
                    { input, signal },
                  )
                : true;
              // The overloads allow true, or no `validate`, only when the output's type is the input's.
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion
              return checked === true ? { input, output: input as unknown as Output } : checked;
            },
            publish: (next: SubmitStatus<Awaited<Result>>) => status.set(next.status === "cancelled" ? idle : next),
          },
        };
      },
      createForm: ({ state, status, run, refuseInRun, field }, submission): Form => {
        return {
          field,
          get: state.get,
          subscribe: state.subscribe,
          run,
          status: { get: status.get, subscribe: status.subscribe },
          submit() {
            refuseInRun("submit");
            return submission.submit(undefined);
          },
          reset(options) {
            refuseInRun("reset");
            let thrown: { readonly error: unknown } | undefined;
            // Everything is in place before any listener runs. That includes the
            // aborted signal's, which may submit again as soon as `cancel` is called.
            status.run(() => {
              try {
                state.run(() => {
                  // First, since it may throw. The submission is then still pending, and its status stays.
                  state.reset(options);
                  status.set(idle);
                  submission.cancel();
                });
              } catch (error) {
                // A state listener threw. Leaving `status.run` by a throw would undo the status.
                thrown = { error };
              }
            });
            if (thrown) throw thrown.error;
          },
        };
      },
    },
    ...props,
  );
  return { form, dispose };
}
