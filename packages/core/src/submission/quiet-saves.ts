import type { EngineInstance, Settlement, SubmissionEngine, SubmissionHooks } from "./engine.js";
import { openSlot } from "./watch.js";

/** A visible submit that waits for a quiet attempt to settle. */
interface Waiting<I, R> {
  readonly intent: I;
  readonly promise: Promise<Settlement<I, R>>;
  readonly resolve: (result: Settlement<I, R> | Promise<Settlement<I, R>>) => void;
}

export interface QuietSavesOptions {
  /** Whether a visible submit waits for a pending quiet save, in place of joining it. By default it joins. */
  readonly queue?: boolean | undefined;
}

/**
 * Wraps an engine so that attempts `isQuiet` picks by their intent, such as an
 * autosave's, don't change the form's submission status. They validate, run the
 * handler, settle their promise and cancel like any other. Their validation
 * issues and the errors they pass to `reject` still go on the form.
 *
 * ```ts
 * interface SaveArguments {
 *   auto: boolean;
 * }
 * const engine = quietSaves(createSubmissionEngine, (intent) =>
 *   typeof intent === "object" && intent !== null && "auto" in intent && intent.auto === true);
 * const defineSave = pipe(withEngine(engine), withSubmission<SaveArguments>());
 * ```
 *
 * The status keeps describing the last visible attempt, so a quiet save that
 * succeeds doesn't clear an earlier `failed`. A quiet save's own failure is
 * only in what its promise resolves to, so check that. For the same reason its
 * success clears the errors of earlier quiet rejections but not of visible ones.
 *
 * `engine` still decides what happens when two attempts overlap:
 *
 * - If a visible submit joins a pending quiet save, that save becomes visible.
 *   It publishes `submitting` and later its result, both with its own quiet
 *   intent, since the engine ignores the arguments of a submit that joins. With
 *   `{ queue: true }` the visible submit keeps its arguments, as below.
 * - A quiet save that joins a visible submit changes nothing.
 * - With `latestWins`, a visible submit replaces a quiet save without
 *   publishing the cancellation. A quiet save also replaces a visible submit,
 *   whose cancellation is published. To avoid that, don't start one while the
 *   status is `submitting`.
 *
 * With `{ queue: true }`, a visible submit that would join a quiet save waits
 * for it instead. The status is `submitting` with the visible submit's own
 * intent at once. When the save has settled, whatever its outcome, the visible
 * attempt reads the form's values and runs, so the two reach a server in order.
 * Further visible submits join the waiting one, and `cancel` drops it. Use it
 * when the arguments matter, such as a Publish button beside an autosave.
 *
 * Put this outside `latestWins`, as in `quietSaves(latestWins(engine), isQuiet)`.
 * The engine must run one attempt at a time, publish `submitting` before it
 * does anything else, as `createSubmissionEngine` does. To queue, it must also
 * take a new submit while it publishes a settlement, as that one does.
 *
 * A feature of the form, such as `autosave`, can watch the attempts, quiet ones
 * included. See `AttemptWatcher`.
 *
 * `isQuiet` runs once when an attempt starts, and once for a submit that joins
 * a quiet one. If it throws at the start, the attempt fails visibly. If it
 * throws on a join, the pending save stays quiet and keeps its promise.
 */
export const quietSaves =
  <Args>(engine: SubmissionEngine, isQuiet: (intent: Args) => boolean, { queue }: QuietSavesOptions = {}) =>
  <V, O, I extends Args, E, R, P>({ key, ...hooks }: SubmissionHooks<V, O, I, E, R, P>): EngineInstance<I, R> => {
    type Result = Settlement<I, R>;
    // The pending attempt, from `submitting` until it settles.
    let pending: { readonly intent: I; quiet: boolean } | undefined;
    /** Its `submitting` is already published. */
    let waiting: Waiting<I, R> | undefined;
    /** True while the engine is asked to start what was `waiting`. */
    let starting = false;
    const slot = openSlot(key);

    /** Settles the waiting submit without an attempt. */
    const drop = (result: Result) => {
      const dropped = waiting;
      // Cleared first, because a listener may submit.
      waiting = undefined;
      dropped?.resolve(result);
      hooks.publish(result);
    };
    const startWaiting = () => {
      if (!waiting) return;
      const { intent, resolve } = waiting;
      starting = true;
      const attempt = inner.submit(intent);
      if (starting) {
        // The engine refused it, as that of a disconnected form does.
        starting = false;
        drop({ status: "cancelled", intent });
      } else resolve(attempt);
    };

    // Without `key`, so that an engine with quiet attempts of its own doesn't take this slot.
    const inner = engine<V, O, I, E, R, P>({
      ...hooks,
      prepare(signal, intent) {
        slot.watcher?.started();
        return hooks.prepare(signal, intent);
      },
      publish(state) {
        if (state.status === "submitting") {
          const { intent } = state;
          if (starting) {
            starting = false;
            waiting = undefined;
            pending = { intent, quiet: false };
            return;
          }
          // Visible until `isQuiet` returns, so that its error is published.
          const run = { intent, quiet: false };
          pending = run;
          run.quiet = isQuiet(intent);
          if (run.quiet) return;
        } else {
          const quiet = pending?.quiet;
          // Cleared first, because a listener may submit.
          pending = undefined;
          slot.watcher?.settled(state);
          if (quiet) {
            try {
              hooks.quiet?.(state);
            } finally {
              startWaiting();
            }
            return;
          }
        }
        hooks.publish(state);
      },
    });

    /** Shows a visible submit at once, and starts it after the quiet attempt. */
    const wait = (intent: I): Promise<Result> => {
      if (waiting) return waiting.promise;
      let resolve!: Waiting<I, R>["resolve"];
      const promise = new Promise<Result>((done) => { resolve = done; });
      const own = { intent, promise, resolve };
      waiting = own;
      try {
        hooks.publish({ status: "submitting", intent });
      } catch (error) {
        // As in the engine, an attempt fails with what its first listener throws.
        try {
          if (waiting === own) drop({ status: "failed", intent, error });
        } catch {
          // The promise already holds `error`.
        }
      }
      return promise;
    };

    return {
      submit(intent) {
        // A settlement listener can submit before startWaiting runs. The
        // visible attempt already owns the next turn, so join it.
        if (waiting) return waiting.promise;
        const before = pending;
        const attempt = inner.submit(intent);
        // The same attempt is still pending, so this submit joined it.
        if (before?.quiet && before === pending) {
          try {
            if (isQuiet(intent) || before !== pending || !before.quiet) return attempt;
            if (queue) return wait(intent);
            before.quiet = false;
            hooks.publish({ status: "submitting", intent: before.intent });
          } catch {
            // Neither a predicate nor a listener can change the joined promise.
          }
        }
        return attempt;
      },
      cancel() {
        try {
          // First, or the end of the quiet attempt would start it.
          if (waiting) drop({ status: "cancelled", intent: waiting.intent });
        } finally {
          inner.cancel();
        }
      },
    };
  };
