import type { EngineInstance, SubmissionEngine, SubmissionHooks } from "./engine.js";
import { openSlot } from "./watch.js";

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
 * const engine = quietSaves(createSubmissionEngine, ({ auto }: SaveArguments) => auto);
 * const { form } = mountForm({ definition, engine });
 * const saved = await form.submit({ auto: true });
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
 *   intent, since the engine ignores the arguments of a submit that joins.
 * - A quiet save that joins a visible submit changes nothing.
 * - With `latestWins`, a visible submit replaces a quiet save without
 *   publishing the cancellation. A quiet save also replaces a visible submit,
 *   whose cancellation is published. To avoid that, don't start one while the
 *   status is `submitting`.
 *
 * Put this outside `latestWins`, as in `quietSaves(latestWins(engine), isQuiet)`.
 * The engine must run one attempt at a time and publish `submitting` before it
 * does anything else, as `createSubmissionEngine` does.
 *
 * A feature of the form, such as `autosave`, can watch the attempts, quiet ones
 * included. See `AttemptWatcher`.
 *
 * `isQuiet` runs once when an attempt starts, and once for a submit that joins
 * a quiet one. If it throws at the start, the attempt fails visibly. If it
 * throws on a join, the pending save stays quiet and keeps its promise.
 */
export const quietSaves =
  <Args>(engine: SubmissionEngine, isQuiet: (intent: Args) => boolean) =>
  <V, O, I extends Args, E, R, P>(hooks: SubmissionHooks<V, O, I, E, R, P>): EngineInstance<I, R> => {
    // The pending attempt, from `submitting` until it settles.
    let pending: { readonly intent: I; quiet: boolean } | undefined;
    const slot = openSlot(hooks.key);
    const inner = engine<V, O, I, E, R, P>({
      ...hooks,
      prepare(signal, intent) {
        slot.watcher?.started();
        return hooks.prepare(signal, intent);
      },
      publish(state) {
        if (state.status === "submitting") {
          // Visible until `isQuiet` returns, so that its error is published.
          const run = { intent: state.intent, quiet: false };
          pending = run;
          run.quiet = isQuiet(state.intent);
          if (run.quiet) return;
        } else {
          const quiet = pending?.quiet;
          // Cleared first, because a listener may submit.
          pending = undefined;
          slot.watcher?.settled(state);
          if (quiet) {
            hooks.quiet?.(state);
            return;
          }
        }
        hooks.publish(state);
      },
    });
    return {
      submit(intent) {
        const before = pending;
        const attempt = inner.submit(intent);
        // The same attempt is still pending, so this submit joined it.
        if (before?.quiet && before === pending) {
          try {
            if (isQuiet(intent) || before !== pending || !before.quiet) return attempt;
            before.quiet = false;
            hooks.publish({ status: "submitting", intent: before.intent });
          } catch {
            // Neither a predicate nor a listener can change the joined promise.
          }
        }
        return attempt;
      },
      cancel: () => inner.cancel(),
    };
  };
