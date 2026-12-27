import type { FormError } from "../errors.js";
import { equalValues } from "../internal/equality.js";
import { createFieldHandles, type FieldHandles } from "../internal/field-handle.js";
import { createFormState, type FormState } from "../internal/form-state.js";
import { type ResetHook, resetHooks } from "../internal/reset-hooks.js";
import { saveHooks } from "../internal/save-hooks.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import type { FormResetOptions } from "../handle.js";
import type { Settlement, Snapshot, SubmissionEngine, SubmissionHooks } from "../submission/engine.js";
import type { PlatformAbortSignal } from "../value.js";
import type { Definition, ResolveArgs, ResolvedDefinition } from "./definition.js";
import { mountInstance } from "./mount.js";
import type { SubmissionWiring } from "./with-submission.js";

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

interface Wired<V extends object> {
  readonly "~submission": SubmissionWiring<V, unknown, unknown[]>;
}

type LooseForm<V, Result> = HeadlessForm<V, Awaited<Result>, FormError, unknown, unknown[]>;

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
   * Connects what a definition and features can hook into. Only `connectSteps`
   * does. A form that can have neither leaves it out, and so doesn't ship it.
   */
  readonly connect?: typeof connectSteps | undefined;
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
 */
export function mountHeadless<V extends object, Output, Props, Result, Form extends object>(
  { definition, engine, check, wrapState, connect, finish }: MountHeadlessOptions<V, Output, Props, Result, Form>,
  ...props: ResolveArgs<Props>
): { readonly form: Form; dispose(this: void): void; readonly "~batch": (batch: <T>(fn: () => T) => T) => void } {
  type Status = SubmitStatus<Awaited<Result>, unknown>;
  let batch: ((notify: () => void) => void) | undefined;
  const { form, dispose } = mountInstance(
    {
      // `mountInstance` adds `intent` and `reject` to the handler's context when the hooks have `place`.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      definition: definition as Pick<Definition<V, Output, Props, Result>, "resolve">,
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
              if (check) return check(state, run, { input, signal, "~discard": () => { stale = true; } });
              // A definition without checks can only be mounted when its output's type is the input's.
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion
              return { input, output: input as unknown as Output };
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
    },
    ...props,
  );
  return { form, dispose, "~batch": (given) => { batch = given; } };
}
