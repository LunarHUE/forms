import type { FormError } from "../errors.js";
import { equalValues } from "../internal/equality.js";
import { createFieldHandles, type FieldHandles } from "../internal/field-handle.js";
import { createFormState, type FormState } from "../internal/form-state.js";
import type { ResetHook } from "../internal/reset-hooks.js";
import type { ConnectSteps, Wired } from "./connect-steps.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import type { FormResetOptions } from "../handle.js";
import { misuse } from "../misuse.js";
import type { Settlement, Snapshot, SubmissionEngine, SubmissionHooks } from "../submission/engine.js";
import type { PlatformAbortSignal } from "../value.js";
import type { ResolveArgs, ResolvedDefinition } from "./definition.js";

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
  readonly status: Pick<TransactionState<SubmitStatus<Result, Intent>>, "get" | "subscribe"> & { readonly "~initial"?: () => SubmitStatus<Result, Intent> };
  /**
   * Passes the current values to `onSubmit`, or settles as `invalid` without
   * calling it when a check refused them. Throws inside `run`, whose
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

/** What a `ValidateForm` gets besides the form. */
export interface ValidateContext<V> {
  /**
   * The values this submission is about, from just before the checks
   * ran. `form.get()` has newer ones once somebody edits.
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
export type ValidateForm<V, Output> = (
  form: Pick<FormState<V>, "get" | "run" | "update">,
  context: ValidateContext<V>,
) => false | Snapshot<V, Output> | Promise<false | Snapshot<V, Output>>;

/** `FormState`'s `update` for a mounted `Form`. */
export type UpdateOf<Form> = Form extends { get(this: void): infer S } ? (this: void, change: Partial<S>) => void : never;

type LooseForm<V, Result> = HeadlessForm<V, Awaited<Result>, FormError, unknown, unknown[]> & {
  readonly "~initial"?: FormState<V>["get"];
};

/** What `mountHeadless` takes. The call and its intent are unknown in it. Only the definition's type ties them to it. */
export interface MountHeadlessOptions<V extends object, Output, Props, Result, Form extends object> {
  /** Required, so a form with its own engine doesn't ship `createSubmissionEngine`. */
  readonly engine: SubmissionEngine;
  /**
   * Called once for each instance with its new state, before anything reads or
   * writes it. The form uses the state it returns, so that one sees every write.
   */
  readonly wrapState?: ((state: FormState<NoInfer<V>>) => FormState<NoInfer<V>>) | undefined;
  readonly definition: { readonly resolve: (...props: ResolveArgs<Props>) => ResolvedDefinition<V, Output, Props, Result, never> };
  /** Checks what is about to be submitted. `checkWith` makes it. Without it, `onSubmit` gets the values as they were edited. */
  readonly check?: ReturnType<typeof checkWith<V, Output>>;
  /** Makes the form that the caller gets from the plain one, with the form's `update`. */
  readonly finish: (form: LooseForm<V, Result>, update: FormState<V>["update"]) => Form;
  /**
   * Submission and feature steps supply the connections they need.
   */
  readonly connect?: ConnectSteps | undefined;
}

/** The `check` of a form whose fields are checked. */
export const checkWith =
  <V extends object, Output>(validate: ValidateForm<V, Output>) =>
  (state: Pick<FormState<V>, "get" | "update">, run: FormState<V>["run"], context: ValidateContext<V>) =>
    validate(
      {
        get: state.get,
        run,
        update: (change) => {
          if (!context.signal.aborted) state.update(change);
        },
      },
      context,
    );

const idle = { status: "idle" } as const;

/**
 * Makes one form from a definition, its props and a submission engine.
 *
 * The values aren't copied. `onSubmit` gets the objects the form holds, and
 * instances of a static config start from the same defaults, so change neither.
 */
export function mountHeadless<V extends object, Output, Props, Result, Form extends object>(
  { definition, engine, check, wrapState, connect, finish }: MountHeadlessOptions<V, Output, Props, Result, Form>,
  ...props: ResolveArgs<Props>
): { readonly form: Form; dispose(this: void): void; readonly "~batch": (batch: <T>(fn: () => T) => T) => void } {
  type Settled = Awaited<Result>;
  type Status = SubmitStatus<Settled, unknown>;
  let batch: ((notify: () => void) => void) | undefined;
  // One stage: the config, the state, the engine and the form are made here, with no store handed between them.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const resolved = definition.resolve(...props) as unknown as ResolvedDefinition<V, Output, Props, Result> & Partial<Wired<V>>;
  const created = createFormState(resolved.defaultValues, equalValues, (notify) => (batch ? batch(notify) : notify()));
  const wrapped = wrapState?.(created) ?? created;
  const status = createTransactionState<Status>(idle);
  const publish = (next: Status) => { status.set(next.status === "cancelled" ? idle : next); };
  const connected = connect?.(resolved, wrapped, status, publish);
  const state = connected?.state ?? wrapped;
  let stale = false;
  let depth = 0;
  let disposed = false;
  const refuseInRun = (name: string) => {
    if (depth > 0) throw misuse(`Call ${name}() after run(), not inside it.`);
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
  const hooks = {
    prepare: (signal: PlatformAbortSignal, _intent: unknown) => {
      // `onSubmit` takes the form's own type, which is only readonly in snapshots.
      // Read before the checks, which may write to the form.
      const { values, baseline } = state.get();
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const input = values as V;
      connected?.reading(baseline);
      stale = false;
      if (check) return check(state, run, { input, signal, "~discard": () => { stale = true; } });
      // A definition without checks can only be mounted when its output's type is the input's.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      return { input, output: input as unknown as Output };
    },
    stale: () => stale,
    publish,
    ...connected?.hooks,
  };
  // The hooks of a wired form have `place`, whose errors the engine's types can't see from here.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const loose = hooks as unknown as SubmissionHooks<V, Output, unknown, unknown, Settled, unknown> & { readonly sending?: (input: V) => void };
  const attempts = engine<V, Output, unknown, unknown, Settled, unknown>({
    ...loose,
    execute: (output, context) => {
      loose.sending?.(context.input);
      const ctx = { input: context.input, props: resolved.props, signal: context.signal, ...connected?.hooks.context?.(context) };
      // The engine awaits this. Without an onSubmit, `Result` is undefined.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      return (resolved.onSubmit as ((values: Output, ctx: object) => unknown) | undefined)?.(output, ctx) as Settled | Promise<Settled>;
    },
  });
  const cancel = () => attempts.cancel();
  const dispose = () => {
    if (disposed) return;
    // Set first, because cancelling notifies listeners and one of them may submit.
    disposed = true;
    cancel();
  };
  const initial = state.get();
  const plain: LooseForm<V, Result> = {
    "~initial": () => initial,
    field: createFieldHandles(state),
    get: state.get,
    subscribe: state.subscribe,
    beforeWrite: state.beforeWrite,
    run,
    status: { get: status.get, subscribe: status.subscribe, "~initial": () => idle },
    submit(...call) {
      refuseInRun("submit");
      // An ordinary form ignores what it is called with, such as a click event.
      const intent = connected?.intent?.(...call);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      return disposed ? Promise.resolve({ status: "cancelled", intent } as Settlement<unknown, Settled>) : attempts.submit(intent);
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
              cancel();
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
  try {
    return { form: finish(plain, state.update), dispose, "~batch": (given) => { batch = given; } };
  } catch (error) {
    // `finish` may have started a submission.
    try {
      dispose();
    } catch {
      // The setup's error is why there is no form, so report that one.
    }
    throw error;
  }
}
