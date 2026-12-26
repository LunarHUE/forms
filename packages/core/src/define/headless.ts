import { featurePlan } from "../features/plan.js";
import { equalValues } from "../internal/equality.js";
import { createFieldHandles, type FieldHandles } from "../internal/field-handle.js";
import { createFormState, type FormState } from "../internal/form-state.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import type { FormResetOptions } from "../store.js";
import type { Settlement, SubmissionEngine } from "../submission/engine.js";
import type { Definition, ResolveArgs } from "./definition.js";
import { mount, type Mounted } from "./mount.js";

/** The form's current or last submission. A cancelled one is shown as idle. */
export type SubmitStatus<Result> =
  | { readonly status: "idle" }
  | { readonly status: "submitting" }
  | Settlement<undefined, Result>;

/** One form without a framework. */
export interface HeadlessForm<V, Result> extends Pick<FormState<V>, "get" | "subscribe" | "run"> {
  /** Returns the handle of a top-level field, the same one on every call. */
  readonly field: FieldHandles<V>;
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

export interface MountFormOptions<V extends object, Props, Result> {
  /** Without a transform, so `onSubmit` gets the values as they were edited. */
  readonly definition: Pick<Definition<V, V, Props, Result>, "resolve">;
  /** Required, so a form with its own engine doesn't ship `createSubmissionEngine`. */
  readonly engine: SubmissionEngine;
  /**
   * Checks the form on every submit and returns whether it may be sent. It has
   * no default, so a form without checks doesn't ship the code that runs them.
   * If it throws, the submission settles as `failed` with that error.
   *
   * `onSubmit` gets the values from just before this was called, even if a
   * check or a listener writes to the form meanwhile. A submit or reset inside
   * its `run` throws, as in the form's own.
   */
  readonly validate?: ((form: Pick<FormState<NoInfer<V>>, "get" | "run" | "update">) => boolean) | undefined;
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
 */
export function mountForm<V extends object, Props, Result>(
  { definition, engine, validate }: MountFormOptions<V, Props, Result>,
  ...props: ResolveArgs<Props>
): Pick<Mounted<HeadlessForm<V, Awaited<Result>>, undefined, Awaited<Result>>, "form" | "dispose"> {
  type Form = HeadlessForm<V, Awaited<Result>>;
  const { form, dispose } = mount(
    {
      definition,
      engine,
      features: featurePlan<Form>({ field: true, get: true, subscribe: true, run: true, status: true, submit: true, reset: true }),
      createStore: ({ defaultValues }) => {
        const state = createFormState(defaultValues, equalValues);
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
            prepare: (_signal, _intent: undefined) => {
              // `onSubmit` takes the form's own type, which is only readonly in snapshots.
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion
              const values = state.get().values as V;
              // Read before the checks, which may write to the form.
              if (validate && !validate({ get: state.get, run, update: state.update })) return undefined;
              return { input: values, output: values };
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
              status.set(idle);
              try {
                state.run(() => {
                  state.reset(options);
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
