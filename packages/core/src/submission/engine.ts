import type { PlatformAbortSignal } from "../value.js";

declare const AbortController: new () => { readonly signal: PlatformAbortSignal; abort(): void };

/** The outcome belongs to one attempt, even if a reset has already made the form idle. */
export type Settlement<I, R> =
  | { readonly status: "invalid"; readonly reason: "validation"; readonly intent: I }
  | { readonly status: "cancelled" | "rejected"; readonly intent: I }
  | { readonly status: "failed"; readonly intent: I; readonly error: unknown }
  | { readonly status: "succeeded"; readonly intent: I; readonly result: R };

/** What one attempt submits, `output` to the handler and `input` as its context's. */
export interface Snapshot<V, O> {
  readonly input: V;
  readonly output: O;
}

export interface SubmissionHooks<V, O, I, E, R, P> {
  /** Capture the submitted input and validate it. False or undefined means validation failed. */
  prepare(signal: PlatformAbortSignal, intent: I): Snapshot<V, O> | false | undefined | Promise<Snapshot<V, O> | false | undefined>;
  execute(output: O, context: {
    readonly input: V;
    readonly intent: I;
    readonly signal: PlatformAbortSignal;
    reject(errors?: E): P | undefined;
  }): R | Promise<R>;
  place?(input: V, errors: E): P;
  refused?(): boolean;
  /**
   * Whether `prepare` returned nothing because edits made all it found stale, so
   * that the form has no error to show. The attempt then settles as `cancelled`.
   */
  stale?(): boolean;
  /**
   * Called when an attempt starts and again after it has settled. If the
   * `submitting` call throws, the attempt fails with that error before `prepare`
   * runs, unless the call had already cancelled it. A throw from a later call
   * can't change the settlement. `cancel` rethrows it after aborting. Otherwise
   * it is dropped, so a listener that needs its own errors reported must catch them.
   */
  publish(state: { readonly status: "submitting"; readonly intent: I } | Settlement<I, R>): void;
  /** Gets each settlement that `quietSaves` keeps from `publish`. Other engines don't call it. */
  quiet?(state: Settlement<I, R>): void;
  /** The `get` of the form, by which `quietSaves` lets a feature of that form watch the attempts. */
  readonly key?: object;
}

/** One engine per mounted form. Stores own validation, error placement and notifications. */
export function createSubmissionEngine<V, O, I, E, R, P = void>(hooks: SubmissionHooks<V, O, I, E, R, P>) {
  type Result = Settlement<I, R>;
  interface Run {
    readonly controller: InstanceType<typeof AbortController>;
    readonly promise: Promise<Result>;
    readonly intent: I;
    readonly resolve: (result: Result) => void;
  }
  let active: Run | undefined;

  function finish(run: Run, result: Result) {
    if (active !== run) return;
    active = undefined;
    run.resolve(result);
    hooks.publish(result);
  }

  async function execute(run: Run) {
    const { intent, controller: { signal } } = run;
    try {
      hooks.publish({ status: "submitting", intent });
      if (active !== run) return;
      const snapshot = await hooks.prepare(signal, intent);
      if (active !== run) return;
      if (!snapshot) {
        finish(run, hooks.stale?.() ? { status: "cancelled", intent } : { status: "invalid", reason: "validation", intent });
        return;
      }
      let rejected = false;
      const { input, output } = snapshot;
      const result = await hooks.execute(output, {
        input, intent, signal,
        reject(errors) {
          if (active !== run) return undefined;
          rejected = true;
          return errors === undefined ? undefined : hooks.place?.(input, errors);
        },
      });
      if (active !== run) return;
      finish(run, rejected || hooks.refused?.() ? { status: "rejected", intent } : { status: "succeeded", intent, result });
    } catch (error) {
      try {
        finish(run, { status: "failed", intent, error });
      } catch {
        // The promise already holds `error`. Nothing awaits this call, so a throwing listener stops here.
      }
    }
  }

  return {
    submit(intent: I): Promise<Result> {
      if (active) return active.promise;
      let resolve!: (result: Result) => void;
      const promise = new Promise<Result>((done) => { resolve = done; });
      // Install the run before notifying listeners. A listener may immediately submit or reset.
      const run = { controller: new AbortController(), intent, promise, resolve };
      active = run;
      void execute(run);
      return promise;
    },
    cancel() {
      const run = active;
      if (!run) return;
      try {
        finish(run, { status: "cancelled", intent: run.intent });
      } finally {
        run.controller.abort();
      }
    },
  };
}

/** Pass the selected factory to the mount site. No fallback imports are needed. */
export type SubmissionEngine = <V, O, I, E, R, P>(
  hooks: SubmissionHooks<V, O, I, E, R, P>,
) => {
  submit(intent: I): Promise<Settlement<I, R>>;
  cancel(): void;
};

/** One form's engine. `submit` isn't a method, so its intent is checked strictly. */
export interface EngineInstance<I, R> {
  readonly submit: (intent: I) => Promise<Settlement<I, R>>;
  cancel(): void;
}

/** An engine for forms with the intent `I`. Every `SubmissionEngine` is one, and `quietSaves` makes one that reads the intent. */
export type SubmissionEngineFor<I> = <V, O, E, R, P>(hooks: SubmissionHooks<V, O, I, E, R, P>) => EngineInstance<I, R>;
